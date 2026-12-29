# StateMotion UI parity: measured local QA (2026-12-28)

Scope: integrated local panel changes on the authoritative isolated Windows checkout, baseline `a36a6cdf0f31d71d77aef01153f35e8fcd71278f` (production functional baseline `1d76ebf070b85a9a715f15a3b0dd5d02dfe4abf0`). See [UI parity integration](UI_PARITY_INTEGRATION.md) for engineering changes. The build and screenshot evidence below is **real Chromium rendering of the production JavaScript/CSS with a synthetic Adobe API**, not actual Premiere UXP or commercial host certification. No Premiere project was opened, no installed effect or panel was changed, and no GitHub publication was performed during this UI QA workstream.

## Reproducible local toolchain

- Windows, Node v24.19.0, npm 11.17.0, existing Chrome 159.0.8154.113.
- Authoritative panel dependency lock SHA-256: `8a4218243e93101bf2f98a35e147d66807240f3da576f56de9c620fb9786d8a5`. Offline npm cache attempt returned `ENOTCACHED`. Instead copied the existing lock-identical local panel dependency tree (~35.6 MB, 164 files verified byte-for-byte SHA-256), without modifying the original checkout. Checked TypeScript 5.9.3, esbuild 0.28.2, Windows x64 esbuild 0.28.2, @adobe/premierepro 26.3.0, @total-typescript/shoehorn 0.1.2 against lock versions. No new network install.
- All testing used the isolated checkout's E: temp/build area, not the user's personal browser profile. Browser wrappers now close the disposable Chrome instance via its local debugging protocol before bounded, path-guarded profile cleanup. Initial navigation race/cleanup errors were reproduced and fixed; final runs exited 0.

## Final measurements

| Verification | Result |
| --- | --- |
| Production TypeScript after final source freeze | PASS, exit 0 |
| Standard panel build | PASS, exit 0 |
| All discovered panel test suites | **69/69 passed** (baseline 67); exit 0 |
| Original contract and bundled/starter preset contents | unchanged against baseline; contract/legacy checks PASS, 72 parameters/revision 6, 105 original presets |
| Original native-keyframe compatible catalogue | 57, preserved |
| Typed mounted production UXP bridge synthetic test | 105/105 on fresh video + 105/105 on fresh linked A/V; audio-only refusal, exact clip identity fencing, stale selection and duplicate activation refusal |
| Real Chromium DOM smoke, existing assertions unchanged | PASS, native lock seam, one-click apply, canonical writes, scale/rotation/Stop gestures, sequence fixture preview, paste, License honesty, keyframe/curve routing |
| Responsive layout matrix | **63/63 passed**, nine widths (260,320,360,420,480,640,775,900,1200) x seven tabs; 0 clipped/overflow/missing views per matrix criteria; screenshot each |
| Independent real Chromium browser entrypoint | **5/5 checks passed**, including 105/105 distinct card clicks through actual DOM on fresh synthetic linked-video selections; 105 transactions, 105 effect creations, 0 linked-audio chain reads; independent source A/B scale and opacity expected values verified |
| Disappear workflow | Shortcut and search find 6 fade-out cards incl. Soft Exit, exclude Quiet Fade; Show all restores 105. Preview is nonwriting. One Soft Exit click creates exactly one effect/transaction, opacity A 100% / B 0%, B scale 90%, zero audio chain reads. Quiet Fade reuses existing effect, resets prior scale, reverses opacity; audio-only apply refused. |
| State A/B canvas | Actual browser checks prove independent 0%/100% opacity thumbnails, endpoint selection, editable guides at transparent endpoint, guide toggle, schematic label and no host writes from changing preview endpoint. |
| Actual Premiere UXP panel/real-footage one-click export | **NOT RUN / BLOCKED** |

The first full suite exposed a genuine regression: automatic shell reads on startup/library/license navigation broke the existing `licenseCenter.test.ts` no-hidden-native-host-read assertion. Production shell fixed to require explicit/current selection access, original privacy test unchanged and passed in final suite. The three targeted cases (startup/browser context, disposal lock, host read) were not hidden or counted as successes before repair.

## Exact standard bundle receipts

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| `src/statemotion/panel/dist/main.js` | 373585 | `b3f270661765623ca4f25b109f5312b79c9530af07c3977317938cdb41279ed3` |
| `src/statemotion/panel/dist/main.css` | 35687 | `65a56c6051d47698a276ea75a27f1312b474a09b283a5cb35d436dff12820d89` |
| `dist/statemotion-panel-dev.zip` | 410632 | `df1c13b3ecce900cac7dff21a8802184b14e25a83b276084951515a5ad0e210a` |

The ZIP is a standard development bundle for supported Premiere **26.3+**, not an installed UXP extension, CCX, licensed commercial release or customer-ready installer.

Local evidence root: `E:\StateMotion-LinkedAV-QA-1d76ebf\source\build`. These outputs are ignored by Git, retained locally:

- `ui-parity-evidence/panel-tests-final.log`: SHA-256 `31163a90266e79e0989536efa8244ecac2c64396748cc1cf2662f2181b332d3d`.
- `ui-parity-evidence/panel-typecheck-post-freeze.log`, `panel-build-final.log`, `browser-smoke-final.log`, `one-tap-browser-final.log`.
- `browser-smoke/layout-matrix.json`: 63 per-layout receipts, SHA-256 `b1d9c2897780f1ee0f53b94b0dd8f1650f0d65139e221015ff0b0d8f1744fdb8`.
- `browser-smoke/layout-900-inspector.png`, `layout-900-library.png`, `layout-320-library.png` visually inspected. Wide workbench has state actions/transition controls beside the schematic canvas; narrow gallery exposes presets and Disappear shortcut without root horizontal overflow; navigation intentionally scrolls horizontally to keep all seven tabs accessible.
- `ui-parity-one-tap/report.json`: explicit synthetic-host scope and 105 preset receipts, SHA-256 `457b0f19bebee6f97af13991977f394539afeecc97c966aead27d71e0f030a18`.
- `ui-parity-one-tap/disappear-search-360.png`, `soft-exit-applied-360.png`, `full-library-660.png`, `state-b-edit-660.png`. Visual inspection confirmed directional thumbnail cues, disappearing endpoint indication, apply receipt, A/B thumbnails and guides, and honest sample labels. Not screenshots from Premiere.

Reproduction from the isolated source directory with verified Node/dependencies available:

```powershell
Push-Location src/statemotion/panel
node node_modules/typescript/bin/tsc --noEmit
node tools/build-panel.mjs
Pop-Location
node src/statemotion/panel/tools/run-panel-tests.mjs
$env:CHROMIUM='C:\Program Files\Google\Chrome\Application\chrome.exe'
node tools/browser-smoke.mjs --layout-matrix
node tools/ui-parity-one-tap-browser.mjs
```

Use an isolated, verified TEMP directory on E: for this checkout; no personal browser or Premiere project required. No tests removed or weakened.

## Host readiness and prerequisites

Read-only Windows inspection: installed Premiere executable ProductVersion 26.0.2 / FileVersion 26.0.2.2; official Adobe UXP Developer Tool absent from Adobe installation and uninstall inventory, developer settings file absent. Both installed native AEX copies SHA-256 `0a58312e388ecb11dc191f43724c97a2ee695bba3b6462c222ddaa572f0d6d2f`, the prior permanently installed and native-tested 1d76ebf code; no replacement in this pass. The previous [native linked A/V manual Soft Exit report](PREMIERE_LINKED_AV_NATIVE_20261228.md) stands (actual Premiere 120-frame export, manual A/B values, linked audio, Undo/Redo/reopen), but must not be substituted for the current new panel's real one-click behavior.

Next critical step: owner installs official Adobe UXP Developer Tool and explicitly enables Premiere developer mode, opens disposable QA project. Use a distinct local internal-2602 stage with receipt from clean committed source on installed 26.0.2, or standard production profile on Premiere 26.3+. Actual selected linked A/V card click, playback/scrub/export frame inspection, save/reopen, real Undo/Redo, multi-clip/multi-effect and all feasible actual host preset checks remain unverified. Sampled sequence export/seek and native actions must be confirmed with real APIs; Chromium alone cannot certify them. Commercial signed CCX/installer, activation endpoint/native helper and licensing checks remain gated. No exact third-party demo visual equivalence or commercial-ready status claimed.

## Internal 26.0.2 stage verification

The separate clean `133d9cb30fc3fb0c9ac57312fb814f827c608a0d` diagnostic-only licensing-disabled stage was built successfully and tested using `tools/internal-panel-browser.mjs`. Exit 0: exact file receipt, 105/57 preset catalogue, isolated storage, no native-addon/credential/network/write calls in fixture, disabled unsupported keyframe review, sanitized diagnostic copy and missing-module read-only fallback. Screenshots `internal-browser-diagnostics.png` and `internal-browser-fallback.png` and log are from the actual Chromium DOM with synthetic Adobe API, not Premiere. Internal runner was hardened for Windows navigation readiness and guarded graceful browser cleanup without weakening assertions. Production UI assets are unchanged by this test-only follow-up. Re-stage from the final commit for exact provenance and repeat the same internal fixture.
