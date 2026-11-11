"""rig_new, dump_rig.lua -> rig.json round trip, derived values (spec 4)."""
import sys

sys.dont_write_bytecode = True

import json  # noqa: E402
import os  # noqa: E402
import unittest  # noqa: E402

from test_core_kit import SPEC, CoreCase, Rig, png_size, sha  # noqa: E402


class NewRig(CoreCase):
    stage = "new"

    def test_rig_new_round_trip(self):
        rig = self.r.rig()
        spec = SPEC["rig_new"]
        self.assertEqual(rig["schema"], "part-rig/1")
        self.assertEqual(rig["canvas"], spec["canvas"])
        self.assertEqual(rig["ground_y"], 14)
        self.assertEqual(rig["base_tag"], "idle")
        self.assertEqual(rig["airborne_tags"], [])
        self.assertEqual(rig["groups"], {"upper": ["head", "eye"]})
        self.assertEqual(rig["rules"][1], {"type": "inside", "part": "eye", "of": "head"})
        pal = rig["palette"]
        self.assertEqual(pal["colors"], ["#00000000", "#1a1420ff", "#8a4b38ff", "#c7795aff", "#f0b48aff",
                                         "#22344aff", "#35577aff", "#5a86a8ff"])
        self.assertEqual(pal["symbols"], [".", "1", "2", "3", "4", "5", "6", "7"])
        self.assertEqual(pal["steps"]["outline"], 1)
        self.assertEqual(pal["ramps"], {"skin": [2, 3, 4], "cloth": [5, 6, 7]})
        self.assertEqual(pal["undeclared"], [])
        self.assertEqual([(L["index"], L["name"], L["kind"], L["tilemap"]) for L in rig["layers"]],
                         [(1, "body", "part", True), (2, "head", "part", True), (3, "eye", "part", True)])
        head = rig["parts"]["head"]
        self.assertEqual((head["layer"], head["parent"], head["attach"], head["slack"], head["kind"],
                          head["tile_size"], head["base_variant"]), (2, "body", "neck", 1, "body", [4, 4], "side"))
        self.assertEqual(head["budget"], {"dw": [0, 0], "dh": [0, 0], "dpx": [0, 0]})
        self.assertEqual(rig["parts"]["eye"]["budget"], {"dw": [0, 0], "dh": [-1, 0], "dpx": [-1, 0]})
        self.assertIsNone(rig["parts"]["body"]["parent"])
        self.assertEqual([(t["name"], t["from"], t["to"], t["direction"]) for t in rig["tags"]],
                         [("idle", 1, 2, "forward"), ("walk", 3, 4, "forward")])
        self.assertEqual([(f["label"], f["ms"]) for f in rig["frames"]],
                         [("idle:1", 200), ("idle:2", 200), ("walk:1", 100), ("walk:2", 100)])
        self.assertEqual(rig["source"]["file"], "tiny/tiny.aseprite")
        self.assertEqual(rig["source"]["sha256"], sha(self.r.file))
        self.assertEqual(rig["source"]["colors_sha256"], sha(self.r.dir / "tiny.colors.json"))
        self.assertTrue(rig["source"]["aseprite"].startswith("1.3"))
        log = self.r.log()
        self.assertEqual(log[0]["event"], "new")
        self.assertEqual(log[0]["sha256"], rig["source"]["sha256"])
        self.assertTrue((self.root / ".gitignore").is_file())
        self.assertTrue((self.r.dir / "build" / "tiny.rig.json").is_file())

    def test_variant_round_trip(self):
        e = self.r.edit("variant_new", part="head", name="side", rows=["1111", "1331", "1341", "1331"], ref=[2, 3],
                        anchors={"eye": [2, 1], "crown": [1, 0]}, open_region=[[0, 3, 4, 1]],
                        budget={"dw": [0, 1], "dh": [-1, 0], "dpx": [-2, 2]})
        self.assertTrue(e["criteria_change"])
        self.assertEqual(e["changed"]["px"], 0)
        v = self.r.rig("head")["parts"]["head"]["variants"]["side"]
        self.assertEqual(v["tile"], 1)
        self.assertEqual(v["rows"], ["1111", "1331", "1341", "1331"])
        self.assertEqual(v["ref"], [2, 3])
        self.assertEqual(v["anchors"], {"eye": [2, 1], "crown": [1, 0]})
        self.assertEqual(v["open_region"], [[0, 3, 4, 1]])
        self.assertEqual(v["budget"], {"dw": [0, 1], "dh": [-1, 0], "dpx": [-2, 2]})
        self.assertEqual(v["bbox"], [0, 0, 4, 4])
        self.assertEqual(v["pixels"], 16)
        self.assertEqual(v["colors"], {"outline": 10, "skin.1": 5, "skin.2": 1})
        self.assertEqual(v["off_ramp"], [])
        self.assertEqual(len(v["edge"]), 12)
        self.assertNotIn([1, 1], v["edge"])
        self.assertEqual(v["used_in"], [])
        e = self.r.edit("variant_new", part="eye", name="open", rows=["1", "."], ref=[0, 0])
        v = self.r.rig("head")["parts"]["eye"]["variants"]["open"]
        self.assertEqual((v["bbox"], v["pixels"], v["anchors"], v["open_region"], v["budget"]),
                         ([0, 0, 1, 1], 1, {}, [], None))

    def test_rig_new_rejects(self):
        spec = dict(SPEC["rig_new"])
        self.assertError(self.r.call("rig_new", **spec), "E_EXISTS")
        bad = json.loads(json.dumps(spec))
        bad["parts"][1]["parent"] = "nobody"
        e = self.assertError(Rig(self.root, "other").call("rig_new", **bad), "E_NOT_FOUND")
        self.assertIn("body", e["details"]["choices"])
        self.assertFalse((self.root / "other").exists(), "a failed rig_new leaves no folder")
        bad = json.loads(json.dumps(spec))
        bad["base_tag"] = "run"
        self.assertError(Rig(self.root, "other").call("rig_new", **bad), "E_NOT_FOUND")
        bad = json.loads(json.dumps(spec))
        bad["colors"]["ramps"]["big"] = ["#%02x%02x%02x" % (i, 200, i) for i in range(0, 240, 8)]
        bad["colors"]["material_order"].append("big")
        self.assertError(Rig(self.root, "other").call("rig_new", **bad), "E_ARGS")  # more than 8 steps
        bad["colors"]["ramps"] = {f"r{k}": ["#%02x%02x%02x" % (k * 7, i * 40, 9) for i in range(5)] for k in range(8)}
        bad["colors"]["material_order"] = list(bad["colors"]["ramps"])
        bad["colors"]["parts"] = {}
        self.assertError(Rig(self.root, "other").call("rig_new", **bad), "E_PALETTE")
        bad = json.loads(json.dumps(spec))
        bad["parts"][0]["parent"] = "eye"
        bad["parts"][0]["attach"] = "x"
        self.assertError(Rig(self.root, "other").call("rig_new", **bad), "E_ARGS")  # parent cycle

    def test_rig_new_from_gpl(self):
        gpl = self.root / "pal" / "tiny.gpl"
        gpl.parent.mkdir()
        gpl.write_text("GIMP Palette\nName: tiny\nChannels: RGBA\n#\n  0   0   0   0\ttransparent\n 26  20  32 255\toutline\n"
                       "138  75  56 255\tskin.0\n199 121  90 255\tskin.1\n 34  52  74 255\tcloth.0\n 53  87 122 255\tcloth.1\n")
        spec = json.loads(json.dumps(SPEC["rig_new"]))
        spec["colors"] = "pal/tiny.gpl"
        spec["parts"][0]["ramps"] = ["cloth"]
        spec["parts"][1]["ramps"] = ["skin"]
        r = Rig(self.root, "gplrig")
        r.ok("rig_new", **spec)
        colors = json.loads((self.root / "gplrig" / "gplrig.colors.json").read_text())
        self.assertEqual(colors["ramps"], {"skin": ["#8a4b38", "#c7795a"], "cloth": ["#22344a", "#35577a"]})
        self.assertEqual(colors["parts"], {"body": ["cloth"], "head": ["skin"], "eye": []})
        rig = r.rig()
        self.assertEqual(rig["palette"]["ramps"], {"skin": [2, 3], "cloth": [4, 5]})


class PlacedRig(CoreCase):
    def test_placements_and_derived(self):
        rig = self.r.rig()
        self.assertEqual(rig["warnings"], [])
        f1 = rig["frames"][0]
        by = {q["part"]: q for q in f1["parts"]}
        self.assertEqual([q["part"] for q in f1["parts"]], ["body", "head", "eye"])
        self.assertEqual(by["body"]["pos"], [6, 10])
        self.assertEqual(by["head"]["pos"], [6, 7])     # (6,10) + neck (2,0) - ref (2,3)
        self.assertEqual(by["eye"]["pos"], [8, 8])      # (6,7) + eye (2,1) - ref (0,0)
        self.assertEqual(by["head"]["order"], [2, 0])
        self.assertEqual(by["head"]["ref_w"], [8, 10])
        self.assertEqual(by["head"]["anchors_w"], {"eye": [8, 8]})
        self.assertEqual(by["head"]["joint"], {"to": "body.neck", "off": [0, 0], "dist": 0, "ok": True})
        self.assertIsNone(by["body"]["joint"])
        self.assertFalse(by["head"]["linked"])
        self.assertEqual(by["head"]["bbox"], [6, 7, 4, 4])
        self.assertEqual(f1["draw_order"], ["body", "head", "eye"])
        self.assertEqual(f1["bbox"], [6, 7, 4, 8])
        self.assertEqual((f1["top_y"], f1["height"]), (7, 8))
        self.assertEqual(f1["ground_contact"], [{"part": "body", "x": [6, 9]}])
        idle = rig["tags"][0]
        self.assertEqual(idle["summary"], {"height": [8, 8], "top_y": [7, 7], "bbox_w": [4, 4],
                                           "variants": {"body": ["base"], "head": ["side"], "eye": ["open", "closed"]}})
        self.assertEqual(rig["parts"]["eye"]["variants"]["closed"]["used_in"], ["idle:2"])
        self.assertEqual(rig["parts"]["head"]["variants"]["side"]["used_in"], ["idle:1", "idle:2", "walk:1", "walk:2"])
        frames = sorted(os.listdir(self.r.dir / "build" / "frames"))
        self.assertEqual([f for f in frames if f.endswith(".png")], ["idle-1.png", "idle-2.png", "walk-1.png", "walk-2.png"])

    def test_read_tools(self):
        rows = self.r.ok("variant_rows", part="head", variant="side")
        self.assertEqual(rows["rows"], ["1111", "1331", "1341", "1331"])
        self.assertEqual(rows["legend"]["3"], "skin.1")
        self.assertEqual(rows["hex"]["1"], "#1a1420")
        self.assertEqual(rows["used_in"], ["idle:1", "idle:2", "walk:1", "walk:2"])
        p = self.r.ok("pick", frame="idle:1", x=8, y=9)
        self.assertEqual([h["part"] for h in p["stack"]], ["eye", "head"])
        self.assertEqual(p["top"], {"part": "eye", "variant": "open", "tile": 1, "tx": 0, "ty": 1, "sym": "1",
                                    "color": "outline"})
        self.assertEqual(p["stack"][1]["color"], "skin.2")
        p = self.r.ok("pick", frame="#1", x=0, y=0)
        self.assertIsNone(p["top"])
        r = self.r.ok("render", frames=["idle:*"], scale=2, bg="dark", onion=True)
        self.assertTrue((self.root / r["path"]).is_file())
        self.assertEqual(len(self.r.images), 1)
        self.assertEqual(png_size(self.root / r["path"]), (64, 32))
        ex = self.r.ok("export", what=["frames", "sheets", "parts", "gif", "review"])
        for p in ex["paths"]:
            self.assertTrue((self.root / p).is_file(), p)
        self.assertIn("tiny/build/sheets/walk.png", ex["paths"])
        self.assertIn("tiny/build/parts/walk-head.png", ex["paths"])
        self.assertIn("tiny/build/review/idle-4x.gif", ex["paths"])
        self.assertEqual(png_size(self.root / "tiny/build/sheets/walk.png"), (32, 16))
        st = self.r.ok("cand_status")
        self.assertEqual((st["root_sha256"], st["head"], st["items"]), (None, None, []))
        self.assertError(self.r.call("pick", frame="walk:9", x=1, y=1), "E_NOT_FOUND")


if __name__ == "__main__":
    unittest.main()
