#!/usr/bin/env python3
"""Reproduce SDK-free baseline/candidate shutter CPU peak RSS comparisons.

Linux/macOS only (resource.ru_maxrss platform units differ). The baseline is
read from local Git objects and the current source is compiled as-is. This
never modifies Git branches, downloads dependencies or touches Adobe.
"""
import argparse
import io
import os
import pathlib
import re
import subprocess
import sys
import tarfile
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[2]
INCLUDES = ('src/statemotion/renderer', 'src/statemotion/progress',
            'src/statemotion/adobe', 'shared/generated')
SOURCES = ('src/statemotion/renderer/transform_render.cpp',
           'src/statemotion/progress/progress_engine.cpp',
           'src/statemotion/progress/easing.cpp')
MEASURE = '''import resource, subprocess, sys
subprocess.run(sys.argv[1:], check=True)
peak = resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss
if sys.platform == 'darwin': peak /= 1024
print(f'peak_rss={peak:.0f}KiB')
'''

def build(root, exe):
    args = [os.environ.get('CXX', 'g++'), '-std=c++17', '-O2']
    for include in INCLUDES:
        args.extend(('-I', str(root / include)))
    args.extend([str(ROOT / 'tools/quality/shutter-benchmark.cpp'),
                 *(str(root / src) for src in SOURCES), '-pthread'])
    if sys.platform == 'linux':
        args.append('-ldl')
    subprocess.run([*args, '-o', str(exe)], check=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--baseline', default='2e17db7497626f6ec278da15bf26870f1af477ba')
    parser.add_argument('--widths', nargs='+', type=int, default=[1920, 2560, 3840])
    args = parser.parse_args()
    if sys.platform not in ('linux', 'darwin'):
        parser.error('This RSS harness requires Linux or macOS')
    if any(width < 32 or width > 3840 for width in args.widths):
        parser.error('Measured widths must be 32–3840 to bound memory use')
    base = subprocess.check_output(['git', 'rev-parse', '--verify', args.baseline + '^{commit}'], cwd=ROOT, text=True).strip()
    print('baseline:', base, 'candidate current source:', subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip(), flush=True)
    with tempfile.TemporaryDirectory(prefix='statemotion-shutter-') as tmp:
        work = pathlib.Path(tmp)
        old = work / 'old'
        old.mkdir()
        archive = subprocess.check_output(['git','archive',base,*INCLUDES],cwd=ROOT)
        with tarfile.open(fileobj=io.BytesIO(archive)) as tar:
            # Git source only; reject absolute paths, escapes, or special files.
            for member in tar.getmembers():
                target = (old / member.name).resolve()
                if old not in target.parents and target != old:
                    raise ValueError('Archive path escape')
                if not member.isfile() and not member.isdir():
                    raise ValueError('Unexpected archive member type')
            tar.extractall(old)
        executables = {'old':work/'old-bin','new':work/'new-bin'}
        build(old, executables['old'])
        build(ROOT, executables['new'])
        for width in args.widths:
            digests = []
            for label, exe in executables.items():
                out = subprocess.check_output([sys.executable, '-c', MEASURE, str(exe), str(width)], text=True)
                print(label, out.strip(), flush=True)
                match = re.search(r'digest=([0-9a-f]{16})', out)
                if not match:
                    raise RuntimeError('Missing renderer digest')
                digests.append(match.group(1))
            if digests[0] != digests[1]:
                raise RuntimeError('Baseline and candidate pixel digests differ')
    print('Verified identical pixel digests at all measured widths')

if __name__ == '__main__':
    main()
