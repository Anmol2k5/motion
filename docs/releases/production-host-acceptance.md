# StateMotion desktop acceptance and evidence contract

**Current status:** Adobe host acceptance is not verified by cloud tests. The
prior Premiere low-level exception ("StateMotion (AEVideoFilter:11)") must be
retested on the exact current release. A historical successful AEX load proves
discovery only. The documented historical root cause was interpreting the
legacy 4-byte ARGB8 host world as a 16-byte float world.

## Reproduce guarded SDK-free regression

Run the standard `node tools/verify-development.mjs` suite, now including
`qa/native-world-regression.cpp`. Alternatively:

```sh
mkdir -p build/qa
g++ -std=c++17 -O2 -Wall -Wextra -Werror -I src/statemotion/adobe -I src/statemotion/renderer qa/native-world-regression.cpp src/statemotion/renderer/transform_render.cpp -o build/qa/native-world-regression
build/qa/native-world-regression
```

The test allocates real OS-protected guard pages immediately after valid input
and output bytes; 240 deterministic cases use production CPU render/conversion
logic across 8-bit, 16-bit and float ARGB depths, uneven geometry, padded and
different strides, identity roundtrip including mixed depth and clipped/padded output, transformed output sizes and alpha
invariants. This detects a repeat of reading a valid tightly bounded world as a
larger format; it does not call the Adobe selector or guarantee host ABI,
effects, driver behavior or actual export. Float conversion tests are synthetic,
not evidence that legacy Premiere rendering supplies a float world.

## Collect real desktop evidence

On three appropriate Windows x64 operator test machines or controlled hardware
configurations, first build the exact integrated clean Git source in a supported
VS developer prompt with the official Adobe Effect SDK and release public pin/
OpenSSL 3 inputs using `node tools/build-native.mjs --commercial`. Package the corresponding panel; record its
archive SHA-256 and compare the exact installed native AEX bytes with build
evidence. Do not test by mixing release candidates. See the existing
[desktop smoke procedure](v0.1-alpha-desktop-smoke.md).

Run the read-only evidence tool with locally available build and panel files.
Example (PowerShell or shell; substitute actual paths):

```
node qa/host-acceptance.mjs init --native-evidence build/native-validation/run-X/evidence.json --native-binary build/native-validation/run-X/bin/StateMotion.aex --panel-archive dist/statemotion-panel-dev.zip --contract shared/schema/parameter-contract.json --report build/native-validation/run-X/host-acceptance.json
```

This creates a blank report with every observation marked NOT_TESTED. It
refuses to overwrite a pre-existing report or bind to dirty, failed,
development-only or mismatched native build evidence. This report covers the
exact original built binary; if Authenticode signing changes its artifact
hash, repeat final packaged-candidate checks against the signed bytes and
retain the distribution manifest and separate operator release attestation. It checks candidate file hashes and native
architecture; it cannot itself prove that evidence was produced by Adobe's
compiler or the panel was installed correctly. Keep actual exports, screenshot
or render files and logs in a dedicated evidence folder beside the report.

For each hardware row (software-only CPU, NVIDIA CUDA, AMD OpenCL), provide
the tested versions, GPU/driver, actual observed active backend, exact hashes
and an operator identifier/date. Check that AME uses the same effect binary.
The report asks for:

- Installation/upgrade/uninstall, effect identity and native contract,
  actual host worlds and historical crash reproduction.
- Native playback, scrubbing, state edits, graphics effects, transparent edges,
  timing/trim/speed variants, save/reopen, undo/redo, multi-instance and panel
  behavior.
- 1080p/4K/8K renders/exports and long-duration stress. For each benchmark record
  measured frames/time, baseline/peak/final RAM and (on GPU configurations)
  peak GPU memory; never enter an estimate as measured evidence. Compare
  timeline and AME export frames at the same timestamps.
- Driver/fallback recovery and trial/expiry/revocation/offline and watermark
  behavior. Test that rendering does not perform license network I/O.

Enter PASS or FAIL only after execution, with actual behavior and a hashed
related artifact whose relative file path is under the evidence directory.
Use BLOCKED with the precise observed problem or NOT_TESTED for any unexecuted
case. A genuinely unsupported 16-bit, GPU or 8K mode cannot silently become
PASS; any launch scope change requires a separate release decision.

Example observation (replace every value with observed facts):

```json
{
  "status": "NOT_TESTED",
  "observed": "",
  "artifacts": [],
  "metrics": null
}
```

An observed artifact entry uses `{"kind":"render","file":"cpu/frame-0001.png","sha256":"<actual 64 hex digest>"}`.
Benchmark PASS additionally requires `metrics` with frames, elapsedSeconds,
baselineRamMiB, peakRamMiB, finalRamMiB, width/height (resolution checks) and
peakGpuMiB (GPU checks). A valid artifact digest doesn't establish the image
depicts a successful real Premiere operation: human review remains necessary.
Mark any synthetic receipt as `evidenceType: "synthetic-fixture"`.

After testing, run `check` using the same five file options instead of
`init`. Partial, blocked, failed or synthetic reports return nonzero exit 2;
invalid evidence or hashes return exit 1. On a complete operator-reported
matrix the program returns `OPERATOR_EVIDENCE_COMPLETE_REVIEW_REQUIRED`:
it has checked 45 rows for complete, structurally valid, candidate-bound
evidence. It *never* declares real host certification or authorizes release.
Do not commit confidential raw footage, project paths or machine details.

## Remaining real-environment prerequisites

- Windows x64 Adobe SDK, supported Visual Studio toolset, Premiere and Adobe
  Media Encoder; NVIDIA/AMD/CPU-controlled configurations.
- ARM/Intel Mac builds, Metal and notarization are outside this Windows-only
  host evidence tool; do not reuse these results for macOS certification.
- Current actual native build, Premiere/AME observations, final licensing
  deployment, code-signed clean-machine installer and compatibility validation.

### Off-frame point readback

At least 22 shipped presets deliberately use position endpoints outside the clip/frame bounds (including directional entrance/exit movements). The validated native POINT contract remains unchanged, but the StateMotion controls must not constrain these points to the layer rectangle. In a supported Premiere version, apply a directional ingress/egress preset and verify out-of-frame canonical readback, visible movement across the frame, manual native position editing, save/reopen and final export. The SDK-free preset oracle proves the render geometry, not Premiere's runtime point behavior.
