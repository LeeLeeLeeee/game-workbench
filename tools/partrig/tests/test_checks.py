"""rig_check R0-R9 and rig_render on synthetic rig.json fixtures (no Aseprite needed)."""
import sys

sys.dont_write_bytecode = True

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

import checks  # noqa: E402
from checks.testkit import fixture as fx  # noqa: E402

SYM = fx.symbol_of(fx.COLORS)


class Case(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory(prefix="partrig-test-")
        self.tmp = Path(self._tmp.name)

    def tearDown(self):
        self._tmp.cleanup()

    def check(self, desc, phase="edit", **kw):
        case = fx.write_case(desc, self.tmp / f"c{len(list(self.tmp.iterdir()))}")
        return checks.run(case["rig_path"], case["frames"], phase=phase, **kw), case

    def only(self, rep, check, level="FAIL"):
        return [f for f in rep["findings"] if f["check"] == check and f["level"] == level]

    def levels(self, rep):
        return sorted({(f["check"], f["level"]) for f in rep["findings"]})


class CleanMini(Case):
    def test_clean_fixture_passes_everything(self):
        rep, _ = self.check(fx.mini_desc(), phase="accept")
        self.assertEqual((rep["fail"], rep["warn"]), (0, 0), rep["findings"])

    def test_render_heights_match_spec_table(self):
        rig = fx.build_rig(fx.mini_desc())
        self.assertEqual([f["height"] for f in rig["frames"]], [35, 34, 34, 35, 34, 35])
        self.assertEqual(rig["frames"][0]["draw_order"],
                         ["arm_far", "leg_far", "leg_near", "torso", "head", "eye", "hair", "arm_near"])
        img = checks.render(rig, "idle:1")
        self.assertEqual(img.shape, (48, 48, 4))
        self.assertEqual(int((img[..., 3] > 0)[46:].sum()), 0)

    def test_owner_map_and_pick(self):
        rig = fx.build_rig(fx.mini_desc())
        own = checks.owner_map(rig, "idle:1")
        self.assertEqual(own[18][27], "eye")
        self.assertEqual(own[20][24], "head")
        self.assertIsNone(own[0][0])
        hit = checks.pick(rig, "#1", 27, 18)
        self.assertEqual([h["part"] for h in hit["stack"]], ["eye", "head"])
        self.assertEqual((hit["top"]["tx"], hit["top"]["ty"], hit["top"]["sym"]), (0, 0, "1"))

    def test_cli(self):
        rep, case = self.check(fx.mini_desc())
        p = subprocess.run([sys.executable, str(PARTRIG / "checks" / "rig_check.py"), "--rig", str(case["rig_path"]),
                            "--frames", str(case["frames"]), "--phase", "accept"], capture_output=True, text=True,
                           env=ENV)
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertEqual(json.loads(p.stdout)["fail"], 0)
        bad = subprocess.run([sys.executable, str(PARTRIG / "checks" / "rig_check.py"), "--phase", "x"],
                             capture_output=True, text=True, env=ENV)
        self.assertEqual(bad.returncode, 2)

    def test_package_import_path(self):
        p = subprocess.run([sys.executable, "-c", "import partrig.checks as c, partrig.colour as k; "
                            "print(c.run.__module__, k.check.__module__)"], cwd=PARTRIG.parent,
                           capture_output=True, text=True, env=ENV)
        self.assertEqual(p.stdout.split(), ["partrig.checks.rig_check", "partrig.colour.color_check"], p.stderr)


class SeededDefects(Case):
    def test_head_near_copy_is_named_by_frame_part_variant(self):
        d = fx.mini_desc()
        head = fx.layer(d, "head")
        side = fx.variant(d, "head", "side")
        rows = fx.set_pixel(side["rows"], 3, 5, SYM["skin.2"])  # one skin.1 pixel -> skin.2
        head["variants"].append(fx.V("side_b", rows, side["ref"], side["anchors"]))
        d["frames"][fx.label_index(d, "walk:2")]["cels"]["head"]["v"] = "side_b"
        rep, _ = self.check(d)
        r6 = self.only(rep, "R6")
        self.assertEqual(len(r6), 1, rep["findings"])
        self.assertEqual(r6[0]["msg"], "walk:2 head: side_b (expected side)")
        self.assertEqual((r6[0]["frame"], r6[0]["part"], r6[0]["variant"], r6[0]["at"]),
                         ("walk:2", "head", "side_b", [19, 14]))
        r2 = self.only(rep, "R2", "WARN")
        self.assertEqual(len(r2), 1)
        self.assertEqual((r2[0]["variant"], r2[0]["data"]["px"], r2[0]["data"]["pixels"]), ("side_b", 1, [[3, 5]]))
        self.assertEqual((r2[0]["frame"], r2[0]["at"]), ("walk:2", [22, 19]))
        self.assertEqual(rep["fail"], 1)

    def test_identical_copy_warns_in_edit_fails_in_accept(self):
        d = fx.mini_desc()
        side = fx.variant(d, "head", "side")
        fx.layer(d, "head")["variants"].append(fx.V("side_c", side["rows"], side["ref"], side["anchors"]))
        d["frames"][fx.label_index(d, "idle:1")]["cels"]["head"]["v"] = "side_c"
        edit, _ = self.check(d, phase="edit")
        acc, _ = self.check(d, phase="accept")
        same = [f for f in edit["findings"] if f["check"] == "R2" and "same picture" in f["msg"]]
        self.assertEqual(same[0]["level"], "WARN")
        same = [f for f in acc["findings"] if f["check"] == "R2" and "same picture" in f["msg"]]
        self.assertEqual((same[0]["level"], same[0]["variant"], same[0]["frame"]), ("FAIL", "side_c", "idle:1"))

    def test_wider_leg_variant_breaks_budget(self):
        d = fx.mini_desc()
        fwd = fx.variant(d, "leg_near", "forward")
        rows = []
        for r in fwd["rows"]:  # spec 10 D2: right edge 1px right, gap filled with the left neighbour
            x = max((i for i, ch in enumerate(r) if ch != "."), default=-1)
            if 0 < x and x + 1 < len(r):
                r = r[:x] + r[x - 1] + r[x] + r[x + 2:]
            rows.append(r)
        fwd["rows"] = rows
        rep, _ = self.check(d)
        r5 = self.only(rep, "R5")
        self.assertEqual(len(r5), 1, rep["findings"])
        f = r5[0]
        self.assertEqual(f["msg"], "leg_near.forward dpx +8 (budget -6..2) (used in walk:1)")
        self.assertEqual((f["frame"], f["part"], f["variant"]), ("walk:1", "leg_near", "forward"))
        self.assertEqual((f["data"]["dw"], f["data"]["dh"], f["data"]["dpx"]), (1, -1, 8))
        self.assertEqual(f["data"]["used_in"], ["walk:1"])
        self.assertEqual(f["at"], [24, 34])
        self.assertEqual(rep["fail"], 1)

    def test_outline_gap_reports_tile_and_canvas_coords(self):
        d = fx.mini_desc()
        t = fx.variant(d, "torso", "base")
        t["rows"] = fx.set_pixel(t["rows"], 8, 6, SYM["cloth.1"])
        rep, _ = self.check(d)
        r7 = self.only(rep, "R7")
        self.assertEqual(len(r7), 1, rep["findings"])
        self.assertEqual((r7[0]["frame"], r7[0]["part"], r7[0]["variant"]), ("idle:1", "torso", "base"))
        self.assertEqual(r7[0]["data"]["pixels"], [[8, 6]])
        self.assertEqual(r7[0]["at"], [28, 29])

    def test_open_region_exempts_only_its_rectangle(self):
        d = fx.mini_desc()
        fx.variant(d, "leg_near", "straight")["open_region"] = []
        rep, _ = self.check(d)
        r7 = self.only(rep, "R7")
        self.assertEqual([(f["variant"], f["data"]["pixels"]) for f in r7],
                         [("straight", [[0, 0], [1, 0], [2, 0], [3, 0]])])

    def test_seam_off_by_more_than_slack(self):
        d = fx.mini_desc()
        cels = d["frames"][fx.label_index(d, "walk:3")]["cels"]
        for p in ("head", "eye", "hair"):  # head with its children, 2px down: neck slack is 1
            cels[p]["pos"][1] += 2
        rep, _ = self.check(d)
        r3 = self.only(rep, "R3")
        self.assertEqual(len(r3), 1, rep["findings"])
        self.assertEqual((r3[0]["frame"], r3[0]["part"], r3[0]["variant"]), ("walk:3", "head", "side"))
        self.assertEqual((r3[0]["data"]["off"], r3[0]["data"]["dist"], r3[0]["data"]["slack"]), ([0, 2], 2, 1))
        self.assertEqual(r3[0]["at"], [24, 26])

    def test_seam_gap_and_missing_parent(self):
        d = fx.mini_desc()
        d["frames"][fx.label_index(d, "walk:2")]["cels"]["arm_near"]["pos"][0] += 8
        del d["frames"][fx.label_index(d, "walk:4")]["cels"]["head"]
        rep, _ = self.check(d)
        msgs = [f["msg"] for f in self.only(rep, "R3")]
        self.assertIn("walk:2 arm_near: joint torso.shoulder_near off (8,0), dist 8 > slack 0", msgs)
        self.assertIn("walk:2 arm_near does not touch torso (gap at the shoulder_near joint)", msgs)
        self.assertIn("walk:4 eye: parent head is not placed in this frame", msgs)
        self.assertIn("walk:4 hair: parent head is not placed in this frame", msgs)

    def test_ground_line(self):
        d = fx.mini_desc()
        for c in d["frames"][fx.label_index(d, "walk:2")]["cels"].values():
            c["pos"][1] -= 1
        d["frames"][fx.label_index(d, "idle:1")]["cels"]["leg_far"]["pos"][1] += 1
        rep, _ = self.check(d)
        r4 = {f["frame"]: f for f in self.only(rep, "R4")}
        self.assertEqual(sorted(r4), ["idle:1", "walk:2"])
        self.assertIn("below the ground line y=45", r4["idle:1"]["msg"])
        self.assertEqual((r4["idle:1"]["part"], r4["idle:1"]["at"]), ("leg_far", [21, 46]))
        self.assertIn("lowest pixel y=44", r4["walk:2"]["msg"])

    def test_taller_than_standing_warns(self):
        d = fx.mini_desc()
        cels = d["frames"][fx.label_index(d, "walk:2")]["cels"]
        for p in ("head", "eye", "hair"):
            cels[p]["pos"][1] -= 1
        rep, _ = self.check(d)
        self.assertEqual(rep["fail"], 0, rep["findings"])
        w = self.only(rep, "R5", "WARN")
        self.assertEqual([(f["frame"], f["part"], f["data"]["height"]) for f in w], [("walk:2", "hair", 36)])

    def test_taller_than_standing_fails_on_accept(self):
        """Review probe B: upper body 1px up in walk:2 and walk:4 makes walk 36 > idle 35."""
        d = fx.mini_desc()
        for lab in ("walk:2", "walk:4"):
            for p in ("torso", "head", "eye", "hair", "arm_near", "arm_far"):
                d["frames"][fx.label_index(d, lab)]["cels"][p]["pos"][1] -= 1
        rep, _ = self.check(d, phase="accept")
        self.assertEqual([(f["frame"], f["part"], f["data"]["height"]) for f in self.only(rep, "R5")],
                         [("walk:2", "hair", 36), ("walk:4", "hair", 36)])
        d["airborne_tags"] = ["walk"]
        rep, _ = self.check(d, phase="accept")
        self.assertEqual(self.only(rep, "R5"), [])

    def test_equipment_above_the_head_is_not_height(self):
        d = fx.mini_desc()
        d["layers"].append(fx.P("weapon", [1, 4], None, None, 0, "held", None, [fx.V("held", ["1"] * 4, [0, 0])],
                                kind="equip"))
        d["colors"]["parts"]["weapon"] = []
        for f in d["frames"]:
            f["cels"]["weapon"] = fx.C("held", 30, 8)
        d["frames"][fx.label_index(d, "walk:2")]["cels"]["weapon"]["pos"][1] = 5
        rep, _ = self.check(d, phase="accept")
        self.assertEqual([f for f in rep["findings"] if f["check"] in ("R3", "R5")], [])

    def test_face_cannot_be_hidden_or_dropped(self):
        """Review probe A: eye drawn under the head in walk:2, eye cel removed in walk:4."""
        d = fx.mini_desc()
        d["frames"][fx.label_index(d, "walk:2")]["cels"]["eye"]["z"] = -1
        del d["frames"][fx.label_index(d, "walk:4")]["cels"]["eye"]
        rep, _ = self.check(d)
        self.assertEqual([f["msg"] for f in self.only(rep, "R6")], ["walk:2 eye is drawn behind head (rule above)"])
        self.assertEqual([f["msg"] for f in self.only(rep, "R3")],
                         ["walk:4 eye: not placed in this frame; body parts placed in idle stay in every frame"])

    def test_variants_rule_and_unnamed_tile(self):
        d = fx.mini_desc()
        eye = fx.layer(d, "eye")
        eye["variants"].append(fx.V("half", [".", "1"], [0, 0]))
        eye["variants"].append(fx.V(None, ["1", "."], [0, 0]))   # tile #4, no name
        d["frames"][fx.label_index(d, "walk:1")]["cels"]["eye"]["v"] = "half"
        d["frames"][fx.label_index(d, "walk:3")]["cels"]["eye"] = {"tile": 4, "pos": [27, 19], "z": 0}
        rep, _ = self.check(d)
        r6 = [f["msg"] for f in self.only(rep, "R6")]
        self.assertEqual(r6, ["walk:1 eye: half (allowed: open, closed)", "walk:3 eye: #4 (allowed: open, closed)"])
        r2 = self.only(rep, "R2")
        self.assertEqual((r2[0]["msg"], r2[0]["frame"], r2[0]["at"]), ("eye tile #4 has no variant name (used in "
                                                                       "walk:3)", "walk:3", [27, 19]))
        half_copy = [f for f in self.only(rep, "R2", "WARN") if f["variant"] == "half"]
        self.assertTrue(half_copy and "same picture as eye.closed" in half_copy[0]["msg"])

    def test_overlap_and_order_rules(self):
        d = fx.mini_desc()
        d["rules"] += [{"type": "inside", "part": "arm_near", "of": "head"},
                       {"type": "not_cover", "part": "arm_near", "target": "torso", "tags": ["walk"]},
                       {"type": "above", "part": "torso", "target": "arm_near", "tags": ["idle"]},
                       {"type": "spin", "part": "torso"}]
        rep, _ = self.check(d)
        r6 = self.only(rep, "R6")
        inside = [f for f in r6 if "rule inside" in f["msg"]]
        self.assertEqual(len(inside), 6)
        self.assertEqual(inside[0]["msg"], "idle:1 arm_near: 33 px outside head (rule inside), first at (24,25)")
        cover = [f for f in r6 if "rule not_cover" in f["msg"]]
        self.assertEqual([f["frame"] for f in cover], ["walk:1", "walk:2", "walk:3", "walk:4"])
        self.assertTrue(all(f["data"]["px"] > 0 and f["at"] for f in cover))
        above = [f for f in r6 if "rule above" in f["msg"]]
        self.assertEqual([f["msg"] for f in above], ["idle:1 torso is drawn behind arm_near (rule above)",
                                                    "idle:2 torso is drawn behind arm_near (rule above)"])
        self.assertTrue(any("bad rule" in f["msg"] for f in r6))

    def test_hang_rule(self):
        d = fx.mini_desc()
        d["rules"] += [{"type": "hang", "part": "arm_near", "of": "arm_near", "target": "torso", "max_dx": 0},
                       {"type": "hang", "part": "arm_near", "of": "arm_near", "target": "torso"}]
        rep, _ = self.check(d)
        hang = [f for f in self.only(rep, "R6") if "rule hang" in f["msg"]]
        self.assertEqual([(f["frame"], f["data"]["dx"], f["data"]["rule"]) for f in hang], [("walk:3", 0.5, 6)])
        self.assertIn("arm_near.forward joint", hang[0]["msg"])
        from partrig.plan import check_rules
        with self.assertRaises(Exception):
            check_rules([{"type": "above", "part": "head", "target": "torso", "max_dx": 1}], ["head", "torso"])
        check_rules([{"type": "hang", "part": "head", "of": "torso", "target": "torso", "max_dx": 1}], ["head", "torso"])

    def test_one_variant_tie_uses_base(self):
        d = fx.mini_desc()
        side = fx.variant(d, "head", "side")
        rows = side["rows"]
        for x in range(1, 10):  # a clearly different face, not a near copy
            rows = fx.set_pixel(rows, x, 6, SYM["skin.2"])
        fx.layer(d, "head")["variants"].append(fx.V("front", rows, side["ref"], side["anchors"]))
        for lab in ("walk:1", "walk:2", "walk:3"):
            d["frames"][fx.label_index(d, lab)]["cels"]["head"]["v"] = "front"
        rep, _ = self.check(d)
        self.assertEqual([f["msg"] for f in self.only(rep, "R6")],
                         ["walk:1 head: front (expected side)", "walk:2 head: front (expected side)",
                          "walk:3 head: front (expected side)"])

    def test_structure(self):
        d = fx.mini_desc()
        d["frames"][fx.label_index(d, "walk:2")]["cels"]["arm_far"]["linked"] = True
        d["frames"][fx.label_index(d, "walk:4")]["cels"]["eye"] = {"tile": 0, "pos": [27, 18], "z": 0}
        d["layers"].insert(0, {"name": "_sketch", "ref": True, "visible": True, "cels": {}})
        d["tags"][1]["to"] = 5
        rep, _ = self.check(d)
        msgs = [f["msg"] for f in self.only(rep, "R0")]
        self.assertIn("reference layer _sketch is visible; '_' layers must stay hidden", msgs)
        self.assertIn("walk:2 arm_far: linked cel; every frame needs its own cel", msgs)
        self.assertIn("walk:4 eye: cel uses tile 0 (the empty tile)", msgs)
        self.assertIn("walk:4: frame 6 is in 0 tags; every frame belongs to exactly one tag", msgs)

    def test_palette_structure_against_colors_json(self):
        d = fx.mini_desc()
        d["colors"]["outline"] = "#000000"
        rep, _ = self.check(d)
        self.assertIn("palette index 1 is #1a1420, colors.json outline is #000000",
                      [f["msg"] for f in self.only(rep, "R0")])

    def test_border_pixels(self):
        d = fx.mini_desc()
        for c in d["frames"][fx.label_index(d, "idle:1")]["cels"].values():
            c["pos"][0] -= 18
        rep, _ = self.check(d)
        r8 = self.only(rep, "R8")
        self.assertEqual([(f["frame"], f["part"], f["at"]) for f in r8], [("idle:1", "hair", [0, 11])])


class RedrawAndHashes(Case):
    def test_r1_names_first_differing_pixel_and_pick(self):
        rep, case = self.check(fx.mini_desc())
        p = case["frames"] / "walk-3.png"
        img = np.asarray(Image.open(p)).copy()
        img[20, 24] = [255, 0, 255, 255]
        Image.fromarray(img, "RGBA").save(p)
        (case["frames"] / "idle-2.png").unlink()
        rep = checks.run(case["rig_path"], case["frames"])
        r1 = {f["frame"]: f for f in self.only(rep, "R1")}
        self.assertEqual(sorted(r1), ["idle:2", "walk:3"])
        f = r1["walk:3"]
        self.assertEqual((f["at"], f["part"], f["variant"], f["data"]["px"], f["data"]["got"]),
                         ([24, 20], "head", "side", 1, "#ff00ffff"))
        self.assertEqual(f["data"]["pick"]["top"]["tx"], 5)
        self.assertIn("missing", r1["idle:2"]["msg"])

    def test_r1_layer_slot_counts_hidden_layers(self):
        """Without counting the hidden `_ref` slot, frame 2 (arm zIndex -1) would draw behind torso."""
        rig = fx.build_rig(fx.zorder_desc())
        self.assertEqual(checks.pick(rig, "idle:2", 13, 11)["top"]["part"], "arm")
        self.assertEqual(checks.pick(rig, "walk:1", 13, 11)["top"]["part"], "torso")
        wrong = copy.deepcopy(rig)
        wrong["parts"]["arm"]["layer"] = 2
        self.assertEqual(checks.pick(wrong, "idle:2", 13, 11)["top"]["part"], "torso")

    def test_r9_source_changed(self):
        rep, case = self.check(fx.mini_desc())
        case["aseprite"].write_bytes(b"edited in the GUI")
        rep = checks.run(case["rig_path"], case["frames"])
        r9 = self.only(rep, "R9")
        self.assertEqual(len(r9), 1)
        self.assertIn("mini/mini.aseprite changed after rig.json was made", r9[0]["msg"])
        rep = checks.run(case["rig"], case["frames"])  # a dict and no root: R9 cannot run
        self.assertEqual([f["msg"] for f in self.only(rep, "R9", "WARN")],
                         ["PARTRIG_ROOT unknown; source hashes not checked"])

    def test_findings_sorted_fail_first_then_check_then_frame(self):
        d = fx.mini_desc()
        cels = d["frames"][fx.label_index(d, "walk:2")]["cels"]
        for p in ("head", "eye", "hair"):
            cels[p]["pos"][1] -= 1
        d["frames"][fx.label_index(d, "idle:1")]["cels"]["leg_far"]["pos"][1] += 1
        d["frames"][fx.label_index(d, "walk:4")]["cels"]["arm_near"]["pos"][0] += 1
        rep, _ = self.check(d)
        keys = [(f["level"], f["check"]) for f in rep["findings"]]
        self.assertEqual(keys, [("FAIL", "R3"), ("FAIL", "R4"), ("WARN", "R5")])


if __name__ == "__main__":
    unittest.main()
