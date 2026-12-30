"""Build a standard Premiere CCX or an internal x64 Windows installer from a clean checkout."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

import build_setup
import release

ROOT = release.ROOT
TOOLS = ROOT / 'tools/distribution'
CCX = TOOLS / 'ccx'


def check_ccx(blob, entries, manifest, evidence, *, qa=False):
    if release.file_map(entries) != evidence['files']:
        raise ValueError('Staged panel differs from the clean build')
    # Adobe emits JSON.stringify(manifest, null, 2) without the source newline.
    expected = dict(entries)
    expected['manifest.json'] = json.dumps(manifest, ensure_ascii=False, indent=2).encode()
    receipt = dict(evidence, files=release.file_map(expected),
                   packageTool='@adobe/uxp-devtools-core@1.2.0 offline',
                   packageSha256=release.sha(blob), hostValidation='NOT_YET_TESTED')
    release.validate_panel(blob, manifest, receipt, qa=qa)
    return receipt


def build_ccx(out, *, qa=False):
    evidence = release.panel_evidence(ROOT, out/'source-panel.json')
    entries = release.safe_zip(release.read_file(ROOT/'dist/statemotion-panel-dev.zip', release.MAX_ARCHIVE))
    manifest = release.get_panel_manifest(ROOT)
    if release.file_map(entries) != evidence['files']:
        raise ValueError('Dev package changed during staging')
    release.panel_identity(entries, manifest)
    if qa:
        stage_tool = ROOT/'src/statemotion/panel/tools/stage-internal-panel.mjs'
        stage = json.loads(subprocess.check_output(['node',stage_tool,'statemotion-internal-2602-'+out.name],cwd=ROOT))
        directory = Path(stage['outputDirectory'])/'panel'
        entries = {name: release.read_file(directory/name) for name in entries}
        manifest = release.qa_manifest(manifest)
        if stage['sourceCommit'] != evidence['source']['commit'] or stage['files'] != release.file_map(entries):
            raise ValueError('Internal stage does not match the current checkout')
        evidence = dict(evidence,files=stage['files'],panel=release.panel_identity(entries,manifest,qa=True))
    npm = 'npm.cmd' if os.name == 'nt' else 'npm'
    env = dict(os.environ)
    env.setdefault('npm_config_cache', str(ROOT/'build/distribution/npm-cache'))
    subprocess.run([npm,'ci','--ignore-scripts','--no-audit','--no-fund'], cwd=CCX, env=env, check=True)
    with tempfile.TemporaryDirectory(dir=out) as temp:
        stage = Path(temp)/'panel'
        for name, data in entries.items():
            path = stage/name
            path.parent.mkdir(parents=True, exist_ok=True)
            with path.open('xb') as f:
                f.write(data)
        subprocess.run(['node', CCX/'package.cjs', stage/'manifest.json', temp], check=True, timeout=120)
        package = Path(temp)/(manifest['id']+'_premierepro.ccx')
        blob = release.read_file(package, release.MAX_ARCHIVE)
        receipt = check_ccx(blob, entries, manifest, evidence, qa=qa)
    if release.source(ROOT) != (receipt['source'],receipt['contract']):
        raise ValueError('Source changed during packaging')
    (out/'ccx-evidence.json').write_bytes(release.json_bytes(receipt))
    target = out/'StateMotion.ccx'
    target.write_bytes(blob)
    print('Verified panel', target, receipt['packageSha256'], flush=True)
    return target


def find_sdk(explicit, roots):
    if explicit:
        return Path(explicit).expanduser().resolve()
    candidates = set()
    for root in roots:
        if not root.is_dir():
            continue
        for tool in root.rglob('PiPLTool.exe'):
            if tool.parent.parts[-2:] == ('Examples','Resources') and (tool.parents[1]/'Headers/AE_Effect.h').is_file():
                candidates.add(tool.parents[2].resolve())
    if len(candidates) != 1:
        raise ValueError('Set STATEMOTION_SDK to the Adobe SDK folder containing Examples. Found: ' +
                         ', '.join(map(str,sorted(candidates))))
    return candidates.pop()


def write_probe_launcher(out, digest):
    """Pin this build's manifest, even when other candidate builds exist."""
    if len(digest)!=64 or any(c not in '0123456789abcdef' for c in digest):
        raise ValueError('Invalid manifest digest')
    script = r'''@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0" || exit /b 1
set "SM_PY=python"
where py.exe >nul 2>nul
if not errorlevel 1 set "SM_PY=py -3"
set "SM_EXE=%~1"
if defined SM_EXE goto ready
if not exist "%ProgramFiles%\Adobe\Adobe Premiere Pro 2026\Adobe Premiere Pro.exe" goto missing
set "SM_EXE=%ProgramFiles%\Adobe\Adobe Premiere Pro 2026\Adobe Premiere Pro.exe"
:ready
echo Close Premiere first. Use a new disposable project with opaque colorful footage.
echo Apply Gentle Push from StateMotion, play, Undo and Redo, export, then exit Premiere.
%SM_PY% "..\..\..\tools\distribution\premiere_probe.py" "%SM_EXE%" --backend cpu --release "release" --manifest-sha256 @DIGEST@ --report "premiere-cpu-%RANDOM%-%RANDOM%.json"
set "SM_EXIT=%ERRORLEVEL%"
pause
exit /b %SM_EXIT%
:missing
echo Drag Adobe Premiere Pro.exe onto this script to select the installed version.
pause
exit /b 1
'''
    (out/'Check-Premiere.cmd').write_bytes(script.replace('@DIGEST@',digest).replace('\n','\r\n').encode('ascii'))


def build_windows(out, panel, sdk, *, qa=False):
    env = dict(os.environ, STATEMOTION_SDK=str(sdk))
    result = subprocess.run(['node','tools/build-native.mjs','--toolset=v143'], cwd=ROOT,
                            env=env, check=True, stdout=subprocess.PIPE)
    native = json.loads(result.stdout)
    binary = Path(native['binary']['path'])
    data = release.read_file(binary)
    if 'EntryPointFunc' not in release.pe_export_names(data):
        raise ValueError('Missing Premiere effect entry point')
    receipt = Path(native['runDir'])/'evidence.json'
    package = out/'release'
    result = subprocess.run([sys.executable, TOOLS/'release.py','assemble','--channel','host-validation',*(['--qa-2602'] if qa else []),
                             '--panel',panel,'--panel-evidence',out/'ccx-evidence.json',
                             '--native',binary,'--native-original',binary,'--native-evidence',receipt,
                             '--installer',TOOLS/'Install-StateMotion.ps1','--output',package],
                            cwd=ROOT, check=True, stdout=subprocess.PIPE)
    digest = json.loads(result.stdout)['manifestSha256']
    info = build_setup.build(package, digest, out/'setup', allow_host_validation=True)
    target = out/'setup/StateMotion-Setup.exe'
    if release.sha(target.read_bytes()) != info['sha256']:
        raise ValueError('Final setup checksum mismatch')
    write_probe_launcher(out,digest)
    print('After setup, close Premiere and run',out/'Check-Premiere.cmd')
    print('Release manifest SHA-256 for the Premiere probe:',digest)
    print('Internal Windows test build only. Preserve the whole build directory for QA.')
    print(target, info['sha256'])
    return target


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--panel-only',action='store_true')
    parser.add_argument('--qa-2602',action='store_true',help='Isolated internal Premiere 26.0.2 test build')
    parser.add_argument('--sdk',default=os.environ.get('STATEMOTION_SDK'))
    args = parser.parse_args()
    source,_ = release.source(ROOT)
    if not args.panel_only:
        if os.name != 'nt':
            raise ValueError('Full build requires Windows x64. Use --panel-only for offline CCX packaging.')
        subprocess.run([sys.executable,ROOT/'tools/cuda_kernel.py'],check=True)
        home = Path.home()
        roots = [home/'Downloads',home/'Documents',home/'Desktop', ROOT/'AdobeSDK',ROOT/'vendor/adobe']
        try:
            sdk = find_sdk(args.sdk, roots)
        except ValueError as error:
            if args.sdk or not sys.stdin.isatty():
                raise
            print(error)
            selection = input('Paste the Adobe SDK folder containing Examples: ').strip().strip('"')
            if not selection:
                raise
            sdk = Path(selection).expanduser().resolve()
        if not args.sdk:
            print('Detected SDK containing PiPLTool.exe:',sdk)
            if input('Confirm this is your trusted Adobe SDK [y/N]: ').strip().lower() != 'y':
                raise ValueError('SDK not confirmed. Set STATEMOTION_SDK to select a trusted SDK.')
        subprocess.run(['node','tools/build-native.mjs','--check','--toolset=v143'], cwd=ROOT,
                       env=dict(os.environ, STATEMOTION_SDK=str(sdk)), check=True)
        if not shutil.which('rc.exe'):
            raise ValueError('Windows SDK resource compiler is missing')
    builds = ROOT/'dist/windows'
    builds.mkdir(exist_ok=True, parents=True)
    out = Path(tempfile.mkdtemp(prefix=source['commit'][:10]+'-', dir=builds))
    print('Build directory',out, flush=True)
    panel = build_ccx(out, qa=args.qa_2602)
    if not args.panel_only:
        build_windows(out,panel,sdk,qa=args.qa_2602)


if __name__ == '__main__':
    try:
        main()
    except (OSError,ValueError,subprocess.SubprocessError) as error:
        sys.exit(f'Build failed: {error}')
