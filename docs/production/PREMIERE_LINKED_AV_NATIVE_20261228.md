# Actual Adobe Premiere native smoke and output verification — 2026-12-28

## Scope and provenance
- Exact functional source commit: 1d76ebf070b85a9a715f15a3b0dd5d02dfe4abf0, Git tree 3961ce20904620330bd16c7ecdc67fadcc2293f6.
- Native Windows Release x64 development build, no diagnostics macro, no commercial licensing; unsigned. Actual MSVC 19.44.35228 with Adobe AE SDK. Build succeeded, 0 errors, 4 warnings in Adobe headers. The compiler help preflight failed but a real C++ probe and direct MSBuild succeeded. Generated contract check passed.
- AEX SHA-256 0a58312e388ecb11dc191f43724c97a2ee695bba3b6462c222ddaa572f0d6d2f, 111616 bytes.
- Owner authorized permanent replacement. Both old files backed up separately and verified (MediaCore original A8DD346E...; application-local 32FE20B4...). Both installed files now match the new SHA. Actual Premiere Pro 26.0.2 loaded application-local StateMotion.aex with matching SHA (PID 30828). Only one StateMotion listing visible in Effects.
- Backups, logs and candidate under E:\StateMotion-LinkedAV-QA-1d76ebf; no personal projects altered. No GitHub publication.

## Actual native workflow
- Opened separate copy of disposable QA project. Existing processed clip rendered visibly after new AEX installed.
- Generated actual 5-second H.264 1280x720 24fps file with linked stereo AAC 48kHz 440 Hz low-level test tone, imported in Premiere and created sequence from clip. V1 and A1 stayed linked.
- Dragged newly loaded StateMotion effect from Effects to video. Native default frame visible. Manually entered Soft Exit-equivalent State A/B: A scale 100/100 opacity100; B scale90/90 opacity0. AToB, ClipStart, duration 1.000s, delay0, default EaseInOut. This was not a panel click.
- Scrubbing rendered visible start, partial fade/scale at 00:00:00:11, black after 00:00:01:12 as intended. Native Undo restored the visible scaled frame at the same position; Redo restored black. Played timeline from 0 to 5s; audio meter active after video faded out. Saved, closed, reopened exact project, verified start visible and 00:00:01:12 black. Persistence passed for tested state.
- Exported actual Premiere MP4 1920x1080 H.264 24fps stereo AAC, duration 5s, file 526712 bytes, SHA-256 3dbe29a29ca4eeabd967628894ac3fcd0a1992327a3c8be391ac30d8b3f7e5f2. Decoded all 120 frames. Average RGB 122.58 @0s, 100.64 @0.25s, 62.69 @0.458s, 15.27 @0.75s, 0.00115 @1.0s, 0 @1.5 and 4.958s. No pixels above value5 at/after frame24. Audio verified stereo AAC 48kHz and same decoded sample count as source, with per-second RMS ratios within 20% (observed first second ~0.989, rest ~1.0). Not a claim of bit-exact source audio after transcoding.
- Attempted changing ClipEnd dropdown in separate project; UI activation dismissed menu without changing parameter. No clip-end timing certification. Existing Soft Exit defaults ClipStart; clip-end timing is a separate test.
- Actual Premiere exited cleanly. Both updated AEX files intentionally remain installed with backups retained.

## Local evidence
Root: E:\StateMotion-LinkedAV-QA-1d76ebf
- native-release-1d76ebf\receipt.json, build.log, contract.log, bin\StateMotion.aex
- install-1d76ebf\install-log.txt, separate byte-verified backups
- host-test\StateMotion-Host-1d76ebf.prproj
- host-test\linked-av-fixture.mp4 (source)
- host-test\soft-exit-native-manual-1d76ebf.mp4 (actual Premiere output)
- host-test\soft-exit-export-evidence.json, soft-exit-export-contact-sheet.png, inspect-export.py
- qa-stage\internal-uxp-stage\panel\manifest.json (separate internal 26.0.2 developer profile, not a CCX)

## Remaining
Actual UXP panel not loaded. Installed StateMotion Keys 0.2.0 is the older different plugin and not the latest panel. Adobe Creative Cloud app catalogue/search remained unresponsive, official UXP Developer Tools is absent. User must install official UDT and enable developer mode in Adobe/host; do not silently weaken application security, manually copy files into protected UXP installation slots, or claim fake panel results. Production minimum remains Premiere 26.3+. Verify actual panel one-tap Soft Exit and all feasible 105 presets, linked A/V single video effect/unchanged audio, multi-select, multi-instance, ClipEnd alignment, identity parity, alpha, trims, native bake, real export, Undo/Redo and persistence. Commercial signing, CCX, licensing + activation, clean install/upgrade/uninstall and commercial release validation remain gated.
