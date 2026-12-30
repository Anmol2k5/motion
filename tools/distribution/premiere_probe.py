"""Start an installed Windows Premiere test session and inspect fresh effect diagnostics."""
import argparse
from pathlib import Path
import os
import subprocess
import sys
import time
import json
import release


def inspect_frames(lines, backend):
    frames={}
    for line in lines:
        fields=dict(field.split('=',1) for field in line.split() if '=' in field)
        stage=fields.get('stage')
        if not stage or 'frame' not in fields:
            continue
        frame=frames.setdefault(int(fields['frame']),{})
        if stage in frame:
            raise ValueError('Duplicate frame stage. Start a fresh session.')
        frame[stage]=fields
        if fields.get('result','0')!='0' or fields.get('invalid','0')!='0':
            raise ValueError('Renderer error or invalid pixels in diagnostic log')
    valid=0
    for stages in frames.values():
        if 'backend-'+backend not in stages:
            continue
        if stages.get('render-result',{}).get('result')!='0':
            raise ValueError('Incomplete render')
        if sum(name.startswith('backend-') for name in stages)!=1:
            raise ValueError('Conflicting backend labels')
        # Only use this strict probe with the non-fading Gentle Push fixture.
        # A fade to transparent would legitimately produce a blank frame.
        for stage,world in [('decoded-input','input'),('rendered-output','output'),('encoded-output','output')]:
            pixels=stages.get(stage,{})
            layout=stages.get(world,{})
            width,height=int(layout.get('width',0)),int(layout.get('height',0))
            count=int(pixels.get('sampleCount',0))
            if (layout.get('supported')!='1' or width<=0 or height<=0 or
                    count!=width*height or pixels.get('invalid')!='0'):
                raise ValueError('Invalid or missing samples at '+stage)
            if any(not 0<int(pixels.get(key,0))<=count for key in ('nonzeroRGB','nonzeroAlpha')):
                raise ValueError('Blank or invalid Gentle Push frame at '+stage)
        valid+=1
    if valid<2:
        raise ValueError(f'Need two successful nonblack {backend} frames. Check that the installed development effect is rendering.')
    return valid


def find_installation(roots, expected):
    """Reject even byte-identical duplicate installs. Do not alter a customer PC."""
    matches = set()
    for root in roots:
        if not root.exists():
            continue
        def failed(error):
            raise error
        for directory, _, files in os.walk(root,onerror=failed):
            for name in files:
                if name.casefold()=='statemotion.aex':
                    matches.add(Path(directory)/name)
    if len(matches)!=1:
        raise ValueError(f'Expected one installed StateMotion.aex, found {len(matches)}. Inspect MediaCore and application plug-ins before continuing.')
    installed=matches.pop()
    if installed.is_symlink() or release.sha(release.read_file(installed))!=expected:
        raise ValueError('Installed AEX differs from the verified release.')
    return installed.resolve(strict=True)


def check_module(modules, installed, expected):
    if len(modules)!=1:
        raise ValueError('Expected exactly one loaded StateMotion module.')
    module=modules[0]
    if Path(module['path']).resolve(strict=True)!=installed or module['sha256'].lower()!=expected:
        raise ValueError('Running Premiere loaded an unexpected module. Preserve the current files and inspect the installation.')
    if not module.get('premiereVersion'):
        raise ValueError('Could not verify running Premiere version.')
    return module


def observe(proc, log, installed, expected):
    # Enumerate only the launched PID and return no unrelated module names.
    ps=Path(os.environ['SystemRoot'])/'System32/WindowsPowerShell/v1.0/powershell.exe'
    script=r"""
$ErrorActionPreference='Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$p=Get-Process -Id ([int]$env:SM_PROBE_PID)
$loaded=@($p.Modules | Where-Object { $_.ModuleName -ieq 'StateMotion.aex' } | ForEach-Object {
  [pscustomobject]@{
    path=$_.FileName
    sha256=(Get-FileHash -Algorithm SHA256 -LiteralPath $_.FileName).Hash
    fileVersion=$_.FileVersionInfo.FileVersion
    premiereVersion=$p.MainModule.FileVersionInfo.ProductVersion
  }
})
ConvertTo-Json -InputObject $loaded -Compress
"""
    while proc.poll() is None:
        if log.is_file():
            result=subprocess.run([ps,'-NoProfile','-NonInteractive','-Command',script],
                                  env=dict(os.environ,SM_PROBE_PID=str(proc.pid)),timeout=25,
                                  capture_output=True,encoding='utf-8-sig',check=True)
            return check_module(json.loads(result.stdout),installed,expected)
        time.sleep(0.5)
    raise ValueError('Premiere exited without a fresh development render log.')


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('premiere',type=Path)
    p.add_argument('--backend',choices=['cuda','cpu','opencl'],required=True)
    p.add_argument('--release',required=True,type=Path)
    p.add_argument('--manifest-sha256',required=True)
    p.add_argument('--report',required=True,type=Path)
    p.add_argument('--extra-root',type=Path,action='append',default=[])
    args=p.parse_args()
    if sys.platform!='win32':
        raise ValueError('Windows Premiere required')
    exe=args.premiere.resolve(strict=True)
    if exe.name.lower()!='adobe premiere pro.exe' or not exe.is_relative_to(Path(os.environ['ProgramFiles'])/'Adobe'):
        raise ValueError('Select the installed Premiere executable under Program Files/Adobe')
    manifest=release.verify_directory(args.release,args.manifest_sha256)
    if manifest['channel']!='host-validation' or manifest['licenseProfile']!='development':
        raise ValueError('Diagnostics require a development profile')
    if args.report.exists() or not args.report.parent.is_dir():
        raise ValueError('Choose a new evidence filename in an existing folder')
    common=Path(os.environ['ProgramFiles'])/'Adobe/Common'
    expected=manifest['artifacts']['native']['sha256']
    installed=find_installation([common/'Plug-ins/7.0/MediaCore',common/'Plugins/7.0/MediaCore',
                                 exe.parent/'Plug-ins',exe.parent/'Plugins',*args.extra_root],expected)
    env=dict(os.environ,STATEMOTION_HOST_DIAGNOSTICS='1',
             STATEMOTION_ENABLE_CUDA='1' if args.backend=='cuda' else '0')
    env.pop('STATEMOTION_DISABLE_OPENCL',None)
    if args.backend=='cpu':
        env['STATEMOTION_DISABLE_OPENCL']='1'
    logdir=Path(env['TEMP'])
    previous=set(logdir.glob('StateMotion-host-diagnostic-*.log'))
    print('Use an opaque colorful clip in a fresh 1080p project. Apply only Gentle Push, play, test Undo/Redo and export, then exit Premiere. Run fades in a separate session.')
    proc=subprocess.Popen([str(exe)],cwd=exe.parent,env=env)
    log=logdir/f'StateMotion-host-diagnostic-{proc.pid}.log'
    if log in previous:
        raise ValueError('PID has an existing log. Exit Premiere normally and retry.')
    module=observe(proc,log,installed,expected)
    print('Verified loaded module:',module,'Release component:',manifest['nativeComponentVersion'],flush=True)
    if proc.wait()!=0 or log in previous or not log.is_file() or log.is_symlink():
        raise ValueError('No clean session with fresh diagnostics. Close existing Premiere processes before retrying.')
    count=inspect_frames(log.read_text().splitlines(),args.backend)
    with args.report.open('xb') as stream:
        stream.write(release.json_bytes({'scope':'development module and render diagnostics only',
            'commit':manifest['source']['commit'],'manifestSha256':args.manifest_sha256,
            'nativeSha256':expected,'nativeVersion':manifest['nativeComponentVersion'],
            'fileVersion':module.get('fileVersion'),'premiereVersion':module['premiereVersion'],
            'pid':proc.pid,'loadedPathVerified':True,'backend':args.backend,'frames':count,
            'diagnosticSha256':release.sha(log.read_bytes())}))
    print(f'Observed {count} nonblack {args.backend} effect renders. Check playback, Undo and exported file separately.')


if __name__=='__main__':
    try: main()
    except (ValueError,OSError,subprocess.SubprocessError) as error: sys.exit(str(error))
