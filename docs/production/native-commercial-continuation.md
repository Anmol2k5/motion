# Native renderer commercial continuation gates

Baseline: integration/statemotion-production `2e17db7497626f6ec278da15bf26870f1af477ba`. All work remains local. The established permanent match name, schema 1/revision 6, 72 native parameter IDs/types/defaults and all 105 presets are unchanged.

## Native production changes

- The current legacy SDK `Render()` computes animation from host time even with a still source and static params. Declaring `PF_OutFlag_NON_PARAM_VARY` prevents inappropriate cross-time still-frame reuse. PiPL and `GlobalSetup` share a checked literal. This is a fix based on documented SDK semantics, **not** evidence of actual Premiere playback yet.
- The shutter-duration adapter uses the magnitude of a signed host time step, safely handles zero/invalid timebase and angle, and honors the complete schema angle range 0–720°. This fixes reverse-time sampling being accidentally disabled.
- CPU shutter samples directly accumulate in the destination for all non-neighborhood plans. Only a later active glow sample lazily allocates a separate whole-image scratch. The former sample order and per-pixel alpha/composite arithmetic remain unchanged; the mixed FX path has an exact comparison against explicit complete sample image accumulation. Each avoided auxiliary image is `sizeof(Pixel)*w*h` (32 bytes/pixel): 63.3 MiB HD, 253.1 MiB UHD 4K or 1012.5 MiB UHD 8K. These are allocation-size calculations, not measured process RSS or host playback gains.
- Manual Progress is the only native keyframeable parameter. With shutter sampling enabled, `Render()` now requests it at bounded subframe times with documented `PF_CHECKOUT_PARAM` and checks every successful result back in before executing a renderer. Adjacent equal times reuse the value, current time uses the existing native parameter, malformed values/types and callback errors fail explicitly. The C++ frame-plan generator feeds the same checked scalar snapshots to CPU and OpenCL. Requested times are clamped to the available clip interval and the signed SDK integer range, with time-scale refinement bounded and no excessive callback count (>64). `PF_OutFlag_WIDE_TIME_INPUT` declares this temporal dependency. This is a production call path; host-free unit tests exercise time and render math, not actual Adobe callbacks. Real SDK compilation and Premiere/AME testing remain required.

## Verification today

- `node tools/generate-contract.js --check`: matched frozen generated code.
- SDK-free C++17 tests: `statemotion_host_time_test`, `frame_render_test`, `shutter_accumulation_test`, `parallel_render_test`, `effect_render_test`, `quality_regression_test`: pass. The shutter tests compare explicit full-image sums to direct accumulation across transform, negative scaling, crop, stroke, shadow, mixed/full glow, and transparent samples with serial/thread-safe four-worker execution; keyframed manual values visibly expand nonzero alpha support in fixture rendering.
- `opencl_render_test`: passes fallback routing; reports explicit SKIP of actual device parity (no compatible cloud ICD). The new source must be rebuilt and exercised against actual GPU for certification.

## Measured SDK-free CPU shutter memory check

`tools/quality/shutter-benchmark.cpp` was compiled against the published 2e17db7 source and the current source with identical g++ C++17 -O2 flags, using five non-glow shutter samples, four worker participants and a procedural read-only source callback. Python `resource.getrusage(RUSAGE_CHILDREN).ru_maxrss` measured each executable in its own subprocess. A 64-bit digest over the raw rendered RGBA double bits detects any changed output in this fixture.

| Resolution | Old peak RSS | New peak RSS | Old elapsed | New elapsed | Both exact output digests |
|---|---:|---:|---:|---:|---|
| 1920x1080 | 131200 KiB | 66432 KiB | 925.420 ms | 348.685 ms | `09c589c712413995` |
| 2560x1440 | 231808 KiB | 116736 KiB | 993.774 ms | 440.311 ms | `3ec211603a18f10d` |
| 3840x2160 | 519936 KiB | 260736 KiB | 1556.082 ms | 1014.282 ms | `9d14976ee5276c3c` |

One run on a concurrently shared cloud machine: measured memory savings are clear, timing varies with host workload. This fixture does not allocate a decoded footage source world and is not a real Premiere playback, GPU or export benchmark. It cannot establish Adobe host performance. For repeatability compile the same benchmark against the baseline and candidate with the four include roots (`src/statemotion/{renderer,progress,adobe}`, `shared/generated`), the three native source implementations (`transform_render.cpp`, `progress_engine.cpp`, `easing.cpp`), C++17 `-O2 -pthread -ldl`, then execute at widths 1920, 2560 and 3840 separately. The checked-in `python3 tools/quality/benchmark-shutter.py` automates the comparison, uses fresh temporary output directories and fails on a digest mismatch. 8K was deliberately not measured because its baseline scratch allocation alone exceeds 1 GiB; no estimate is presented as a measurement.

## SDK boundary and known release blockers

- Source-time footage resampling is not the same as sampling animated transforms. Official SDK guidance notes legacy layer checkout can return raw source instead of the previous-effect result. Premiere does not support the AE SmartFX model, and physical trim/speed/nested behavior requires host evidence; do not silently mix different source interpretations in shutter samples. Manual sampling requested here checks just a numeric parameter, not footage. Verify keyframed manual blur including clip start/end, nonzero trims, reverse and changing/unavailable input before claiming live support.
- Do not advertise 32-bit Premiere rendering simply by using the AE float adapter: Premiere requires registered formats and correct render dispatch; current legacy path remains 8-bit ARGB unless tested otherwise. Preserve 8-bit safety. Native GPU residency requires Adobe's separate Premiere C++ GPU SDK and actual CUDA/Metal host entry points; OpenCL remains standalone upload/readback compute within software rendering. The AE Effect SDK alone does not prove this interface. Do not copy SDK headers from unofficial redistributions or invent symbols. Obtain a supported SDK from the official Adobe developer portal; verify host and SDK ABI before advancing GPU and pixel-format gates.
- Existing shadow softness is a real limitation: although rev6 contract permits 0–500px, both CPU and OpenCL currently cap the direct blur kernel at 5px. Changing old defaults/presets from their established appearance without migration is unsafe. Future append-only, versioned soft-shadow behavior should preserve existing project semantics, implement separable extended-domain alpha blur with true parameter range and CPU/GPU parity, and define a clear migration in panel UI. Do not claim the full range works today.
- Independent property timing and multi-segment arbitrary native curves need append-only persisted metadata/parameters and migration; panel-only graphs/keyframe baking cannot be represented by the rev6 one-progress native effect contract. Preserve current state definitions and project reopen compatibility.
- Real Premiere cache behavior, actual temporal manual-value checkout, current Adobe playback/export/Media Encoder, 105 preset appearance on footage, other pixel formats, shared temporal and GPU behavior remain acceptance gates. Use a disposable still-image sequence (two visible frames with distinct verified positions) to prove cache invalidation; then manual-keyframe linear ramp with positive and negative time span and blur on/off; compare preview and export to independent renderer evidence and confirm save/reopen. No real Adobe or GPU verification claimed by this cloud workstream.

SDK guidance:
- [Adobe developer portal](https://developer.adobe.com/premiere/)
- [After Effects SDK guide: PF_OutData and temporal flags](https://ae-plugins.docsforadobe.dev/effect-basics/PF_OutData/)
- [After Effects SDK guide: interaction callback lifecycle](https://ae-plugins.docsforadobe.dev/effect-details/interaction-callback-functions/)
- [After Effects SDK guide: Premiere format differences](https://ae-plugins.docsforadobe.dev/ppro/bigger-differences/)
- [After Effects SDK guide: host timing](https://ae-plugins.docsforadobe.dev/effect-basics/PF_InData/)
