"""palette_reorder (Lua), off-ramp remap (Lua) and same_pixels on small indexed .aseprite fixtures."""
import sys

sys.dont_write_bytecode = True

import hashlib
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest import mock

PARTRIG = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PARTRIG))

import colour  # noqa: E402
from checks.testkit import fixture as fx  # noqa: E402
from colour import aseprite_run, palette_reorder, same_pixels  # noqa: E402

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


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def read_palette(file):
    return aseprite_run.run_lua(palette_reorder.LUA, {"file": str(file), "mode": "read"})


@unittest.skipUnless(HAVE_ASEPRITE, "aseprite not on PATH")
class ColourFinishing(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory(prefix="partrig-colour-ase-")
        self.tmp = Path(self._tmp.name)
        self.clean = fx.write_case(fx.mini_desc(), self.tmp / "clean", with_aseprite=True)

    def tearDown(self):
        self._tmp.cleanup()

    def build(self, desc, sub):
        return fx.write_case(desc, self.tmp / sub, with_aseprite=True)

    def test_reorder_restores_ramp_order_with_identical_pixels(self):
        d, _ = shuffled(fx.mini_desc(), extra=["#ff00ffff"])
        case = self.build(d, "c1")
        before = sha(case["aseprite"])
        dry = colour.reorder(case["aseprite"], fx.COLORS, dry_run=True)
        self.assertEqual(sha(case["aseprite"]), before)
        self.assertEqual(dry["dropped"], [13])
        self.assertEqual(dry["old_to_new"], {str(k): old for k, old in enumerate(SHUFFLE)})
        res = colour.reorder(case["aseprite"], fx.COLORS)
        self.assertEqual(res["verified"]["px"], 0)
        self.assertGreater(res["verified"]["files"], 6)
        info = read_palette(case["aseprite"])
        self.assertEqual(info["palette"], fx.palette_of(fx.COLORS))
        self.assertEqual(info["transparent"], 0)
        clean = read_palette(self.clean["aseprite"])
        self.assertEqual({k: v["px"] for k, v in info["used"].items()}, {k: v["px"] for k, v in clean["used"].items()})
        self.assertTrue(same_pixels.compare_files(case["aseprite"], self.clean["aseprite"])["same"])
        self.assertEqual(sorted(p.name for p in case["dir"].iterdir()), ["build", "mini.aseprite", "mini.colors.json"])

    def test_spec_colour_flow(self):
        """Spec 10 step 8 end to end: check -> reorder refused -> remap -> answer -> reorder -> same as clean."""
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
        with self.assertRaises(colour.ColourError) as e:
            colour.reorder(case["aseprite"], fx.COLORS)
        self.assertEqual(e.exception.code, "E_CHECK_FAIL")
        self.assertEqual(e.exception.details["findings"][0]["data"]["de"], 1.01)

        plan = colour.remap_plan(rep)
        px = colour.remap(case["aseprite"], plan["auto"])["px"]
        self.assertEqual(px, {"head.side": 3, "arm_near.down": 1})
        # torso still draws hair.1: asked, not moved. Reorder would accept it (hair.1 is declared);
        # keeping a part on its own ramps is B4's job, not the reorder's.
        self.assertEqual(colour.reorder(case["aseprite"], fx.COLORS, dry_run=True)["dropped"], [13, 14])
        # the user answers "cloth.1" for the two torso pixels
        pal = [h[:7] for h in read_palette(case["aseprite"])["palette"]]
        answer = [[pal.index(fx.COLORS["ramps"]["hair"][1]), pal.index(fx.COLORS["ramps"]["cloth"][1])]]
        self.assertEqual(colour.remap(case["aseprite"], [{"part": "torso", "variant": "base", "index_map": answer}]),
                         {"px": {"torso.base": 2}})
        res = colour.reorder(case["aseprite"], fx.COLORS)
        self.assertEqual(res["dropped"], [13, 14])
        self.assertEqual(len(res["palette"]), 13)
        self.assertEqual(read_palette(case["aseprite"])["palette"], fx.palette_of(fx.COLORS))
        self.assertTrue(same_pixels.compare_files(case["aseprite"], self.clean["aseprite"])["same"])
        self.assertEqual(colour.check(self.clean["rig_path"], frames_dir=self.clean["frames"])["fail"], 0)

    def test_reorder_refuses_drawn_colour_without_a_ramp(self):
        d = fx.mini_desc()
        d["palette"].append("#d08a66ff")
        d["symbols"] = list(fx.SYMBOLS[:14])
        arm = fx.variant(d, "arm_near", "down")
        arm["rows"] = fx.set_pixel(arm["rows"], 1, 8, fx.SYMBOLS[13])
        case = self.build(d, "off")
        before = sha(case["aseprite"])
        with self.assertRaises(colour.ColourError) as e:
            colour.reorder(case["aseprite"], fx.COLORS)
        self.assertEqual(e.exception.code, "E_OFF_RAMP")
        self.assertEqual(e.exception.details["colors"], [{"hex": "#d08a66", "index": 13, "px": 1,
                                                          "where": [{"part": "arm_near", "variant": "down"}]}])
        self.assertEqual(sha(case["aseprite"]), before)

    def test_changed_pixels_abort_reorder(self):
        d, _ = shuffled(fx.mini_desc())
        case = self.build(d, "nz")
        before = sha(case["aseprite"])
        fake = {"same": False, "files": 54, "px": 3, "differ": {"leg_near~f-3.png": {"px": 3}}, "missing": []}
        with mock.patch.object(palette_reorder.same_pixels, "compare_files", return_value=fake):
            with self.assertRaises(colour.ColourError) as e:
                colour.reorder(case["aseprite"], fx.COLORS)
        self.assertEqual((e.exception.code, e.exception.details["px"]), ("E_NOT_ZERO", 3))
        self.assertEqual(sha(case["aseprite"]), before)
        self.assertEqual(sorted(p.name for p in case["dir"].iterdir()), ["build", "mini.aseprite", "mini.colors.json"])

    def test_same_pixels_sees_a_hidden_change(self):
        d = fx.mini_desc()
        leg = fx.variant(d, "leg_far", "back")  # walk:1 only, mostly under leg_near
        leg["rows"] = fx.set_pixel(leg["rows"], 3, 3, fx.symbol_of(fx.COLORS)["boot.0"])
        case = self.build(d, "hid")
        cmp = same_pixels.compare_files(case["aseprite"], self.clean["aseprite"])
        self.assertFalse(cmp["same"])
        self.assertEqual(sorted(cmp["differ"]), ["leg_far~f-3.png"])
        cli = [sys.executable, str(PARTRIG / "colour" / "same_pixels.py")]
        env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1")
        self.assertEqual(subprocess.run(cli + [str(case["aseprite"]), str(self.clean["aseprite"])], env=env,
                                        capture_output=True).returncode, 1)
        self.assertEqual(subprocess.run(cli + [str(self.clean["frames"]), str(self.clean["frames"])], env=env,
                                        capture_output=True).returncode, 0)


if __name__ == "__main__":
    unittest.main()
