# Windows installation, packaging and release controls

**Status: local engineering candidate, NOT YET HOST CERTIFIED or for sale.** See [Windows Setup and signed update catalog](SETUP-AND-UPDATES.md) for the newer local setup front end, exact repair and pinned update verification pipeline. This workflow adds a real Windows native installer script and release packager. It does not create a Windows AEX or a customer CCX without the official Windows/Adobe toolchain. The existing developer ZIP must never be advertised as a Premiere native installer. No release, payment deployment, code signing, or customer distribution has been performed by this workflow.

## Product identity

- Native effect match name: `AE.io.github.anmol2k5.statemotion.effect` (must not change).
- Direct-distribution UXP panel ID: `io.github.anmol2k5.statemotion.panel` (must not be reused for different Marketplace entitlements).
- Panel minimum Premiere Pro: currently `26.3.0`, from the real source manifest.
- Current parameter contract: schema 1, binding revision 6, 72 parameters. The release builder derives the values and generated hash from the checked-in contract at **the actual source commit**, rather than hardcoding 72 parameters.
- Product release version, UXP panel component version and native effect/PiPL component version are distinct. A new commercial update must have an explicitly increasing release version; the native About version, build stage and PiPL must agree and the receipt must record them. A development-stage native effect is rejected by the commercial assembler. Preserve older effect match names/parameter IDs and the original projects; do not use installers to silently rewrite projects.

## Inputs and prerequisites

| Component | Required | Status in the cloud/Linux run |
|---|---|---|
| Windows native x64 Adobe effect | Fresh Release/x64 `StateMotion.aex`, official compatible Adobe effect SDK, Visual Studio x64 developer environment/toolset, Windows SDK | Not built; no Windows/Adobe SDK on cloud |
| Native activation utility | Fresh commercial-profile x64 `StateMotion-License.exe` plus matching source/public key pins/crypto fingerprint/API endpoint | Source work in licensing; no native Windows binary claimed |
| Panel | Fresh locked Node build, UXP Developer Tool (UDT) packaged `.ccx`, matching panel source hashes | Actual development panel ZIP built on integrated revision-6 baseline; CCX creation/installation unverified |
| Code signing | Authenticode publisher certificate + secure external signing service/store, pinned certificate thumbprint, signed AEX/EXE/PowerShell script | Not configured/tested |
| Windows prerequisites | Supported x64 Windows 11 environment, compatible Premiere/Creative Cloud Desktop, current Microsoft x64 Visual C++ v14 Redistributable; exact compiler version compatibility validated on real machines | Presence check implemented; clean-machine test pending |
| GPU | Compatible vendor driver(s), verified Premiere GPU and CPU fallback | No GPU-host claim from source or synthetic import checks |

Follow the existing [native development build](../releases/v0.1-alpha-installation.md). The new `tools/distribution/release.py` refuses dirty source. Release output is a new directory, never an overwrite of prior artifacts. Keep raw developer receipts, compiler logs and unsigned originals private. The customer package only contains sanitized source/binary evidence; no SDK paths, usernames, license data/signing keys or private credentials.

Adobe documents UDT packaging and Creative Cloud/UPIA installation. Use UDT's **Package** action, do not relabel a developer ZIP as `.ccx`. The packager expects root `manifest.json`, the same JS/CSS/HTML and the exact inventory produced by the repository's package tool; any real UDT-specific additional files or transformations need to be reviewed and explicitly supported, not ignored. These paths are based on the [Adobe packaging guide](https://developer.adobe.com/premiere/uxp/plugins/distribution/package/) and [Adobe installation guide](https://developer.adobe.com/premiere/uxp/plugins/distribution/install/). Common native MediaCore locations and registry hints follow the [Premiere C++ SDK installation guide](https://ppro-plugins.docsforadobe.dev/intro/plugin-installation/).

## Maintainer workflow

1. Freeze a clean, reviewed integrated Git commit. Build and test that commit, preserve previous receipts. Make the panel build from its lockfile (Node 24, npm and Python 3.10+). The command below defaults to an ignored build-local npm cache, or respects `npm_config_cache` if supplied.

   ```powershell
   python tools/distribution/release.py panel-evidence --output dist/panel-build-evidence.json
   ```

   UDT must then package the actual `src/statemotion/panel` output as a direct-distribution CCX. Confirm this file is not the dev ZIP. Keep UDT logs privately.
2. From the same clean source on Windows, build the native effect with the official SDK via `tools/build-native.mjs`. Use the explicit commercial license profile for a paid candidate; its external public key pin header, static OpenSSL crypto library and licensing configuration must match the activation utility build. See the licensing workstream's native build instructions and receipt. Do not make a dummy SDK, PIN header or pretend a compile occurred. Retain the original rebuilt AEX and activation EXE bytes; sign separate copies, preserving build receipts. The release assembler allows only checksum/security-directory changes and an appended PE certificate table (and alignment padding) between original and signed artifacts. It additionally calls Windows Authenticode trust verification, which is separate from byte equivalence. The ordinary and delay import directories must contain only known Windows/system/VC dependencies; an explicit `libcrypto-*.dll`, an OpenCL loader DLL, or another unresolved import blocks commercial packaging. Static imports checks do not prove dynamic-driver availability.
3. On a configured signing workstation sign the copies of the AEX, activation EXE and installer script with the **same externally selected publisher certificate**. Use your approved signing workflow (hardware/token or secure service; do not export keys to source). Typical native signing, using a configured RFC3161 timestamp endpoint and certificate-store thumbprint:

   ```powershell
   signtool sign /sha1 <CERT_THUMBPRINT> /fd SHA256 /td SHA256 /tr <AUTHORIZED_TIMESTAMP_URL> <SIGNED_COPY.aex>
   signtool verify /pa /v <SIGNED_COPY.aex>
   # Use the same certificate for the activation EXE and the source-equivalent PowerShell script.
   Get-AuthenticodeSignature -LiteralPath <SIGNED_INSTALLER.ps1>
   ```

   See [Microsoft SignTool](https://learn.microsoft.com/windows/desktop/seccrypto/signtool). The signing identity must not be obtained from the candidate package itself. The publisher cert and release manifest SHA-256 need an authenticated distribution channel. Do not use an unsigned, self-signed or development script as a commercial fallback.
4. Create the **host-validation** directory from real actual current build receipts. The following shows the licensed candidate variant. For developer-profile testing omit activation/notice/publisher arguments; it can never be promoted into a sale package. Variables are paths to actual files (not generated placeholders):

   ```powershell
   python tools/distribution/release.py assemble --channel host-validation --release-version 1.0.0 `
      --panel $Ccx --panel-evidence dist/panel-build-evidence.json `
      --native $SignedAex --native-original $OriginalAex --native-evidence $NativeBuildReceipt `
      --activation $SignedActivation --activation-original $OriginalActivation --activation-evidence $ActivationBuildReceipt `
      --third-party-notices $ApprovedNotices --installer $SignedInstaller `
      --publisher-thumbprint $PublisherThumbprint --output dist/windows-host-candidate
   ```

   **No candidate files have been generated here** unless all real inputs exist. The command prints the exact manifest hash. It encloses native/activation bytes, panel CCX, installer, sanitized provenance and SHA-256 sums. Do not commit output binaries or personal certificates.
5. Test the real candidate in Premiere and Media Encoder on separate clean Windows x64 environments (CPU-only, NVIDIA, AMD). Run the detailed host acceptance protocol and the existing `v0.1-alpha-test-checklist.md`; `docs/releases/production-host-acceptance.md` (QA workstream) records the fine-grained evidence. Copy `HOST-ATTESTATION-TEMPLATE.json` into private QA storage and fill only actual PASS records with operator and evidence references. Bind its clean commit and SHA-256 of **the signed AEX, exact CCX, signed activation EXE, and signed installer script used in those tests**. An older unsigned AEX host report or source-identical but newly signed AEX does not satisfy this receipt. SDK-free tests and synthetic PE/CCX fixtures are not host evidence. Host gates include clean install/upgrade/uninstall, real playback/export (also Media Encoder), save/reopen/backwards project compatibility, AEVideoFilter:11 regression, alpha/format correctness, GPU/CPU fallback and licensing/activation.
6. After commercial native stage/version and all host/licensing/security gates close, assemble a new commercial directory using the **same** tested artifact bytes and the same explicit release version, with `--channel commercial`, `--host-evidence $ExactHostAttestation` and the externally reviewed end-user docs `--eula $FinalEula --privacy $FinalPrivacy --installation-guide $FinalGuide`. The commercial assembler requires actual Windows Authenticode verification for the AEX, EXE and script, matching native/activation commercial-profile pin fingerprints, clean matching source, matching panel, inspected imports, third-party notices and all exact-candidate operator gate receipts. Review and sign release documents outside the checkout; no draft terms or empty evidence pass. The packager **checks operator attestations and provenance, not their truth**; the maintainer still owns verification and approval. Compiler output/tool paths/operator names stay private.
7. Verify the finished product directory against the independently recorded hash (all package entries checked, unknown artifact names rejected, PE and panel identity rechecked):

   ```powershell
   python tools/distribution/release.py verify --directory dist/windows-commercial --trusted-manifest-sha256 $ManifestSha256
   ```

   The `SHA256SUMS.txt` inside an untrusted package does not authenticate its own contents. Use an authenticated publisher channel for the manifest digest/installer publisher pin and separately verify installer signature. Do not advertise or publish until authorized. The new native setup front end builds an unsigned internal `.exe` against the exact verified package. See [Setup and updates](SETUP-AND-UPDATES.md). Actual Windows clean-machine setup execution, production signing and publication remain gates.

## Customer installation (DRAFT, use only after commercial verification)

1. Close Premiere, Adobe Media Encoder, After Effects and Audition. Back up projects and export existing custom presets. In Creative Cloud Desktop install/update the supported Premiere version. Run Premiere once and close it. Install/update the official Microsoft [x64 Visual C++ v14 Redistributable](https://learn.microsoft.com/cpp/windows/latest-supported-vc-redist), at least the version required by the build toolset. The StateMotion installer checks presence and imported runtime DLLs but does **not** download or install third-party runtime updates.
2. Obtain the verified release directory plus trusted manifest SHA-256 and publisher thumbprint from the authorized publisher. Extract to a local directory, verify the supplied `release.json` digest and code signatures before executing anything. Do not turn off PowerShell execution policy or security protections to run an installer.
3. Run the installer in a native x64 Windows PowerShell administrator session from the verified package directory:

   ```powershell
   .\Install-StateMotion.ps1 -Action ValidatePackage -TrustedManifestSha256 $ManifestSha256 -PublisherThumbprint $PublisherThumbprint
   .\Install-StateMotion.ps1 -Action Install -TrustedManifestSha256 $ManifestSha256 -PublisherThumbprint $PublisherThumbprint -WhatIf
   .\Install-StateMotion.ps1 -Action Install -TrustedManifestSha256 $ManifestSha256 -PublisherThumbprint $PublisherThumbprint
   ```

   `ValidatePackage` verifies all artifacts and code signatures; `-WhatIf` performs preflight/discovery but no write. The native installer searches the existing Adobe registry `CommonPluginInstallPath` and both documented `Plugins` / `Plug-ins` MediaCore spellings. If several candidates exist, inspect the listed paths; supply `-MediaCorePath <exact detected path>` after confirming which Adobe folder is used. It installs into a dedicated `StateMotion` folder under that MediaCore. It does **not** migrate/delete old unmanaged AEX files, follow junctions, overwrite unknown files, downgrade or replace different binaries at the same release version. It uses an atomic file replacement plus backup/receipt restoration where possible and checks the installed binary digest/signature. Interrupted-operation evidence is preserved and blocks blind retry. No Premiere settings, projects, existing custom presets, activation state or other plugins are modified.
4. In the same user's normal, non-elevated session run the matching verified panel installation separately:

   ```powershell
   .\Install-StateMotion.ps1 -Action InstallPanel -TrustedManifestSha256 $ManifestSha256 -PublisherThumbprint $PublisherThumbprint
   ```

   This verifies the installed matching native copy and invokes Adobe's signed Unified Plugin Installer Agent with `/install` and the verified CCX. Creative Cloud may ask the user to confirm. If UPIA is absent or signature verification fails, do not manually copy UXP files: in the verified release directory open `StateMotion.ccx` with Adobe Creative Cloud Desktop, review its permissions and confirm installation. Verify the actual panel under **Window > UXP Plugins** and Creative Cloud Desktop Manage Plugins; installer exit code alone is not confirmation that Premiere works. Do not enable developer mode for an ordinary packaged CCX unless official Adobe instructions for troubleshooting say otherwise.
5. Use the licensed activation component supplied in the matching release. Run it **as the actual Premiere user**, not a different administrator; Windows DPAPI state is user-specific. Follow the in-product/licensing guide and verify entitlement. Never paste license keys, activation tokens or signed leases into support logs or shell histories. If required, restart Premiere after activation to reload verified local license state. Keep the installer and activation utility in a protected local folder; they must not be copied into MediaCore.
6. Launch Premiere, search for the StateMotion effect, apply one of the included original presets to a copy of a project, render preview, save/reopen, and test export. Verify the About/compatibility display and effect/panel component versions. Customer projects and media are not uploaded by installation.

## Upgrade / troubleshooting / removal

- Close Adobe hosts; back up projects and custom presets; check release notes. Run the higher-version verified native installer, then install the matching CCX. Preserve old project-effect compatibility; do not overwrite existing unsupported effect instances. Native replacement rolls back on detected write/verification failure; Adobe UXP installation is a separate transaction and requires operator verification. If panel update is rejected/failed, don't work on production projects until both matching components are restored. No cross-Adobe transaction or auto-rollback is claimed.
- If "duplicate/unmanaged StateMotion" is reported, manually locate and back up the older native file with the host closed; leave unrelated plugins untouched. If the installation receipt is inconsistent, contact support and preserve any `.rollback` or `.pending` files. Never delete an unknown file to force the script through.
- For missing effect: verify target MediaCore folder, SHA-256 and signer, runtime prerequisites, matching actual Premiere version, Adobe host logs. `Get-FileHash` alone is not proof Adobe loaded a plugin. For **AEVideoFilter:11**, save reproducible steps, effect/version/hash, Premiere/Media Encoder version, renderer/format/GPU driver and whether clean install and CPU fallback reproduce; keep footage/project data private and ask before sharing it.
- Use `-Action Status` to check managed native bytes; use Creative Cloud Desktop to check actual panel status. `-Action Uninstall` removes only the managed AEX and verified ownership receipt, with Adobe hosts closed; it refuses a replaced binary. Remove/disable the panel through Creative Cloud Desktop **Manage Plugins** (user action); Adobe manages the database. Do not delete user licenses/presets/projects through the installer; deactivation is separate via the licensing utility/service. The small installer lock directory may remain. Native-only uninstall does not remove entitlement or release a device seat.
- Update checking supports **offline, verified release-directory comparison and pinned Ed25519 catalog verification**. No automatic network download, auto-install or paid distribution is implemented. `python tools/distribution/release.py check-update --directory <verified-commercial-directory> --trusted-manifest-sha256 <trusted-digest> --installed-version <x.y.z>`. A production feed service/customer UI updater, signed setup and real Windows validation remain required.

## Host limitations and acceptance status

- No real desktop installer execution, native SDK load, actual UDT CCX, UPIA attempt, hardware rendering or signing has occurred in this Linux run. The PowerShell implementation was reviewed but cannot be executed or parser-certified here (PowerShell not installed).
- `python3 -B tools/distribution/test_release.py -v` exercises the actual CLI with intentionally non-loadable synthetic PE and CCX fixtures, verifies dirty/stale/mismatch rejection, strict ZIP inventory, signature-normalization, imported module checks, license pin matching, host-validation-only semantics, reader checksum tamper detection and unsigned commercial rejection. It must run on a clean git checkout; `PolicyTests` alone runs without that requirement. Fixture package outputs are temporary and are never customer releases.
- A successful real native and actual Adobe desktop certification must come before commercial packaging; there is no fallback that promotes a synthetic test result or developer ZIP to a customer plugin.
