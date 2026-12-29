# Preset acceptance

Run from the checkout root with Node 24+, a C++17 compiler, Python 3, FFmpeg and ffprobe. The video check requires libx264rgb, libx264 and ALAC.

```sh
node --experimental-transform-types tools/quality/verify-presets.ts --soft-exit-video
```

Omit the video option for the CPU library checks alone. Outputs are under `build/quality/`. Keep completed host acceptance records in a separate copy of the CSV. Each automated run regenerates a blank Premiere matrix.

## What the results measure

All 105 preset JSON files and corresponding TypeScript constants pass schema validation and round-trip serialization. The harness converts parameters with the production panel converter and builds C++ render inputs via the native adapters. For each sample it compares TypeScript linear and eased timing, checks repeated native CPU renders for determinism, verifies bounds and premultiplied alpha, then compares output against direct CPU transforms driven by TypeScript shutter progress. These paths share pixel math, so a shared rendering error could pass. The checks do not evaluate the UXP thumbnail pixels or Premiere codec and timing behavior.

The original 2,520 render samples remain in the matrix. The expanded total is 5,460 samples across 105 presets at 24000/1001, 24, 25, 30000/1001, 30, 50, 60000/1001 and 60 fps. Contexts include two-frame edits, longer clips, portrait 9:16, 4:5, square, 16:9, 21:9, and mismatched source/output dimensions. These are small synthetic images. Each preset gets 52 samples across eight contexts, not a cross product of rates and dimensions. Render tolerance remains 1e-6. The JSON report records per-preset maxima. Open `preset-visual-review.html` locally to inspect the strips beside their names and error metrics.

## Soft Exit

The shipped preset stores transform values and inherits Clip Start by default. Select Clip End, one second duration and zero delay for this scenario. The harness takes the shipped A and B states and uses those timing overrides. The renderer targets a five-second 640×360 clip at 30 fps. It compares the full image against the source through frame 120 (4 s), checks the center opacity against eased progress at every frame and requires strictly decreasing opacity during the fade. The 150-frame export ends at 149/30 s. Frame 150 at 5 s is the exclusive boundary, tested separately for exact zero RGBA and a pixel-identical view of the animated backing. The CSV records both samples. The silent MP4 is for viewing. Lossless H.264 RGB MOV files carry the diagnostic PCM sequence via ALAC on V2 and on the composite. This validates audio passthrough through the test encoding path only.

## Real Premiere verification required

Create a disposable 30 fps sequence, import V1-backing.mov and V2-foreground.mov with linked audio at time zero, and select V2. Apply Soft Exit once with the timing above. Compare the panel preview, Effect Controls instance count, A, B, intermediate opacity and first/last visible samples. Use a transparent export to check the foreground alpha independently of the clip disappearing at its out point. Observe V1 continuing after the cut. Check Undo, Redo, save/reopen and export with the panel closed in both Premiere and AME. Compare audio samples or decoded continuity and note codec-dependent changes. Repeat for every preset with its intended timing and inspect preview fidelity. Record each of the twelve Premiere fields in the CSV with an evidence path, exact binary hashes, host version, project settings and export settings. Every host field starts UNTESTED. No CPU or simulated bridge result should change it.
