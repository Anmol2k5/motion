# StateMotion panel verification

This pass covers the built full panel in Chromium 156 on Debian x64, running on a shared Intel Xeon Platinum 8573C VM. The browser uses an in-memory Premiere API fixture and software rendering. Measurements do not establish production UXP latency, native rendering performance or Windows compatibility.

## Editor changes

- Select State A or B, then Scale or Rotate. The square or round handle follows the drag. The pivot and guides stay visible even at zero opacity. Escape discards the draft. Release commits one validated edit.
- Focus the canvas with Tab. Arrow keys adjust Move and Anchor by one illustrative canvas unit, Rotate by one degree or Scale by one percent of current scale. Alt multiplies by 0.1 and Shift by 10. Position compensation keeps the artwork stationary during anchor edits. The status line and accessible name report draft values.
- The transition percentage units stay with their sliders. The live frame test now waits up to two seconds for the frame count to advance after changing overshoot. A fixed 100 ms sleep had produced a failure during concurrent browser tests.

## Reproduction

Run from the repository root, in order, with Chromium available.

```sh
npm --prefix src/statemotion/panel run typecheck
npm --prefix src/statemotion/panel run build
node tools/browser-smoke.mjs --layout-matrix
node tools/ui-parity-one-tap-browser.mjs
```

Each run writes screenshots and JSON under build/browser-smoke and build/ui-parity-one-tap. Run only one instance of each script at a time.

## Observations

- 63/63 layout checks passed across seven views at 260, 320, 360, 420, 480, 640, 775, 900 and 1200 CSS pixels. The 660 × 820 inspector passed handle visibility and horizontal overflow checks at emulated device pixel ratios 1, 1.25, 1.5 and 2.
- 105/105 cards each produced one effect and one transaction on fresh simulated linked selections. Both states' opacity and scale were checked. No audio chain was read. Reapply, audio-only rejection and preview isolation also passed.
- The final run measured 921.1 ms from navigation to 105 cards in the DOM. A concurrent run measured 1292.4 ms. Startup can exceed the one-second goal. The Disappear search reached the filtered DOM in 18.8 ms. Click to observed receipt and enabled controls was 33.8 ms median, 77.7 ms p95 and 129.2 ms maximum over 105 clicks. Receipt and search detection poll at 30 ms intervals. These timings exclude actual host work, display latency and playback.
- Before release, repeat with a signed panel in Premiere, docked and floating, at all four Windows display scales. Check focus, shortcuts, drag cancellation, actual sequence refresh, Undo, export and project reopen. Confirm performance targets with representative footage on supported hardware.
