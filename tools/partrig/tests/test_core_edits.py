"""Each edit tool of spec 5-4 on a candidate copy: effect, scope and the before-value checks."""
import sys

sys.dont_write_bytecode = True

import json  # noqa: E402
import unittest  # noqa: E402

from test_core_kit import CoreCase, md5, run_fixture_lua, sha  # noqa: E402

from partrig import plan as planmod  # noqa: E402
from partrig import bridge  # noqa: E402
from partrig.imaging import load_rgba  # noqa: E402


def pos(rig, label, part):
    f = next(f for f in rig["frames"] if f["label"] == label)
    q = next((q for q in f["parts"] if q["part"] == part), None)
    return q and q["pos"]


class Placement(CoreCase):
    def test_part_move_with_children_only_named_frames(self):
        before = md5(self.r.file)
        e = self.r.edit("part_move", part="head", frames=["walk:1"], dx=0, dy=1)
        self.assertEqual(e["changed"]["frames"], ["walk:1"])
        self.assertEqual(e["parent"], "original")
        self.assertEqual(e["preview"], f"tiny/cand/{e['candidate']}/compare.png")
        self.assertTrue(any(v["what"] == "#3 eye pos" for v in e["verified"]))
        rig = self.r.rig("head")
        self.assertEqual((pos(rig, "walk:1", "head"), pos(rig, "walk:1", "eye")), ([6, 8], [8, 9]))
        self.assertEqual(pos(rig, "walk:2", "head"), [6, 7])
        j = next(q for q in rig["frames"][2]["parts"] if q["part"] == "head")["joint"]
        self.assertEqual((j["off"], j["dist"], j["ok"]), ([0, 1], 1, True))
        self.assertEqual(md5(self.r.file), before, "the original is untouched until accept")

    def test_part_move_without_children_and_group(self):
        self.r.edit("part_move", part="head", frames=["idle:1"], dx=1, dy=0, with_children=False)
        rig = self.r.rig("head")
        self.assertEqual((pos(rig, "idle:1", "head"), pos(rig, "idle:1", "eye")), ([7, 7], [8, 8]))
        e = self.r.edit("part_move", group="upper", frames=["walk:*"], dx=0, dy=-1)
        self.assertEqual(e["changed"]["frames"], ["walk:1", "walk:2"])
        rig = self.r.rig("head")
        self.assertEqual((pos(rig, "walk:2", "body"), pos(rig, "walk:2", "head")), ([6, 10], [6, 6]))
        self.assertError(self.r.try_edit("part_move", group="upper", with_children=True, frames=["*"], dx=0, dy=1), "E_ARGS")
        self.assertError(self.r.try_edit("part_move", part="head", group="upper", frames=["*"], dx=0, dy=1), "E_ARGS")
        self.assertError(self.r.try_edit("part_move", part="head", frames=["*"], dx=0, dy=1.5), "E_ARGS")
        e = self.assertError(self.r.try_edit("part_move", group="nope", frames=["*"], dx=0, dy=1), "E_NOT_FOUND")
        self.assertEqual(e["details"]["choices"], ["upper"])
        self.assertError(self.r.try_edit("part_move", part="head", frames=["*"], dx=0, dy=0), "E_NO_EFFECT")

    def test_part_place(self):
        self.r.edit("part_place", part="eye", frames=["walk:2"], variant=None)
        rig = self.r.rig("head")
        self.assertIsNone(pos(rig, "walk:2", "eye"))
        self.assertError(self.r.try_edit("part_move", part="eye", frames=["walk:2"], dx=1, dy=0), "E_NOT_FOUND")
        e = self.r.edit("part_place", part="eye", frames=["walk:2"], at="anchor")
        self.assertEqual(e["changed"]["frames"], ["walk:2"])
        self.assertEqual(pos(self.r.rig("head"), "walk:2", "eye"), [8, 8])
        self.r.edit("part_place", part="body", frames=["walk:1"], at=[5, 10])
        rig = self.r.rig("head")
        self.assertEqual([pos(rig, "walk:1", p) for p in ("body", "head", "eye")], [[5, 10], [5, 7], [7, 8]])
        self.assertError(self.r.try_edit("part_place", part="body", frames=["*"], at="anchor"), "E_ARGS")
        self.assertError(self.r.try_edit("part_place", part="eye", frames=["*"], variant="wide"), "E_NOT_FOUND")

    def test_variant_swap_keeps_ref_and_moves_children(self):
        self.r.edit("variant_new", part="head", name="tall", rows=["1111", "1331", "1331", "1111"], ref=[1, 3],
                    anchors={"eye": [1, 2]})
        e = self.r.edit("variant_swap", part="head", frames=["walk:2"], variant="tall")
        self.assertEqual(e["changed"]["frames"], ["walk:2"])
        rig = self.r.rig("head")
        self.assertEqual(pos(rig, "walk:2", "head"), [7, 7])   # (6,7) + old ref (2,3) - new ref (1,3)
        self.assertEqual(pos(rig, "walk:2", "eye"), [8, 9])    # new eye anchor (7,7)+(1,2)
        self.r.edit("variant_new", part="head", name="bald", **{"from": "side"}, anchors={})
        self.assertError(self.r.try_edit("variant_swap", part="head", frames=["walk:1"], variant="bald"), "E_NOT_FOUND")

    def test_hidden_change_warns_instead_of_failing(self):
        self.r.edit("part_order", part="eye", frames=["walk:1"], below="head")   # eye now fully under the head
        e = self.r.edit("variant_swap", part="eye", frames=["walk:1"], variant="closed")
        self.assertEqual((e["changed"]["px"], e["changed"]["unchanged_frames"]), (0, ["walk:1"]))
        self.assertIn("W_NO_VISIBLE_CHANGE", e["warnings"])
        self.assertEqual(self.r.rig("head")["frames"][2]["parts"][2]["variant"], "closed")
        self.assertError(self.r.try_edit("variant_swap", part="eye", frames=["walk:1"], variant="closed"), "E_NO_EFFECT")

    def test_part_order(self):
        e = self.r.edit("part_order", part="head", frames=["walk:2"], below="body")
        self.assertEqual(e["z"], {"walk:2": -1})   # key (2-1, -1) sorts before body's (1, 0)
        self.assertEqual(e["draw_order"]["walk:2"], ["head", "body", "eye"])
        self.assertEqual(e["crossed"]["walk:2"], ["body"])
        self.assertEqual(e["changed"]["frames"], ["walk:2"])    # head's skin row 3 now under body's outline
        e = self.r.edit("part_order", part="head", frames=["walk:2"], reset=True)
        self.assertEqual(e["draw_order"]["walk:2"], ["body", "head", "eye"])
        e = self.r.edit("part_order", part="body", frames=["idle:1"], above="eye")
        self.assertEqual(e["z"], {"idle:1": 2})   # key (1+2, 2) sorts after eye's (3, 0)
        self.assertEqual(e["draw_order"]["idle:1"], ["head", "eye", "body"])
        self.assertError(self.r.try_edit("part_order", part="head", frames=["idle:2"], below="body", reset=True), "E_ARGS")
        self.assertError(self.r.try_edit("part_order", part="eye", frames=["idle:2"], above="head"), "E_NO_EFFECT")


class Frames(CoreCase):
    def test_frame_add_rewrites_tags(self):
        e = self.r.edit("frame_add", tag="idle", after="idle:2", copy_of="idle:1")
        self.assertEqual(e["frame"], "idle:3")
        rig = self.r.rig("head")
        self.assertEqual([(t["name"], t["from"], t["to"]) for t in rig["tags"]], [("idle", 1, 3), ("walk", 4, 5)])
        self.assertEqual(rig["frames"][2]["ms"], 200)
        self.assertEqual(pos(rig, "idle:3", "eye"), [8, 8])
        e = self.r.edit("frame_add", tag="walk", after="start", copy_of="idle:2")
        rig = self.r.rig("head")
        self.assertEqual([(t["name"], t["from"], t["to"]) for t in rig["tags"]], [("idle", 1, 3), ("walk", 4, 6)])
        self.assertEqual(rig["frames"][3]["parts"][2]["variant"], "closed")
        self.assertEqual(rig["frames"][3]["ms"], 200)
        self.assertError(self.r.try_edit("frame_add", tag="walk", after="idle:1", copy_of="idle:1"), "E_ARGS")

    def test_frame_remove_and_duration(self):
        self.assertError(self.r.try_edit("frame_remove", frames=["walk:*"]), "E_IN_USE")
        e = self.r.edit("frame_remove", frames=["idle:1"])
        self.assertEqual(e["removed"], ["idle:1"])
        rig = self.r.rig("head")
        self.assertEqual([(t["name"], t["from"], t["to"]) for t in rig["tags"]], [("idle", 1, 1), ("walk", 2, 3)])
        self.assertEqual(rig["frames"][0]["parts"][2]["variant"], "closed")
        e = self.r.edit("frame_duration", frames=["walk:*"], ms=150)
        self.assertEqual(e["changed"]["px"], 0)
        self.assertEqual([f["ms"] for f in self.r.rig("head")["frames"]], [200, 150, 150])
        self.assertError(self.r.try_edit("frame_duration", frames=["*"], ms=5), "E_ARGS")


class Tiles(CoreCase):
    def test_variant_new_from_with_edits(self):
        e = self.r.edit("variant_new", part="head", name="blush", **{"from": "side"},
                        edits=[{"x": 1, "y": 2, "before": "skin.1", "after": "skin.0"}])
        self.assertEqual((e["variant"], e["tile"], e["changed"]["frames"]), ("blush", 2, []))
        self.assertTrue(e["preview"])
        v = self.r.rig("head")["parts"]["head"]["variants"]["blush"]
        self.assertEqual(v["rows"], ["1111", "1331", "1241", "1331"])
        self.assertEqual((v["ref"], v["anchors"], v["open_region"]), ([2, 3], {"eye": [2, 1]}, [[0, 3, 4, 1]]))
        self.assertFalse(e["criteria_change"])
        self.assertError(self.r.try_edit("variant_new", part="head", name="blush", **{"from": "side"}), "E_EXISTS")
        self.assertError(self.r.try_edit("variant_new", part="head", name="x", rows=["1111"] * 4), "E_ARGS")
        self.assertError(self.r.try_edit("variant_new", part="head", name="x", rows=["111"] * 4, ref=[0, 0]), "E_ARGS")
        e = self.assertError(self.r.try_edit("variant_new", part="head", name="x", rows=["1661"] * 4, ref=[0, 0]),
                             "E_BAD_SYMBOL")
        self.assertEqual(e["details"]["symbol"], "6")
        self.assertError(self.r.try_edit("variant_new", part="head", name="x", **{"from": "side"}, rows=["1111"] * 4),
                         "E_ARGS")

    def test_variant_patch(self):
        e = self.r.edit("variant_patch", part="head", variant="side",
                        edits=[{"x": 1, "y": 1, "before": "3", "after": "skin.0"}])
        self.assertEqual(e["tile_px"], 1)
        self.assertEqual(e["changed"]["frames"], ["idle:1", "idle:2", "walk:1", "walk:2"])
        self.assertEqual(e["changed"]["px"], 4)
        e = self.assertError(self.r.try_edit("variant_patch", part="head", variant="side", edits=[
            {"x": 1, "y": 1, "before": "skin.1", "after": "skin.2"}, {"x": 0, "y": 0, "before": "1", "after": "1"}]),
            "E_BEFORE_MISMATCH")
        self.assertEqual(e["details"]["mismatches"], [{"x": 1, "y": 1, "before": "skin.1", "actual": "2"}])
        self.assertError(self.r.try_edit("variant_patch", part="head", variant="side", edits=[
            {"x": 4, "y": 0, "before": "1", "after": "."}]), "E_OUT_OF_TILE")
        e = self.assertError(self.r.try_edit("variant_patch", part="head", variant="side", edits=[
            {"x": 0, "y": 0, "before": "1", "after": "cloth.1"}]), "E_BAD_SYMBOL")
        self.assertIn("2=skin.0", e["details"]["allowed"])
        self.assertError(self.r.try_edit("variant_patch", part="head", variant="side", edits=[
            {"x": 0, "y": 0, "before": "1", "after": "outline"}]), "E_NO_EFFECT")
        e = self.assertError(self.r.try_edit("variant_patch", part="head", variant="sid", edits=[
            {"x": 0, "y": 0, "before": "1", "after": "."}]), "E_NOT_FOUND")
        self.assertEqual(e["details"]["choices"], ["side"])
        self.assertEqual(len(self.cand_dirs()), 1, "failed edits leave no candidate folder")

    def test_variant_remove_renumbers_cels(self):
        self.r.edit("variant_new", part="eye", name="half", rows=["1", "1"], ref=[0, 0])   # tile 3
        self.r.edit("variant_new", part="eye", name="wide", rows=["1", "."], ref=[0, 0])   # tile 4
        self.r.edit("variant_swap", part="eye", frames=["walk:2"], variant="wide")
        self.assertError(self.r.try_edit("variant_remove", part="eye", variant="wide"), "E_IN_USE")
        self.assertError(self.r.try_edit("variant_remove", part="eye", variant="open"), "E_IN_USE")
        e = self.r.edit("variant_remove", part="eye", variant="half")
        self.assertEqual(e["changed"]["px"], 0)
        eye = self.r.rig("head")["parts"]["eye"]
        self.assertEqual({k: v["tile"] for k, v in eye["variants"].items()}, {"open": 1, "closed": 2, "wide": 3})
        self.assertEqual(eye["variants"]["wide"]["used_in"], ["walk:2"])

    def test_variant_rename(self):
        e = self.r.edit("variant_rename", part="eye", variant="closed", to="shut")
        self.assertIn("shut", self.r.rig("head")["parts"]["eye"]["variants"])
        self.r.edit("variant_rename", part="eye", variant="open", to="wide_open")
        self.assertEqual(self.r.rig("head")["parts"]["eye"]["base_variant"], "wide_open")
        self.assertError(self.r.try_edit("variant_rename", part="eye", variant="shut", to="wide_open"), "E_EXISTS")
        self.assertEqual(e["changed"]["px"], 0)

    def test_anchor_set_and_meta_set(self):
        e = self.r.edit("anchor_set", part="head", variant="side", name="crown", at=[1, 0])
        self.assertTrue(e["criteria_change"])
        self.assertEqual(self.r.rig("head")["parts"]["head"]["variants"]["side"]["anchors"], {"eye": [2, 1], "crown": [1, 0]})
        self.r.edit("anchor_set", part="head", variant="side", name="crown", at=None)
        self.r.edit("anchor_set", part="head", variant="side", name="ref", at=[2, 2])
        v = self.r.rig("head")["parts"]["head"]["variants"]["side"]
        self.assertEqual((v["anchors"], v["ref"]), ({"eye": [2, 1]}, [2, 2]))
        self.assertError(self.r.try_edit("anchor_set", part="head", variant="side", name="ref", at=None), "E_ARGS")
        e = self.r.edit("meta_set", scope="sprite", set={"groups": {"face": ["eye"]}})
        self.assertFalse(e["criteria_change"])
        e = self.r.edit("meta_set", scope="sprite", set={"ground_y": 13, "airborne_tags": ["walk"],
                                                         "rules": [{"type": "above", "part": "eye", "target": "head"}]})
        self.assertTrue(e["criteria_change"])
        e = self.r.edit("meta_set", scope="part", part="eye", set={"slack": 2, "budget": None, "kind": "equip"})
        e = self.r.edit("meta_set", scope="variant", part="eye", variant="closed",
                        set={"budget": {"dw": [0, 0], "dh": [-1, 0], "dpx": [-1, 0]}, "open_region": [[0, 0, 1, 1]]})
        rig = self.r.rig("head")
        self.assertEqual((rig["ground_y"], rig["airborne_tags"], rig["groups"]), (13, ["walk"], {"face": ["eye"]}))
        self.assertEqual(rig["rules"], [{"type": "above", "part": "eye", "target": "head"}])
        eye = rig["parts"]["eye"]
        self.assertEqual((eye["slack"], eye["kind"], eye["budget"]), (2, "equip", {"dw": [0, 0], "dh": [0, 0], "dpx": [0, 0]}))
        self.assertEqual(eye["variants"]["closed"]["open_region"], [[0, 0, 1, 1]])
        self.assertError(self.r.try_edit("meta_set", scope="part", part="eye", set={"ground_y": 3}), "E_ARGS")
        self.assertError(self.r.try_edit("meta_set", scope="part", part="eye", set={"slack": 9}), "E_ARGS")
        self.assertError(self.r.try_edit("meta_set", scope="part", part="body", set={"parent": "eye"}), "E_ARGS")
        self.assertError(self.r.try_edit("meta_set", scope="sprite", set={"base_tag": "run"}), "E_NOT_FOUND")


class Colours(CoreCase):
    def test_ramp_set_changes_only_that_ramp(self):
        e = self.r.edit("ramp_set", ramp="skin", colors=["#8a4b38", "#d0805f", "#f0b48a"])
        self.assertEqual(e["changed"]["frames"], ["idle:1", "idle:2", "walk:1", "walk:2"])
        rig = self.r.rig("head")
        self.assertEqual(rig["palette"]["colors"][3], "#d0805fff")
        cand_colors = json.loads((self.r.dir / "cand" / e["candidate"] / "tiny.colors.json").read_text())
        self.assertEqual(cand_colors["ramps"]["skin"][1], "#d0805f")
        orig_colors = json.loads((self.r.dir / "tiny.colors.json").read_text())
        self.assertEqual(orig_colors["ramps"]["skin"][1], "#c7795a")
        self.assertError(self.r.try_edit("ramp_set", ramp="skin", colors=["#8a4b38"]), "E_ARGS")
        self.assertError(self.r.try_edit("ramp_set", ramp="hair", colors=["#8a4b38"]), "E_NOT_FOUND")
        self.assertError(self.r.try_edit("ramp_set", ramp="cloth", colors=["#22344a", "#35577a", "#5a86a8"]), "E_NO_EFFECT")

    def test_palette_remap(self):
        dry = self.r.ok("palette_remap", base_sha256=self.r.head_sha(), part="head",
                        map=[{"from": "skin.2", "to": "skin.1"}], dry_run=True)
        self.assertEqual(dry["would_change"], {"side": [[2, 2, "skin.2", "skin.1"]]})
        self.assertEqual(self.cand_dirs(), [])
        e = self.r.edit("palette_remap", part="head", map=[{"from": "#f0b48a", "to": 3}])
        self.assertEqual(e["px_by_variant"], {"side": 1})
        self.assertEqual(e["changed"]["frames"], [])  # (2,2) of the head sits under the eye in every frame
        self.assertError(self.r.try_edit("palette_remap", part="head", map=[{"from": "skin.1", "to": "cloth.1"}]),
                         "E_BAD_SYMBOL")
        self.assertError(self.r.try_edit("palette_remap", part="head", map=[{"from": "skin.2", "to": "skin.1"}]),
                         "E_NO_EFFECT")

    def test_palette_reorder_restores_order_without_pixel_change(self):
        frames_before = {p.name: load_rgba(p) for p in (self.r.dir / "build" / "frames").glob("*.png")}
        run_fixture_lua("shuffle_palette.lua", self.r.file)   # an outside edit, then a fresh start
        rig = self.r.rig()
        self.assertEqual(rig["palette"]["colors"][2], "#5a86a8ff")
        saved = bridge.color_check
        bridge.color_check = lambda *a, **k: {"fail": 0, "warn": 0, "findings": []}
        try:
            dry = self.r.ok("palette_reorder", base_sha256=sha(self.r.file), dry_run=True)
            self.assertEqual(dry["old_to_new"]["2"], 7)
            e = self.r.edit("palette_reorder")
        finally:
            bridge.color_check = saved
        self.assertEqual(e["changed"]["px"], 0)
        self.assertEqual(e["palette"][2], "#8a4b38ff")
        self.assertEqual(e["dropped"], [])
        rig = self.r.rig("head")
        self.assertEqual(rig["palette"]["ramps"], {"skin": [2, 3, 4], "cloth": [5, 6, 7]})
        self.assertEqual(rig["parts"]["head"]["variants"]["side"]["rows"], ["1111", "1331", "1341", "1331"])
        for name, a in frames_before.items():
            b = load_rgba(self.r.dir / "cand" / e["candidate"] / "frames" / name)
            self.assertTrue((a == b).all(), name)

    def test_palette_reorder_blocks_on_colour_fail(self):
        saved = bridge.color_check
        bridge.color_check = lambda *a, **k: {"fail": 1, "warn": 0, "findings": [
            {"check": "A2", "level": "FAIL", "frame": None, "part": None, "variant": None, "at": None, "msg": "x", "data": {}}]}
        try:
            self.assertError(self.r.try_edit("palette_reorder"), "E_CHECK_FAIL")
        finally:
            bridge.color_check = saved
        self.assertError(self.r.try_edit("palette_reorder"), "E_CHECKS_UNAVAILABLE")


class Guards(CoreCase):
    """The 5-5 scope table is enforced even when a planner is wrong."""

    def _with_planner(self, name, fake):
        saved = planmod.PLANNERS[name]
        planmod.PLANNERS[name] = fake
        try:
            return self.r.try_edit(name, frames=["walk:1"], dx=0, dy=1) if name == "part_move" else \
                self.r.try_edit(name, frames=["walk:1"], ms=150)
        finally:
            planmod.PLANNERS[name] = saved

    def test_scope_violation_is_rejected(self):
        def wide(v, a):
            p = planmod.plan_part_move(v, {**a, "part": "body", "frames": ["walk:*"]})
            p.allowed = {3}
            return p
        e = self.assertError(self._with_planner("part_move", wide), "E_SCOPE")
        self.assertEqual(e["details"]["frames"], ["walk:2"])
        self.assertEqual(self.cand_dirs(), [])
        self.assertEqual(self.r.log()[-1]["error"], {"code": "E_SCOPE"})

    def test_zero_tool_must_not_change_pixels(self):
        def sneaky(v, a):
            p = planmod.plan_frame_duration(v, a)
            p.ops += planmod.plan_part_move(v, {"part": "eye", "frames": ["walk:1"], "dx": 1, "dy": 0}).ops
            return p
        self.assertError(self._with_planner("frame_duration", sneaky), "E_NOT_ZERO")
        self.assertEqual(self.cand_dirs(), [])

    def test_lua_before_check_is_all_or_nothing(self):
        def stale(v, a):
            p = planmod.plan_part_move(v, {"part": "head", "frames": ["walk:*"], "dx": 0, "dy": 1})
            p.ops[-1]["expect"] = {"tile": 1, "x": 0, "y": 0, "z": 0}   # last op sees a different cel
            return p
        before = md5(self.r.file)
        self.assertError(self._with_planner("part_move", stale), "E_STALE")
        self.assertEqual(self.cand_dirs(), [])
        self.assertEqual(md5(self.r.file), before)


class RealChecks(CoreCase):
    """The narrow interface to the checks package, when it is installed."""

    def test_bridge_reports(self):
        import os
        os.environ.pop("PARTRIG_CHECKS", None)
        try:
            r = self.r.call("rig_check")
            if not r["ok"] and r["error"]["code"] == "E_CHECKS_UNAVAILABLE":
                self.skipTest("checks package not installed")
            self.assertTrue(r["ok"], json.dumps(r)[:500])
            self.assertEqual(set(r) >= {"fail", "warn", "findings"}, True)
            e = self.r.edit("part_move", part="head", frames=["walk:1"], dx=0, dy=1)
            self.assertIn("findings", e["checks"])
        finally:
            os.environ["PARTRIG_CHECKS"] = "off"


if __name__ == "__main__":
    unittest.main()
