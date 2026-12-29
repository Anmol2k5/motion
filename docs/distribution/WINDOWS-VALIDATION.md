# Windows validation

## Native build and Premiere

On the Windows maintainer PC, follow SETUP-AND-UPDATES.md. Use
`Build-StateMotion.cmd --qa-2602` for internal 26.0.2 QA or
`Build-StateMotion.cmd` for the standard 26.3+ profile. Use separate test
machines or remove the previous managed test build first. Install the
generated development setup normally. Confirm Creative Cloud shows the
correct panel and Premiere can load the effect. Do not use customer projects.

Close Premiere. Set $Run to the build directory and $Digest to the exact manifest digest printed by the builder. Use the installed path and a fresh report name per run. Add --extra-root for custom Adobe plugin locations. The checker rejects duplicate AEXs and validates the running PID. It never replaces files. Keep Premiere open until the module verification appears.

```powershell
python tools/distribution/premiere_probe.py "C:\Program Files\Adobe\Adobe Premiere Pro 2026\Adobe Premiere Pro.exe" --backend cpu --release "$Run/release" --manifest-sha256 $Digest --report "$Run/cpu-session.json"
```

Use a colorful 1080p clip with linked audio. Apply Gentle Push once. Confirm one
effect, moving picture and unchanged audio. Scrub and play. Export a short
segment and inspect it. Undo, redo, save, reopen and exit. Repeat on a fresh
project with `--backend cuda` on NVIDIA and `--backend opencl` on AMD.
The process-specific development log covers up to the first 24 frames.
The probe checks backend, result and nonblack pixels. It cannot certify
smoothness, export, crash stability, undo or the production licensing build.
Preserve actual evidence separately for the commercial release gates.

## CUDA implementation

CUDA is experimental and opt-in using STATEMOTION_ENABLE_CUDA=1. The probe
sets it for the child only. The driver loads embedded PTX 8.7 for compute
capability 7.5 or higher on device zero. Use a compatible NVIDIA driver.
No CUDA Toolkit is required by customers. The effect uses a private context,
host copies and a first-use pixel self-test. A missing driver, failed test or
busy worker falls back to OpenCL or CPU. This is not Premiere GPU surface
interop. Validate speed and stability before enabling by default.

To regenerate the shader with NVIDIA NVRTC 12.8.93, run
`python tools/cuda_kernel.py --nvrtc <absolute-library-path> --generate --ptx composite.ptx`.
Without arguments it checks for stale shader source. Assemble offline using
`ptxas -arch=sm_75 composite.ptx -o composite.cubin`. For software parity,
generate `composite.cuh` with `--source` in a temporary include directory
and compile renderer/opencl_render_test.cpp with SM_CUDA_HOST_TEST.
For physical parity compile the same test with SM_CUDA_TEST instead.
Use C++17 and link renderer/transform_render.cpp, progress/easing.cpp and
progress/progress_engine.cpp. The CUDA device test requires a working GPU.

## Existing production order

Run `node licensing/scripts/verify-paid-order.mjs` on the licensing server
with its production environment, Node 24, live Lemon Squeezy mode, store ID,
variant ID and SM_LICENSE_DB. Provide these three file paths in the process
environment only. Keep private inputs outside the repository and logs.

* SM_LEMON_API_TOKEN_FILE contains an authorized merchant API token.
* SM_RELEASE_PUBLIC_KEYS contains a JSON map of trusted release key IDs
  to base64url Ed25519 public keys from the independent release pins.
* SM_ORDER_CHECK_FILE contains a JSON object with orderId (string), deviceId
  and a current signed lease from a controlled paid test device.

The token and order file must be owner-only. Use a completed live order
from your own checkout. This check reads a single merchant order and the
local SQLite database. It never charges a card, issues a key or changes a
seat. It checks the active signed lease, webhook record, linked checkout
claim and merchant payment. Test renewal, transfer, refund, offline use
and revocation separately.
