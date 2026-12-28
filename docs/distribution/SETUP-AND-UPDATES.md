# StateMotion Windows Setup and signed update catalog

## Windows test build from source

On the maintainer PC use a clean Git checkout, Git, Node 24 with npm, Python 3.10+,
VS 2022 Desktop development with C++, Windows SDK and an extracted licensed Adobe
After Effects SDK. Run `Build-StateMotion.cmd`. Set `STATEMOTION_SDK` to the
directory containing Examples or confirm the SDK detected by the launcher.
Run from a short local path. npm downloads locked dependencies on the first run.

The launcher checks the v143 tools, rebuilds the full 26.3+ panel and Release/x64
development effect, verifies EntryPointFunc, assembles a host-validation package
and links and reads back the embedded files. Find the effect in the run's
`release/StateMotion.aex`, the panel at `StateMotion.ccx` and the unsigned
test installer in `setup/StateMotion-Setup.exe` under the printed dist/windows
directory. Keep build logs private. This development profile omits commercial
activation. Windows policy can block unsigned scripts. Use a signed build where
required. Never change system policy to run the test installer.

For an isolated Premiere 26.0.2 test, run `Build-StateMotion.cmd --qa-2602`.
The separate panel ID, internal marker and 26.0.2 minimum are accepted only
for the development host-validation channel. The native effect still uses
the same MediaCore location, so test on a machine without an existing
StateMotion installation. This does not certify the earlier host APIs.
Append `--qa-2602` to the panel-only command for the matching internal CCX.

For the panel alone run `python tools/distribution/windows_build.py --panel-only`.
The pinned Adobe UXP DevTools Core offline packager serializes manifest.json
without a final newline. The build checks that serialization and all other files
byte for byte. It does not perform connected Premiere manifest validation or
Adobe signing. Test installation in Creative Cloud Desktop, opening the panel
and applying an effect in Premiere before claiming compatibility. Use the
commercial release process below for distribution.

## Optional commercial signing

On the Windows certificate workstation, use the commercial command below with
`--sign-with-timestamp https://<approved-rfc3161-service>/<path>` and a Windows
SDK SignTool on PATH. The certificate store must contain the exact manifest
publisher. SignTool signs with SHA-256, requests an RFC3161 timestamp and checks
the signed file. The builder then compares the normalized PE image, verifies
the trusted Windows certificate thumbprint and reads back all embedded files.
Missing timestamps, altered bytes, development packages and mismatched signers
fail the build. Distribute only after testing the final signed bytes. Omitting
the option leaves the existing unsigned workflow unchanged.

## Development status

**Development candidate, not customer certified.** This round adds an original Win32 setup front end and actual package/Ed25519 verification tooling. No release is published, no signing key is committed, and no customer's Premiere installation is changed. The setup executable must be compiled on Windows against the exact verified release directory. It is not the `downloads/windows-x64` local compiler launcher. That launcher requires a customer SDK/compiler and copies a development effect directly to MediaCore, so it is unsuitable for production distribution. The existing `.ccx` assembled by simply renaming a ZIP is likewise not UDT-certified. The standard v5 gate remains unchanged. The explicit hybrid v6 release gate described below rejects missing, unreviewed, mismatched or unsigned-commercial addon artifacts.

### Actual customer setup workflow

Once the real UDT package, native build and corresponding receipts satisfy `WINDOWS-RELEASE.md`, assemble the exact release using the current clean commit. Use the Windows x64 Visual Studio developer shell and the packager:

```powershell
python tools/distribution/build_setup.py --directory $ReleaseDirectory `
    --trusted-manifest-sha256 $IndependentReleaseDigest `
    --output dist/windows-setup
```

For a strictly internal **host-validation** package, add `--allow-host-validation`. This does not allow a development or unsigned package into the commercial channel. The builder embeds the exact release inventory as RCDATA and verifies each linked resource byte for byte. Keep `SETUP-BUILD-INFO.json` internally. Distribute only the final signed `StateMotion-Setup.exe`. The setup is compiled `/MT` with Control Flow Guard and x64 PE validation; the maintainer must sign/timestamp/verify the final EXE with the independent publisher certificate on a configured signing workstation before any customer distribution. The produced EXE remains explicitly marked unsigned internal build until then; it is never implicitly promoted. The commercial-channel Setup also refuses to request UAC unless its own actual WinTrust signature chain and pinned publisher certificate match. Internal host-validation is separately labelled. Compile checks are not install tests.

Customer instructions after package/signing certification:

1. Download the signed EXE, verify its publisher and close Adobe editing apps. Premiere, Creative Cloud Desktop with UPIA and the Microsoft VC++ v14 x64 runtime are prerequisites. Customers need no SDK, Visual Studio, Python or UXP Developer Tool.
2. Run `StateMotion-Setup.exe` as the normal Premiere user. The launcher unpacks to a fresh local temporary directory, attempts cleanup on exit, validates SHA-256 pins for every packaged file and locks the manifest, script and payload paths against replacement during the operation. Unknown/extra files in the temporary package are rejected. The verified PowerShell worker checks the matching independent publisher certificate, actual artifact inventory, host capability and runtime prerequisites. There is no PowerShell execution-policy bypass, arbitrary argument entry, app shutdown or automatic download.
3. Select Install/Upgrade or maintenance. Setup checks the Adobe installer and Premiere version, then invokes `-WhatIf` preflight for the native effect and commercial activation utility without writing. One Windows UAC request covers the managed machine-wide installation. It installs the activation fallback executable under `Program Files\StateMotion\StateMotion-License.exe`, never inside MediaCore. Run activation **as the normal Premiere user**; the license state belongs to the per-user DPAPI store. Installation does not itself activate or consume a seat.
4. Approve the separate Adobe UXP installation confirmation if prompted. Adobe's UPIA is invoked from the ordinary user's non-elevated session, after native checks succeed; if missing, update Creative Cloud Desktop and rerun Setup. If Adobe rejects the install, retry from Setup after correcting the problem. Cancellation can leave the native effect installed. Installer command exit status is **not** proof of Adobe runtime load, playback, export or licensing.
5. If preflight reports multiple MediaCore directories, use the documented signed PowerShell installer with the exact `-MediaCorePath` selected after inspection. Do not guess a path or remove another plugin. The setup does not silently clear unmanaged old AEX files.
6. If the exact managed binary is missing and its intact receipt matches the supplied release (source commit, version and digest), use maintenance **Repair**. It never overwrites an externally modified binary or guesses a missing/malformed receipt. Unknown `.pending`/`.rollback` evidence must be preserved. Uninstall removes only owned native and activation files (the license state/presets remain), then removes the panel separately through Creative Cloud Desktop. Each file transaction has stage/rollback checks; the overall native, activation and Adobe panel operations are *not* one Adobe transaction. A downstream error may require a same-package maintenance retry or restoring the prior verified release. Stop before using production projects if components mismatch.

Direct PowerShell repair/activation management for support (same independently verified manifest digest and publisher thumbprint as `WINDOWS-RELEASE.md`):

```powershell
.\Install-StateMotion.ps1 -Action Repair -TrustedManifestSha256 $ManifestSha256 -PublisherThumbprint $PublisherThumbprint -WhatIf
.\Install-StateMotion.ps1 -Action InstallActivation -TrustedManifestSha256 $ManifestSha256 -PublisherThumbprint $PublisherThumbprint
.\Install-StateMotion.ps1 -Action RepairActivation -TrustedManifestSha256 $ManifestSha256 -PublisherThumbprint $PublisherThumbprint
.\Install-StateMotion.ps1 -Action UninstallActivation -TrustedManifestSha256 $ManifestSha256 -PublisherThumbprint $PublisherThumbprint
```

Always keep the verified installer, receipt and rollback evidence. `-WhatIf` is supported before writing. Native/activation actions need administrator authority, whereas panel installation must remain in the real user's ordinary session. Actual clean Windows install/repair/uninstall, signed CCX, setup signing, logs/GUI behavior and multi-component restoration require real installer tests. No in-place Adobe software upgrade is attempted.

## Explicit Windows hybrid panel candidate (direct activation in panel)

The standard v5 panel/CLI-activation fallback is unchanged. To package a real hybrid v6 panel, build the native addon with the official UXP Hybrid SDK and the **same** reviewed public release pins, static crypto library, source commit and dedicated HTTPS origin as the commercial native effect and activation utility. Preserve the addon build receipt and original unsigned `.uxpaddon` bytes. For a signed candidate, sign the exact addon copy and pass that signed file plus the independently trusted publisher thumbprint to `licensing/scripts/stage-hybrid-panel.mjs` (the staging tool verifies signature-only changes and actual Windows signer trust). Unsigned hybrid staging is only for explicitly marked host validation, not sale.

Use Adobe UDT to package the staged v6 manifest and files, with no renaming of source ZIPs. Record actual operator packaging evidence bound to the exact output CCX, stage receipt and addon. The new `HYBRID-UDT-ATTESTATION-TEMPLATE.json` is a template, not evidence; fill all placeholders only after actual UDT succeeds. The packager independently validates the derived v6 manifest, exact stage/CCX inventory, x64 PE, SDK addon init export, actual imports, signing-only original lineage, actual signed addon publisher trust and shared native/activation/addon licensing identity. It checks operator evidence consistency, not the truth of an operator's statement.

```powershell
# Use the other required native, activation, installer and notice arguments
# from WINDOWS-RELEASE.md; change only the panel path/evidence and add these.
python tools/distribution/release.py assemble --channel host-validation `
    --hybrid-panel --panel $ActualUdtHybridCcx --panel-evidence $StageReceipt `
    --hybrid-addon-original $OriginalUnsignedAddon --hybrid-addon-evidence $AddonBuildReceipt `
    --udt-evidence $ExactUdtOperatorAttestation <other required release arguments>
```

Promotion to `--channel commercial` still requires the signed addon, matching signed native/activation/installer, actual Authenticode verification with the independently trusted publisher, final end-user documents and the preexisting exact-artifact physical host acceptance gates. Real UDT packaging, actual Premiere host activation and all commercial gates remain unverified until evidence is generated. No broad network permissions or fallback origin is accepted. The offline reader verifies the exact package-bound public receipt; the Windows setup builder re-verifies the embedded hybrid PE publisher trust before producing the setup candidate.

## Update verification (local, no deployment)

`update_catalog.py archive` creates a canonical verified ZIP of the exact release directory (stored ZIP encoding, sorted paths, pinned contents, stable timestamps and modes). The tool rejects an existing output, extraneous files, inconsistent sums or changed payload bytes. This ZIP contains the release directory's files, not a signed setup EXE. The setup distribution envelope requires separate signing and publication; do not advertise an unverified installer.

To produce a signed offline catalog for the **commercial release payload only**:

```powershell
python tools/distribution/update_catalog.py archive --directory $ReleaseDirectory `
    --trusted-manifest-sha256 $ManifestSha256 --output StateMotion-release.zip
python tools/distribution/update_catalog.py prepare-catalog --directory $ReleaseDirectory `
    --trusted-manifest-sha256 $ManifestSha256 --archive StateMotion-release.zip `
    --url $ApprovedHttpsArtifactUrl --channel stable --validity-seconds 86400 --output catalog.json
```

`stable` and `beta` are independently selected channels for already verified commercial packages; host-validation packages can never appear in either catalog. The exact canonical JSON binds product, platform, channel, version, issue/expiry, static HTTPS URL, whole ZIP size and digest, release manifest digest and Authenticode publisher thumbprint. The URL is metadata only and the tooling does not access it. Maximum catalog lifetime is 31 days. Sign the exact file on an approved external Ed25519 signing system; never put private keys into the checkout or customer binaries. For a **temporary fixture key only**, OpenSSL 3 syntax is:

```text
openssl pkeyutl -sign -inkey <fixture-private-key> -rawin -in catalog.json -out catalog.sig
```

Deliver the signer public key and its SHA-256 fingerprint of DER SubjectPublicKeyInfo through an independent trusted channel. Pin rotation is deliberate; never accept a key supplied alongside untrusted update metadata as its own trust anchor. Signature verification uses actual Ed25519 cryptography, canonical bytes and a strict schema. A consumer must persist both the newest trusted issuance timestamp and exact `catalogSha256` outside downloaded metadata, and pass them back as `--min-issued-at` and `--last-catalog-sha256` to reject signed stale-catalog replay and conflicting same-time issuance. Verify an already downloaded local archive without extraction to arbitrary destinations:

```powershell
python tools/distribution/update_catalog.py verify-catalog --catalog catalog.json `
    --signature catalog.sig --public-key $TrustedPublicKeyPem --trusted-key-sha256 $IndependentPin `
    --channel stable --installed-version 1.0.0 --min-issued-at $LastAcceptedIssueTime --last-catalog-sha256 $LastAcceptedCatalogDigest `
    --archive StateMotion-release.zip
```

The verifier rejects a stale catalog, mismatched key, signature, channel, target, artifact size, digest, manifest identity, publisher pin or inventory; it compares semantic versions and never treats a lower version as an update. The signature and trusted clock check protect catalog authenticity/freshness but do not eliminate the need for Windows Authenticode verification before running binaries. The consumer must update its replay floor only after verified catalog acceptance. No network feed, automatic downloader, UI update consumer or production signing system is claimed at this stage.

## Test evidence

- `python -B -m unittest discover -s tools/distribution -v`: **23 tests passed** in the cloud at local checkpoint `db319ac` (re-run integrated commit). Includes explicit synthetic hybrid PE/CCX/UDT-binding and trust-identity regression; actual official SDK and UDT are separate prerequisites. Includes genuine OpenSSL Ed25519 ephemeral-key signing/verification, wrong pin/key/signature tamper, expiry/replay-floor/channel checks, deterministic exact ZIP output, rejected overwrite/extraneous files and the full prior synthetic PE/CCX policy suite. No real customer artifacts were created using those fixtures.
- Genuine x64 Setup compile/run, PowerShell parse/execution, native activation binary, official UDT CCX and actual Windows host installation remain environment-dependent. Use the installed Windows toolchain, UXP SDK/UDT, publisher signing, production licensing prerequisites and exact candidate host receipts. No compiler launcher or simulated fixture is presented as a finished customer installer.
