# Windows Premiere test build

The private source kit requires Git, Python 3.10+, Node 24 with npm, VS 2022 Desktop C++ v143, the Windows SDK and the licensed Adobe Effect SDK. Keep the extracted folder path short. Use a disposable Windows installation with no previous StateMotion copies. Do not change or delete existing plug-ins to force the test through.

1. Set STATEMOTION_SDK to the SDK directory containing Examples. Run Build-26.0.2-QA.cmd on Premiere 26.0.2 or Build-26.3.cmd on 26.3+. In a repository checkout use Build-StateMotion.cmd with --qa-2602 or without it respectively. Allow npm to resolve the pinned build dependencies.
2. Keep the printed build folder intact under source/dist/windows. Close Adobe hosts. Run setup/StateMotion-Setup.exe and complete the Creative Cloud prompt. This is an unsigned development build. The separate panel CCX alone cannot load a native effect.
3. Close Premiere and run Check-Premiere.cmd in that build folder. If needed drag the installed Adobe Premiere Pro.exe onto the script. Use a new project with fixtures/opaque-1080p24.mp4. Select a clip and apply Gentle Push once from Window > UXP Plugins. Play, undo, redo, export and quit. The probe checks the running module hash and nonblank input, rendered pixels and decoded output buffer on CPU. It checks only a limited initial set of frames. Use a separate session for intentionally transparent effects. A passing probe does not establish that Undo or the export worked.
4. In separate disposable projects verify the full preset matrix in preset-acceptance.csv. Check audio linkage, readback, existing effect reuse, Undo/Redo, playback, project reopen and Premiere/Media Encoder exports. Compare matched bypass and enabled exports with qa/compare_host_exports.py. Check the historical black-frame regression with the signed-stride and alpha fixtures. Keep original exports and crash logs with the exact build receipts.

## Offline regression

Build the panel and run the following from the repository root using Node 24, Chromium, FFmpeg and a C++17 compiler.

```
node tools/ui-parity-one-tap-browser.mjs
node --experimental-transform-types tools/quality/verify-presets.ts --panel-writes --footage path/to/video.mp4
```

The browser fixture uses simulated Premiere actions. It reverses and reapplies each action group and records the resulting 69 editable values for each preset. The CPU harness checks them against the source presets, including color and point conversions. Seven 160 × 90 source frames sampled at 2 fps are used per preset in the 3.5 second context. Raw premultiplied RGBA bytes are round-tripped through FFV1, without audio. The source and output samples are temporary. The report in build/quality contains hashes and counts. These checks leave the Premiere columns untested.
