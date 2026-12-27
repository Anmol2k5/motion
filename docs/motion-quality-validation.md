# StateMotion motion and render quality

## Scope / compatibility

Source baseline: `1d9d30423363320e908527e76ceb19a55d45b95d` (StateMotion schema 1, revision 6, 72 permanent parameters, match name `AE.io.github.anmol2k5.statemotion.effect`). The new tests consume the actual bundled panel library and shipped preset files, not copies. No contract IDs, ranges, saved-project flags, original presets or valid curve semantics were changed. Scalar A/B endpoints now use their exact stored values (rather than a potentially rounded recomputation); ordinary finite interior interpolation retains the historical formula.

## Independently reproduced defects

* **Unsafe out-of-frame coordinates:** an ordinary finite, very distant position combined with a small scale could convert a source-space double outside the representable integer range before bounds checking, in both the content and shadow-alpha sampling paths. Compiling the original revision 6 renderer with GCC `-fsanitize=undefined,float-cast-overflow -fno-sanitize-recover=all` and rendering a position `1e15` with a scale `1e-8` reported float-cast-overflow on line 213 (exit 1). The new renderer completed the identical repro (exit 0). Bounds checking now occurs before narrowing, preserves the one-pixel transparent bilinear fringe and rejects non-finite/corrupted plans. Shadow radius is clamped to the existing limit before narrowing.
* **A/B interpolation overflow:** opposite-sign finite extreme endpoints could overflow when subtracting, yielding NaN even at A or B and infinity at the mathematically zero midpoint. Shared scalar interpolation now preserves both endpoint values exactly and uses a stable weighted sum only when the finite difference overflows; interpolation of normal magnitudes and extrapolation retain their existing formula.
* **Preview easing corruption:** explicit `NaN` spring velocity in the TypeScript easing evaluator used to produce `NaN`; native C++ falls back to linear. The TS code now matches native for explicitly invalid spring controls. Both evaluators bound invalid custom controls and fall back if finite-but-overflowing spring math produces nonfinite output. Shaped anticipation/overshoot endpoints are exactly 0 and 1 at every valid amplitude.
* **Thread-safe row ownership:** new `renderRows` uses the full, unchanged frame coordinate system, writes only the caller-owned row span and returns false without writes for bad spans or a partial glow neighborhood. Non-glow stripes in arbitrary order are byte-identical to complete-frame rendering (including near-singular matrices, source/output size mismatch, crop, shadow/stroke and gradient). The GPU/CPU dispatch workstream uses this API for exact multithreaded CPU fallback; the existing complete-frame renderer remains compatible. A glow pass reads its full-frame neighbors, so it cannot be partitioned with this API.

## Reproduce

From a clean checkout with Node 24+ and a C++17 compiler:

```sh
node --experimental-transform-types tools/quality/verify-presets.ts
node --experimental-transform-types src/statemotion/progress/progressEngine.test.ts
g++ -std=c++17 -O2 -Wall -Wextra -Werror \
  -fsanitize=undefined,float-cast-overflow -fno-sanitize-recover=all \
  -I src/statemotion/renderer -I src/statemotion/progress \
  -I src/statemotion/adobe -I shared/generated \
  src/statemotion/renderer/quality_regression_test.cpp \
  src/statemotion/renderer/transform_render.cpp \
  src/statemotion/progress/progress_engine.cpp \
  src/statemotion/progress/easing.cpp -o /tmp/statemotion-quality
/tmp/statemotion-quality
```

The normal `tools/verify-development.mjs` suite discovers the native `quality_regression_test.cpp`. The standalone preset gate requires no npm package dependencies.

### Verified results on Linux / GCC 14.2

* 105 unique presets, 2,520 actual native CPU render scenarios (24 per preset). Real shipped JSON equals the typed library; canonical schema and round-trip passed, no unmapped creative parameter ID. For each preset: two-frame edit at 24fps, portrait 29.97fps, landscape with differing source/output dimensions at 60fps, square with differing source/output dimensions at 23.976fps; sample at endpoints and interior ticks. Actual C++ and TS timing/easing agree within 1e-6. Real renderFrame output matches a direct CPU render using the TS trajectory within 1e-6 per channel; repeated render exactly identical. Pixels finite/premultiplied and all source accesses in-bounds. At least one nontransparent output per preset.
* New native regression includes analytical fractional bilinear fringes, exact mirror, malicious/extreme position/scale and corrupt input, excessive shadow radius, tiled/whole output parity, invalid range / glow rejection, motion blur sample positions and alpha conservation, unblurred center equality, Manual/Hold endpoints, anticipation/overshoot actual extrapolated pixel positions, moving stroke gradient phase and wrap, analytic shadow alpha and normalized positions for mismatched source/output dimensions. GCC warning-as-error plus undefined-behavior/float-cast sanitizer: zero failures.
* Existing native transform renderer suite and TS progress / native easing fixtures: zero failures. Added explicit NaN/Infinity and finite overflow spring cases, invalid custom controls and shaped endpoint sweep (25 amplitude pairs × seven easing modes).

Generated evidence (not source assets): `build/quality/preset-render-report.json` reports every preset separately, including visible frames, maximum alpha and filmstrip row mapping; `build/quality/preset-contact-sheet.png` displays actual CPU pixels (original synthetic asymmetric semitransparent source, checkerboard composite, 5 frames for every preset). Small preview sizes are deliberate to make the exhaustive gate quick; absolute-pixel stroke/shadow sizes may therefore appear large. This contact sheet is not a Premiere screenshot or independent artistic similarity certificate. The fixture intentionally includes both the last renderable frame tick and the exact mathematical clip-duration endpoint; real host trim/end-frame semantics must be checked separately.

## Remaining host/release gates

* Native host acquisition/time units, Premiere/AME load/export, saved project reopen, nested sequence/variable frame-rate playback, source-time resampling for shutter blur, real GPU output parity and actual system performance must be verified on customer platforms with official SDK/Adobe applications. The CPU gate is not a substitute.
* Motion blur samples the transform/FX trajectory of the provided frame; it does not independently resample source frames across the shutter. This requires validated host-time frame acquisition.
* Current effect parameters share one automatic/eased A/B progress signal. Manual Progress is keyframeable in Effect Controls; per-property independent timing is **not implemented** (would need a persisted, append-only parameter design and compatibility/host validation). Do not change the permanent 72-parameter schema opportunistically.
* Existing legacy `damping >= 1` spring branch retains the critically-damped approximation, preserving historical render curves. A physically distinct overdamped model must be opt-in/compatibility-versioned. Existing CPU shadow softness is bounded to a 5px radius, not a full-radius blur.
* Geometry uses normalized source/output coordinate conversions; corner/crop controls are normalized, whereas stroke, glow and shadow distance/radius intentionally use pixel units per existing persisted contract. Cross-resolution certification beyond the tested proxy frames and backend/native benchmark is pending.
