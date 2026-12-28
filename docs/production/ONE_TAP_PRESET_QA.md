# One-tap clip preset acceptance

## Current cloud evidence (not actual Premiere UXP)
The production panel's card-click path was tested on the post-host-retest source 46e4ead. The new `presetOneTap.test.ts` drives the same production panel bootstrap, real `PremiereAdapter` and real `UxpHostBridge` against a synthetic Premiere component/transaction API. All 105 original cards were clicked once against a fresh selected clip, each attaching exactly one native effect and committing one locked transaction containing all creative parameters; native values were independently checked. A click without a selection created no component/action. A second preset on the same clip reused the native instance and reset previous values.

All 67 panel suites passed and TypeScript checked. The separate original renderer oracle re-executed 2,520 native CPU scenarios, 105 presets. Soft Exit and Drift Away were visible in 14 of 24 samples; the other samples were fully transparent. Dissolve to Right was visible in 20 of 24. These test synthetic frames and the real production C++ renderer, not real Adobe playback or one-tap host writes.

There is no exact bundled name "Disappear": Soft Exit is the existing 100% → 0% opacity and 100% → 90% scale effect. Drift Away and Dissolve to Right also disappear with motion; the latter aligns its 0.48-second transition to the clip end. Quiet Fade and Center Bloom are complementary appearances. Do not rename legacy presets or change IDs just to match an informal name. Full effect preset mode is one-click; native-keyframe mode intentionally asks for reviewed timeline application.

## Real-host checklist (owner PC was offline)
- The earlier candidate's actual native XY movement, undo and redo passed; the real UXP panel was never loaded. The installed older StateMotion Keys panel is not the latest product.
- Production panel minimum is Premiere 26.3.0; detected owner's 26.0.2 can only use the separate isolated internal JS QA stage with official UXP Developer Tool and supported development mode. Actual host API compatibility is unknown. UDT was not found in usual locations in prior check; owner may need to obtain it with consent. No downgrade of production manifest. No installation or settings changes while the owner is unavailable.
- Use only the disposable synthetic project, backup both original plugin copies separately and identify the actual module path+SHA in the Premiere process; safely restore all swapped original bytes on close.
- Load the exact isolated internal panel via UDT, verify its conspicuous name/QA heading and capability report (or use a supported 26.3+ production panel).
- Start with an ordinary selected fresh clip and no StateMotion instance. Click Soft Exit once. Inspect the actual effect chain and 100→0 opacity and 100→90 scale (native values) without manual entry. Check one undo operation, no duplicate effect, preview from start through mid and end, and actual same-timeline-frame export evidence.
- Try Drift Away, Dissolve to Right (clip-end), Quiet Fade, Center Bloom and a directional motion preset. Verify intended progress at start/mid/end and compare with same-session bypass. A/B timing, strict identity and alpha/media exports remain release gates.
- Apply a second preset to the same clip; verify one owned native effect, complete replacement of old values, undo/redo, save/reopen. Test no selection and ambiguous selection without mutation.
- If the internal profile reports unsupported project lock or action interfaces, stop; do not substitute a simulated host or older installed panel. Return the exact error and obtain a supported Premiere version/UDT for further real testing.

## Linked media regression (after 66c34c5)
Two independent production entry points incorrectly treated a selected audio
track item as video. The earlier effect-mode fixture selected only one fresh
video item. A linked audio+video fixture reproduced the effect panel's report
of two applied items; a native-keyframe fixture reproduced “Missing compatible
English Premiere Scale control” on an audio item. Both fixtures failed before
the fix.

The shared `videoSelection.ts` discriminator now checks the two video-only
transition API methods on the selected track item without calling either
method. Adobe's [VideoClipTrackItem API](https://developer.adobe.com/premiere/uxp/ppro-reference/classes/videocliptrackitem)
documents both methods since 25.6; the [AudioClipTrackItem API](https://developer.adobe.com/premiere/uxp/ppro-reference/classes/audiocliptrackitem)
does not list them, while both item types expose component chains. Adobe's
pinned 26.3 type declarations agree. Unknown shapes are not eligible. This
avoids audio mutation even when the selected clip has linked audio. Native
bake preview, commit recheck, adjacent-pair review and restore all use the
same video selection semantics. Runtime capability diagnostics also use them.

The revised production entry-point fixture checks all 105 one-tap cards
individually and with linked audio, one video effect and one transaction per
click, no changed audio, and no write for an audio-only selection. Native
keyframe coverage includes linked A/V review, 30 verified keys, owned
restore, pair easing, and no access to audio-only track items. These are
synthetic Premiere host regressions, not real UXP or playback verification.

### Additional real-host test
Using a disposable synthetic A/V clip with its audio linked, select both
items normally. Click Soft Exit once: verify exactly one video effect, no
audio component or audio parameter writes, displayed applied count 1,
rendered fade, and one Undo restoring only the corresponding video change.
Repeat with audio-only selection (no changes); repeat Native Keyframes on
a fresh linked clip, review Scale/Opacity, verify actual keyframes, then
restore. Check adjacent pair on an existing animated video with linked
audio. Preserve the 26.3+ production versus 26.0.2 internal distinction and
the actual loaded AEX proof described above.
