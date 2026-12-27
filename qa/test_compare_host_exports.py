"""Pure math tests; no Adobe host evidence is created by these fixtures."""
import unittest
from compare_host_exports import difference


class SampleDifferenceTests(unittest.TestCase):
    def test_hidden_transparent_rgb_ignored(self):
        delta=difference(bytes([20,255,40,0]),bytes([255,20,150,0]))
        self.assertEqual(delta["premultipliedRgbMae"],0)
        self.assertEqual(delta["alphaMae"],0)
        self.assertEqual(delta["changedPixelFraction"],0)

    def test_alpha_loss_detected(self):
        delta=difference(bytes([255,0,0,128]),bytes([255,0,0,255]))
        self.assertEqual(delta["maxAlphaError"],127)
        self.assertEqual(delta["alphaMae"],127)
        self.assertEqual(delta["premultipliedRgbMae"],127/3)
        self.assertEqual(delta["changedPixelFraction"],1)

    def test_exact(self):
        frame=bytes([1,2,3,4,5,6,7,255])
        delta=difference(frame,frame)
        self.assertEqual(delta["premultipliedRgbMae"],0)
        self.assertEqual(delta["leftMinAlpha"],4)

    def test_malformed(self):
        for a,b in [(b"",b""),(b"0123",b"12345678"),(b"123",b"123")]:
            with self.assertRaises(ValueError):
                difference(a,b)
