#!/usr/bin/env python3
"""Compare same-frame uncompressed BMP24 host-export stills.

Independent pixel gate, not proof of Adobe origin. Identity mode expects an
unchanged visible frame (within stated thresholds). Motion mode expects a
meaningfully changed, nonblack frame, not merely a no-op or transparent-black
failure. BMP rows are normalized top-to-bottom and measured as RGB8; row
padding is never counted as pixels. Deliberately reject unsupported BMP
variants rather than guessing offset, channel order, compression or stride.
"""
import argparse
from dataclasses import dataclass
import hashlib
import json
import math
from pathlib import Path
import struct

MAX_SIDE = 8192
MAX_PIXELS = 35_000_000  # accommodates UHD 8K, bounds memory and processing
MAX_FILE = 128 * 1024 * 1024
DIB_SIZE = 40  # BITMAPINFOHEADER as emitted by the actual Adobe host test
CHANNELS = ("red", "green", "blue")


@dataclass(frozen=True)
class Bitmap:
    width: int
    height: int
    stride: int
    offset: int
    bottom_up: bool
    data: bytes
    file_name: str
    sha256: str

    def row(self, y):
        """View of logical top-to-bottom BGR bytes, excluding alignment padding."""
        if not 0 <= y < self.height:
            raise IndexError("BMP row out of bounds")
        physical = self.height - 1 - y if self.bottom_up else y
        start = self.offset + physical * self.stride
        return memoryview(self.data)[start:start + self.width * 3]


def parse_bmp(data, file_name="<bytes>"):
    """Strict, bounded BMP24 BI_RGB decoder for the host-export format in scope."""
    if not isinstance(data, bytes) or not 54 <= len(data) <= MAX_FILE:
        raise ValueError("BMP is truncated, nonbinary or exceeds file-size bound")
    magic, file_size, r1, r2, offset = struct.unpack_from("<2sIHHI", data, 0)
    if magic != b"BM" or r1 or r2:
        raise ValueError("Invalid BMP file header or reserved fields")
    if file_size != len(data):
        raise ValueError("Declared BMP file size does not equal actual byte size")
    dib = struct.unpack_from("<IiiHHIIiiII", data, 14)
    header_size, width, signed_height, planes, bits, compression, image_size, _, _, colors, important = dib
    if header_size != DIB_SIZE or planes != 1 or bits != 24 or compression != 0:
        raise ValueError("Only uncompressed 24-bit RGB BITMAPINFOHEADER files are supported")
    if colors or important:
        raise ValueError("Unexpected indexed-color metadata for BMP24")
    height = abs(signed_height)
    if not 1 <= width <= MAX_SIDE or not 1 <= height <= MAX_SIDE or width * height > MAX_PIXELS:
        raise ValueError("Invalid or excessive BMP dimensions")
    if not 14 + DIB_SIZE <= offset <= len(data):
        raise ValueError("BMP pixel offset overlaps header or exceeds file")
    stride = (width * 3 + 3) & ~3
    expected = stride * height
    # BI_RGB writer may set sizeImage=0. Otherwise it must exactly describe rows,
    # including padding. Reject truncated pixels and unparsed trailing data.
    if image_size not in (0, expected) or len(data) - offset != expected:
        raise ValueError("BMP pixel span/stride does not match dimensions and declared image size")
    return Bitmap(width, height, stride, offset, signed_height > 0, data,
                  file_name, hashlib.sha256(data).hexdigest())


def read_bmp(path):
    if path.is_symlink() or not path.is_file():
        raise ValueError("Expected a regular, non-symlink BMP still")
    if not 54 <= path.stat().st_size <= MAX_FILE:
        raise ValueError("BMP exceeds file-size bound or is truncated")
    with path.open("rb") as f:
        data = f.read(MAX_FILE + 1)
    return parse_bmp(data, path.name)


@dataclass(frozen=True)
class Thresholds:
    identity_mean: float = 2.0
    identity_channel_mean: float = 2.0
    identity_max: int = 12
    identity_channel_max: int = 12
    motion_mean: float = 3.0
    motion_changed_fraction: float = .02
    change_pixel_threshold: int = 8

    def validate(self):
        for value in (self.identity_mean, self.identity_channel_mean, self.motion_mean):
            if type(value) not in (float, int) or not math.isfinite(value) or not 0 <= value <= 255:
                raise ValueError("Invalid mean error threshold")
        for value in (self.identity_max, self.identity_channel_max, self.change_pixel_threshold):
            if type(value) is not int or not 0 <= value <= 255:
                raise ValueError("Invalid integer channel threshold")
        if self.motion_mean <= 0 or not math.isfinite(self.motion_changed_fraction) or not 0 < self.motion_changed_fraction <= 1:
            raise ValueError("Motion requires positive mean and changed-pixel thresholds")
        if self.change_pixel_threshold >= 255:
            raise ValueError("Changed-pixel threshold must be below full channel range")
        return self


def compare(reference, candidate, mode, thresholds=Thresholds()):
    if mode not in ("identity", "motion"):
        raise ValueError("Unknown still comparison mode")
    thresholds.validate()
    if (reference.width, reference.height) != (candidate.width, candidate.height):
        raise ValueError("Reference/candidate BMP dimensions mismatch")
    count = reference.width * reference.height
    ref_total = can_total = ref_nz = can_nz = ref_max = can_max = changed = changed_exact = 0
    channel_total = [0, 0, 0]
    channel_max = [0, 0, 0]
    # BGR stored on disk. Channel statistics indexed in RGB order.
    for y in range(reference.height):
        a, b = reference.row(y), candidate.row(y)
        for i in range(0, len(a), 3):
            ab, ag, ar = a[i], a[i+1], a[i+2]
            bb, bg, br = b[i], b[i+1], b[i+2]
            db, dg, dr = abs(ab-bb), abs(ag-bg), abs(ar-br)
            ref_total += ab+ag+ar
            can_total += bb+bg+br
            ref_nz += (ab != 0)+(ag != 0)+(ar != 0)
            can_nz += (bb != 0)+(bg != 0)+(br != 0)
            ref_max = max(ref_max, ab, ag, ar)
            can_max = max(can_max, bb, bg, br)
            channel_total[0] += dr; channel_total[1] += dg; channel_total[2] += db
            channel_max[0] = max(channel_max[0], dr)
            channel_max[1] = max(channel_max[1], dg)
            channel_max[2] = max(channel_max[2], db)
            delta = max(dr, dg, db)
            changed += delta > thresholds.change_pixel_threshold
            changed_exact += delta > 0
    total_channels = count * 3
    mae = sum(channel_total) / total_channels
    max_error = max(channel_max)
    channel_means = [s / count for s in channel_total]
    fraction = changed / count
    failures = []
    if ref_nz == 0:
        failures.append("Reference is completely black; it cannot establish visible-output acceptance")
    if can_nz == 0:
        failures.append("Candidate is completely black")
    if mode == "identity":
        if mae > thresholds.identity_mean:
            failures.append("Overall mean absolute RGB error exceeds identity threshold")
        if max_error > thresholds.identity_max:
            failures.append("Overall maximum RGB error exceeds identity threshold")
        for channel, mean, maximum in zip(CHANNELS, channel_means, channel_max):
            if mean > thresholds.identity_channel_mean:
                failures.append(f"{channel} mean absolute error exceeds identity threshold")
            if maximum > thresholds.identity_channel_max:
                failures.append(f"{channel} maximum error exceeds identity threshold")
    else:
        if mae < thresholds.motion_mean:
            failures.append("Insufficient mean RGB difference: candidate may be a no-op")
        if fraction < thresholds.motion_changed_fraction:
            failures.append("Insufficient meaningfully changed pixels: candidate may be a no-op")

    def describe(bitmap, total, nonzero, maximum):
        return {"file": bitmap.file_name, "sha256": bitmap.sha256,
                "width": bitmap.width, "height": bitmap.height,
                "decodedStride": bitmap.stride, "pixelOffset": bitmap.offset,
                "rowOrder": "bottom-up" if bitmap.bottom_up else "top-down",
                "meanChannelValue": total / total_channels,
                "maximumChannelValue": maximum, "nonzeroChannels": nonzero,
                "totalChannels": total_channels, "completelyBlack": nonzero == 0}

    return {"scope": "SAME_FRAME_DECODED_STILL_COMPARISON_NOT_ADOBE_PROVENANCE",
            "mode": mode, "status": "FAIL" if failures else "PASS",
            "reference": describe(reference, ref_total, ref_nz, ref_max),
            "candidate": describe(candidate, can_total, can_nz, can_max),
            "metrics": {"meanAbsoluteRgbError": mae, "maximumRgbError": max_error,
                        "perChannel": {channel: {"meanAbsoluteError": mean, "maximumError": maximum}
                                       for channel, mean, maximum in zip(CHANNELS, channel_means, channel_max)},
                        "changedPixelFraction": fraction, "changedPixelCount": changed,
                        "anyDifferencePixelCount": changed_exact, "totalPixels": count},
            "thresholds": thresholds.__dict__, "failures": failures,
            "evidenceCaution": "Matching pixels do not establish Adobe provenance, playback, intended motion geometry, alpha retention or commercial certification."}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("identity", "motion"))
    parser.add_argument("reference", type=Path)
    parser.add_argument("candidate", type=Path)
    parser.add_argument("--identity-mean", type=float, default=2.)
    parser.add_argument("--identity-channel-mean", type=float, default=2.)
    parser.add_argument("--identity-max", type=int, default=12)
    parser.add_argument("--identity-channel-max", type=int, default=12)
    parser.add_argument("--motion-mean", type=float, default=3.)
    parser.add_argument("--motion-changed-fraction", type=float, default=.02)
    parser.add_argument("--change-pixel-threshold", type=int, default=8)
    args = parser.parse_args()
    try:
        limits = Thresholds(args.identity_mean, args.identity_channel_mean, args.identity_max,
                            args.identity_channel_max, args.motion_mean, args.motion_changed_fraction,
                            args.change_pixel_threshold)
        report = compare(read_bmp(args.reference.absolute()), read_bmp(args.candidate.absolute()), args.mode, limits)
    except (OSError, ValueError, struct.error) as e:
        print(json.dumps({"scope":"SAME_FRAME_DECODED_STILL_COMPARISON_NOT_ADOBE_PROVENANCE",
                          "status":"INVALID_INPUT", "failures":[str(e)]}, indent=2))
        raise SystemExit(2) from None
    print(json.dumps(report, indent=2))
    raise SystemExit(0 if report["status"] == "PASS" else 1)


if __name__ == "__main__":
    main()
