"""Start an installed Windows Premiere test session and inspect fresh effect diagnostics."""
import argparse
from pathlib import Path
import os
import subprocess
import sys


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
        pixels=stages.get('rendered-output',{})
        if pixels.get('invalid')!='0' or int(pixels.get('sampleCount',0))<=0:
            raise ValueError('Missing output samples')
        if int(pixels.get('nonzeroRGB',0))>0 and int(pixels.get('nonzeroAlpha',0))>0:
            valid+=1
    if valid<2:
        raise ValueError(f'Need two successful nonblack {backend} frames. Check that the installed development effect is rendering.')
    return valid


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('premiere',type=Path)
    p.add_argument('--backend',choices=['cuda','cpu','opencl'],required=True)
    args=p.parse_args()
    if sys.platform!='win32':
        raise ValueError('Windows Premiere required')
    exe=args.premiere.resolve(strict=True)
    if exe.name.lower()!='adobe premiere pro.exe' or not exe.is_relative_to(Path(os.environ['ProgramFiles'])/'Adobe'):
        raise ValueError('Select the installed Premiere executable under Program Files/Adobe')
    env=dict(os.environ,STATEMOTION_HOST_DIAGNOSTICS='1',
             STATEMOTION_ENABLE_CUDA='1' if args.backend=='cuda' else '0')
    env.pop('STATEMOTION_DISABLE_OPENCL',None)
    if args.backend=='cpu':
        env['STATEMOTION_DISABLE_OPENCL']='1'
    logdir=Path(env['TEMP'])
    previous=set(logdir.glob('StateMotion-host-diagnostic-*.log'))
    print('Use a disposable 1080p project with colorful footage. Apply Gentle Push, play, test Undo and export, then exit Premiere.')
    proc=subprocess.Popen([str(exe)],cwd=exe.parent,env=env)
    log=logdir/f'StateMotion-host-diagnostic-{proc.pid}.log'
    if proc.wait()!=0 or log in previous or not log.is_file() or log.is_symlink():
        raise ValueError('No clean session with fresh diagnostics. Close existing Premiere processes before retrying.')
    count=inspect_frames(log.read_text().splitlines(),args.backend)
    print(f'Observed {count} nonblack {args.backend} effect renders. Check playback, Undo and exported file separately.')


if __name__=='__main__':
    try: main()
    except (ValueError,OSError) as error: sys.exit(str(error))
