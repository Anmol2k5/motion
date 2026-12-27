"""Negative regression proofs for the frozen legacy parameter/preset gate."""
import copy
import unittest
from verify_legacy_compatibility import LEGACY, ROOT, load, verify, verify_root


class FrozenCompatibilityTests(unittest.TestCase):
    def setUp(self):
        self.legacy = load(LEGACY)
        self.contract = load(ROOT / "shared/schema/parameter-contract.json")
        self.presets = {f.stem: load(f) for f in
                        (ROOT / "src/statemotion/panel/presets/bundled").glob("*.stmpreset")}
        self.manifest = load(ROOT / "src/statemotion/panel/manifest.json")
        self.pipl = (ROOT / "src/statemotion/adobe/statemotion_effect.r").read_text()
        self.assertEqual(len(self.legacy["parameters"]), 72)
        self.assertEqual(len(self.legacy["presets"]), 105)

    def verify(self):
        return verify(self.contract, self.presets, self.manifest, self.pipl, self.legacy)

    def assertError(self, fragment):
        self.assertTrue(any(fragment in s for s in self.verify()), self.verify())

    def test_actual_source_compatible(self):
        self.assertEqual(verify_root()["status"], "PASS")

    def test_order_only_regression(self):
        self.contract["parameters"][:2] = reversed(self.contract["parameters"][:2])
        self.assertError("Legacy parameter 0 changed")

    def test_old_default_regression(self):
        self.contract["parameters"][2]["oldProjectDefault"] = 999
        self.assertError("Legacy parameter 2 changed")

    def test_disk_id_regression(self):
        self.contract["parameters"][1]["diskId"] = self.contract["parameters"][0]["diskId"]
        self.assertError("Duplicate parameter diskId")

    def test_enum_regression(self):
        self.contract["enums"]["EasingMode"]["values"][1]["value"] = 7
        self.assertError("Legacy enum identity/order changed")

    def test_native_match_regression(self):
        self.pipl = self.pipl.replace("AE.io.github.anmol2k5.statemotion.effect", "new")
        self.assertError("Permanent native effect match name changed")

    def test_panel_id_regression(self):
        self.manifest["id"] = "sample.other"
        self.assertError("Permanent panel ID changed")

    def test_preset_removed(self):
        victim = next(iter(self.presets))
        del self.presets[victim]
        self.assertError("Original preset missing")

    def test_preset_value_changed(self):
        victim = next(iter(self.presets))
        self.presets[victim]["parameters"]["transition.durationSeconds"] = 123
        self.assertError("Original preset changed")

    def test_append_preserves_old_ids(self):
        p = copy.deepcopy(self.contract["parameters"][-1])
        p.update(logicalId="new.test", diskId=9999, wireName="New test")
        self.contract["parameters"].append(p)
        self.assertError("Appended parameters require a new binding revision")
        self.contract["bindingRevision"] += 1
        self.assertEqual(self.verify(), [])


if __name__ == "__main__":
    unittest.main()
