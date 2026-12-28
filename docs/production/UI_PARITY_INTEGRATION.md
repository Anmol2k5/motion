# StateMotion demo-workflow UI integration (local only)

Base: `a36a6cdf0f31d71d77aef01153f35e8fcd71278f` (functional checkpoint `1d76ebf070b85a9a715f15a3b0dd5d02dfe4abf0`). Branch: `local/statemotion-ui-parity`. This is an original clean-room interface based on observed public workflow concepts, not a clone of another vendor UI or its assets. No remote publication or additional native installation is part of this phase.

## Six workstreams integrated

| Area | Implementation |
| --- | --- |
| Panel visual system | Original graphite/violet responsive editor, narrow accessible tab strip, visible selection and status, compact preset tiles, wide category rail, readable A/B distinction; existing controls retained. |
| State canvas | Independent parameter-driven A/B endpoint thumbnails; actual sample path, pivot, edit outline and position guides; keyboard and grouped drag operations; live sequence sample explicitly distinguished from illustrative artwork. Invisible endpoint remains editable. |
| Preset library | All 105 original presets, 57 keyframe-compatible choices, query/favorites/categories, Disappear derives matches from actual directional opacity values, one-click apply to exact freshly read video IDs, preview stays nonwriting, safe refusal and duplicate action prevention. |
| Timing and easing | Duration/delay-based sample elapsed time, A/B transports, accessible curve editing with response shape, advanced curve scrub and play/pause, lifecycle-safe cancellation. |
| Navigation and editing | Header shows actual selected-video state after appropriate interaction, no implicit host read for independent views; last operation and edit action; persistent sections, important state/transition/transform tools beside canvas, explicit capture cancel/save result. |
| Independent QA | Exact locked dependency set, test fixtures through production TypeScript and actual Chromium DOM with synthetic Adobe SDK surface; real screenshots and build/verification receipts retained locally. See UI_PARITY_QA.md for measured integrated results. |

## Preserve compatibility and distinguish evidence

The native Adobe effect, shared revision 6 contract, 72 parameter IDs, all 105 bundled preset files, and production manifest are unchanged. Legacy source compatibility remains checked separately. The verified installed development AEX and earlier real linked-A/V native Soft Exit exports are in the adjacent Windows QA folder; the exported 120 frames and stereo audio were independently decoded. That earlier test manually set the native A/B parameters. It was not a panel card click. Browser/DOM fixture success is never Premiere host certification.

## Real Premiere acceptance gate (not completed by browser testing)

1. Owner installs Adobe UXP Developer Tool and enables Developer Mode using the official host workflow. The installed Premiere 26.0.2 is below the production 26.3+ minimum; the separately staged 26.0.2 lab is an internal experimental development profile, no addon/network, not a customer CCX. Do not modify the production manifest or manually copy into protected installed UXP folders.
2. Load *the newly generated* local internal profile manifest via UDT on a disposable project. Verify the panel title and its internal warning, not the old StateMotion Keys panel. Check actual native build identity and read-only host capability report.
3. Use the synthetic linked video/audio fixture. Check no-selection, select video+audio, apply Soft Exit with one click and inspect actual native A/B/timing, playback and black end frame after intended fade; verify linked audio unchanged. Apply Quiet Fade and directional exit with clip-end alignment; test trim, multiple clips/instances, undo, redo, save/reopen and actual Premiere exports. Test all 105 where feasible.
4. Validate docking/resizing, preset hover/play/scrub, editing state A/B through canvas and numeric fields, and host undo after grouped writes. Capture real Premiere screenshots and exports rather than substitute browser images.
5. Commercial release still requires compatible supported host + official CCX packaging, licensing infrastructure and signed native binary/installer, clean install/upgrade/uninstall, real render/Media Encoder validation and final regression. No commercial-readiness claim from this local UI development stage.
