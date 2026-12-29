# Actual desktop host ledger (in progress)

## Current engineering candidate e8e0b36

No Premiere or AME process is available in this Linux environment. Zero of 1,260 individual Premiere preset fields and zero of 45 hardware acceptance checks have current host proof. All Chromium screenshots use a synthetic Adobe API. The [older retest](docs/production/PREMIERE_RETEST_20261228.md) and [linked footage run](docs/production/PREMIERE_LINKED_AV_NATIVE_20261228.md) used different modules. Manual Clip Start does not establish automatic timing. The visible identity failure remains unresolved.

For retest, use a fresh Windows lab profile and the [setup guide](docs/distribution/SETUP-AND-UPDATES.md). Retain the printed release hash independently. After installing on an isolated desktop, run the following from the exact checkout with Premiere closed. Use a new report path and a disposable project. The probe verifies discovery, process and module identity and nonblack diagnostic renders. It cannot attest to the operator's actions or output quality.

```powershell
python tools/distribution/premiere_probe.py "$env:SM_PREMIERE" --backend cpu --release "$env:SM_RELEASE" --manifest-sha256 "$env:SM_MANIFEST_SHA256" --report .\probe-cpu.json
```

Use a moving preset, play and export, then exit normally. Repeat separately for enabled backends. Keep logs private. Use the [preset procedure](docs/production/preset-acceptance.md) and independent bypass and export comparisons before signing off.

## Historical record

Detected Premiere Pro 26.0.2, Adobe Effect SDK, PiPL tool, VS 2022 MSVC v143, RTX-class Windows laptop. Adobe Media Encoder and UXP Developer Tool not found at standard installation locations. Existing StateMotion AEX differs from prior tested candidate. Neither personal projects nor existing installed plugin modified.
Prior exact build 90c4955 was a genuine Windows development AEX and standalone OpenCL GPU test; does not attest to this round. Exact integrated candidate build and genuine Premiere project test evidence must be attached separately. Host-free fixture/video comparison is not actual Premiere execution.

### Actual Windows result
- Exact cbb2bd7 / tree 5b5688b Release x64 build and PE validation passed; unsigned development AEX 107008 bytes SHA256 83d80bcf56b320ddab75bb798eaf33d99aeb744333ddf8b36b1bacbd554c003f.
- Owner explicitly approved reversible swap, original backup and installed hashes verified. Ordinary UAC allowed atomic replacement. A guarded three-minute wait expired because Premiere desktop launch approval did not complete; original restored and independently verified A8DD346EB14D7B617B82A3F03038086BEEFD85B3CCFE267C8A895D66AB802AD0. No actual host project opened or effect loaded. Host gates remain open.
- Four original synthetic test video inputs and decoded export comparison tool prepared. Actual Premiere 26.0.2 (below full panel's supported 26.3, hybrid requires 26.2+), no UDT/AME found in usual paths. Need approved supported host launch and UDT-generated package before full vertical test.

## Real Premiere native host test (second attempt, 2026-12-27 18:14–18:23 UTC)
Tested exact 0035430 source / final development AEX SHA256 23e3833a92714de7a220d65c2b272675400dff45172b0c2ac8f8de335000a87f in actual Premiere 26.0.2. Owner approved guarded swap, user opened Premiere manually. Created only disposable StateMotion-QA-0035430.prproj; imported original synthetic opaque-1080p24.mp4 and alpha-motion-24.mov. StateMotion discovered in native Effects and successfully attached to 1080p24 clip. Effect Controls registered expected mode, duration, center Position/Anchor 960,540, scale 100%, rotation zero, opacity 100%. **Critical failure:** program monitor black on enable; bypass restored colorful source instantly; black persisted on scrub at 00:00:00:23. Actual Premiere Export Frame at 00:00:00:00 produced 1920×1080 24-bit BMP 0/6,220,800 nonzero RGB channels with enabled effect, SHA256 8b5d941948e88f0bff54107aecc9eff30b50159d192a1c920fdb90049fda43af; bypass reference 4,197,596 nonzero RGB channels, mean 128.2525, max 255, SHA256 d069631bb7fb37c93b0a05822f7732aea32e47cc46b59995aae3b09057c0d4a1. Repro project saved and app closed, original installed AEX A8DD346EB14D7B617B82A3F03038086BEEFD85B3CCFE267C8A895D66AB802AD0 restored and independently SHA verified at 18:23:29 UTC. No personal project used. No claim of successful animation, real video export, full UXP panel or AME validation. This failure supersedes any earlier pending native host status; production release blocked. Owner resumed PC use; further host retest requires renewed availability. Actual frame evidence and reproducible saved project preserved externally.
