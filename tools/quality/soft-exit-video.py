"""Lossless codec round-trip and decodable Premiere test inputs. Invoked by verify-presets.ts."""
import csv
from hashlib import sha256
import json
from pathlib import Path
import shutil
import struct
import subprocess
import sys

width,height,fps,frames=640,360,30,150
frame_size=width*height*3


def ffmpeg(*args):
    subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-nostdin','-y',*map(str,args)],check=True)


def require(ok,message):
    if not ok:
        raise ValueError(message)


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def check(work,out):
    out.mkdir(exist_ok=True)
    video=['-f','rawvideo','-s',f'{width}x{height}','-pix_fmt','rgb24','-framerate',str(fps)]
    source=work/'foreground.rgb'
    bg=work/'backing.rgb'
    rendered=work/'composite.rgb'
    for file in [source,bg,rendered]:
        require(file.stat().st_size==frame_size*(frames+1),'Wrong frame count')
    # Very quiet deterministic noise makes any lost, offset or repeated sample detectable.
    pcm=work/'diagnostic.pcm'
    pcm.write_bytes(b''.join(struct.pack('<h',((i*37 ^ i//41) % 15)-7) for i in range(48000*5)))
    audio=['-f','s16le','-ar','48000','-ac','1','-i',pcm]
    encoded=out/'Soft-Exit-lossless.mov'
    # Explicitly exclude the mathematical endpoint at t=5 from the clip.
    for file,name in [(source,out/'V2-foreground.mov'),(bg,out/'V1-backing.mov'),(rendered,encoded)]:
        ffmpeg(*video,'-i',file,*(audio if file!=bg else []),'-t','5','-c:v','libx264rgb','-crf','0',
               '-preset','veryfast','-threads','2','-c:a','alac',name)
    # Distribution-friendly viewing copy, not used as a lossless reference.
    ffmpeg('-i',encoded,'-an','-pix_fmt','yuv420p','-c:v','libx264','-crf','15','-threads','2',
           '-movflags','+faststart',out/'Soft-Exit-preview.mp4')
    checks=[]
    for file,name in [(source,out/'V2-foreground.mov'),(bg,out/'V1-backing.mov'),(rendered,encoded)]:
        decoded=work/'decoded.rgb'
        ffmpeg('-i',name,'-map','0:v:0','-fps_mode','passthrough','-pix_fmt','rgb24','-f','rawvideo',decoded)
        times=subprocess.check_output(['ffprobe','-v','error','-select_streams','v:0','-show_entries',
            'frame=best_effort_timestamp_time','-of','json',str(name)])
        pts=[float(f['best_effort_timestamp_time']) for f in json.loads(times)['frames']]
        require(len(pts)==frames and all(abs(t-i/fps)<1e-6 for i,t in enumerate(pts)),'Video timestamp drift')
        item={'file':name.name,'sha256':digest(name),'frames':frames,'fps':fps,'maxChannelError':0}
        with file.open('rb') as expected,decoded.open('rb') as actual,source.open('rb') as initial:
            for i in range(frames):
                image=actual.read(frame_size)
                require(image==expected.read(frame_size),f'{name.name} RGB mismatch at frame {i}')
                if file==rendered:
                    require((image==initial.read(frame_size))==(i<=120),f'Unexpected fade at frame {i}')
            require(not actual.read(1),'Extra decoded video frames')
        if file!=bg:
            sound=work/'decoded.pcm'
            ffmpeg('-i',name,'-map','0:a:0','-f','s16le',sound)
            require(sound.read_bytes()==pcm.read_bytes(),'PCM continuity or sample mismatch')
            item.update(audioHz=48000,audioSamples=240000,pcmSha256=digest(sound))
        checks.append(item)
    # Test the exclusive boundary separately with a lossless PNG.
    endpoint=work/'endpoint.rgb'
    with rendered.open('rb') as r,bg.open('rb') as b:
        r.seek(frame_size*frames);b.seek(frame_size*frames)
        endpoint.write_bytes(r.read())
        require(endpoint.read_bytes()==b.read(),'t=5 differs from backing')
    png=out/'Soft-Exit-endpoint.png'
    ffmpeg(*video,'-i',endpoint,'-frames:v','1',png)
    ffmpeg('-i',png,'-f','rawvideo','-pix_fmt','rgb24',work/'endpoint-decoded.rgb')
    require(endpoint.read_bytes()==(work/'endpoint-decoded.rgb').read_bytes(),'Endpoint PNG drift')
    shutil.copyfile(work/'alpha.csv',out/'Soft-Exit-alpha.csv')
    with (work/'alpha.csv').open() as f:
        values=list(csv.DictReader(f))
    require(len(values)==151 and float(values[-1]['maxAlpha'])==0,'Incorrect endpoint alpha')
    report={'scope':'SDK-free production CPU render. Synthetic RGB foreground over animated teal backing. FFmpeg H.264 RGB + ALAC, no Adobe host.',
            'preset':'bundled-soft-exit','alignmentOverride':'ClipEnd','durationOverrideSeconds':1,
            'exclusiveEndSeconds':5,'alphaAtLastEncodedFrame':float(values[-2]['maxAlpha']),
            'alphaAtExclusiveEndpoint':0,'unchangedFramesInclusive':[0,120],'proofs':checks}
    (out/'verification.json').write_text(json.dumps(report,indent=2)+'\n')
    print('PASS Soft Exit lossless RGB, 150 video timestamps, 240000 PCM samples, separate t=5 transparent endpoint')


if __name__=='__main__':
    check(Path(sys.argv[1]),Path(sys.argv[2])/'soft-exit')
