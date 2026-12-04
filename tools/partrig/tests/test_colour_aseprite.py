"""colour.check on small indexed .aseprite fixtures exported by Aseprite."""
import sys

sys.dont_write_bytecode = True

import shutil
import tempfile
import unittest
from pathlib import Path

PARTRIG = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PARTRIG))

import colour  # noqa: E402
from checks.testkit import fixture as fx  # noqa: E402

HAVE_ASEPRITE = shutil.which("aseprite") is not None
SHUFFLE = [0, 1, 12, 5, 9, 2, 11, 7, 3, 10, 4, 8, 6]  # new index -> old index (spec 10 C1)


def shuffled(desc, extra=()):
    """Spec 10 C1: palette 2-12 shuffled, tile bytes rewritten to match (the picture is unchanged)."""
    pal = desc["palette"]
    sym = {fx.SYMBOLS[old]: fx.SYMBOLS[new] for new, old in enumerate(SHUFFLE)}
    for L in desc["layers"]:
        for v in L.get("variants", []):
            v["rows"] = ["".join(sym[ch] for ch in r) for r in v["rows"]]
    desc["palette"] = [pal[i] for i in SHUFFLE] + list(extra)
    desc["symbols"] = list(fx.SYMBOLS[:len(desc["palette"])])
    return desc, sym


@unittest.skipUnless(HAVE_ASEPRITE, "aseprite not on PATH")
class ColourCheck(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory(prefix="partrig-colour-ase-")
        self.tmp = Path(self._tmp.name)
        self.clean = fx.write_case(fx.mini_desc(), self.tmp / "clean", with_aseprite=True)

    def tearDown(self):
        self._tmp.cleanup()

    def build(self, desc, sub):
        return fx.write_case(desc, self.tmp / sub, with_aseprite=True)

    def test_check_names_off_ramp_colours(self):
        """Spec 10 step 8, the check: near-duplicate palette colours and off-ramp pixels fail; the clean case passes."""
        d, sym = shuffled(fx.mini_desc(), extra=["#c47657ff", "#d08a66ff"])
        S = fx.symbol_of(fx.COLORS)
        head = fx.variant(d, "head", "side")
        for x in (2, 3, 4):
            head["rows"] = fx.set_pixel(head["rows"], x, 4, fx.SYMBOLS[13])
        arm = fx.variant(d, "arm_near", "down")
        arm["rows"] = fx.set_pixel(arm["rows"], 1, 8, fx.SYMBOLS[14])
        torso = fx.variant(d, "torso", "base")
        for x in (2, 3):
            torso["rows"] = fx.set_pixel(torso["rows"], x, 5, sym[S["hair.1"]])
        case = self.build(d, "c")
        rep = colour.check(case["rig_path"], frames_dir=case["frames"])
        self.assertEqual(sorted((f["check"], f["level"], f["part"]) for f in rep["findings"]),
                         [("A2", "FAIL", None), ("B4", "FAIL", "arm_near"), ("B4", "FAIL", "head"),
                          ("B4", "FAIL", "torso")])
        self.assertEqual(colour.check(self.clean["rig_path"], frames_dir=self.clean["frames"])["fail"], 0)


if __name__ == "__main__":
    unittest.main()
