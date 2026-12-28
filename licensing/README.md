# StateMotion licensing service and activation utility

**Status:** working local engineering implementation; not an activated merchant
account, a published backend, an Adobe-certified Windows binary, or a release.
All demonstrations use generated local keys and mocked merchant events. No
private key, customer data, credentials, actual card charges, live webhooks, or
backend subscription is bundled in this source tree.

## Components and verified behavior

- Node.js 24 standalone HTTP service using built-in cryptography and persistent
  SQLite (versioned schema, foreign keys, immediate write transactions, WAL).
- A single active seat per license/device ID, configurable 1–20 device limit,
  retry-stable activation tokens, renew/deactivate, transfer by releasing a seat,
  administrative recovery and key rotation, revocation and manual limits,
  expiring trial per installation pseudonym, and an append-only action audit.
- SHA-256 hashes of opaque keys/tokens; 256-bit server-side separate seed
  derives repeatable secret keys through HMAC-SHA-256. Store/order/payment
  metadata is persisted; raw webhook bodies, credentials, name, email and
  payment instrument data are not stored. Rate-limit IP pseudonyms are keyed
  hashes with 24-hour expiry, not raw IPs.
- Ed25519-signed leases independently verified by native C++17/OpenSSL 3
  (strict canonical encoding, pinned release key, device ID, time, expiry).
  The cached `LeaseGate` uses a short mutex, system time and monotonic time
  only, no per-frame disk read, signature verification or network.
- Native activation utility with device identity, activate/trial/renew,
  deactivate/transfer, offline lease import, inspect and local clear. Windows
  uses WinHTTP HTTPS (redirects disabled, standard TLS certificate validation)
  and a per-user DPAPI-protected state file under
  `%LOCALAPPDATA%\StateMotion\Licensing\installation.dat`. Linux tests use
  libcurl and a private **development-only** plaintext state path. Windows
  compile/runtime/DPAPI/WinHTTP behavior is pending physical validation.
- Signed Lemon Squeezy one-time order and refund handling plus a private
  purchase claim, no webhook response containing a license key.

The service has no runtime npm dependencies. Node 24 is required for the
built-in SQLite module. Host integration must load the native gate on an
explicit appropriate lifecycle boundary and apply a watermark to **all**
successful CPU/GPU/identity/bypass rendering paths when the entitlement is
Watermark. A valid paid or trial lease is unwatermarked. Native host verification
and commercial-build provenance are release gates; testing the standalone
verifier alone is not evidence that Premiere is using it.

## Local development

On Linux / macOS, use a new owner-private directory **outside the repository**:

```sh
node licensing/scripts/init-dev.mjs "$HOME/statemotion-license-dev"
node --env-file="$HOME/statemotion-license-dev/server.env" licensing/server.mjs
```

The generator creates a development-only Ed25519 key pair, distinct random
key seed, admin token and webhook secret. It writes files with owner-only
permissions, no credential values to stdout, and never overwrites an existing
directory. On Windows, restrict the generated directory and files with NTFS
ACLs before use. Never distribute the development signing key or public pin in
a release. Use a disposable development database and do not configure live
payments for local testing. A health request to `http://127.0.0.1:8280/healthz`
should return `{"ok":true}`.

Tests (without credentials or external services):

```sh
node --test licensing/tests/service.test.mjs
node licensing/scripts/test-native.mjs
```

Native tests require a Linux host with a C++17 compiler, OpenSSL 3 development
headers/libcrypto, and libcurl development headers/library. They compile
against a generated ephemeral Ed25519 public pin, verify signed and deliberately
invalid fixtures, exercise the actual native utility file lifecycle, and invoke
the actual HTTP/SQLite service over loopback from the compiled native client.
No Windows or Adobe application is launched by those tests.

## HTTP API

All mutation requests are `POST`, JSON, `Content-Type: application/json`.
Production endpoint is a configured HTTPS origin. Paths reject query
parameters, unknown fields and methods. Responses set `Cache-Control: no-store`.
Credentials belong only in the JSON body or authorization header. Never log
request headers or bodies. Payloads are limited to 64 KiB and requests are
rate-limited per actual peer IP by keyed hash (a trusted reverse proxy must
**overwrite** the X-Forwarded-For field with exactly one address).

| Path | JSON request | Success JSON |
|---|---|---|
| `/v1/activate` | `{licenseKey,deviceId}` | `{activationToken,lease,expiresAt}` |
| `/v1/renew` | `{activationToken,deviceId}` | same stable activation token + new signed lease |
| `/v1/deactivate` | `{activationToken,deviceId}` | `{deactivated:true}` |
| `/v1/trial` | `{deviceId}` | same grant shape, original trial end not reset |
| `/v1/checkout` | `{}` | `{claimId,claimSecret,checkoutUrl}` |
| `/v1/claim` | `{claimId,claimSecret}` | `{licenseKey}` after webhook confirms purchase |

The device ID is a persistent random 256-bit installation pseudonym
(64 lowercase hex characters), not a hardware serial or tracking profile.
License keys start `SM1-`; activation tokens start `SMA1-`. Treat both as
secrets. The signed lease is not an activation credential; it cannot authorize
renewal or deactivation. `expiresAt` uses Unix seconds. Errors are
`{error:{code,message}}` with HTTP 400 validation, 401 credentials, 403 inactive,
409 seat limit/payment pending, 410 expiry, 429 rate limiting, or 503 absent
payment configuration. Avoid displaying raw server responses.

### Administrative operations

All admin routes require `Authorization: Bearer <adminToken>`, read from a
secure service/operator file. They are normally blocked on the public reverse
proxy; use a local authorized operator connection. Do not use this shared admin
token in customer applications.

- `/v1/admin/issue` optional `{deviceLimit,expiresAt}`: create a paid license
  and recoverable key; issue manually only with verified payment or written
  support authorization.
- `/v1/admin/inspect` `{licenseId}`: status and pseudonymous device/seat list.
- `/v1/admin/order` `{orderId}`: verify recorded provider order and find license.
- `/v1/admin/update` `{licenseId,status?,deviceLimit?,expiresAt?}`: renew
  entitlement expiry, revoke or place under review, manually adjust seat cap.
  Cannot restore fully refunded license; must release seats before lowering cap.
- `/v1/admin/deactivate` `{licenseId,activationId}`: release selected old seat.
- `/v1/admin/recover` `{licenseId}`: **after independently verifying customer
  identity and order receipt**, rotate key, deactivate all existing seats,
  invalidate original claim secret, and return confidential replacement key.
  Never provide keys from an unauthenticated lookup or audit.
- `/v1/admin/audit` optional `{beforeId,limit}`: bounded paginated action events.

Previous signed offline leases cannot be recalled instantaneously from
disconnected machines. Deactivation, refund or revocation blocks future
renewals; existing leases remain valid at most their configured offline
expiry. Server seats are released immediately on successful deactivation;
offline overlap can persist until that expiry. A client independently
receiving a 401/403/410 renewal denial retires its stored lease. Network failure
alone preserves a still-valid lease. Native account restarts are required after
activation, removal, or renewal so the cached render decision reflects it.

## Payment integration (one-time dedicated checkout)

The design uses the provider's supported custom checkout metadata and signed
webhooks; it does not rely on untrusted success redirects or client-supplied
payment claims.

1. Configure an authorized Lemon Squeezy store and a dedicated **single-item,
   one-time** StateMotion variant, checkout URL, signing secret, and explicit
   test/live mode. The local service rejects mismatched store, variant and mode.
2. The customer starts checkout through `/v1/checkout`, securely retains the
   random 256-bit claim secret, and opens the returned checkout URL. The URL
   contains only the public claim UUID in checkout custom metadata, not secrets.
3. The merchant sends `order_created` and `order_refunded` JSON to
   `/v1/webhooks/lemonsqueezy`. Raw body HMAC-SHA-256 is compared in constant
   time against X-Signature, with body and X-Event-Name agreement. A verified paid
   order creates one license atomically; exact retry or order duplicate does not
   mint another. Refund-before-order tombstones cannot be undone by stale events.
4. Client uses the private claim secret within 24 hours to request the generated
   key. Requests before verified payment return PAYMENT_PENDING. The same
   claim can retry within its window if the response was lost. Orders without a
   valid claim are recorded for operator fulfillment, not silently discarded.
5. Full refunds revoke, partial refunds place license under review until
   support resolves them. Old offline grants expire naturally. No live
   subscription product, chargeback/dispute handler, multi-item basket,
   customer account portal or email delivery is implemented; these are
   separate commercial requirements if the selling model needs them.

Provider references (official):
- https://docs.lemonsqueezy.com/help/webhooks/signing-requests
- https://docs.lemonsqueezy.com/help/webhooks/webhook-requests
- https://docs.lemonsqueezy.com/help/checkout/passing-custom-data
- https://docs.lemonsqueezy.com/help/webhooks/event-types
- https://docs.lemonsqueezy.com/api/orders/the-order-object

## Lease wire and native activation

Token envelope: `SM1.<base64url(payload)>.<base64url(signature)>`.
Unpadded canonical RFC4648 URL alphabet; signature is Ed25519, 64 bytes.
Payload is canonical ASCII (LF line ends, final newline):

```text
statemotion-lease-v1
<key id>
<license uuid>
<activation uuid>
<device id>
<paid or trial>
<issued Unix seconds>
<expiry Unix seconds>
```

Policy adds a five-minute allowance for server clock being ahead; expiry is
strict. Maximum possible lease duration = 30 days, default offline = 7 days;
trial lease is capped to original trial cutoff. Only the public Ed25519 pin is
built into commercial native binaries; production public key pin is external
to source. No key downloaded dynamically becomes trusted. A compiled pin only
trusts the corresponding key ID. Current release build accepts one trusted
pin; key rotation across already deployed binaries requires an explicit
migration/release plan or expanded reviewed multi-key pin configuration.

Windows x64 activation utility build, from Visual Studio x64 Native Tools
prompt. Supply the same external public key header and matching OpenSSL 3
library as the native effect. The header should contain only `#pragma once`,
the following macros (replace example values with real public release key ID
and 64 lowercase public key hex characters), and optional line comments:

```cpp
#pragma once
#define STATEMOTION_LICENSE_KID "your-release-key-id"
#define STATEMOTION_LICENSE_PUBLIC_KEY_HEX "replace-with-public-key-hex"
```

Set `STATEMOTION_LICENSE_PIN_DIR`, `STATEMOTION_OPENSSL_ROOT`,
`STATEMOTION_OPENSSL_CRYPTO_LIB`, and `STATEMOTION_LICENSE_API_BASE` (HTTPS
origin, default port, no embedded credentials/query/path). Then:

```powershell
node licensing/scripts/build-activation.mjs --check
node licensing/scripts/build-activation.mjs
```

Only a clean source commit is accepted. Build requires actual MSVC, Windows
SDK, x64 OpenSSL libcrypto .lib and dumpbin; native utility is an x64 PE console
application. It checks imports and rejects unresolved third-party or OpenSSL
DLL dependencies (use a compatible static libcrypto). Receipt
`dist/statemotion-license.build.json` includes source SHA, exact public pin
hash, crypto library hash, executable hash, imports, endpoint and explicit
`hostCertified:false`. A matching receipt does not imply native signing or
Adobe certification. **Windows build not executed in this Linux session.**

Customer/authorized tester commands (close Premiere Pro and Media Encoder
before changing local licensing; restart afterward):

```powershell
StateMotion-License.exe device-id
StateMotion-License.exe activate
# type license key at hidden prompt, never in command history or as an argument
StateMotion-License.exe inspect
StateMotion-License.exe renew
StateMotion-License.exe deactivate
# or StateMotion-License.exe trial on an eligible new installation
```

The utility independently verifies the returned lease before writing it,
stores only the opaque activation token in DPAPI, and does not store the raw
license key. On activation failure it does not claim success. A manual
offline signed-lease handoff uses the native device ID and:

```powershell
StateMotion-License.exe install C:\path\signed-lease.txt
StateMotion-License.exe inspect
```

A signed lease file is raw token text, not a JSON grant or activation token.
Manual import does not provide a renewable server credential unless a matching
existing activation token was already stored. `clear` removes local
entitlement and credential but does **not** release the server seat; use
online `deactivate` or verified support recovery for transfer.

The native `loadWindowsReleaseGate()` reads the same DPAPI state and verifies
the signed lease outside per-frame rendering. `persistWindowsReleaseHighWater`
on a host lifecycle boundary persists maximum observed time while preserving
any newer lease/token installed by another process. Missing/invalid/corrupt
state, absent pin, lost DPAPI access, bad signature, wrong device, or expired
grant fail closed to watermark. Lock acquisition is bounded (~500 ms) if
another activation utility is changing the same state.

## Production preparation and limitations

`deploy/` has example systemd service, environment and reverse proxy config.
Configure a dedicated non-root account, external private secret files
(0600 and owner-only parent), private database dir, HTTPS, backup and restore,
monitoring, and a restricted local operator endpoint. The example public
Caddy route blocks all admin endpoints. The service supports direct TLS
(`SM_LICENSE_TLS_KEY` / `SM_LICENSE_TLS_CERT`) or an explicitly trusted loopback
TLS termination proxy. Plain HTTP is available only on loopback for local dev
or the configured loopback proxy. Do not expose the database or private files
through the web server. Validate TLS and operational monitoring before go-live.

Use a release Ed25519 key generated and controlled under approved secret
storage; separate 32-byte random key-seed file and admin token. The backend
currently loads a restricted PEM key into service memory; production key
isolation/HSM integration, backup/restore and credential rotation procedures
need operator validation. Loss of the key seed makes deterministic license and
activation key recovery impossible. Make encrypted, access-controlled server
backups and test restore separately from distributed plugin archives.

DPAPI binds the installation data to the local Windows user context in usual
desktop deployments; domain roaming, profile copying, multiple user accounts,
and service-account/Media Encoder contexts need testing. This is commercial
license enforcement, not tamper-proof DRM. A machine owner with administrator
access can patch a binary, reset an installation identity (including trial),
or modify time. Clock high-water is persisted at activation, verification load
and graceful lifecycle save; monotonic time prevents in-process rollback from
re-enabling an expired lease. Crashes, state rollback and copied profile
limits remain and offline revocation latency is unavoidable.

Customer identity/order references, pseudonymous installation IDs, and audit
history remain in the operator database; retention/deletion and backup
policies are not yet configured. Rate-limit buckets expire after 24 hours.
Define jurisdiction-specific privacy terms and customer support process
before launch. No customer tracking or frame capture is performed by licensing.
No active backend deployment or purchase is authorized/performed. The real
customer-facing purchase/claim UI, production signing custody and pin
migration, Windows executable/native host compile and certificate validation,
Premiere/AME watermark/export or commercial installation testing still require
actual external access. Linux tests cannot establish those results.

## Integrated native panel licensing candidate (Windows)

The production panel entrypoint may now construct `createHostLicenseController()`
from the actual installed `statemotion-license.uxpaddon`, provided by the
official Adobe Hybrid mechanism. No untrusted/local URL, fake native fallback,
subprocess launch, browser credential access or localhost IPC server is used.
The panel's existing secure store retains the service-issued renewable grant;
the native bridge accepts only a bounded versioned protocol for device ID,
signed lease installation, independent inspection and local clear bound to the
expected signed grant (a stale panel cannot clear a different activation). It verifies
the pinned Ed25519 signature, device binding and time before changing the same
protected %LOCALAPPDATA% StateMotion store used by the native render gate.
The panel never receives a native activation token or a raw private key.
Ordinary development/v5 panels without the genuine addon remain explicitly
unconnected and perform no automatic network operations. A recovered CLI-only
installation can be managed by re-entering its purchase key in the panel.

For direct activation inside Premiere, Adobe officially requires Premiere 26.2+
for Hybrid plugins. This repository's existing stricter 26.3 minimum remains
unchanged. The owner's historically verified 26.0.2 cannot run this Hybrid
bridge. Use the separate native activation utility and restart the host where
the native effect itself is supported.

Adobe official documentation:
- https://developer.adobe.com/premiere/uxp/changelog/
- https://developer.adobe.com/uxp/guides/how-to/hybrid-plugins/
- https://developer.adobe.com/uxp/guides/how-to/hybrid-plugins/build
- https://developer.adobe.com/premiere/uxp/plugins/distribution/package/

Provide official UXP Hybrid Plugin SDK (obtained through Adobe Developer
Console) via `STATEMOTION_UXP_HYBRID_SDK`, in addition to the identical external
release pin directory, static x64 OpenSSL 3 library, headers and dedicated HTTPS
origin described above. From a clean Windows x64 VS Native Tools Prompt:

```powershell
node licensing/scripts/build-uxp-addon.mjs --check
node licensing/scripts/build-uxp-addon.mjs
node licensing/scripts/stage-hybrid-panel.mjs <addon-evidence-directory> <new-private-staging-directory>
# Commercial signing is operator-owned; preserve original, sign a separate copy.
node licensing/scripts/stage-hybrid-panel.mjs <addon-evidence-directory> <new-private-staging-directory> <signed-copy> <trusted-publisher-thumbprint>
```

The build must successfully compile/link the actual SDK entrypoint, verify x64
PE DLL and expected imports/exports, and record source, public pin, crypto
library, SDK-header and addon hashes. The staging step independently verifies
these artifacts, builds the lockfile-bound panel, then generates a separate
manifest v6 with enableAddon, the exact compiled HTTPS origin, unchanged
panel ID/minimum host, and the Windows x64 addon payload. Use Adobe UDT on a
supported Premiere installation to package and validate the actual CCX. Do not
rename a development archive to .ccx or lower the manifest/API requirement.
For commercial staging, provide a separate signed addon copy and externally
trusted uppercase publisher certificate thumbprint. The script uses Windows
Authenticode validation and the same release PE signing-only normalization as
the installer assembler; it rejects any change outside signature metadata.
No certificate or private signing material is loaded or generated by staging.
Keep the exact generated staging evidence output alongside the original
unsigned addon receipt and UDT output for the release assembler. Unsigned
staging is host-validation only. Commercial release still requires actual UDT
output and independently certified host evidence; candidate staging does not
bypass that gate.
SDK ABI compilation, Windows DPAPI execution, UDT packaging and real Premiere
and AME testing remain unverified without those external prerequisites.
No release keys/certificates or API credentials are part of the candidate.

The render gate uses a cached signed lease, refreshed during host lifecycle
rather than during each render. Restart Premiere Pro and Media Encoder after
activation, lease restore, renewal, local clear or deactivation before testing
the changed rendering entitlement. UI verification is installed lease evidence,
not a claim that a current open render sequence has already changed.

## Local sandbox operator and customer workflows

Start the existing server with `SM_LICENSE_LOCAL_PAGES=true` in an isolated
development environment. It refuses production, non-loopback bind, TLS proxy
and live payment configurations. With a disposable private database and
synthetic test data, open:

- `http://127.0.0.1:8280/operator`: authenticated license/order lookup, audit,
  reviewed entitlement creation (single/multiple-device or manual fixed-term
  / perpetual), support key rotation, revocation, seat release and expiry
  changes. Enter the private development operator token locally. It is never
  saved in browser storage or placed in a URL. Reviewed mutations require a
  checkbox and confirmation. Issued/recovered credentials are shown only in
  response to that operation and may be cleared immediately.
- `http://127.0.0.1:8280/purchase`: explicitly prepare a checkout, retain its
  private recovery code, open a separately reviewed merchant test checkout,
  and retrieve a license only after the service's verified signed webhook.
  No automatic navigation or payment; test mode product/variant and URL must
  be configured manually from the merchant's test dashboard. Never use real
  card details. This screen needs no external fonts, scripts or tracking.

Both pages are off by default, reject forwarded/proxy requests and nonliteral
loopback Host values, enforce nonce CSP and no-store/referrer policies, and
never persist secrets to browser storage. Actual merchant dashboard/test
account access, trusted public checkout UI deployment, customer email
delivery, recurring subscription webhook integration and a commercial
purchase/activation test remain separate external release requirements.

Local test commands (generated throwaway secrets and signed synthetic events,
no payments; Linux native fixture storage is not Windows DPAPI):

```sh
npm --prefix licensing test
node licensing/scripts/test-native.mjs
node licensing/scripts/test-pages-browser.mjs # needs working Chromium
```

The native test now exercises the actual TypeScript LicenseController through
the real HTTP/SQLite service, native C++ panel-bridge command and independent
native render gate: activation, reopening, renewal, deactivation and trial.
It also checks wrong-installation lease, malformed request and signature
rejection. Separately the browser fixture drives local operator and purchase
UI using a synthetic signed payment event (never opens merchant checkout).
The initial default Chromium wrapper was missing its executable. Retesting
with an existing official Chrome for Testing 159 headless shell passed the
actual browser DOM workflow: reviewed operator issue, private claim code,
pending payment rejection, synthetic signed merchant webhook, claim, real
service activation and clear. No external checkout or payments were made.
If the Chromium executable is absent, set CHROMIUM to an existing compatible
local binary; do not count the browser test as passed without execution.

## Private database snapshot and recovery

On POSIX, while the service is running or stopped, prepare owner-only
directories outside source:

```sh
node licensing/scripts/backup-db.mjs backup /private/live/licenses.db /private/backups/new-snapshot
node licensing/scripts/backup-db.mjs restore /private/backups/new-snapshot /private/restores/new-recovery
```

The online SQLite backup includes committed WAL contents and checks database
schema, integrity and foreign keys. It writes a new private directory with
`licenses.db` and `backup-info.json` checksum/size receipt; restore verifies
bytes and creates a NEW private directory, never replacing a live database.
Original signing key, key seed, webhook and operator secrets are not copied.
Retain the original secret material separately under approved encrypted
custody. Back up databases securely because they contain private entitlement,
pseudonymous device/order and audit data including hashed credentials.
The automated test restores a live active grant with the same fixture key
seed/signing material, tests no-overwrite and rejects insecure/tampered backups.
Windows backup ACL verification requires a separate operator-verified procedure
before deployment; this script deliberately refuses Windows.
