# StateMotion real Premiere retest — 2026-12-28

## Corrected attribution and exact candidate

The previous reported 0035430 host test and the first 297847a attempt did not prove that their candidate was loaded: Premiere had two StateMotion.aex installations. It loaded the older app-local copy instead of the temporary MediaCore copy. The process module list, not a hash of an assumed install path, is the mandatory candidate identity check for future host acceptance.

- MediaCore original SHA256 a8dd346eb14d7b617b82a3f03038086beefd85b3ccfe267c8a895d66ab802ad0.
- Premiere 26.0.2 app-local PlugIns/Common original SHA256 32fe20b494ca03b49df8cd5b1860b373062038d337a23af4a052cbb36657ee49.
- Initial 108bd69 actual Windows SDK build failed with C2371 PrPixelFormat typedef conflict and C2065 missing BGRX enum. The official PrSDKPixelFormat.h is now included before AE world format declarations (no SDK modifications).
- Exact clean source built: 297847acfcac084bdb12dc7024172e82e495d1ca; tree 04a28bc6cfb376bf45347ae6e673c89190b6d0b2. MSVC 19.44.35228 x64 / MSBuild 17.14.51, actual Adobe Effect SDK, Release x64, dev-only diagnostics CL=/DSTATEMOTION_HOST_DIAGNOSTICS=1, zero exit. AEX 111104 bytes, SHA256 3ccd8309505e5156b5d1155ac8dc93e1297c7c98fbe9efa08ea2a70dc9e54ab5. Native 0.1.1 development, PiPL 34816, schema 1/binding revision 6/72 parameters.
- The first guarded MediaCore trial loaded the old app-local module, reproduced black output, then closed Premiere and restored MediaCore by hash at 03:22:13 UTC. It is NOT evidence of new candidate failure.
- A separate guarded temporary swap replaced only the actual app-local copy; MediaCore remained byte-identical. At 03:23 UTC the running Premiere PID 8844 module path and SHA matched the candidate exactly. Real numeric host trace shows BGRA label 0x61726762, signed rowbytes -7680, successful source/destination format queries, all 2,073,600 decoded pixels nonzero alpha and RGB, successful CPU render and nonzero output.
- Both pre-existing installed copies restored byte-for-byte; Premiere closed at 03:27 UTC, second guard RESTORED_AND_VERIFIED 03:27:23 UTC. No personal project used.

## Observed real-host results

On the disposable synthetic 1920×1080 24fps clip, the enabled exact candidate showed colored source at default settings, at 00:00:00:00 and 00:00:00:22. The complete-black regression did not recur. Actual Premiere Export Frame BMP24s at 00:00:00:00 were compared with the fresh same-session bypass; its bytes matched the historical bypass SHA.

| Gate | Evidence | Status |
|---|---|---|
| Confirm actual loaded module | Exact path and candidate SHA observed in running Premiere process | PASS |
| Nonblack default output | 4,206,016 of 6,220,800 RGB channels nonzero; max255 | PASS |
| Strict identity vs bypass | Mean RGB absolute error 0.6367997685/255, max120, 3.5986% pixels over threshold 8; default max threshold12 | **FAIL** (color/edge parity remains) |
| Horizontal position | Both X endpoints 960→1200, Y540; actual rightward movement, same-frame export MAE103.42294, 78.5979% changed pixels, nonblack | PASS |
| Vertical + horizontal position | Both X1200/Y700, actual right/down shift, MAE108.54348, 82.7141% changed pixels, nonblack | PASS |
| Undo/redo | Reverting B Y700→540 visibly removed top black margin; redo restored margin | PASS (native host edit) |
| Save | Disposable changed project saved, no star; not reopened | PASS save only |
| Single endpoint A-to-B time | Changing only A at time zero produced identical identity export; needs explicit timing/current_time evidence to establish why | PARTIAL / NOT VERIFIED |
| Full video export / alpha-media / AME / panel | Not independently exercised in this trial | NOT TESTED |

Identity, motion comparison and numerical traces are preserved as actual host evidence. Do not weaken thresholds. A successful nonblack default and directional render is not byte-exact identity or comprehensive commercial acceptance. The two earlier black outputs are attributable to the older loaded app-local copy, not proof that the new source failed. Preserve previous evidence as historical but correct its attribution.

## Next requirements

Investigate strict identity discrepancy (likely host color conversion or resampling; not proven), independently verify A/B timing at exact clip positions, alpha-media and full video/AME exports. Confirm loaded module hash on every iteration and include duplicate-install prevention before customer packaging. UXP 26.3+ production host, internal 26.0.2 UDT lab, GPU extension, licensing and commercial installer gates remain separate. Do not classify the project commercially ready.
