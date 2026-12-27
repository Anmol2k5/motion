# Commercial completion checkpoint

2026-12-27, local-only mission in progress.

- Base `2e17db7497626f6ec278da15bf26870f1af477ba`, tree `b5e7be3d76ce67b8f5cfb24a02f4efce029b084b`, matches prior exact local `90c4955` tree. Main and all remote branches untouched.
- Local integration branch `local/statemotion-commercial-final`; six independently isolated local workstreams. Standalone Keys (`a1a7f4a`), Windows launcher (`921c9f1`), lite (`3bdc012`) share full baseline and add separate product sources/packages only; reuse source selectively, never import checked-in distribution binaries.
- Owner Windows check: Premiere 26.0.2; installed MediaCore StateMotion.aex SHA256 A8DD346EB14D7B617B82A3F03038086BEEFD85B3CCFE267C8A895D66AB802AD0 differs from previous validated dev AEX SHA256 34BD1DD9588338E49166A6198D85F49E82AF72C699E9364E7E9DCE4B566FC501. Preserve existing installed effect, do not misattribute it to this source. Existing Windows git worktrees E:/motion etc contain historical branches and uncommitted files; untouched. Existing SDK/PiPL verified. Local disk limited: C ~4.3GB, D ~359MB, E ~1.6GB. Existing Premiere panel min 26.3; UDT/default AME absent.
- Next: integrate independent production changes, regression tests, exact candidate build and artifact provenance; request specific installation handoff only if required.

## Consolidated feature checkpoint

- Six workstreams integrated: native `105f350`, graph/baking `2d9f527`, panel `a76ac4d`, licensing `5df3acc`, installer `1958c65`, QA `cef6765` (original specialist hashes, cherry-picked into this local branch). No source binaries or credentials added.
- Interim actual Windows candidate `3e1479f`: MSVC 19.44.35228 x64 / MSBuild 17.14.51, Release rebuild exit 0; unsigned development AEX 107,008 bytes, SHA256 `37780e97f3f68f79dcd14e61a9f0dfe05c9f08049358188a5f8d86b424205620`. This is an interim native candidate and is not final artifact. Later native null-callback and unsigned timescale fixes require exact final rebuild. Actual Premiere/AME not tested.
- Integrated TypeScript and 65 panel suites passed on intermediate source, with fake Adobe transaction/verification. Actual Chromium DOM smoke and 63/63 layout cases across 9 widths / 7 tabs passed; not Adobe host evidence. Native independent timebase tests 36 checks and native integration 13 checks passed. 14 Python contract/export QA tests passed, 22 distribution fixture tests passed, 14 licensing tests and real local TS -> HTTP/SQLite -> C++ signed lease gate passed on specialist checkpoints. Canonical final clean verification still required.
- Windows installed effect untouched; temporary candidate replacement would require protected backup/restore at exact host test. UDT, AME, OpenSSL dev and native Premiere GPU SDK not located. Native host compilation is achievable, full commercial certification is not yet established.

## Candidate freeze
- Final specialist revisions: native 105f350, curve 2d9f527, panel a76ac4d, licensing 2e90437, installer 09a234f, QA b188686. Source-only local commits integrated; native final includes actual SDK-checked callback guards and unsigned time scale handling. 
- Owner explicitly approved temporary backup/swap/restore of the exact already-installed StateMotion AEX for disposable host testing. No permission to modify other plugins, personal projects, update/install Adobe apps, or publish.
- Final test results and exact Windows build evidence will be attached externally to this frozen source checkpoint. A successful build is not a completed host acceptance.
