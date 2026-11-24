"""외곽선 기준 (outline_rules.py, docs/asset-rules.md) on the rock golem's part rig and attack plan."""
import copy
import json
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).parent))
import clip  # noqa: E402
import outline_rules  # noqa: E402
import rig_partrig  # noqa: E402

REPO = Path(__file__).resolve().parents[2]
RIG = REPO / "examples/part-lab/rock_golem/rig-a9"
PLAN = REPO / "examples/part-lab/rock_golem/plans/attack.json"
ORIGINAL = REPO / "examples/sprite-lab/assets/characters/rock_golem/기준그림.png"


def golem_plan(walk_like=False):
    plan = json.loads(PLAN.read_text(encoding="utf-8"))
    for p in plan["poses"]:                  # the near arm stays in front of the torso (as test_clip's rig test)
        for k in ("arm_near_up", "arm_near_lo"):
            p.get("order", {}).pop(k, None)
        if walk_like:                         # no frame in the registered pose, as a walk loop
            p.setdefault("rot", {})["torso"] = p["rot"].get("torso", 0) + 4
    return plan


def boundary_lines(comp, line):
    sym, idx = comp["sym"], comp["idx"]
    h, w = sym.shape
    return {(y, x) for y, x in zip(*np.nonzero(sym == line))
            if any(0 <= y + dy < h and 0 <= x + dx < w and idx[y + dy, x + dx] not in (-1, idx[y, x])
                   for dy, dx in outline_rules.N4)}


class OutlineRulesTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        # a request folder where clip.py looks: <game>/art/make/.animations/<key>/<id>
        self.folder = Path(self.tmp.name) / "game/art/make/.animations/k/req"
        self.folder.mkdir(parents=True)
        self.spec = {"asset": "rock_golem", "motion": "attack"}
        self.original = np.array(Image.open(ORIGINAL).convert("RGBA"))

    def build(self, walk_like=False):
        (self.folder / "poses.json").write_text(json.dumps(golem_plan(walk_like)))
        if not (self.folder / "rig").exists():
            import shutil
            shutil.copytree(RIG, self.folder / "rig")
        rig_partrig.build(self.folder / "rig", self.folder / "poses.json", self.folder / clip.RIG_ROOT, "rock_golem", "attack")
        rig = self.rig()
        for k, parts in enumerate(rig.frames()):       # the frames rigbuild would draw from the shapes
            Image.fromarray(rig.render(rig.compose(parts))).save(self.folder / f"frame-{k}.png")
        return rig

    def rig(self):
        return outline_rules.Rig(self.folder / clip.RIG_ROOT / "rock_golem", self.folder / "rig", "attack")

    def faults(self):
        report = outline_rules.check(self.folder / clip.RIG_ROOT / "rock_golem", self.folder / "rig", "attack")
        return sum(len(f["faults"]) for f in report["frames"])

    def test_the_registered_pose_assembled_from_the_rig_is_the_original_and_has_no_fault(self):
        rig = self.build()
        rest = rig.render(rig.compose(rig.rest()))
        self.assertTrue(np.array_equal(rest, self.original))
        self.assertTrue(np.array_equal(rig.render(rig.compose(rig.frames()[0])), rest))   # frame 1 is the registered pose
        report = outline_rules.check(self.folder / clip.RIG_ROOT / "rock_golem", self.folder / "rig", "attack")
        self.assertEqual(report["frames"][0]["faults"], [])          # what the original has is no fault

    def test_turned_parts_break_the_rules_and_the_tidy_fixes_shapes_without_touching_the_registered_pose(self):
        rig = self.build()
        before = self.faults()
        lines = outline_rules.summary(outline_rules.check(self.folder / clip.RIG_ROOT / "rock_golem", self.folder / "rig", "attack"))
        self.assertTrue(before > 0 and lines and lines[0]["text"].startswith(f"{lines[0]['frame']}번: 외곽선 기준 "), lines[:2])
        got = outline_rules.tidy(self.folder / clip.RIG_ROOT / "rock_golem", self.folder / "rig", "attack")
        self.assertGreater(got["cells"], 0)
        self.assertEqual((got["before"], got["after"]), (before, self.faults()))
        self.assertLess(got["after"], before)
        rig = self.rig()
        self.assertTrue(np.array_equal(rig.render(rig.compose(rig.rest())), self.original))
        for key in got["shapes"]:
            self.assertTrue(Path(self.folder / clip.RIG_ROOT / "rock_golem" / "parts" / f"{key}.json").is_file())

    def test_the_tidy_never_lifts_a_foot_off_the_ground(self):
        """A pointed foot's last cell is shaped like a doubled step; trimming it lifted the spider's walk (frame 2)."""
        rig = self.build(walk_like=True)
        lowest = [int(np.nonzero((rig.compose(p)["sym"] != ".").any(1))[0].max()) for p in rig.frames()]
        outline_rules.tidy(self.folder / clip.RIG_ROOT / "rock_golem", self.folder / "rig", "attack")
        rig = self.rig()
        self.assertEqual([int(np.nonzero((rig.compose(p)["sym"] != ".").any(1))[0].max()) for p in rig.frames()], lowest)
        for parts in rig.frames():
            comp = rig.compose(parts)
            self.assertFalse([f for f in outline_rules.faults(rig, comp) if f["kind"] == "stair" and f["fix"] == "clear"
                              and f["y"] >= rig.ground - 1])

    def test_tidy_creates_no_new_colour_contacts(self):
        rig = self.build()
        before = [outline_rules.colour_contacts(rig.compose(parts), rig.line) for parts in rig.frames()]
        protected = outline_rules.restore_rest(rig.data, self.folder / "rig", "attack", rig.data)["protected"]
        got = outline_rules.tidy(rig.data, self.folder / "rig", "attack", protect=protected)
        self.assertGreater(got["cells"], 0)
        rig = self.rig()
        for contacts, parts in zip(before, rig.frames()):
            self.assertFalse(outline_rules.colour_contacts(rig.compose(parts), rig.line) - contacts)

    def test_rig_outline_restores_a_lost_boundary_but_not_the_rear_extra_line(self):
        rig = self.build()
        comp = rig.compose(rig.frames()[2])
        coords = ((68, 49), (68, 50))
        self.assertTrue(set(coords) <= boundary_lines(comp, rig.line))
        before = [outline_rules.colour_contacts(rig.compose(parts), rig.line) for parts in rig.frames()]
        for y, x in coords:
            key, ty, tx = rig.cell(comp, y, x)
            grid = rig.shape(key)["grid"]
            colour = outline_rules.inside_colour(grid, ty, tx, rig.line)
            self.assertNotIn(colour, (None, rig.line))
            grid[ty, tx] = colour
            rig.save(key)
        self.assertTrue(all(rig.compose(rig.frames()[2])["sym"][y, x] != rig.line for y, x in coords))
        self.assertTrue(outline_rules.colour_contacts(rig.compose(rig.frames()[2]), rig.line) - before[2])

        self.assertGreaterEqual(clip.rig_outline(self.folder, self.spec)["restored"], 1)
        rig = self.rig()
        sym = rig.compose(rig.frames()[2])["sym"]
        self.assertEqual(sym[68, 50], rig.line)
        self.assertNotIn(sym[68, 49], (".", rig.line))
        for contacts, parts in zip(before, rig.frames()):
            self.assertFalse(outline_rules.colour_contacts(rig.compose(parts), rig.line) - contacts)

    def test_tidy_fills_only_the_rear_double_and_keeps_part_colours_apart(self):
        rig = self.build()
        before = [rig.compose(parts) for parts in rig.frames()]
        outline_rules.tidy(rig.data, self.folder / "rig", "attack")
        rig = self.rig()
        lost = set()
        for frame, (was, parts) in enumerate(zip(before, rig.frames()), 1):
            comp = rig.compose(parts)
            sym, idx = comp["sym"], comp["idx"]
            lost.update((frame, y, x) for y, x in boundary_lines(was, rig.line) if sym[y, x] != rig.line)
            for y, x in zip(*np.nonzero((was["sym"] == rig.line) & (sym != rig.line) & (sym != "."))):
                for dy, dx in outline_rules.N4:
                    yy, xx = y + dy, x + dx
                    self.assertTrue(0 <= yy < sym.shape[0] and 0 <= xx < sym.shape[1])
                    self.assertNotEqual(sym[yy, xx], ".")
                    if sym[yy, xx] != rig.line:
                        self.assertEqual(idx[yy, xx], idx[y, x])
        sym = rig.compose(rig.frames()[2])["sym"]
        self.assertEqual(lost, {(3, 68, 49)})
        self.assertNotIn(sym[68, 49], (".", rig.line))     # rear leg's extra line
        self.assertEqual(sym[68, 50], rig.line)            # front leg's line

    def test_batch_rejects_edits_that_only_together_join_parts_or_open_the_outline(self):
        for frame, coords, erase in ((2, ((68, 49), (68, 50)), False), (1, ((32, 65), (31, 65)), True)):
            with self.subTest(frame=frame):
                rig = self.build()
                parts = rig.frames()[frame]
                comp = rig.compose(parts)
                edits = {}
                for i, (y, x) in enumerate(coords):
                    cell = key, ty, tx = rig.cell(comp, y, x)
                    grid = rig.shape(key)["grid"]
                    self.assertEqual(grid[ty, tx], rig.line)
                    edits[cell] = "." if erase and i == 1 else outline_rules.inside_colour(grid, ty, tx, rig.line)
                    self.assertIsNotNone(edits[cell])
                for cell, colour in edits.items():
                    self.assertEqual(outline_rules.apply_edits(rig, [(parts, comp)], {cell: colour}), {cell: colour})
                    key, ty, tx = cell
                    rig.shape(key)["grid"][ty, tx] = rig.line
                self.assertEqual(outline_rules.apply_edits(rig, [(parts, comp)], edits), {})
                np.testing.assert_array_equal(rig.compose(parts)["sym"], comp["sym"])

    def test_a_loop_without_the_registered_pose_still_keeps_the_base_shapes_it_shows(self):
        """A walk has no frame in the registered pose: rigoutline drew lines on base shapes the pose shows (Astra)."""
        self.build(walk_like=True)
        self.assertFalse(any(all(q["variant"] == "base" for q in parts) for parts in self.rig().frames()))
        # a base cell the registered pose shows, drawn on by an older rigoutline, is put back
        rig = self.rig()
        rest = rig.compose(rig.rest())
        y, x = map(int, np.argwhere((rest["sym"] != ".") & (rest["sym"] != rig.line))[0])
        key, ty, tx = rig.cell(rest, y, x)
        rig.shape(key)["grid"][ty, tx] = rig.line
        rig.save(key)
        got = clip.rig_outline(self.folder, self.spec)
        self.assertIn("standard", got)
        self.assertGreaterEqual(got["restored"], 1)
        rig = self.rig()
        self.assertTrue(np.array_equal(rig.render(rig.compose(rig.rest())), self.original))

    def test_another_outline_rule_is_not_held_to_the_darkest_line_rules(self):
        self.build()
        report = outline_rules.check(self.folder / clip.RIG_ROOT / "rock_golem", self.folder / "rig", "attack", "hue-dark")
        self.assertEqual((report["checked"], report["frames"]), (False, []))
        self.assertEqual(outline_rules.tidy(self.folder / clip.RIG_ROOT / "rock_golem", self.folder / "rig", "attack", "none")["cells"], 0)


if __name__ == "__main__":
    unittest.main()
