# Independent QA review

**Commercial release blocked.** The Linux checks below exercise local code and synthetic hosts. No Windows Premiere session, Adobe SDK build, physical GPU or signed customer installer was available to this reviewer.

## Repeated checks

At local commit `187ceb2`, a clean source export of `src/statemotion`, `shared` and `qa` reproduced the native regression and host receipt results. This covers the SDK-free subset only.

- GCC C++17 with AddressSanitizer and UndefinedBehaviorSanitizer passed 576 new identity cases plus 240 guarded conversion and render cases. An independent snapshot models overlapping worlds, different pitches, both stride signs, both row orientations, ARGB and BGRA, straight and premultiplied alpha, and 8-bit, 16-bit and float samples. Each case compares the entire allocation including padding. A non-neutral middle temporal sample must reject the fast path and leave every byte unchanged.
- Node 24 ran `qa/host-acceptance.test.mjs`. The receipt validator now rejects array-valued statuses and commit IDs as well as peak RAM below a recorded sample. The synthetic 45-check matrix cannot authorize release. Matching hashes attest to artifact identity only. Operators must inspect actual logs and renders.
- In the working tree, `python3 -B -m unittest discover -s qa` passed 26 tests. Panel fixtures `linkedSelection.test.ts`, `uxpHost.test.ts` and `presetOneTap.test.ts` passed via Node with `--experimental-transform-types`. These simulate 105 single-video and 105 linked A/V applications, audio-only refusal, stale selection, host refusal, offline clips and retry.

## Outstanding checks on a single signed candidate

1. Repeat [the historical Premiere comparison](PREMIERE_RETEST_20261228.md) with loaded module path and hash recorded. Prior strict identity failed with maximum channel error 120 against a limit of 12. Raw-byte preservation cannot establish parity after Adobe color processing. Compare the same frame and settings against bypass, capture input/output diagnostics and retain unchanged thresholds. Verify automatic A/B timing separately at clip start, midpoint and end after trims.
2. On clean Windows without developer dependencies, install the bundled effect and panel, check for duplicate loaded effects and verify license activation. On the supported Premiere 26.3+ host test discovery, panel launch, linked audio, locked tracks, multi-clip edits, Undo/Redo, scrubbing, playback, restart and saved-project persistence. Confirm actual audio remains unchanged on export.
3. Compare direct Premiere and Media Encoder exports across CPU and physical GPU configurations. Retain actual backend and recovery evidence, including licensing and watermark checks. Test upgrade and uninstall on the same machine. Keep the release blocked until evidence and all required defects have been reviewed.
