# Known issues and genuine prerequisites
- Windows existing installed StateMotion.aex differs from prior tested build. Preserve existing plugin; final exact candidate must be validated rather than attributing old plugin results.
- Premiere installed 26.0.2; production panel manifest 26.3; Hybrid native addon documented 26.2+. Any 26.0 JS-only diagnostic profile is internal, not a supported full commercial runtime. UDT and AME absent in standard app paths.
- Source-time layer checkout cannot be assumed to preserve upstream effects; Manual Progress is sampled separately with balanced API calls, not source footage temporal resampling.
- Software callback OpenCL is not Adobe GPU integration. Dedicated Premiere GPU SDK, CUDA/Metal, supported OS/hardware required.
- Legacy shadow softness above 5px clipped; do not silently alter existing saved looks; corrected range requires versioned migration and parity/host tests.
- Advanced arbitrary curves and independent timing apply only through verified compatible native-keyframe workflows; do not silently change the 72 existing IDs.
- Full production licenses require actual Windows OpenSSL x64 dev distribution, release public pin, service origin, UXP Hybrid SDK; private keys excluded.
- Real installer requires UDT-produced CCX plus candidate-bound Windows artifact hashes and valid runtime dependencies, not renamed zip.
- No claim of real host playback, export, save/reopen or customer installation until evidence obtained.
