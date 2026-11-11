"""R1 against real Aseprite exports: small indexed tilemap .aseprite fixtures built by make_fixture.lua."""
import sys

sys.dont_write_bytecode = True

import copy
import shutil
import tempfile
import unittest
from pathlib import Path

PARTRIG = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PARTRIG))

import checks  # noqa: E402
from checks.testkit import fixture as fx  # noqa: E402

HAVE_ASEPRITE = shutil.which("aseprite") is not None


@unittest.skipUnless(HAVE_ASEPRITE, "aseprite not on PATH")
class AsepriteRedraw(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory(prefix="partrig-ase-")
        self.tmp = Path(self._tmp.name)

    def tearDown(self):
        self._tmp.cleanup()

    def build(self, desc, sub):
        return fx.write_case(desc, self.tmp / sub, with_aseprite=True)

    def test_zorder_probe_redraws_with_zero_difference(self):
        """Spec 3-3: hidden `_ref` between torso and arm, arm zIndex 0/-1/-2, negative position."""
        case = self.build(fx.zorder_desc(), "z")
        self.assertEqual(sorted(p.name for p in case["frames"].iterdir()),
                         ["idle-1.png", "idle-2.png", "walk-1.png", "walk-2.png"])
        rep = checks.run(case["rig_path"], case["frames"])
        self.assertEqual([f for f in rep["findings"] if f["check"] == "R1"], [])

    def test_zorder_without_hidden_slot_differs_from_aseprite(self):
        case = self.build(fx.zorder_desc(), "z2")
        rig = copy.deepcopy(case["rig"])
        rig["layers"] = [l for l in rig["layers"] if l["name"] != "_ref"]
        rig["layers"][1]["index"] = 2
        rig["parts"]["arm"]["layer"] = 2
        rep = checks.run(rig, case["frames"], root=case["root"])
        r1 = [f for f in rep["findings"] if f["check"] == "R1"]
        self.assertEqual([f["frame"] for f in r1], ["idle:2"])
        self.assertEqual(r1[0]["data"]["px"], 24)  # the 4x6 arm drawn behind instead of in front
        self.assertEqual(r1[0]["part"], "torso")

    def test_mini_matches_aseprite_and_passes(self):
        case = self.build(fx.mini_desc(), "m")
        rep = checks.run(case["rig_path"], case["frames"], phase="accept")
        self.assertEqual((rep["fail"], rep["warn"]), (0, 0), rep["findings"])

    def test_seeded_head_copy_in_aseprite_file(self):
        """Spec 10 D1 in a real file: the picture is explained by the metadata (R1 clean), R6 names it."""
        d = fx.mini_desc()
        side = fx.variant(d, "head", "side")
        rows = fx.set_pixel(side["rows"], 3, 5, fx.symbol_of(fx.COLORS)["skin.0"])
        fx.layer(d, "head")["variants"].append(fx.V("side_b", rows, side["ref"], side["anchors"]))
        d["frames"][fx.label_index(d, "walk:2")]["cels"]["head"]["v"] = "side_b"
        case = self.build(d, "d1")
        rep = checks.run(case["rig_path"], case["frames"])
        self.assertEqual([f["check"] for f in rep["findings"] if f["level"] == "FAIL"], ["R6"])
        self.assertEqual(rep["findings"][0]["msg"], "walk:2 head: side_b (expected side)")
        self.assertEqual([f["check"] for f in rep["findings"] if f["level"] == "WARN"], ["R2"])

    def test_metadata_out_of_step_with_file_fails_r1(self):
        """A rig.json that says walk:3 head is 1px lower than the file draws it."""
        case = self.build(fx.mini_desc(), "stale")
        rig = copy.deepcopy(case["rig"])
        for pl in rig["frames"][4]["parts"]:
            if pl["part"] in ("head", "eye", "hair"):
                pl["pos"][1] += 1
        rep = checks.run(rig, case["frames"], root=case["root"])
        r1 = [f for f in rep["findings"] if f["check"] == "R1"]
        self.assertEqual([f["frame"] for f in r1], ["walk:3"])
        self.assertIn(r1[0]["part"], ("head", "hair"))
        self.assertGreater(r1[0]["data"]["px"], 0)
        self.assertEqual(r1[0]["data"]["pick"]["frame"], "walk:3")


if __name__ == "__main__":
    unittest.main()
