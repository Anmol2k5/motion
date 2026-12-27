# StateMotion

StateMotion is an independently developed motion-transition effect and control
panel for Adobe Premiere Pro.

## Status

StateMotion is an engineering/QA candidate with a C++17 renderer, optional standalone OpenCL compute and a UXP panel for Premiere Pro 26.3+. It is **not yet commercially release-certified**. The production status and real-host acceptance requirements are tracked in [PRODUCTION_STATUS.md](PRODUCTION_STATUS.md) and the [host acceptance checklist](docs/releases/production-host-acceptance.md).

Implemented development workflow:

- A/B position, scale, rotation, anchor and opacity controls
- Seven progress modes, three alignments, custom easing, spring, bounce, anticipation and overshoot
- Crop/rounded masks, gradient strokes, alpha glow, shadows and shutter sampling
- Safe staged parameter transactions with per-clip results and explicit cancellation
- 105 original presets with hover previews, adjustable thumbnail size, search and favorites
- Manage view with sample playback, A/B dragging, live sequence snapshots, selective paste and matching clips
- Organize view for collections, capture and import/export
- Canonical-value validation, explicit legacy preset migration and storage recovery
- Diagnostics, deterministic contract generation and reproducible panel packaging

Linux verification covers SDK-free math/rendering and injected host/UI behavior.
It does not certify Premiere load/render, saved projects, native undo or export.
Hardware GPU performance, a macOS native port and installer delivery remain unverified.

Binding revision 6 appends anticipation and overshoot at disk IDs 67 and 68.
The first 70 parameters retain their order. The panel requires a matching
72-parameter native effect for editing. Revision 5 preset files can be imported.
Older native effects remain read-only in the panel.
See [development installation](docs/releases/v0.1-alpha-installation.md).

## Using the panel

1. Select a Premiere video clip. In **Presets**, hover over a thumbnail or switch to **List** for manual scrubbing. Click a card to apply it. **New preset** saves the current effect.
2. In **Manage**, choose A or B and drag the sample. The position commits once on release. Adjust timing and easing under Transition. Custom Bézier exposes two draggable handles. Spring and Bounce show the sampled curve. Bounce Hang flattens each peak without moving its impacts. A value of zero retains the original parabola.
3. For cross-clip edits, use **Copy**, select destination clips, then **Refresh**. Choose included groups and paste to the desired endpoints. **Clip actions** copies or swaps endpoints within each clip instead.
4. For batch updates, select a source, **Refresh** and **Find matching** before editing. Change the source parameters, then **Update matching**. This selects the source and matches in the timeline. Each match gets a separate transaction. A changed target fails validation. Refresh after changing the selection to retarget normal edits.
5. **Organize** manages saved presets and collections. **About** shows diagnostics.

### Sequence and motion previews

**Manage → Live sequence** samples the active sequence at its playhead, including visible tracks and applied effects. The panel checks again 250 ms after a capture finishes. It refreshes after edits and periodically when parked. Temporary JPEGs are read locally and removed. A capture error restores the sample view. **Back to sample** stops polling. Use the Program Monitor to judge playback speed, alpha and final color.

**Manage → Transition** includes Anticipation and Overshoot in percent of the A/B distance. At 10% each, a linear 0 to 100 move visits −10 and 110 before settling at 100. Each enabled phase occupies one sixth of each automatic leg. Spring or bounce can add their own excursions. Manual and hold modes bypass easing. Both new defaults are zero.

### OpenCL rendering

The Windows effect tries the system OpenCL 1.2 driver on a GPU that supports double precision. It uploads premultiplied pixels from the Adobe software render callback and reads back the result. It uses a bounded multithreaded CPU renderer when unavailable, busy or unsuccessful (neighbourhood-dependent glow remains full-frame serial). Compute allocations reuse size-matched buffers, check kernel parity and retire failed devices with bounded retries. This path still incurs host memory transfers; it is not Premiere's GPU-resident CUDA/Metal extension. Set `STATEMOTION_DISABLE_OPENCL=1` before starting Premiere to force CPU rendering. See [measured SDK-free performance and scope](docs/research/production-render-backends.md) and [desktop checks](docs/releases/v0.1-alpha-desktop-smoke.md).

See the [walkthrough comparison](docs/research/motion-panel-observations.md) for outstanding verification.

### Licensing and distribution

The local [licensing service and native activation utility](licensing/README.md) support signed leases, trial/activation/transfer, renewal and revocation, authenticated payment webhooks and local protected installation state. No commercial server, paid checkout or production pins are configured by default. Development builds are explicitly labelled and are not valid commercial candidates. A commercial output build requires owner-configured public signing pins and a matching crypto dependency, and applies a native watermark for missing/expired grants after CPU and standalone OpenCL render paths. The standalone activation utility is the supported integration target; the panel must not report a license verified until a trusted native bridge is actually available.

The complete preset verification runs the production CPU renderer across all 105 bundled presets in 2,520 scenarios. See [motion quality](docs/motion-quality-validation.md) for the test and scope. Real Premiere/AME export, saved-project reopen, licensing on Windows, and the clean-machine installer remain separate gates.

## Clean-room development

StateMotion is independently designed and implemented.

The project must not include proprietary third-party plugin code, assets,
presets, binaries, extracted parameter data, branding, or copied UI resources.

## Trademark notice

Adobe and Premiere Pro are trademarks of Adobe. StateMotion is independent
software and is not affiliated with or endorsed by Adobe.

## Repository layout

- `src/statemotion/renderer/` — host-independent CPU transform renderer
- `src/statemotion/progress/` — C++ and TypeScript progress engines
- `shared/schema/` — parameter contract and progress parity fixtures
- `shared/generated/` — generated parameter bindings (C++ headers and TypeScript)
- `tools/` — deterministic contract generator and validation
- `docs/` — clean-room notes, research records, and Phase 0.1 handoff

## Verifying the contract

```
node tools/generate-contract.js --check
node tools/generate-contract.test.js
```

## Development verification and package

Requires Node.js 24 and a C++17 compiler. From the repository root:

```sh
npm --prefix src/statemotion/panel ci
node tools/verify-development.mjs
node tools/package-panel.mjs
```

The verifier runs contract generation checks, TypeScript progress tests, all
SDK-free C++ suites, panel typecheck/tests/build, and packaging checks. It prints
current logs under `build/verification/`. The panel ZIP is
`dist/statemotion-panel-dev.zip`; load its **manifest.json** through UXP Developer
Tool after building/installing the matching native effect.

On Windows, `node tools/build-native.mjs --check` checks native prerequisites;
`node tools/build-native.mjs` performs an isolated development rebuild and records binary hashes, component version, build logs and an untested desktop checklist. Use `--toolset=v143` only when the installed VS 2022 toolset is the intended x64 build environment. The explicit `--commercial` profile requires public pin/header and crypto prerequisites; that profile is not itself release certification.

See [installation](docs/releases/v0.1-alpha-installation.md) and
[host certification status](docs/releases/v0.1-alpha-host-status.md). Native build,
point/popup host units, timing after trims, save/reopen, undo and export remain
operator checks.
