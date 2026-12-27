# StateMotion Internal 26.0.2 JavaScript QA profile

The owner's identified Premiere Pro 26.0.2 installation is below the standard
panel manifest minimum **26.3.0**. The installed older StateMotion Keys panel is
not this full integrated extension. A lowered manifest is **not** compatibility
proof or a release fix.

This profile is a separate, unpackaged local **development** build of the same
full production panel UI. It has a distinct plugin/entry-point ID, name,
storage namespace and conspicuous persistent internal-QA banner; its manifest
is v5 with the target minimum 26.0.2. It never creates a licensing controller,
requests credentials, includes a native UXP addon or declares network access.
It is not a customer distribution, supported version or license bypass.

Adobe documentation:
- [UXP plugin manifest and unique ID](https://developer.adobe.com/premiere/uxp/plugins/concepts/manifest/)
- [Development tool prerequisites and loading](https://developer.adobe.com/premiere/uxp/plugins/)
- [Plugin workflows](https://developer.adobe.com/premiere/uxp/plugins/tutorials/udt-deep-dive/plugin-workflows)
- [Premiere Hybrid SDK minimum (26.2+)](https://developer.adobe.com/premiere/uxp/plugins/hybrid-plugins/)
- [Project locked transactions](https://developer.adobe.com/premiere/uxp/ppro-reference/classes/project)
- [Exporter frame API](https://developer.adobe.com/premiere/uxp/ppro-reference/classes/exporter)
- [Component parameter capabilities](https://developer.adobe.com/premiere/uxp/ppro-reference/classes/componentparam)

## Build locally, without replacing anything

From a clean locally committed checkout:

```sh
npm --prefix src/statemotion/panel ci --no-audit --no-fund
npm --prefix src/statemotion/panel run typecheck
npm --prefix src/statemotion/panel run build
node tools/package-panel.test.mjs
node src/statemotion/panel/tools/stage-internal-panel.mjs
```

The last command creates a fresh ignored
`build/statemotion-internal-2602-<commit>/` directory. It refuses overwrites,
requires a clean Git commit, builds the same TypeScript entry point from the
locked dependencies into a separate folder, and emits `receipt.json` containing
the exact source SHA and staged file hashes. The `panel/manifest.json` sibling
of the receipt is the UDT load target, **not** a CCX or installer. The standard
build manifest and assets remain separate. Standard package checks refuse a lab
manifest, an internal/unknown bundle profile, a hash mismatch or embedded lab
marker. Commercial Hybrid staging requires the canonical production ID and
minimum and builds the standard bundle afresh.

Pulling an internal ZIP or renaming it to CCX does not install a Premiere plugin.
Do not copy this test folder into Creative Cloud's installed-plugin directory.
Do not change the live user's existing plugin or developer settings.

## Future authorized host check

1. Wait until the owner is not using Premiere. Use an isolated disposable video
   project; do not open or alter real customer footage or existing projects.
2. With owner consent, obtain and open the official Adobe UXP Developer Tool
   and enable Developer Mode using Adobe's supported workflow. These are
   prerequisites, not actions performed by the cloud build.
3. Add the staged **panel/manifest.json** via UDT, then Load. Identify the panel
   titled **StateMotion Internal 26.0.2 QA** and verify the persistent warning;
   if the old StateMotion Keys panel still appears, that is the wrong build.
4. Open About and copy the debug report. It records sanitized host/UXP
   versions, read-only presence of the actual native-effect/keyframe/selection/
   transaction/sequence API surfaces, and explicit internal-profile status.
   Missing methods are unavailable; mere presence is not a successful write.
5. Inspect 105 full-effect and 57 compatible native-keyframe candidates, the
   Curves editor, the Timeline and Organize view. Commercial licensing is
   intentionally unavailable; no activation or server contact should occur.
6. Only after separate permission for writes, exercise actual native-effect
   operations on a disposable test clip with the correct candidate AEX, and
   reviewed native keyframes on a fresh clip; check undo, save/reopen and
   exported pixels. Unverified native rendering or any host exceptions remain
   blockers. Preview is a sampled composited sequence, not raw footage.
7. Unload this lab only; preserve the owner's original extensions, data and
   native effect. Keep the standard 26.3+ manifest unchanged.

If the older host module fails initialization, the lab displays actual
read-only diagnostics rather than a simulated editor. The cloud browser
fixture is useful for verifying isolation and UI routing but **cannot** certify
26.0.2 UXP, Premiere rendering, CCX installation or commercial activation.
