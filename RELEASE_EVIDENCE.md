# Engineering evidence • local only

**Hold commercial release.** Frozen source `e8e0b366cf7997510ab3e14bca4fbd8bd1abaa26` on local/uxp-validation. Subsequent reporting commits do not change the packaged source. No GitHub push, publication, deployment, purchase or submission. Neither the standard nor the QA CCX contains a native effect.

## Artifact identity

| Local file | SHA-256 |
|---|---|
| StateMotion-e8e0b36-26.3.ccx | `15e7e7db8a4ab9b56020d916d0c1b43da1e8482c3298b3cc8e62838fdb2fa738` |
| StateMotion-e8e0b36-26.0.2-QA.ccx | `e156b0b1e7a31b8b340024c2ae237b267ca1553ffd38facd7e93600d93402e0d` |
| StateMotion.aex | Unbuilt. Windows SDK, MSVC and licensed Adobe SDK unavailable |
| StateMotion-Setup.exe | Unbuilt. No native input, Windows signing identity or timestamp evidence |

The private Windows kit contains a Git bundle, pinned launchers and synthetic footage. It requires development tools. See [Windows instructions](docs/distribution/SETUP-AND-UPDATES.md) for output paths. Never sell this archive. Local exports are in the shared workspace. The accompanying evidence archive records CCX creation file times in UTC, receipts, synthetic results, software versions and source hashes. Package version 0.1.0, schema 1, binding revision 6. Both CCXs used offline @adobe/uxp-devtools-core 1.2.0. No Adobe host or Marketplace validation is inferred.

## Reproduction

Run on a clean checkout with Node 24.22.3, GCC 14.2, Python, FFmpeg, OpenSSL development libraries, PowerShell 7 and Chromium. Use separate clean checkouts for package builds and the regression run. The RGB reference freezes the current synthetic Linux output for future change detection. Visual intent still needs human approval.

```sh
npm ci --prefix src/statemotion/panel
node tools/verify-development.mjs --soft-exit-video --compare-rgb
bash tools/check-render-safety.sh
node tools/browser-smoke.mjs --layout-matrix
node tools/ui-parity-one-tap-browser.mjs
node licensing/scripts/test-pages-browser.mjs
pwsh -NoProfile -File tools/distribution/test_installer.ps1
python3 tools/distribution/windows_build.py --panel-only
python3 tools/distribution/windows_build.py --panel-only --qa-2602
```

The [workflow](.github/workflows/verify.yml) is local, parsed as YAML and unexecuted on GitHub. Keep the self-hosted group restricted to trusted main-branch jobs and configure required reviewers on the isolated lab environment before enabling it. Use an interactive, disposable Windows lab with a v143 x64 prompt, Node, Python and STATEMOTION_SDK. Provision SM_PREMIERE, SM_BACKEND, SM_RELEASE and SM_MANIFEST_SHA256 for a preinstalled development candidate. The probe requires operator interaction. No automatic release job exists.

## Measurements and boundaries

- The baseline at 2e0a314 passed 23 native and 67 panel suites. Current [host fixtures](docs/production/host-audit.md) include linked and offline sources. See [hardware and host gaps](HOST_TEST_RESULTS.md).
- 105 presets × 52 synthetic CPU samples, 105 five-frame RGB strip comparisons and separate endpoint checks. In the Soft Exit proof the Clip End and one-second duration are explicit overrides. The last visible sample has alpha 0.00325926. Exactly zero occurs at the exclusive five-second boundary. Lossless MOV RGB maximum error zero. All 240,000 PCM samples matched. The viewing MP4 is silent.
- Browser asset hashes matched the standard CCX. 63 layout tests, 105 simulated linked card presses and four emulated scale factors passed. Cold gallery 770 ms, search 22.4 ms, receipt median 46.7 ms, p95 78.2 ms, max 121.5 ms. See [other runs](docs/production/ui-audit.md). These figures exclude Premiere processing.
- [Native fixture benchmarks](docs/production/native-audit.md) include 720p through 8K. Neutral 1080p copy 2.259 ms vs 161.962 ms previously. The transformed synthetic workload took 68.777 ms in parallel. No real-time guarantee. Default runner skipped OpenCL hardware parity. A separate PoCL CPU run passed. CUDA math was host compiled only for these checks.
- [Commercial audit](docs/production/commercial-audit.md) covers the injected rollback failures, test entitlement and offline checks. The local checkout test used a synthetic signed webhook. npm audits reported zero known vulnerabilities for panel and packager lockfiles. Licensing uses Node built-ins, with no lockfile audit. Compiler, SDK, crypto and runtime licenses still need review against actual binaries.
- Isolated file tests use simulated paths and injected trust failures. They cannot establish Windows elevation, Creative Cloud consent, signature trust or host discovery. No real Premiere screenshots, playback or AME output exist for this candidate.

See the [production checklist](PRODUCTION_CHECKLIST.md), [independent audit](docs/production/independent-audit.md), [research](docs/research/production-sdk-audit.md) and [feature matrix](COMPATIBILITY_MATRIX.md).

## Final clean run

Exit status 0 on e8e0b36 with a clean tree after testing. All 23 SDK-free native suites, 70 panel suites, 16 licensing service tests, 26 comparison and compatibility tests and 31 distribution policy tests passed. Type checking, panel build, generated contract, host evidence contract, local native activation and release tooling tests passed. Sanitizers passed 576 overlapping identity and 240 guarded world cases plus world layout and CUDA host math. PowerShell 7.4.19 passed isolated file transactions on Linux. Windows PowerShell 5.1 and hosted CI remain unrun. No Windows host result is included in these counts.
