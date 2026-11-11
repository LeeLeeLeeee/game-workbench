"""colormath (numpy CIEDE2000 / OKLab), color_check A1-A8 / B1-B8 and the off-ramp remap plan."""
import sys

sys.dont_write_bytecode = True

import colorsys
import copy
import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

PARTRIG = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PARTRIG))
ENV = dict(os.environ, PYTHONDONTWRITEBYTECODE="1")

import colour  # noqa: E402
from checks.testkit import fixture as fx  # noqa: E402
from colour import colormath as cm  # noqa: E402
from colour.color_check import palette_findings  # noqa: E402

SYM = fx.symbol_of(fx.COLORS)

# Sharma, Wu, Dalal (2005), Table 1: L*a*b* pairs and CIEDE2000.
SHARMA = [
    ((50.0000, 2.6772, -79.7751), (50.0000, 0.0000, -82.7485), 2.0425),
    ((50.0000, 3.1571, -77.2803), (50.0000, 0.0000, -82.7485), 2.8615),
    ((50.0000, 2.8361, -74.0200), (50.0000, 0.0000, -82.7485), 3.4412),
    ((50.0000, -1.3802, -84.2814), (50.0000, 0.0000, -82.7485), 1.0000),
    ((50.0000, -1.1848, -84.8006), (50.0000, 0.0000, -82.7485), 1.0000),
    ((50.0000, -0.9009, -85.5211), (50.0000, 0.0000, -82.7485), 1.0000),
    ((50.0000, 0.0000, 0.0000), (50.0000, -1.0000, 2.0000), 2.3669),
    ((50.0000, -1.0000, 2.0000), (50.0000, 0.0000, 0.0000), 2.3669),
    ((50.0000, 2.4900, -0.0010), (50.0000, -2.4900, 0.0009), 7.1792),
    ((50.0000, 2.4900, -0.0010), (50.0000, -2.4900, 0.0010), 7.1792),
    ((50.0000, 2.4900, -0.0010), (50.0000, -2.4900, 0.0011), 7.2195),
    ((50.0000, 2.4900, -0.0010), (50.0000, -2.4900, 0.0012), 7.2195),
    ((50.0000, -0.0010, 2.4900), (50.0000, 0.0009, -2.4900), 4.8045),
    ((50.0000, -0.0010, 2.4900), (50.0000, 0.0010, -2.4900), 4.8045),
    ((50.0000, -0.0010, 2.4900), (50.0000, 0.0011, -2.4900), 4.7461),
    ((50.0000, 2.5000, 0.0000), (50.0000, 0.0000, -2.5000), 4.3065),
    ((50.0000, 2.5000, 0.0000), (73.0000, 25.0000, -18.0000), 27.1492),
    ((50.0000, 2.5000, 0.0000), (61.0000, -5.0000, 29.0000), 22.8977),
    ((50.0000, 2.5000, 0.0000), (56.0000, -27.0000, -3.0000), 31.9030),
    ((50.0000, 2.5000, 0.0000), (58.0000, 24.0000, 15.0000), 19.4535),
    ((50.0000, 2.5000, 0.0000), (50.0000, 3.1736, 0.5854), 1.0000),
    ((50.0000, 2.5000, 0.0000), (50.0000, 3.2972, 0.0000), 1.0000),
    ((50.0000, 2.5000, 0.0000), (50.0000, 1.8634, 0.5757), 1.0000),
    ((50.0000, 2.5000, 0.0000), (50.0000, 3.2592, 0.3350), 1.0000),
    ((60.2574, -34.0099, 36.2677), (60.4626, -34.1751, 39.4387), 1.2644),
    ((63.0109, -31.0961, -5.8663), (62.8187, -29.7946, -4.0864), 1.2630),
    ((61.2901, 3.7196, -5.3901), (61.4292, 2.2480, -4.9620), 1.8731),
    ((35.0831, -44.1164, 3.7933), (35.0232, -40.0716, 1.5901), 1.8645),
    ((22.7233, 20.0904, -46.6940), (23.0331, 14.9730, -42.5619), 2.0373),
    ((36.4612, 47.8580, 18.3852), (36.2715, 50.5065, 21.2231), 1.4146),
    ((90.8027, -2.0831, 1.4410), (91.1528, -1.6435, 0.0447), 1.4441),
    ((90.9257, -0.5406, -0.9208), (88.6381, -0.8985, -0.7239), 1.5381),
    ((6.7747, -0.2908, -2.4247), (5.8714, -0.0985, -2.2286), 0.6377),
    ((2.0776, 0.0795, -1.1350), (0.9033, -0.0636, -0.5514), 0.9082),
]


def de(a, b):
    return float(cm.de2000(cm.hex_rgb(a), cm.hex_rgb(b)))


class ColourMath(unittest.TestCase):
    def test_ciede2000_sharma_table(self):
        got = cm.ciede2000(np.array([s[0] for s in SHARMA]), np.array([s[1] for s in SHARMA]))
        np.testing.assert_allclose(got, [s[2] for s in SHARMA], atol=1e-4)
        np.testing.assert_allclose(cm.ciede2000(np.array([s[1] for s in SHARMA]), np.array([s[0] for s in SHARMA])),
                                   got, atol=1e-12)  # symmetric

    def test_oklab_reference_values(self):
        np.testing.assert_allclose(cm.oklab([255, 255, 255]), [1.0, 0.0, 0.0], atol=1e-6)
        np.testing.assert_allclose(cm.oklab([255, 0, 0]), [0.627955, 0.224863, 0.125846], atol=1e-5)
        np.testing.assert_allclose(cm.oklab([0, 0, 255]), [0.452014, -0.032457, -0.311528], atol=1e-5)
        np.testing.assert_allclose(cm.oklab([0, 0, 0]), [0, 0, 0], atol=1e-12)

    def test_hsv_hls_match_colorsys(self):
        rng = np.random.default_rng(7)
        rgb = rng.integers(0, 256, (300, 3))
        want = np.array([colorsys.rgb_to_hsv(*(c / 255)) for c in rgb])
        got = cm.hsv(rgb)
        np.testing.assert_allclose(got[:, 0], want[:, 0] * 360, atol=1e-9)
        np.testing.assert_allclose(got[:, 1:], want[:, 1:], atol=1e-12)
        np.testing.assert_allclose(cm.hls_s(rgb), [colorsys.rgb_to_hls(*(c / 255))[2] for c in rgb], atol=1e-12)
        self.assertEqual(float(cm.hue_delta(350, 10)), 20.0)

    def test_spec_reference_numbers(self):
        r = fx.COLORS["ramps"]
        self.assertAlmostEqual(de(r["hair"][0], r["boot"][1]), 6.81, places=2)
        self.assertAlmostEqual(de("#c47657", r["skin"][1]), 1.01, places=2)
        self.assertAlmostEqual(de("#d08a66", r["skin"][1]), 5.35, places=2)
        self.assertAlmostEqual(de(r["hair"][1], fx.COLORS["outline"]), 27.8, places=1)
        gap = cm.oklab(cm.hex_rgb(r["boot"][0]))[0] - cm.oklab(cm.hex_rgb(fx.COLORS["outline"]))[0]
        self.assertAlmostEqual(float(gap), 0.051, places=3)


class Palette(unittest.TestCase):
    def checks(self, colors, palette=None, usage=None):
        found, table = palette_findings(colors, palette, usage)
        return {(f["check"], f["level"]) for f in found}, found, table

    def test_spec_palette_is_clean(self):
        got, found, table = self.checks(fx.COLORS, fx.palette_of(fx.COLORS))
        self.assertEqual(found, [])
        self.assertEqual(sorted(table), ["boot", "cloth", "hair", "skin"])
        self.assertEqual(table["skin"]["L"], [0.484, 0.653, 0.816])

    def test_a1_shared_colour_and_a7_outline(self):
        c = copy.deepcopy(fx.COLORS)
        c["ramps"]["boot"][0] = c["ramps"]["hair"][0]
        c["outline"] = "#f8f8f8"
        got, found, _ = self.checks(c)
        self.assertIn(("A1", "FAIL"), got)
        self.assertEqual(sum(f["check"] == "A7" for f in found), 4)

    def test_a2_near_duplicate_bands(self):
        pal = fx.palette_of(fx.COLORS) + ["#c47657ff"]
        got, found, _ = self.checks(fx.COLORS, pal)
        a2 = [f for f in found if f["check"] == "A2"]
        self.assertEqual([(f["level"], f["data"]["a"], f["data"]["b"], f["data"]["de"]) for f in a2],
                         [("FAIL", "skin.1", "#c47657", 1.01)])
        warn = "#c3866a"  # dE00 about 4 from skin.1: between the FAIL and WARN limits
        self.assertTrue(3.0 <= de(warn, fx.COLORS["ramps"]["skin"][1]) < 4.5)
        got, found, _ = self.checks(fx.COLORS, fx.palette_of(fx.COLORS) + [warn + "ff"])
        self.assertEqual({(f["check"], f["level"]) for f in found if f["check"] == "A2"}, {("A2", "WARN")})

    def test_ramp_shape_checks(self):
        c = copy.deepcopy(fx.COLORS)
        c["ramps"]["skin"] = list(reversed(c["ramps"]["skin"]))           # A3 FAIL
        c["ramps"]["hair"] = ["#3a2418", "#3d2619", "#9c6a3a"]           # A4 FAIL
        c["ramps"]["cloth"] = ["#7a2020", "#b06a20", "#e04848"]          # A5 big shifts, back and forth
        c["ramps"]["boot"] = ["#303030", "#808080", "#ff2020"]           # A6 grey middle, burn, top saturated
        c["grey_ramps"] = []
        got, found, _ = self.checks(c)
        for want in [("A3", "FAIL"), ("A4", "FAIL"), ("A5", "WARN"), ("A6", "WARN")]:
            self.assertIn(want, got)
        a6 = [f["msg"] for f in found if f["check"] == "A6"]
        self.assertTrue(any("goes grey" in m for m in a6) and any("saturated and bright" in m for m in a6)
                        and any("more saturated" in m for m in a6), a6)
        self.assertTrue(any("back and forth" in f["msg"] for f in found if f["check"] == "A5"))
        c["grey_ramps"] = ["boot"]
        self.assertFalse(any("goes grey" in f["msg"] for f in self.checks(c)[1]))

    def test_a8_size_and_unused(self):
        extra = ["#%02x%02x%02xff" % (40 + 9 * i, 200 - 7 * i, (i * 53) % 256) for i in range(22)]
        pal = fx.palette_of(fx.COLORS) + extra
        got, found, _ = self.checks(fx.COLORS, pal, usage={1: 5})
        a8 = [f["msg"] for f in found if f["check"] == "A8"]
        self.assertTrue(any("34 colours > 32" in m for m in a8), a8)
        self.assertTrue(any("palette index 2 (skin.0) is not used" in m for m in a8))


class Pictures(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory(prefix="partrig-colour-")
        self.tmp = Path(self._tmp.name)

    def tearDown(self):
        self._tmp.cleanup()

    def run_check(self, desc, frames=True):
        case = fx.write_case(desc, self.tmp / f"c{len(list(self.tmp.iterdir()))}")
        return colour.check(case["rig_path"], frames_dir=case["frames"] if frames else None), case

    def of(self, rep, check, level=None):
        return [f for f in rep["findings"] if f["check"] == check and (level is None or f["level"] == level)]

    def test_clean_mini(self):
        rep, _ = self.run_check(fx.mini_desc())
        self.assertEqual((rep["fail"], rep["warn"]), (0, 0), rep["findings"])
        self.assertEqual(rep["ramps"]["boot"]["dE00"], [9.68])

    def test_spec_colour_defects_c2_c3_c4(self):
        """Spec 10 step 8: near-duplicate colour, off-ramp pixels, a pixel of the wrong ramp."""
        d = seeded_colour_desc()
        rep, _ = self.run_check(d)
        a2 = self.of(rep, "A2")
        self.assertEqual([(f["level"], f["data"]["a"], f["data"]["b"], f["data"]["de"]) for f in a2],
                         [("FAIL", "skin.1", "#c47657", 1.01)])
        b4 = {f["part"] + "." + f["variant"]: f for f in self.of(rep, "B4")}
        self.assertEqual(sorted(b4), ["arm_near.down", "head.side", "torso.base"])
        head = b4["head.side"]
        self.assertEqual((head["level"], head["data"]["px"], head["frame"]), ("FAIL", 3, "idle:1"))
        self.assertEqual({(s["to"], s["de"], s["auto"]) for s in head["data"]["suggest"]}, {("skin.1", 1.01, True)})
        self.assertEqual(head["data"]["off_ramp"], [[2, 4, "#c47657"], [3, 4, "#c47657"], [4, 4, "#c47657"]])
        self.assertEqual(head["at"], [21, 18])
        arm = b4["arm_near.down"]
        self.assertEqual([(s["x"], s["y"], s["to"], s["de"], s["auto"]) for s in arm["data"]["suggest"]],
                         [(1, 8, "skin.1", 5.35, True)])
        torso = b4["torso.base"]
        self.assertEqual({(s["reason"], s["nearest"], s["de"], s["auto"]) for s in torso["data"]["suggest"]},
                         {("no_close_step", "outline", 27.8, False)})
        self.assertEqual(torso["data"]["off_ramp"], [[2, 5, "hair.1"], [3, 5, "hair.1"]])

        plan = colour.remap_plan(rep)
        self.assertEqual(sorted((e["part"], e["variant"], e["map"], e["px"]) for e in plan["auto"]),
                         [("arm_near", "down", [{"from": "#d08a66", "to": "skin.1"}], 1),
                          ("head", "side", [{"from": "#c47657", "to": "skin.1"}], 3)])
        self.assertEqual([(a["part"], a["variant"], a["x"], a["y"], a["reason"]) for a in plan["ask"]],
                         [("torso", "base", 2, 5, "no_close_step"), ("torso", "base", 3, 5, "no_close_step")])

    def test_wrong_part_is_reported_not_recoloured(self):
        d = fx.mini_desc()
        side = fx.variant(d, "head", "side")
        side["rows"] = fx.set_pixel(side["rows"], 3, 1, SYM["hair.0"])  # under the hair's hair.0 row
        rep, _ = self.run_check(d)
        b4 = self.of(rep, "B4")
        self.assertEqual(len(b4), 1)
        s = b4[0]["data"]["suggest"][0]
        self.assertEqual((s["reason"], s["part"], s["auto"]), ("wrong_part", "hair", False))
        self.assertEqual(colour.remap_plan(rep)["auto"], [])

    def test_thick_outline_and_noise(self):
        d = fx.mini_desc()
        arm = fx.variant(d, "arm_near", "down")
        arm["rows"] = fx.set_pixel(arm["rows"], 1, 1, "1")
        t = fx.variant(d, "torso", "base")
        for x, y in [(2, 4), (4, 4), (6, 4), (2, 6), (4, 6), (6, 6)]:
            t["rows"] = fx.set_pixel(t["rows"], x, y, SYM["cloth.2"])
        for x in (1, 3, 5, 7):
            t["rows"] = fx.set_pixel(t["rows"], x, 5, SYM["cloth.0"])
        rep, _ = self.run_check(d)
        b6 = self.of(rep, "B6", "WARN")
        self.assertEqual([(f["part"], f["variant"], f["data"]["blocks"], f["data"]["pixels"]) for f in b6],
                         [("arm_near", "down", 2, [[0, 0], [1, 0]])])
        b7 = self.of(rep, "B7", "WARN")
        self.assertEqual([(f["part"], f["data"]["px"]) for f in b7], [("torso", 10)])

    def test_low_contrast_boundary_without_outline(self):
        d = fx.mini_desc()
        d["colors"]["parts"]["leg_near"] = ["cloth", "boot", "hair"]
        st = fx.variant(d, "leg_near", "straight")
        for x in (1, 2):
            st["rows"] = fx.set_pixel(st["rows"], x, 6, SYM["hair.0"])  # hair.0 on boot.1: dE00 6.81
        rep, _ = self.run_check(d)
        b8 = self.of(rep, "B8", "WARN")
        self.assertEqual([f["frame"] for f in b8], ["idle:1", "idle:2", "walk:2"])
        self.assertEqual((b8[0]["data"]["ramps"], b8[0]["data"]["pairs"], b8[0]["part"]), (["boot", "hair"], 2,
                                                                                          "leg_near"))

    def test_silhouette_outline_share(self):
        d = fx.mini_desc()
        head = fx.variant(d, "head", "side")
        head["rows"] = fx.box(11, 10, 0, 0, 11, 10, [SYM["skin.2"]] * 2 + [SYM["skin.1"]] * 4 + [SYM["skin.0"]] * 2,
                              [(0, 0, 1, 10), (10, 0, 1, 10)])
        rep, _ = self.run_check(d)
        b5 = self.of(rep, "B5", "WARN")
        self.assertEqual(len(b5), 6)
        self.assertLess(b5[0]["data"]["share"], 0.9)
        self.assertEqual(b5[0]["part"], "head")

    def test_frame_alpha_and_off_palette(self):
        rep, case = self.run_check(fx.mini_desc())
        p = case["frames"] / "walk-2.png"
        img = np.asarray(Image.open(p)).copy()
        img[30, 24, 3] = 128
        img[40, 23] = [1, 2, 3, 255]
        Image.fromarray(img, "RGBA").save(p)
        rep = colour.check(case["rig_path"], frames_dir=case["frames"])
        self.assertEqual([(f["check"], f["frame"], f["at"]) for f in rep["findings"]],
                         [("B1", "walk:2", [24, 30]), ("B2", "walk:2", [23, 40])])

    def test_missing_colors_json_is_a_fail_not_a_crash(self):
        rig = fx.build_rig(fx.mini_desc())
        rep = colour.check(rig, {}, None)
        self.assertEqual([(f["check"], f["level"]) for f in rep["findings"]], [("A0", "FAIL")])

    def test_cli(self):
        case = fx.write_case(fx.mini_desc(), self.tmp / "cli")
        p = subprocess.run([sys.executable, str(PARTRIG / "colour" / "color_check.py"), "--rig", str(case["rig_path"]),
                            "--frames", str(case["frames"])], capture_output=True, text=True,
                           env=ENV)
        self.assertEqual(p.returncode, 0, p.stderr)
        out = json.loads(p.stdout)
        self.assertEqual((out["fail"], out["warn"], sorted(out["ramps"])), (0, 0, ["boot", "cloth", "hair", "skin"]))


def seeded_colour_desc():
    """mini plus spec 10 C2-C4 (C1, the shuffled palette, is in test_colour_aseprite)."""
    d = fx.mini_desc()
    d["palette"] += ["#c47657ff", "#d08a66ff"]
    d["symbols"] = list(fx.SYMBOLS[:15])
    c2, c3 = fx.SYMBOLS[13], fx.SYMBOLS[14]
    head = fx.variant(d, "head", "side")
    for x in (2, 3, 4):
        head["rows"] = fx.set_pixel(head["rows"], x, 4, c2)
    arm = fx.variant(d, "arm_near", "down")
    arm["rows"] = fx.set_pixel(arm["rows"], 1, 8, c3)
    torso = fx.variant(d, "torso", "base")
    for x in (2, 3):
        torso["rows"] = fx.set_pixel(torso["rows"], x, 5, SYM["hair.1"])
    return d


if __name__ == "__main__":
    unittest.main()
