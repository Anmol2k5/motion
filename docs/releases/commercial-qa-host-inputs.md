# Commercial QA: disposable input and decoded-export evidence

These are genuine **synthetic input** generators and comparison tools, not host certification. Do not use customer's existing projects or footage. Generate one new isolated test project and save outputs outside any real project. Never substitute an FFmpeg result for a Premiere or Adobe Media Encoder export.

Run from the project root (development QA requires FFmpeg and FFprobe):

```sh
python3 -B qa/verify_legacy_compatibility.py
python3 -B -m unittest discover -s qa -p 'test_*.py' -v
python3 -B qa/generate_host_fixtures.py build/commercial-host-inputs
```

The generator refuses existing destinations. It records SHA-256 hashes and probes decoded frame counts/format for 1080p24, 720p29.97, portrait60 opaque H.264 clips and a lossless 24fps RGBA moving-rectangle QuickTime Animation clip. The alpha source is also decoded with exactly 48,192 transparent, 6,384 half-transparent and 3,024 opaque first-frame pixels, out of 57,600. These are controlled test inputs only.

For each input, in actual Premiere:
1. Make a fresh sequence of the input resolution and frame rate. Use a disposable project. Export a short no-effect baseline (control) with suitable alpha-capable settings for the alpha clip.
2. Apply StateMotion to the test clip, test a recognizable large A/B transform (e.g. offset +50% frame width), compare the endpoints, inspect Effect Controls and preview. Record actual effect match and selected preset.
3. Export separately through Premiere and AME using the same frame count, dimensions, timing and encoder settings. For alpha, use a documented alpha-capable codec.
4. Repeat with a source-trimmed duplicate (nonzero source In), second effect instance, different property/curve and bake where supported. Record any refusal for unsupported source timing, nested sequence, speed or property.
5. Save/reopen; verify the preset/graph/keyframe workflow and actual exports, not just in-panel previews.

Compare the independently produced actual export files:

```sh
python3 -B qa/compare_host_exports.py control.mov premiere.mov ame.mov --require-alpha > alpha-comparison.json
python3 -B qa/compare_host_exports.py control.mp4 premiere.mp4 ame.mp4 > opaque-comparison.json
```

The comparison refuses mismatched dimensions, frame counts, VFR/cadence/time alignment or test clips longer than 30 seconds. It measures five first/quarter/mid/three-quarter/last corresponding decoded RGBA samples at up to a 960px long side (explicit dimensions reported), per-input and per-frame SHA-256, premultiplied-RGB/alpha MAE and changed pixel counts. Use `--max-sample-side 0` for full resolution. No-op exports fail even if they agree; alpha checks fail if both exports become opaque. Default tolerances RGB MAE 2/255, alpha MAE 0.2/255, control change at least 3/255 in RGB or alpha; adjust only with a recorded codec-specific justification before the test. A failed comparison is evidence to investigate, not a reason to silently increase tolerances.

A result of MEASURED_AGREEMENT_AND_CHANGE does not prove Adobe provenance, intended animation mathematics, precise timing or commercial license enforcement. Inspect actual frames and operator evidence. Keep screenshots/logs, output hashes and host receipts alongside `qa/host-acceptance.mjs` reports. Never label synthetic fixture comparison as Premiere verification.

The frozen legacy checker compares persisted parameter IDs/order/wire definitions/defaults and enum values/ordering for all 72 original parameters, the permanent panel/native identities, and semantic hashes of all 105 original presets from exact published commit 2e17db7497626f6ec278da15bf26870f1af477ba. New append-only parameters require an explicit revision bump. This is a source consistency check, not a substitute for reopening a real legacy Premiere project.
