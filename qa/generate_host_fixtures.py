#!/usr/bin/env python3
"""Build short deterministic synthetic video assets for an isolated Adobe test project.

No files from a customer's projects are read. These files are generated inputs,
not evidence of actual Premiere playback or export. A manifest includes input
hashes, decoded alpha verification and probed frame counts/settings.
"""
import argparse
import hashlib
import json
import shutil
import subprocess
from pathlib import Path
from fractions import Fraction


def ffmpeg(*args, **kwargs):
    return subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error",
                           "-nostdin", "-n", *args], check=True, **kwargs)


def probe(path):
    result = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0",
                             "-count_frames", "-show_entries",
                             "stream=codec_name,pix_fmt,width,height,r_frame_rate,nb_read_frames",
                             "-of", "json", str(path)], check=True, capture_output=True)
    streams = json.loads(result.stdout)["streams"]
    if len(streams) != 1:
        raise ValueError(f"Invalid video stream: {path}")
    return streams[0]


def sha_file(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def record(path, width, height, fps, count):
    info = probe(path)
    if (info["width"], info["height"], Fraction(info["r_frame_rate"]),
        int(info["nb_read_frames"])) != (width, height, Fraction(fps), count):
        raise ValueError(f"Unexpected fixture metadata: {info}")
    return {"file": path.name, "bytes": path.stat().st_size, "sha256": sha_file(path),
            "decodedFrames": count, "video": info}


def make_opaque(dst, width, height, fps, frame_count):
    # Animated high-contrast bars and moving test textures make a no-op
    # export detectable. A border marks all four edges. No protected footage.
    ffmpeg("-f", "lavfi", "-i", f"testsrc2=size={width}x{height}:rate={fps}",
           "-frames:v", str(frame_count), "-vf",
           "drawbox=x=0:y=0:w=iw:h=ih:color=white:t=4",
           "-an", "-c:v", "libx264", "-preset", "ultrafast", "-crf", "22",
           "-threads", "2", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(dst))
    return record(dst, width, height, fps, frame_count)


def make_alpha(dst):
    width, height, fps, count = 320, 180, "24", 48
    # Explicit raw RGBA generation avoids depending on host colorspace or
    # FFmpeg drawbox alpha compositing semantics. Rectangle moves each frame.
    # Three regions: fully transparent, partially transparent, fully opaque.
    # Use lossless QuickTime Animation, a conventional alpha-aware input.
    frames = bytearray()
    for index in range(count):
        x = 20 + 3 * index
        for y in range(height):
            row = bytearray(width * 4)
            if 48 <= y < 132:
                row[x * 4:(x+76)*4] = bytes([240, 40, 120, 128]) * 76
                row[(x+76)*4:(x+112)*4] = bytes([48, 225, 100, 255]) * 36
            frames.extend(row)
    ffmpeg("-f", "rawvideo", "-pixel_format", "rgba", "-video_size",
           f"{width}x{height}", "-framerate", fps, "-i", "pipe:0",
           "-frames:v", str(count), "-an", "-c:v", "qtrle", "-pix_fmt", "argb",
           "-threads", "2", str(dst), input=frames)
    result = record(dst, width, height, fps, count)
    decoded = subprocess.run(["ffmpeg", "-v", "error", "-nostdin", "-i", str(dst),
                              "-frames:v", "1", "-vf", "alphaextract", "-f",
                              "rawvideo", "pipe:1"], capture_output=True, check=True).stdout
    expected = {0: width * height - 112 * 84, 128: 76 * 84, 255: 36 * 84}
    if len(decoded) != width * height or any(decoded.count(bytes([alpha])) != n
                                             for alpha, n in expected.items()):
        raise ValueError("Lossless alpha fixture did not preserve exact transparency")
    result["decodedFirstFrameAlphaHistogram"] = expected
    return result


def create(out):
    if not shutil.which("ffmpeg") or not shutil.which("ffprobe"):
        raise RuntimeError("FFmpeg and FFprobe required")
    out.mkdir(parents=True, exist_ok=False)
    records = []
    for name, width, height, fps, count in [
        ("opaque-1080p24", 1920, 1080, "24", 48),
        ("opaque-720p2997", 1280, 720, "30000/1001", 60),
        ("opaque-portrait60", 720, 1280, "60", 120),
    ]:
        records.append(make_opaque(out / f"{name}.mp4", width, height, fps, count))
    records.append(make_alpha(out / "alpha-motion-24.mov"))
    manifest = {
        "classification": "GENERATED_TEST_INPUTS_NOT_ADOBE_HOST_RESULTS",
        "inputs": records,
        "notes": [
            "Use a new disposable project and never modify an existing user sequence.",
            "Test a source-trimmed duplicate (nonzero source In) and a second effect instance.",
            "Capture an unmodified control export and transformed Premiere/AME exports.",
        ],
    }
    (out / "fixture-manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    return manifest


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="new empty/nonexistent local directory")
    args = parser.parse_args()
    print(json.dumps(create(args.output.absolute()), indent=2))
