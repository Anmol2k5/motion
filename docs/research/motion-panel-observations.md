# Premiere panel workflow observations

[Public demo and overview](https://www.jakeinmotion.com/motion-state)

The interactive web demo uses an embedded document with its own source selector and playback stage. The public UI exposes hover previews, optional continuous playback, drag controls and state copy commands. The Premiere walkthrough shows a separate Program Monitor. Keep demo-only source controls out of the preset grid. The public page does not establish how the native renderer or host transactions work.

## Video review

Both streams run at 30 fps. The visual pass measured mean absolute changes in luminance between adjacent frames at 240 × 136 across 1,467 promo frames and 16,286 overview frames. Contact sheets sampled the promo every two seconds and the overview every ten seconds. Selected panel crops were inspected at higher resolution. Frame differences detect movement and cuts, including presenter motion. They do not identify individual clicks.

| Video time | Frame (zero-based) | Visible workflow |
| --- | ---: | --- |
| Promo 00:07 | 210 | Two endpoints illustrate a position and shape change. |
| Overview 03:35 | 6450 | Effect Controls shows a curve with two handles above motion blur settings. |
| Overview 06:35 | 11850 | Presets tab shows a category sidebar, search, sort and thumbnail grid. |
| Overview 07:05 | 12750 | Picture-in-picture thumbnails show both destination and size. |
| Overview 07:35 | 13650 | Manage combines playback, selective copy and paste, timing and easing. |
| Overview 08:25 | 15150 | Batch controls report six matches and separate selection from update. |

## StateMotion comparison and acceptance checks

| Workflow | Current implementation | Check in Premiere |
| --- | --- | --- |
| Browse | 105 independent presets, search, favorites, collections, adjustable grid, hover and list transport | Test dock resizing and application to multiple selected clips |
| Manage | Sample playback, drag at either endpoint, paired controls, transition graph, per-group paste | Verify position units, undo after a drag, live clip selection and effect updates |
| Timing | Seven modes, three alignments, Bézier, spring, bounce with variable hang | Check clip trims, reverse, hold, motion blur and export |
| Appearance | CPU crop, rounded corners, stroke, glow, shadows and shutter sampling | Compare alpha edges and colors on several footage sizes |
| Batch | Search active video tracks for compatible settings within numeric tolerance, select and update | Check track-item identity, changed selections, locked tracks, undo and partial failure |
| Preset storage | Dedicated Organize tab, capture and import/export | Test persistence after restarting Premiere |

The example in Manage uses an original vector scene. Its styling assumes a 1920 × 1080 source. It cannot show actual clip pixels, native motion blur or an exact export. The custom graph uses bounded Bézier controls. Revision 6 adds anticipation and overshoot, a separate sampled sequence view and OpenCL rendering. The native Effect Controls graph, live host validation and physical GPU performance testing remain open. The preset names, motion values and branding are independent.
