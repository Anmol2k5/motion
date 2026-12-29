#!/usr/bin/env bash
# SDK-free. Out-of-bounds, leaks or undefined behaviour must fail the job.
set -euo pipefail
cd "$(dirname "$0")/.."
out="$(mktemp -d)"
trap 'rm -rf -- "$out"' EXIT
export ASAN_OPTIONS=detect_leaks=1:halt_on_error=1
export UBSAN_OPTIONS=halt_on_error=1:print_stacktrace=1
python3 tools/cuda_kernel.py --source "$out/composite.cuh"
flags=(-std=c++17 -O1 -g -fno-omit-frame-pointer -fsanitize=address,undefined -fno-sanitize-recover=all -pthread
       -Isrc/statemotion/renderer -Isrc/statemotion/progress -Isrc/statemotion/adobe -Ishared/generated -I"$out")
objects=()
for unit in renderer/transform_render progress/easing progress/progress_engine; do
  obj="$out/${unit##*/}.o"
  "${CXX:-g++}" "${flags[@]}" -c "src/statemotion/$unit.cpp" -o "$obj"
  objects+=("$obj")
done
for file in qa/native-world-regression.cpp src/statemotion/adobe/statemotion_world_layout_test.cpp src/statemotion/renderer/opencl_render_test.cpp; do
  "${CXX:-g++}" "${flags[@]}" -DSM_CUDA_HOST_TEST "$file" "${objects[@]}" -ldl -o "$out/test"
  "$out/test"
done
