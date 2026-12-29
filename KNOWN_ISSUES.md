# Known issues and genuine prerequisites

## Current blockers e8e0b36

- P0. Historical visible identity failed at 120 maximum channel difference against a limit of 12. Exact neutral copying fixes a separate transparent RGB defect. Reproduce inside Premiere.
- P0. No signed Windows build or current live host evidence. Manually inspect renamed effects and nonstandard plugin paths. Do not replace any personal installation with the QA profile.
- P0. Real payment, activation, recovery, offline lease, refunds, signed update and clean installation remain unverified. Launching Creative Cloud still requires user consent and the production helper needs separate verification.
- P1. CPU transforms missed the 30 fps target in the synthetic 1080p test. Cold UI startup sometimes exceeded one second. GPU driver performance, project stability, Windows scaling and queued export remain unknown.
- P1. Check the [release checklist](PRODUCTION_CHECKLIST.md) and [review material](docs/marketplace/README.md). The packager uses deprecated transitive glob and inflight releases despite zero advisories in this audit. A host without file size metadata only permits a post-read size check.

## Historical record

- Windows existing installed StateMotion.aex differs from prior tested build. Preserve existing plugin; final exact candidate must be validated rather than attributing old plugin results.
- Premiere installed 26.0.2; production panel manifest 26.3; Hybrid native addon documented 26.2+. Any 26.0 JS-only diagnostic profile is internal, not a supported full commercial runtime. UDT and AME absent in standard app paths.
- Source-time layer checkout cannot be assumed to preserve upstream effects; Manual Progress is sampled separately with balanced API calls, not source footage temporal resampling.
- Software callback OpenCL is not Adobe GPU integration. Dedicated Premiere GPU SDK, CUDA/Metal, supported OS/hardware required.
- Legacy shadow softness above 5px clipped; do not silently alter existing saved looks; corrected range requires versioned migration and parity/host tests.
- Advanced arbitrary curves and independent timing apply only through verified compatible native-keyframe workflows; do not silently change the 72 existing IDs.
- Full production licenses require actual Windows OpenSSL x64 dev distribution, release public pin, service origin, UXP Hybrid SDK; private keys excluded.
- Real installer requires UDT-produced CCX plus candidate-bound Windows artifact hashes and valid runtime dependencies, not renamed zip.
- No claim of real host playback, export, save/reopen or customer installation until evidence obtained.
- **Actual critical blocker:** the prior exact Windows candidate 0035430 discovered/registered but rendered completely black in Premiere 26.0.2; bypass export was nonblack. Original plugin restored by hash. New host-format source candidate is not yet Windows-compiled or host-verified; do not claim repair until real same-frame and motion/alpha export checks pass.
- Internal 26.0.2 JavaScript QA profile is separately staged, not a supported commercial extension. Actual Adobe UDT is required to test it. The existing installed panel is unrelated.
