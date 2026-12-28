#!/usr/bin/env python3
"""Compare independently produced Premiere/AME exports against an unmodified control.

This tool cannot establish Adobe provenance; it reports measured decoded sample
differences only. It refuses mismatched dimensions/cadence or unbounded footage.
Outputs intentionally distinguish matching exports from evidence of a real effect,
and retain per-input SHA-256 hashes. RGB beneath zero alpha is ignored because it
cannot affect compositing, while the raw alpha channel is measured independently.
"""
import argparse
import hashlib
import json
import math
import shutil
import subprocess
from fractions import Fraction
from pathlib import Path


def run(args):
    return subprocess.run(args, check=True, capture_output=True).stdout


def sha_file(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def track(path):
    if path.is_symlink() or not path.is_file() or path.stat().st_size == 0:
        raise ValueError(f"Expected a regular nonempty test export: {path}")
    data = json.loads(run(["ffprobe", "-v", "error", "-select_streams", "v:0",
                           "-show_entries", "stream=width,height,r_frame_rate,duration,codec_name,pix_fmt:format=duration",
                           "-of", "json", str(path)]))
    if len(data["streams"]) != 1:
        raise ValueError("Exactly one video stream required")
    stream = data["streams"][0]
    duration = float(stream.get("duration") or data["format"]["duration"])
    if not math.isfinite(duration) or not 0 < duration <= 30:
        raise ValueError("Use an isolated test export no longer than 30 seconds")
    if not 0 < stream["width"] <= 8192 or not 0 < stream["height"] <= 8192:
        raise ValueError("Invalid or unsupported dimensions")
    fps = Fraction(stream["r_frame_rate"])
    if not 1 <= fps <= 120:
        raise ValueError("Unsupported frame rate")
    decoded = json.loads(run(["ffprobe", "-v", "error", "-select_streams", "v:0",
                              "-show_entries", "frame=best_effort_timestamp_time",
                              "-of", "json", str(path)]))["frames"]
    timestamps = [float(f["best_effort_timestamp_time"]) for f in decoded]
    if len(timestamps) < 3 or len(timestamps) > 3600 or any(not math.isfinite(v) for v in timestamps):
        raise ValueError("Expected bounded decoded frame timestamps")
    first = timestamps[0]
    timestamps = [v-first for v in timestamps]
    if any(a>=b for a,b in zip(timestamps,timestamps[1:])):
        raise ValueError("Nonmonotonic frame timestamps")
    cadence = 1/float(fps)
    if any(abs(v-index*cadence) > .12*cadence for index,v in enumerate(timestamps)):
        raise ValueError("Variable or mismatched cadence requires manual alignment")
    return {"file": path.name, "sha256": sha_file(path), "bytes": path.stat().st_size,
            "width": stream["width"], "height": stream["height"], "fps": str(fps),
            "codec": stream["codec_name"], "pixFmt": stream["pix_fmt"],
            "frames": len(timestamps), "timestamps": timestamps}


def sample(path, index, width, height):
    decoded = run(["ffmpeg", "-v", "error", "-nostdin", "-i", str(path),
                   "-vf", f"select=eq(n\\,{index}),scale={width}:{height}:flags=area,format=rgba",
                   "-frames:v", "1", "-an", "-f", "rawvideo", "pipe:1"])
    if len(decoded) != width*height*4:
        raise ValueError(f"Unexpected frame size {len(decoded)} in {path.name}")
    return decoded


def difference(left, right):
    if len(left) != len(right) or not len(left) or len(left)%4:
        raise ValueError("Mismatched decoded RGBA samples")
    rgb_delta = alpha_delta = changed = 0
    right_alpha_min = 255
    left_alpha_min = 255
    max_alpha = 0
    pixels = len(left)//4
    for i in range(0,len(left),4):
        la, ra = left[i+3], right[i+3]
        # Integer premultiplication to 8 bits for comparable visible RGB.
        delta = sum(abs((left[i+k]*la+127)//255 - (right[i+k]*ra+127)//255)
                    for k in range(3))
        adelta = abs(la-ra)
        rgb_delta += delta
        alpha_delta += adelta
        changed += int(delta > 0 or adelta > 0)
        left_alpha_min = min(left_alpha_min, la)
        right_alpha_min = min(right_alpha_min, ra)
        max_alpha = max(max_alpha, adelta)
    return {"premultipliedRgbMae": rgb_delta/(pixels*3),
            "alphaMae": alpha_delta/pixels,
            "maxAlphaError": max_alpha, "changedPixelFraction": changed/pixels,
            "leftMinAlpha": left_alpha_min, "rightMinAlpha": right_alpha_min}


def compare(control, premiere, ame, *, tolerance=2.0, alpha_tolerance=.2,
            minimum_change=3.0, max_side=960, require_alpha=False):
    if not shutil.which("ffmpeg") or not shutil.which("ffprobe"):
        raise RuntimeError("FFmpeg and FFprobe required")
    if len({p.resolve() for p in [control,premiere,ame]}) != 3:
        raise ValueError("Three independently stored test files required")
    paths = [control,premiere,ame]
    tracks = [track(p) for p in paths]
    sample_format = (tracks[0]["width"],tracks[0]["height"],tracks[0]["fps"],tracks[0]["frames"])
    fps = float(Fraction(tracks[0]["fps"]))
    for t in tracks[1:]:
        if (t["width"], t["height"],t["fps"],t["frames"]) != sample_format:
            raise ValueError("Export dimensions, cadence or frame count mismatch")
        if any(abs(a-b)>.12/fps for a,b in zip(t["timestamps"],tracks[0]["timestamps"])):
            raise ValueError("Export timestamps do not align")
    width,height,_,frames = sample_format
    scale = min(1,max_side/max(width,height)) if max_side else 1
    sw,sh=max(1,round(width*scale)),max(1,round(height*scale))
    indices = sorted(set([0,frames//4,frames//2,(frames*3)//4,frames-1]))
    samples = []
    for i in indices:
        original, actual, encoded = [sample(p,i,sw,sh) for p in paths]
        samples.append({"frame":i,"relativeTimeSec":tracks[0]["timestamps"][i],
                        "rgbaSha256":[hashlib.sha256(f).hexdigest() for f in (original,actual,encoded)],
                        "controlVsPremiere":difference(original,actual),
                        "premiereVsAme":difference(actual,encoded)})
    # Agreement with an unchanged control is not enough to prove rendering.
    changed=any(s["controlVsPremiere"]["premultipliedRgbMae"] >= minimum_change or
                s["controlVsPremiere"]["alphaMae"] >= minimum_change for s in samples)
    agreement=all(s["premiereVsAme"]["premultipliedRgbMae"] <= tolerance and
                  s["premiereVsAme"]["alphaMae"] <= alpha_tolerance for s in samples)
    alpha_present=any(s["premiereVsAme"]["leftMinAlpha"]<255 and
                      s["premiereVsAme"]["rightMinAlpha"]<255 for s in samples)
    for t in tracks:
        del t["timestamps"]
    return {"scope":"DECODED_FRAME_COMPARISON_ONLY_NOT_ADOBE_PROVENANCE",
            "control":tracks[0],"premiere":tracks[1],"mediaEncoder":tracks[2],
            "originalDimensions":[width,height],"sampleDimensions":[sw,sh],
            "thresholds":{"rgbMae":tolerance,"alphaMae":alpha_tolerance,"minimumChange":minimum_change},
            "samples":samples,"differedFromControl":changed,"exportAgreement":agreement,
            "alphaRequired":require_alpha,"alphaObservedInBothExports":alpha_present,
            "status":"MEASURED_AGREEMENT_AND_CHANGE" if changed and agreement and (alpha_present or not require_alpha) else "CHECK_FAILED",
            "adobeHostCertification":"NOT_AUTOMATED"}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    for role in ("control","premiere","ame"):
        parser.add_argument(role,type=Path)
    parser.add_argument("--rgb-mae",type=float,default=2.0)
    parser.add_argument("--alpha-mae",type=float,default=.2)
    parser.add_argument("--minimum-change",type=float,default=3.0)
    parser.add_argument("--max-sample-side",type=int,default=960,help="0 means full resolution")
    parser.add_argument("--require-alpha",action="store_true",help="Both exports must retain nonopaque decoded samples")
    args=parser.parse_args()
    if (not all(math.isfinite(v) and 0<=v<=255 for v in (args.rgb_mae,args.alpha_mae,args.minimum_change))
        or args.minimum_change<=0 or not 0<=args.max_sample_side<=8192):
        parser.error("Invalid thresholds or sample bound")
    report=compare(args.control.absolute(),args.premiere.absolute(),args.ame.absolute(),
                   tolerance=args.rgb_mae,alpha_tolerance=args.alpha_mae,
                   minimum_change=args.minimum_change,max_side=args.max_sample_side,require_alpha=args.require_alpha)
    print(json.dumps(report,indent=2))
    raise SystemExit(report["status"]!="MEASURED_AGREEMENT_AND_CHANGE")


if __name__=="__main__":
    main()
