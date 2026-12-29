# Native rendering audit

## P0 host evidence

The latest Windows host reports [retest](PREMIERE_RETEST_20261228.md) and [linked AV](PREMIERE_LINKED_AV_NATIVE_20261228.md) describe other binary hashes. Neither validates this checkout. The earlier maximum RGB difference of 120, mean 0.6368 and 3.5986% of pixels exceeding 8 remain a failed identity comparison. The historical record says every input pixel had nonzero alpha. The zero-alpha defect below therefore cannot explain that result. The original BMP pair and diagnostic worlds were unavailable here. Keep the original thresholds.

The old adapter converted even an unmodified straight BGRA pixel through premultiplied doubles. RGB stored under zero alpha became zero. A deterministic 1080p source reproduced 24,588 differing bytes, exclusively hidden RGB. Neutral same-format renders now copy active bytes directly with no resampling, retaining padding, handling signed rows and staging overlapping images. Every shutter sample must be identity with full opacity. A watermark decision or any unsupported match falls back to the full renderer. No effect, parameter ID or preset changes were made.

On a disposable authorized Windows session, capture the actual module path and SHA-256, format labels and dimensions. Enable developer diagnostics and compare bypass and enabled BMP exports from the identical paused playhead. For neutral frames, `stage=identity-byte-copy result=0` records a byte comparison after copying. A mismatch during the copy fails the render. For an in-place no-op there are no writes. If the comparison passes but BMP differs, examine conversion outside the effect boundary with calibrated RGB and YUV sources and matched color settings. If that stage is missing, check the evaluated plan, input and output formats, licensing and effective shutter samples first. The result does not establish conversion behavior outside the callback. Use a moving preset to exercise backend diagnostics.

## Measured SDK-free performance

Linux x86-64 Intel Xeon Platinum 8573C, four CPU cores of cgroup quota, GCC 14.2.0, C++17 -O3, four requested workers. Median of three warm runs. Peak process RSS and aggregate CPU percentage include setup and verification via Linux wait4. Other engineering tasks shared this CPU, so timings are indicative. Each fixture ran as a separate process.

|Transform|Serial ms|Parallel ms|Workers used|Peak MiB|Process CPU %|Max digest error|
|---|---:|---:|---:|---:|---:|---:|
|1280x720|66.762|35.753|3|32.1|141.7|0.000000e+00|
|1920x1080|176.485|68.777|4|67.2|147.3|0.000000e+00|
|2560x1440|334.670|145.686|4|116.4|160.7|0.000000e+00|
|3840x2160|826.663|355.055|4|256.8|158.4|0.000000e+00|
|7680x4320|2762.138|1852.026|4|1016.2|155.8|0.000000e+00|

The synthetic transform sampler computes a procedural image for each tap. It measures the existing transform core before the optimization. That core is unchanged. It excludes world conversion, Adobe overhead, GPU and I/O. 1080p timing exceeded the 30 fps frame budget on this workload.

|Neutral BGRA|Previous ms|Exact ms|Previous peak MiB|Exact peak MiB|Exact CPU %|Previous changed bytes|Exact changed bytes|
|---|---:|---:|---:|---:|---:|---:|---:|
|1280x720|71.440|0.370|64.9|8.6|99.0|10926|0|
|1920x1080|161.962|2.259|143.9|17.5|96.4|24588|0|
|2560x1440|342.343|5.087|254.7|29.6|96.8|43713|0|
|3840x2160|1620.264|14.438|571.1|64.9|98.8|98352|0|
|7680x4320|6794.809|51.837|2279.7|254.6|98.8|393411|0|

The neutral fixture includes decode/render/encode versus equivalent raw copy, one warmup and all bytes checked each iteration. No host, export or live GPU timings are inferred. Reproduce from repository root using these commands and each width/height above.

```sh
g++ -O3 -std=c++17 -pthread -Isrc/statemotion/renderer tools/bench-parallel-render.cpp src/statemotion/renderer/transform_render.cpp -o /tmp/transform-bench
g++ -O3 -std=c++17 -pthread -Isrc/statemotion/renderer -Isrc/statemotion/adobe -Isrc/statemotion/progress -Ishared/generated tools/quality/identity-benchmark.cpp src/statemotion/renderer/transform_render.cpp src/statemotion/progress/easing.cpp src/statemotion/progress/progress_engine.cpp -o /tmp/identity-bench
/tmp/transform-bench 1920 1080 4 3 transform
/tmp/identity-bench 1920 1080 previous
/tmp/identity-bench 1920 1080 exact
```

## Validation and remaining risks

ASan and UBSan passed world layout, frame sampling and parallel CPU tests. Coverage includes signed and padded strides, unaligned rows, overlap, channel order, zero-alpha RGB, shutter motion and concurrent caller failures. CUDA now retires unhealthy buffers and contexts after failures and defers retries for ten seconds. Missing-driver fallback, retry suppression and reset passed under sanitizers. Host-compiled CUDA math passed. Physical CUDA execution reported driver/device unavailable. The standalone CUDA and OpenCL paths transfer host pixels and do not implement Premiere GPU surface interoperability. Driver recovery on real hardware remains required.

The Windows compiler, installed SDK, signed production license, Adobe host, hardware and paired host images are absent. P0 tests include genuine render callbacks, clean versus watermarked identity and original BMP thresholds. P1 checks include cancellation, non-square pixel aspect ratios, downsample handling, orientation, alpha and preview/export color parity. The explicit generic 16-bit and float adapters do not establish high-depth Premiere support. Do not enable those capabilities on this evidence.

## References checked

- [Adobe effect world and row bytes](https://ae-plugins.docsforadobe.dev/effect-basics/PF_EffectWorld/)
- [Premiere and AE effect pixel formats](https://ae-plugins.docsforadobe.dev/ppro/bigger-differences/)
- [Premiere channel ordering and render pipeline conversion](https://ppro-plugins.docsforadobe.dev/universals/pixel-formats-and-color-spaces/)
- [Premiere GPU integration requirements](https://ppro-plugins.docsforadobe.dev/gpu-effects-transitions/gpu-effects-transitions/)
- [AE interrupt callbacks](https://ae-plugins.docsforadobe.dev/effect-details/interaction-callback-functions/)

## Opaque foreground optimization

CPU and shared OpenCL/CUDA compositing elide hidden background contributions at exactly 1.0 alpha. Near-opaque samples still use the original pipeline. The identity shader reads one pixel directly. Unmasked transforms without strokes bypass the rounded-distance calculation. The maximum software shadow kernel is 11 by 11, so the opaque branch avoids up to 121 transformed alpha lookups per output sample. This is an operation count, not a hardware timing measurement.

The effect renderer test counts reads with plain and styled shadows. The device test checks an opaque field with a translucent hole across two shutter samples. Regenerate the embedded shader using tools/cuda_kernel.py with NVRTC and run the device tests separately on real adapters. CPU OpenCL and CUDA arithmetic emulation cannot certify hardware playback.
