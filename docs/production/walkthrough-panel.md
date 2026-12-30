# StateMotion panel comparison

[Premiere walkthrough on the reference site](https://www.jakeinmotion.com/motion-state). The local 1920 × 1080, 30 fps video ran for 542.87 seconds. Decoded 16,286 frames, measured successive grayscale differences at 256 × 144, reviewed 109 five-second samples and inspected selected full-resolution crops. Times are approximate. This is a visual review. It does not infer SDK calls or internal implementation from pixels.

| Time | Observed workflow | Implementation and boundary |
|---|---|---|
| 0:00–1:40 | Locate the native effect, inspect controls and zoom a selected shot | Premiere owns the Effects browser, Effect Controls, timeline and Program Monitor. The UXP panel cannot supply the native binary. |
| 1:40–3:20 | Transition timing, playback and native settings | Manage exposes duration, delay, alignment and mode. Native playback needs a host test. |
| 3:20–4:30 | Graph editing and shaped response including bounce | Easing graph and curve tools are available. Exact host response is unverified. |
| 4:30–5:45 | Shrink and reposition footage over a screen recording | A/B transforms and corner presets use the existing StateMotion data. |
| 5:45–6:30 | Circular crop, colored stroke and shadow | Mask, stroke and shadow settings are available. The small sample is illustrative. |
| 6:30–6:55 | Switch to the panel and browse preset groups | Two primary tabs, menu, library rail, search, grouped cards, sorting, capture and thumbnail sizing. |
| 6:55–7:15 | Browse Picture in Picture and apply to the selected clip | 16 original PIP presets. At 7:03 the reference is scrolled near the bottom. StateMotion opens the folder at the top. The demo's left/right third presets and exact names are not in this set. |
| 7:15–7:40 | Manage preview, copy settings, inspect paired crop values | Preview and transfer tools share a top row. Parameter rows have reset, A to B, swap and B to A buttons. |
| 7:40–8:20 | Change clips and paste settings | Selection and paste use the existing host adapter. No real timeline or activation was exercised here. |
| 8:20–9:03 | Change preview size, find matching clips and update a batch | Drag the divider vertically, use Up and Down, or double-click to reset. Batch Update displays the match count. |

## Reproduction

Run the panel build, then run `node tools/ui-parity-one-tap-browser.mjs` and `node tools/browser-smoke.mjs --layout-matrix`. The browser fixture checks two primary tabs, the options menu, two columns at 454 and 660 px, full Picture in Picture heading, visible slider and 105 simulated applications. Chromium is not Premiere UXP. Separate native loading, actual rendering and export checks remain open.

The compact sidebar groups existing presets into eight browsing categories. Counts come from actual membership. Preset IDs, stored names, effect parameters and the library total are unchanged. Hover for playback, click to apply, or open the menu for list view and detailed scrubbing. The menu also exposes Curves, Timeline, Organize, About, License and animation modes. Manage uses an illustrative playback preview with Refresh, Play, Loop and scrubbing. The live sequence toggle, canvas toolbar, quick state actions and Clip Actions are removed. Copy groups are Transform, Crop, Stroke and Shadow. Transition and Anchor have separate paste buttons. The browser screenshots contain original sample artwork.

## Manage control checks

Ease Out and Ease In each set one handle of the native cubic Bezier curve. Each reset restores just that handle. The named shapes approximate the walkthrough using StateMotion coordinates. A free edit can show Custom. Symmetrical Crop links left with right and top with bottom independently for each state. Enabling the link takes left and top as the starting values. The effect stores the resulting edges. Refreshing or switching clips clears the link.

The browser fixture dispatches changes to 73 fields across 69 editable parameters, including conditional fields. It checks readback after refresh, tests 69 A/B routes with differing source and target values and checks transactions for 69 individual resets. The panel suite covers retaining Batch Update matches across a reset and rejecting stale edits. These checks use a simulated host. Verify pointer and keyboard access, UXP rendering, actual Premiere Undo and rendered pixels on Windows before release.

## Crop framing and Picture in Picture

In Manage, open Crop & Mask. Crop both horizontal edges by 20% and leave Symmetrical Crop unlinked. Set Content Offset X to 5%. The left and right values become 15% and 25%. The anchor moves by five percentage points in source space so the visible rectangle stays fixed. Y works the same way. Offset is derived from the crop edges, so asymmetric crops already show a value. Reset centers that axis pair within the source. The offset arrows preserve the destination crop size and refuse transfers that would reveal missing source pixels. Each copy, swap or reset uses at most one undo transaction. These controls share the existing crop and anchor fields. Include both when transferring a complete framing setup.

The 16 built-in Picture in Picture cards use a 16:9 sample, including animated mask size, corner radius and border width. Try searching for "pip upper right circle" or "bottom left rounded". The two additional speaker strips are separate files under presets/thirds. Use the panel menu, Organize, Import preset for each file. They enter from outside the picture and occupy the left or right third of a matching full-frame source. They do not replace any of the 105 bundled IDs. Their import and endpoint tests are separate from the bundled RGB reference set.

## Docked Manage controls

At 440 px and wider the preview and transfer controls share a row. In docks at least 550 px high the parameters scroll independently. On narrow docks, the preview and transfer controls stack and all A/B routes stay available. Drag the divider vertically to resize the preview between 28% and 62% of the row. The keyboard supports Up, Down, Home, End and Enter to reset.

Position uses sequence pixels when Premiere provides a valid frame size. Otherwise the panel shows percentages. Anchor Point adjusts both anchors and positions in a single transaction to preserve endpoint placement for square-pixel clips sized to the sequence. For mismatched source dimensions or non-square pixels, check placement in the Program Monitor. Changing anchors can change the path between endpoints. Edit raw A/B anchors separately for custom pivots.

Equal scale axes share one Scale row by default. Click its label to reveal separate X and Y rows. Unequal values always open separately. Match the axes in each state to link them again. Clipboard text shows the source name when available, only in the running panel.

The preview uses original sample artwork with the sequence aspect ratio and a synthetic sample duration. It shows transform, opacity, crop geometry, gradient cycling and illustrative styles. Native shutter integration, exact glow and shadow kernels, source footage, and host playback timing still require Premiere review. Chromium screenshots show simulated host data.
