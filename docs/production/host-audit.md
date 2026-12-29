# Premiere host integration audit

The baseline was clean at `2e0a314`. Compared the host files to
`audit/integration/statemotion-ui-parity` and retained both the linked-media
fixtures from that branch and the GUID-aware classification from the local
branch. The native match name and revision 6 bindings are unchanged.

## API review

The installed `@adobe/premierepro` 26.3.0 declarations and these official class
references were checked before implementation. The class URLs without a
trailing slash returned the documentation.

- [ClipProjectItem](https://developer.adobe.com/premiere/uxp/ppro-reference/classes/clipprojectitem) documents isOffline and isSequence from 25.6.
- [VideoClipTrackItem](https://developer.adobe.com/premiere/uxp/ppro-reference/classes/videocliptrackitem) documents isDisabled and transition methods. The bridge only inspects the latter to classify video when media GUIDs cannot be resolved. A known audio GUID overrides method presence.
- [VideoTrack](https://developer.adobe.com/premiere/uxp/ppro-reference/classes/videotrack) exposes mute state. No documented track-lock getter was found. Mute state is never treated as a lock. Physical testing must verify locked-track refusal.
- [Project](https://developer.adobe.com/premiere/uxp/ppro-reference/classes/project) documents synchronous lockedAccess. All deferred actions are created and submitted under that lock. Asynchronous media and selection checks occur before entering it.

## Changes and evidence

- Disabled clips and known offline sources now block writes before staging and again before commit. Generated adjustment layers and nested timelines skip file-specific offline inspection in effect mode. Native keyframe bake still rejects adjustment layers, nested and retimed sources. Restore checks media availability before removing keys.
- Active timeline changes invalidate retained clip handles. A pending transaction rechecks project and sequence before its synchronous lock. A failed action or transaction reports possible track locks and suggests inspecting Effect Controls. No blind retry is triggered.
- The effect chain fence now precedes asynchronous creation of the detached effect. An unstaged insertion cannot leak a pending component into subsequent inspections.
- TypeScript checks and all host fixture files passed via Node with experimental type transformation. Tests cover 105 simulated card clicks, linked audio exclusion, restore, pair easing, disabled and offline clips, host refusal, retry, selected instance removal and sequence changes reusing a clip proxy.

## Remaining host gates

P0 remains open for actual Windows Premiere loading, host proxy stability,
locked-track refusal, one-click native effect insertion, readback, Undo/Redo,
project reopen, playback and export. The 26.0.2 package remains isolated QA.
No Premiere session, SDK binary or physical host results were available here.
