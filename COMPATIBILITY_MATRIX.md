# Feature and compatibility matrix

Source `e8e0b36`. Each runtime column describes the evidence still needed. No customer configuration is certified.

| Feature | Verified scope or implementation | Remaining runtime evidence |
|---|---|---|
| Effect and contract | C++17, PiPL and SDK adapter source, revision 6 with 72 parameters, legacy checks | x64 AEX discovery, real world formats and old projects |
| Preset library | 105 original presets, thumbnails, size, search, categories, favorites, recent, collections, custom creation, management and portable files | Actual UXP storage, performance, visual match and errors |
| Selection and editing | Simulated project and sequence detection, linked A/V, effect insertion, multiple instances, offline and stale selection guards | All host transactions, locks, cancellation, nesting, switching, reload and persistence |
| Canvas | State A/B, move, pivot compensation, scale and rotation handles, numeric controls, guides and precision keys | Docking, focus, refresh and footage accuracy in Premiere |
| Timing and motion | Automatic timing math, Bézier editing, spring, bounce, anticipation, overshoot, opacity, fades, slides and zooms | Host time bases, actual default endpoints and user edits |
| Compositing | CPU transform, crop, style, mask, blur and alpha tests, exact neutral copy | Preview, export, HDR, color conversion, downsampling and non-square pixels |
| Playback | CPU fallback, threaded sampling, optional host-buffer OpenCL and CUDA code | Physical devices, driver recovery, performance and stress. No GPU-resident or Metal claim |
| Diagnostics and licensing | Status UI, local service, signed leases, trial, revocation, activation helper and synthetic checkout | OS credential store, actual commercial bridge, merchant, expiry and watermark during exports |
| Distribution | Offline Adobe tooling packaged two distinct CCXs. Setup source and isolated file tests | Adobe SDK compile, elevation, panel consent, signing, upgrade, removal and recovery |
| End user workflow | Select video, preview and apply, then adjust in Manage | Real one-tap confirmation, native synchronization, audio and export |
| OS and hosts | Debian x64 for engineering only. Windows x64 Premiere 26.3+ target. 26.0.2 separate internal QA | Test matching Media Encoder and Creative Cloud versions. Mac unsupported |
| Display | Chromium widths 260–1200, emulated 100/125/150/200 percent | Windows docked and floating modes at each scale |

## Host execution grid

All combinations remain untested on this candidate. Record actual sequence, project, codec, encoder, GPU, driver, effect state and hashes with each result. Document unsupported combinations explicitly.

- Cover 720p, 1080p, 1440p, 4K and 8K. Include 16:9, 9:16, square, 4:5 and ultrawide at 23.976, 24, 25, 29.97, 30, 50, 59.94 and 60 fps.
- Exercise H.264, HEVC, ProRes, DNxHR, PNG, JPEG and transparent footage. Check 8-bit and available high-depth paths separately.
- Run Render In to Out, direct and queued exports, hardware and software encoding, alpha, proxy, nested, adjustment, trimmed, reversed, speed-changed, multiple clips and stacked effects. Repeat after project and app restart with panel closed.
- Retain bypass controls, lossless frame and alpha samples, audio comparisons, scrub and Undo loops, CPU and GPU usage, peak RAM and VRAM, dropped frames, per-frame time and wall clock export duration. Use the [host inputs](docs/releases/commercial-qa-host-inputs.md) and [individual acceptance protocol](docs/production/preset-acceptance.md).
