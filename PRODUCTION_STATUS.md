# StateMotion production engineering status

## Local integration e8e0b36 • hold release

Started from clean local 2e0a314. Integrated relevant b55a9de changes without dropping the newer build, activation and GPU paths. The six workstreams produced [native](docs/production/native-audit.md), [host](docs/production/host-audit.md), [UI](docs/production/ui-audit.md), [preset](docs/production/preset-acceptance.md), [commercial](docs/production/commercial-audit.md) and [independent QA](docs/production/independent-audit.md) evidence. The full panel has two isolated test packages. No customer installer exists for this source.

Use the [checklist](PRODUCTION_CHECKLIST.md), [compatibility matrix](COMPATIBILITY_MATRIX.md) and [release evidence](RELEASE_EVIDENCE.md) for current decisions. Prior desktop reports refer to other checkouts and hardware.

## Historical record


**Status:** in development; no commercial release. **Owner-authorized scope:** local engineering only. Do not publish/deploy paid services or distribute an uncertified plugin.

## Starting checkpoint

The initial remote main `f6a35063b6e62c847c83ca4e1881c8aaad4f4d8e` was revision 5 (70 parameters, 20 bundled presets). The separate Codex workspace reported 167 uncommitted entries. The owner published these as `origin/work` commit `1d9d30423363320e908527e76ceb19a55d45b95d`, tree `abe4d96b6ddb89ee5e03cd7df4f537d327e8f2a7`, which we fetched and verified: 167 changed files, schema 1 revision 6, 72 parameters, 105 original presets. This is our required baseline. All local work is based on that checkpoint, not on older main. Permanent effect match name: `AE.io.github.anmol2k5.statemotion.effect`.

## Coordination

| Workstream | Owned surfaces | Status |
|---|---|---|
| GPU/CPU | renderer/OpenCL and new GPU/CPU backend files, measurement harness | Integrated `8536d2f`; measured 2.59×/2.70×/3.00× CPU fixture speedup at 1080p/4K/8K; actual PoCL kernel parity, no GPU-host claim |
| Licensing | signed lease service and native utility | Integrated `9bcf5df`; 10 service tests and actual native Linux CLI→HTTP→SQLite tests; commercial output gate integrated; real Windows crypto/profile pending |
| Panel/UX | actual UXP panel, host adapters, license activation and reference parity | Integrated `b53328e`; host-lock transaction and multiple-instance safety, canvas scale/rotate/drag, live frame/navigation, license controller; native UXP activation bridge remains unavailable |
| Animation quality | motion and rendering validation | Integrated `c4ff624`; 105 presets/2,520 real CPU renderer cases, advanced timing/FX oracle, exact endpoint and overflow fixes, contact sheet |
| Distribution | installer, actual artifact-bound release policy and customer documentation | Integrated `ebcee27`; Windows installer script and synthetic policy tests; no signed installer or commercial release |
| QA | development verification, native-world tests, host evidence gate | Integrated `d33b763`; 240 guard-page cases, commercial candidate-bound 45 gate host procedure |
| Lead | integration, native world and exception fence, off-frame point registration, SDK-verified version and licence watermark gate | Integrated; native development build v143 and final regression pending at source freeze |

Each agent works in an isolated local worktree. Revision 6 identity/order is preserved.

## Verification ledger

| Evidence | Status |
|---|---|
| Prior revision 5 SDK-free baseline | 14 native / 44 panel suites passed in independent QA; not evidence of current revision 6 |
| Revision 6 baseline | 15 SDK-free native and 47 panel suites independently passed; actual Chrome browser smoke passed with fake Adobe host. Final integrated regression is a separate run |
| Native host boundary validation | Original depth/padding tests pass; new UBSan host boundary test passes (invalid metadata, short strides and buffers, overflowing offsets, unaligned access, deterministic mixed-dimension identity, non-finite integer conversion). Native C entry catches allocation/other C++ exceptions; official SDK build not available, so actual Premiere compilation remains open |
| Reference behavior | Owner's published research notes record 30-fps video frame analysis, 1,467 promo and 16,286 overview frames. That evidence is inherited, not a new playback claim. New public description/FAQ/docs review underway |
| Premiere/Media Encoder | Actual Premiere/AME not executed. Owner approved isolated Windows native build; SDK checks found AE SDK, MSVC v143 and RTX 3050. Installed Premiere 26.0.2 is below the panel minimum 26.3. Historical host load success and AEVideoFilter:11 failure/fix recorded, not a present-day host success |
| Windows CUDA/OpenCL and macOS Metal | Adobe-native CUDA and Metal SDK integration still requires official SDK + supported hardware; existing OpenCL path is software callback upload/readback, not Premiere-native GPU; no hardware speed claim |
| Licensing backend and client | Real test-only backend and native CLI integration passed. Windows OpenSSL 3 dev pair, public pin and HTTPS production service are not configured. Windows DPAPI/WinHTTP verification and real payment flow remain pending |
| Customer package/signatures | Actual installer source, release policy, documentation and legal drafts available. Native development build, UDT CCX, signing, clean-machine installer and production attestations have separate gates. No external deployment or payments authorized |

## Release gates

P0: native Windows SDK compile/rebuild and independent exact package provenance, actual Premiere load/render and Media Encoder export, backend parity on actual supported GPUs and CPU, correct/no-bypass commercial license enforcement, install/upgrade/uninstall on clean Windows machine, persistence and undo. P1: fast documented real host interaction and reference parity. P2: Metal/macOS and notarization. Do not downgrade blockers simply to mark a release complete.

Official docs: [Adobe Premiere developer page](https://developer.adobe.com/premiere/), [Adobe Effect SDK error handling](https://ae-plugins.docsforadobe.dev/effect-basics/errors/), [Motion State public description](https://www.jakeinmotion.com/motion-state), [reference FAQ](https://docs.jakeinmotion.com/motion-state/reference/faq/). Use original StateMotion implementation and assets; never copy proprietary extension source, presets, branding or binaries.

## Remaining engineering / verification

- NVIDIA CUDA/Apple Metal native GPU filter needs the separate official Premiere Pro SDK (not present in located environment), verified host-owned buffers and hardware. AMD OpenCL is standalone computation inside the software callback; Adobe's current Premiere GPU extension does not expose OpenCL. No real-time Premiere claim.
- Host full source-time motion blur, arbitrary property-independent timing, bake/unbake, native setup/UXP bridge, recent Premiere/Media Encoder host validation, signing/UDT packaging/installer execution and release legal review remain open.
- Activation helper uses a verified signed lease cached in the process; restart Premiere/AME after activation or removal. Offline revocation takes effect at lease expiry or explicit recheck, not instantaneously. No production key/account/service was provisioned.
- Exact baseline source identity checked with `git diff --exit-code 1d9d304..HEAD -- shared/schema shared/generated src/statemotion/panel/presets/bundled`: no changes to the parameter contract or 105 presets. Maintain that gate.
- Final exact-source test and native build evidence is recorded in external QA receipts after this checkpoint, to avoid changing the tested commit.

### First real Windows compilation and correction

The owner-authorized isolated clean Windows build of initial integration a1e68c7 used the existing official Effect SDK and VS 2022 v143. It failed during native compilation: the SDK Win include directory supplied a legacy stdint.h without INTMAX_MAX, causing standard-library ratio/chrono errors; MSVC also rejected the OpenCL parity test's local constant usage in a noncapturing sampler lambda. Both were corrected at the source (explicit active MSVC include precedence and an immutable sampler context), without modifying the external SDK or weakening tests. Actual rebuild evidence is external to this source checkpoint.

## Commercial continuation (2026-12-27)
See CURRENT_PROGRESS.md, FEATURE_PARITY.md, RELEASE_CHECKLIST.md, and COMMERCIAL_READINESS.md for the new local-only engineering cycle. The previous development AEX was genuinely compiled and the physical OpenCL fixture ran; historical "pending" statements above apply to its earlier source freeze, not current evidence. This cycle continues the exact published baseline tree (2e17db7), preserving native match name, parameter IDs, and original presets. Interim newer Windows development AEX 3e1479f compiled successfully, while exact final rebuild/real Adobe load and export remain distinct gates.

### Real Premiere acceptance — failed
The actual final integrated development candidate 0035430 compiled using the installed Windows Adobe SDK and was temporarily verified inside Premiere 26.0.2. Native effect discovery and parameter registration passed. Applying the native effect to a generated 1080p24 sequence produced a completely black program monitor and actual 1920×1080 BMP export; the same frame exported with the effect bypassed was colorful. All RGB channels in the enabled export were zero. The original installed StateMotion AEX was restored and hash-verified after Premiere closed. The full UXP panel was not installed or tested (the visible StateMotion Keys panel was the owner's older panel). **Commercial release is blocked by this real critical render failure.** Source correction and a new exact Windows/host test are mandatory; no passing host claim from the host-free regression or actual standalone GPU fixture.

### Cloud-only repair candidate
The next integrated source adds independently queried Premiere BGRA/ARGB8 pixel layout adaptation, signed row handling and development-only numerical diagnostics. Host-free rendering/guard tests and independent sanitizer checks pass; neither the exact cause nor a successful host repair has been proven. Strict image QA detects the historical black export. Existing animated scalar interval review has been extended to preserve original endpoints/modes and unrelated keys; the 26.0.2 internal JavaScript profile is isolated and rejected by commercial packaging. No change to production 26.3+ compatibility. Owner's PC remains available for their normal use and has not been accessed again. Actual Windows SDK compilation, real Premiere re-test, real Adobe UXP panel, signed commercial activation and distribution remain external gates.
