import struct
import unittest
from compare_host_stills import parse_bmp, compare, Thresholds


def make_bmp(rows, *, top_down=False, offset=54, pad=0xab, zero_image_size=False):
    # Rows are logical top-to-bottom arrays of RGB tuples.
    width, height = len(rows[0]), len(rows)
    stride = (width * 3 + 3) & ~3
    raw = b"".join(bytes(v for rgb in row for v in reversed(rgb)) + bytes([pad])*(stride-width*3)
                   for row in (rows if top_down else rows[::-1]))
    file_hdr = struct.pack("<2sIHHI", b"BM", offset+len(raw), 0, 0, offset)
    dib = struct.pack("<IiiHHIIiiII", 40, width, -height if top_down else height,
                      1, 24, 0, 0 if zero_image_size else len(raw), 0, 0, 0, 0)
    return file_hdr+dib+bytes(offset-54)+raw


class HostStillTests(unittest.TestCase):
    def setUp(self):
        self.rows = [[(255, 0, 0), (0, 255, 0), (0, 0, 255)],
                     [(20, 40, 100), (10, 30, 20), (255, 255, 255)]]
        self.data = make_bmp(self.rows)
        self.ref = parse_bmp(self.data)

    def test_identity_with_opposite_orientation_padding_and_offset(self):
        new = parse_bmp(make_bmp(self.rows, top_down=True, offset=70, pad=0, zero_image_size=True))
        report = compare(self.ref, new, "identity")
        self.assertEqual(report["status"], "PASS")
        self.assertEqual(report["metrics"]["meanAbsoluteRgbError"], 0)
        self.assertEqual(report["metrics"]["maximumRgbError"], 0)
        self.assertEqual(report["reference"]["decodedStride"], 12)
        self.assertEqual(report["candidate"]["pixelOffset"], 70)
        self.assertEqual(report["candidate"]["rowOrder"], "top-down")

    def test_completely_black_with_nonblack_padding_fails_both_modes(self):
        black = parse_bmp(make_bmp([[(0,0,0)]*3]*2, pad=255))
        for mode in ("identity","motion"):
            report = compare(self.ref, black, mode)
            self.assertEqual(report["status"], "FAIL")
            self.assertEqual(report["candidate"]["nonzeroChannels"],0)
            self.assertIn("Candidate is completely black",report["failures"])
            self.assertGreater(report["metrics"]["meanAbsoluteRgbError"],0)

    def test_noop_motion_fails_identity_passes(self):
        self.assertEqual(compare(self.ref,self.ref,"identity")["status"],"PASS")
        self.assertEqual(compare(self.ref,self.ref,"motion")["status"],"FAIL")

    def test_motion_mean_and_fraction_pass(self):
        moved = parse_bmp(make_bmp([row[::-1] for row in self.rows]))
        report = compare(self.ref,moved,"motion")
        self.assertEqual(report["status"],"PASS")
        self.assertGreater(report["metrics"]["changedPixelFraction"],0)

    def test_identity_per_channel_and_max_separate_from_overall_mean(self):
        changed = parse_bmp(make_bmp([[(235,0,0),*self.rows[0][1:]],self.rows[1]]))
        report = compare(self.ref,changed,"identity",Thresholds(identity_mean=2,identity_channel_mean=2,identity_max=30,identity_channel_max=19))
        self.assertEqual(report["status"],"FAIL")
        self.assertLessEqual(report["metrics"]["meanAbsoluteRgbError"],2)
        self.assertEqual(report["metrics"]["perChannel"]["red"]["maximumError"],20)
        self.assertEqual(report["metrics"]["perChannel"]["blue"]["maximumError"],0)
        self.assertTrue(any("red maximum" in failure for failure in report["failures"]))

    def test_identity_thresholds_tolerate_small_color_noise(self):
        changed = parse_bmp(make_bmp([[(254,0,0),*self.rows[0][1:]],self.rows[1]]))
        report = compare(self.ref,changed,"identity")
        self.assertEqual(report["status"],"PASS")
        self.assertEqual(report["metrics"]["maximumRgbError"],1)

    def test_motion_requires_fraction_not_just_single_outlier(self):
        rows = [[(200,100,50)]*10 for _ in range(10)]
        changed = [r[:] for r in rows]; changed[0][0]=(0,0,0)
        report = compare(parse_bmp(make_bmp(rows)),parse_bmp(make_bmp(changed)),
                         "motion",Thresholds(motion_mean=.1,motion_changed_fraction=.1))
        self.assertEqual(report["status"],"FAIL")
        self.assertEqual(report["metrics"]["changedPixelFraction"],.01)
        self.assertTrue(any("changed pixels" in s for s in report["failures"]))

    def test_bad_headers_offsets_and_sizes(self):
        cases = [
            (0,"<2s",b"XX"),(2,"<I",len(self.data)-1),
            (6,"<H",1),(10,"<I",53),(10,"<I",len(self.data)+1),
            (14,"<I",108),(18,"<i",0),(18,"<i",8193),(22,"<i",0),
            (26,"<H",2),(28,"<H",32),(30,"<I",1),(34,"<I",2),(46,"<I",1),
        ]
        for offset,fmt,value in cases:
            with self.subTest(offset=offset,value=value):
                broken=bytearray(self.data);struct.pack_into(fmt,broken,offset,value)
                with self.assertRaises(ValueError):
                    parse_bmp(bytes(broken))

    def test_truncation_and_trailing_pixels_fail(self):
        for bad in (self.data[:53],self.data[:-1],self.data+b"x"):
            with self.assertRaises(ValueError):
                parse_bmp(bad)

    def test_dimension_mismatch(self):
        small=parse_bmp(make_bmp([[(1,2,3)]]))
        with self.assertRaisesRegex(ValueError,"dimensions mismatch"):
            compare(self.ref,small,"identity")

    def test_invalid_thresholds(self):
        for limits in (Thresholds(identity_mean=float("nan")),Thresholds(change_pixel_threshold=255),
                       Thresholds(motion_mean=0),Thresholds(motion_changed_fraction=0)):
            with self.assertRaises(ValueError):
                compare(self.ref,self.ref,"motion",limits)

    def test_black_reference_rejected(self):
        black=parse_bmp(make_bmp([[(0,0,0)]*3]*2))
        self.assertEqual(compare(black,black,"identity")["status"],"FAIL")
        self.assertEqual(compare(black,self.ref,"motion")["status"],"FAIL")


if __name__=="__main__":
    unittest.main()
