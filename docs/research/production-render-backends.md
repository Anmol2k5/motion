# Render backends — engineering and acceptance status

**Baseline:** published work `1d9d30423363320e908527e76ceb19a55d45b95d`, schema 1 / binding revision 6 / 72 parameters. No parameter IDs, match name, saved-project semantics, assets or presets changed by the backend work.

## Implemented (software callback and independent compute)

- The software renderer now accepts exact full-frame-coordinate row ranges. The CPU scheduler only splits disjoint non-glow ranges for an explicitly thread-safe sampler. It uses at most eight participants (including caller), with a shared process-wide cap of seven extra workers or fewer based on the available hardware, limiting oversubscription across concurrent Premiere callbacks. Default external callers stay serial; the copied native source pixel sampler can opt in. Worker construction failure drains unclaimed rows on available workers. Sampler failures do not masquerade as successful output; all workers join before exceptions propagate. No worker accesses the Adobe SDK or borrows data beyond the render call.
- The single-sample `renderFrame` path writes directly into the destination. Previously it allocated a second complete double-RGBA temporary and ran a full accumulation/divide pass. At 1920×1080, 3840×2160 and 7680×4320, this removes one transient **63.3, 253.1 and 1012.5 MiB** image respectively (calculated from `sizeof(Pixel)==32`), not a measurement of whole-process peak memory. Multi-sample motion blur preserves sample order and a single temporary.
- The OpenCL 1.2 path is still standalone computation **inside the software callback**, with CPU upload/readback. It is not the Adobe GPU filter extension. It checks device availability, compiler and optional FP64 precision, then runs a small mixed-effects parity fixture on the actual selected OpenCL device before use. It rejects invalid/nonfinite plans, problematic extents, individual allocation limits and conservative aggregate usage (up to 25% of reported global memory, not free-memory accounting).
- Exact-size persistent GPU memory reuse avoids repeated allocation when dimensions/plan/scratch sizes match. Source and plan buffers are overwritten every frame with blocking uploads. Only changed buffers are replaced; partial allocation failures clean up. Successful frames exceeding 512 MiB of total compute memory release that set rather than keep it across idle periods.
- Known driver/queue/allocation/nonfinite-output failures retire the standalone device and return failure so the native callback can recompute the entire frame on CPU. A failed/absent device is retried only after a ten-second cooldown. Busy device locks simply use CPU; no waiting behind another effect's compute queue. Small frames (<262,144 pixels), identity-only and transparent-only plans stay software. The threshold and memory limits are conservative engineering defaults, not hardware-tuned benchmarks.
- Glow has a full-neighbourhood dependency: it stays full-frame serial in the software backend, avoiding artificial stripe seams. Standalone OpenCL retains its separable glow passes. Parallelism does not alter transform, opacity, masks, shadow, gradient, stroke or shutter math.

## SDK-free measurements

Measured in Linux cloud: Intel Xeon Platinum 8573C, nine reported logical threads; GCC 14.2, `-std=c++17 -O3 -DNDEBUG -pthread`. Four requested/actual participants for non-glow; each timing is the median of three runs, with separate warm-up, alternating serial/parallel order, generated premultiplied input, one output array, and checks of all-channel sums and up to ~16k deterministic sample pixels. Frame allocation, image digests, Adobe input conversion, host timeline and export are outside the timing. Concurrent agents could affect timing. These are **not Premiere playback FPS or GPU benchmarks**.

| Fixture | Resolution | Serial median | Parallel median | Ratio | Digest/sample error |
|---|---:|---:|---:|---:|---:|
| Transform, rotation, opacity | 1920×1080 | 97.085 ms | 37.453 ms | 2.592x | 0 |
| Transform, rotation, opacity | 3840×2160 | 354.336 ms | 131.071 ms | 2.703x | 0 |
| Transform, rotation, opacity | 7680×4320 | 1448.795 ms | 483.554 ms | 2.996x | 0 |
| Rounded crop mask | 1920×1080 | 89.928 ms | 37.206 ms | 2.417x | 0 |
| Glow (intentionally serial) | 1920×1080 | 153.668 ms | 155.061 ms | 0.991x | 0 |

Full per-pixel four-channel parity is covered separately in `parallel_render_test.cpp` and the exact-row quality test, including uneven rows, different source/output extents, identity, reflection, near-singular transforms, crop, shadow, gradient stroke, transparent fill and concurrent callers. `frame_render_test.cpp` exercises real multi-sample trajectory rendering with enabled worker options. Host cache-size/overflow, allocation reuse and release tests use simulated allocation handles and **do not** execute OpenCL. Threaded/trajectory/cache tests also passed ASan/UBSan including float-cast-overflow; LeakSanitizer could not run under the container's ptrace restriction (rerun with `detect_leaks=0`).

Reproduce the SDK-free benchmark:

```sh
mkdir -p build/parallel-render
g++ -std=c++17 -O3 -DNDEBUG -pthread -Isrc/statemotion/renderer \
  tools/bench-parallel-render.cpp src/statemotion/renderer/transform_render.cpp \
  -o build/parallel-render/bench
build/parallel-render/bench 1920 1080 4 3 transform
build/parallel-render/bench 3840 2160 4 3 transform
build/parallel-render/bench 7680 4320 4 3 transform
build/parallel-render/bench 1920 1080 4 3 mask
build/parallel-render/bench 1920 1080 4 3 glow
```

## Actual OpenCL CPU-ICD execution, not simulated

The initial Linux runtime contained only the OpenCL loader and no GPU ICD; native test default exits 0 with an explicit skip, and `STATEMOTION_REQUIRE_GPU=1` exits 1. To execute the actual OpenCL C kernel, a temporary, private **PoCL 6.0-6 OpenCL CPU device** was obtained from Debian packages. All five archives were independently SHA256-checked against Debian package download pages and extracted only into a temporary test directory; no system package install, no driver changes and no third-party binaries committed.

- libpocl2t64_6.0-6_amd64.deb: `3724496119ff21f51bdb46c855287a852db7275c24f8042f72bf03692160df42`
- libpocl2-common_6.0-6_all.deb: `6281ff03a83e08973482f744e90139f127aa209daeeb589b862d8efd270ccaa1`
- libllvm18_18.1.8-18+b1_amd64.deb: `b7494ab739370262e8a2204cc1e24b74c7fab3adcc87c7812a7c208f3ccd229b`
- libclang-cpp18_18.1.8-18+b1_amd64.deb: `0d6b06b620b83d6936a504af7617812eb3a778ccc77d643a80de266992bf3ec9`
- clang-18_18.1.8-18+b1_amd64.deb: `0476e0ebad77c0b91a1e3fd5344d79a185745703f954f44673cdf5ba7c88f800`

PoCL runs the **same production OpenCL kernel** through a CPU OpenCL driver. Its CPU topology discovery was configured with a synthetic 4-core, 2 GB test description because the managed environment lacks the sysfs topology directories. This is not a hardware benchmark; no real GPU or native Premiere host is implied. The deliberately selected `STATEMOTION_TEST_POCL=1` path passed driver self-certification, eight existing cases, same-size source/plan refresh, resize, mixed glow/zero-opacity passes, extreme inverse coordinates and invalid-plan refusal, with per-pixel error sum <1e-8. The CPU ICD and required physical GPU flags cannot be combined.

Reproduce on a compatible, authorized workstation that has a CPU OpenCL ICD installed:

```sh
g++ -std=c++17 -O2 -pthread -Isrc/statemotion/renderer -Isrc/statemotion/progress \
  -Isrc/statemotion/adobe -Ishared/generated src/statemotion/renderer/opencl_render_test.cpp \
  src/statemotion/renderer/transform_render.cpp src/statemotion/progress/progress_engine.cpp \
  src/statemotion/progress/easing.cpp -ldl -o build/parallel-render/opencl-test
STATEMOTION_TEST_POCL=1 build/parallel-render/opencl-test
# Physical GPU certification must use a different run:
STATEMOTION_REQUIRE_GPU=1 build/parallel-render/opencl-test
```

## Adobe GPU extension boundary / blockers

The current [Premiere GPU extension guide](https://ppro-plugins.docsforadobe.dev/gpu-effects-transitions/cuda-opencl-metal-opengl/) identifies CUDA and Metal as exposed compute frameworks and states that Premiere removed OpenCL support in 2021. Therefore the standalone OpenCL component should not be presented as a GPU-resident, native AMD Premiere filter. Existing official design research is in [005-gpu-cpu.md](005-gpu-cpu.md).

The [entry-point and fallback guide](https://ppro-plugins.docsforadobe.dev/gpu-effects-transitions/getting-started/) requires a supplementary GPU entry point, an available acceleration device and per-instance eligibility before rendering (no mid-render software handoff). The [callback documentation](https://ppro-plugins.docsforadobe.dev/gpu-effects-transitions/function-descriptions/) describes per-instance creation/disposal and GPU output matching input format. These are distinct from the existing software callback; the latter's whole-frame fallback protocol cannot simply be reused inside an opted-in GPU extension.

**Not implemented or verified:** Premiere GPU-filter entry-point registration, Windows CUDA Driver API / GPU-resident frames, Apple Metal backend and Mac native bundle, true AMD resident host GPU path, CUDA/Metal VRAM benchmarks, host GPU device removal, Premiere/AME load/scrub/export parity. This environment has neither Adobe SDK nor supported Windows/macOS graphics hardware. Do not fabricate SDK ABI or package a pretend GPU filter. The standalone OpenCL path requires physical AMD/NVIDIA GPU+ICD and Premiere validation even though actual CPU-ICD kernel math passed. A stalled/hung vendor driver can still block its own calls; runtime error recovery is not a guarantee against such hangs.

Next, on an authorized desktop with the official Premiere/After Effects SDK and GPU toolchain:

1. Build the SDK's original GPU sample and prove host creation/disposal/format/PPix ownership, using independently written StateMotion integration rather than copying commercial code.
2. Add supported CUDA on Windows and Metal on macOS through those verified headers and callbacks. Consume host-owned current-frame GPU buffers, reserve resources in instance creation, report unsupported parameter/format/device combinations before opt-in. Implement matching per-pixel coordinate, premultiplied alpha, crop, stroke, shadow, separable glow and ordered shutter accumulation.
3. Integrate license status once outside frame rendering and use identical reviewed watermark policy in every compute output; never request network during frame rendering.
4. Confirm current official docs on any newer AMD/DirectX extension support; if the API still exposes no applicable framework, explicitly ship the supported software/standalone path rather than claim resident GPU support.
5. Run the exact parity fixture plus randomized/premultiplied/HDR format probes on physical devices. Measure GPU time, upload/readback, memory and export independently at HD/4K/8K; run real Premiere and AME installation, reopen, seek, long export and multi-instance/device-loss tests before commercial release.

Khronos [OpenCL specification](https://registry.khronos.org/OpenCL/specs/unified/html/OpenCL_API.html) and [API header constants](https://github.com/KhronosGroup/OpenCL-Headers/blob/main/CL/cl.h) were checked for optional FP64, device limits, blocking commands and memory-object lifetime. No SDK or commercial plug-in code copied.
