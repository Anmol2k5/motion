# StateMotion Keys 0.3.0

Experimental UXP extension for English Premiere Pro 26+. Double-click StateMotion-Keys.ccx in Creative Cloud Desktop. The ZIP contains the same unpacked files for Adobe UXP Developer Tool (Add Plugin, select manifest.json, then Load). No external runtime, license helper or native effect is needed.

Use a disposable project. Select one forward, normal-speed video clip with uniform scale, open StateMotion Keys and search for Gentle Push, select its tile and press Apply preset. At 100% base scale expect 95% to 105% in Motion > Scale. The duration buttons override the preset timing. Properties already animated are refused. Two Premiere undo operations revert a successful write. If a write fails check Effect Controls and history before undoing. Use a fresh clip to test other presets.

57 presets use built-in Motion and Opacity. Long moves use at most 181 keys per property. Adobe interpolation and coordinate systems may affect results. The custom renderer, masks, glow, shadows, independent X/Y scaling and motion blur are excluded. The CCX is an unsigned development package. Tested using a simulated Premiere API, real installation and playback have not been verified.

Rebuild with esbuild on PATH from the panel dependencies. Run python3 build.py then esbuild test.js --bundle --platform=node --outfile=check.cjs and node check.cjs.

The Presets tab supports hover previews, local favorites, search and thumbnail sizes. Manage plays a sample and stores timing/easing variations locally. These variations cannot edit previously written keys. In compact layouts use the menu beside All Presets to open the library. Test the UI with python3 smoke.py using Playwright and Chromium.
