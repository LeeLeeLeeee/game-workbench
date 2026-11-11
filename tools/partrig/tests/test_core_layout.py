"""Integration with examples/part-lab: a character folder other than <root>/<char> (art/, like
examples/sprite-lab/art/knight.aseprite), far limbs copied from another part, game strips in assets/."""
import sys

sys.dont_write_bytecode = True

import json  # noqa: E402
import os  # noqa: E402
import shutil  # noqa: E402
import unittest  # noqa: E402

from test_core_kit import SPEC, CoreCase, Rig, checks, png_size  # noqa: E402

from partrig import tools  # noqa: E402
from partrig.imaging import load_rgba  # noqa: E402

DUO = {
    "canvas": [16, 16], "ground_y": 14, "base_tag": "idle",
    "colors": {"outline": "#1a1420", "ramps": {"skin": ["#8a4b38", "#c7795a", "#f0b48a"],
                                               "cloth": ["#22344a", "#35577a", "#5a86a8"]},
               "material_order": ["skin", "cloth"],
               "parts": {"far": ["cloth", "skin"], "body": ["cloth"], "near": ["cloth", "skin"], "head": ["skin"]}},
    "parts": [{"name": "far", "tile_size": [2, 3], "parent": "body", "attach": "sh", "base_variant": "down"},
              {"name": "body", "tile_size": [4, 5], "parent": None, "attach": None, "base_variant": "base"},
              {"name": "near", "tile_size": [2, 3], "parent": "body", "attach": "sh", "base_variant": "down"},
              {"name": "head", "tile_size": [2, 3], "parent": "body", "attach": "sh", "base_variant": "side"}],
    "tags": [{"name": "idle", "frames": 1, "ms": 100}],
}


class ArtRig(Rig):
    @property
    def dir(self):
        return self.root / "art"


class Folder(CoreCase):
    def setUp(self):
        super().setUp()
        self.art = self.root / "art"
        self.art.mkdir()
        self.colors = self.art / "duo.colors.json"
        self.colors.write_text(json.dumps({**DUO["colors"], "grey_ramps": [], "fx_parts": []}, indent=2) + "\n")

    def new(self) -> ArtRig:
        r = ArtRig(self.root, "duo")
        with checks():
            res = r.ok("rig_new", dir="art", **dict(DUO, colors="art/duo.colors.json"))
        self.assertEqual((res["path"], res["colors"]), ("art/duo.aseprite", "art/duo.colors.json"))
        return r

    def test_character_lives_in_a_shared_folder(self):
        before = self.colors.read_bytes()
        r = self.new()
        self.assertEqual(self.colors.read_bytes(), before, "the rules file it was made from is left as written")
        self.assertFalse((self.root / "duo").exists())
        self.assertEqual(r.ok("rig_read")["path"], "art/build/duo.rig.json")
        with checks():
            e = r.edit("variant_new", part="body", name="base", rows=["1111", "1661", "1661", "1661", "1111"],
                       ref=[2, 4], anchors={"sh": [2, 1]})
        self.assertEqual(e["preview"], f"art/cand/{e['candidate']}/compare.png")
        self.assertEqual([x["event"] for x in r.log()][:1], ["new"])
        self.assertError(r.call("rig_new", dir="other", **dict(DUO, colors="art/duo.colors.json")), "E_EXISTS")
        self.assertEqual(tools.call("rig_read", {"char": "nobody"})[0]["error"]["details"]["choices"], ["duo", "tiny"])
        (self.root / "copy").mkdir()
        shutil.copy(r.file, self.root / "copy" / "duo.aseprite")
        e = self.assertError(r.call("rig_read"), "E_ARGS")
        self.assertIn("art, copy", e["message"])
        # <root>/<char>/ (spec 5-1) wins over another folder holding the same name
        shutil.copy(self.r.file, self.art / "tiny.aseprite")
        self.assertEqual(self.r.ok("rig_read")["path"], "tiny/build/tiny.rig.json")

    def test_failed_rig_new_restores_the_rules_file(self):
        self.colors.write_text(json.dumps(DUO["colors"]))  # differs from the normalised form, so it is rewritten
        before = self.colors.read_bytes()
        saved = os.environ.get("ASEPRITE")
        os.environ["ASEPRITE"] = shutil.which("false")
        try:
            self.assertError(ArtRig(self.root, "duo").call("rig_new", dir="art", **dict(DUO, colors="art/duo.colors.json")),
                             "E_ASEPRITE")
        finally:
            if saved is None:
                os.environ.pop("ASEPRITE")
            else:
                os.environ["ASEPRITE"] = saved
        self.assertEqual(self.colors.read_bytes(), before)
        self.assertFalse((self.art / "duo.aseprite").exists())

    def test_far_limb_from_near_limb(self):
        r = self.new()
        with checks():
            r.edit("variant_new", part="near", name="down", rows=["16", "16", "13"], ref=[1, 0])
            e = r.edit("variant_new", part="far", name="down", **{"from": "near.down"})
            self.assertEqual(e["criteria_change"], False)
            r.edit("palette_remap", part="far", variant="down",
                   map=[{"from": "cloth.1", "to": "cloth.0"}, {"from": "skin.1", "to": "skin.0"}])
            got = r.ok("variant_rows", part="far", variant="down", target="head")
            self.assertEqual((got["rows"], got["ref"]), (["15", "15", "12"], [1, 0]))
            self.assertError(r.try_edit("variant_new", part="head", name="side", **{"from": "near.down"}),
                             "E_BAD_SYMBOL")
            self.assertError(r.try_edit("variant_new", part="body", name="b2", **{"from": "near.down"}), "E_ARGS")
            self.assertError(r.try_edit("variant_new", part="far", name="up", **{"from": "nobody.down"}), "E_NOT_FOUND")
            self.assertError(r.try_edit("variant_new", part="far", name="up", **{"from": "near.down.x"}), "E_ARGS")


class Assets(CoreCase):
    def test_game_strips(self):
        res = self.r.ok("export", what=["assets"])
        self.assertEqual(res["paths"], ["assets/characters/tiny/idle.png", "assets/characters/tiny/walk.png"])
        strip = self.root / "assets/characters/tiny/walk.png"
        self.assertEqual(png_size(strip), (32, 16))
        frames = self.r.dir / "build" / "frames"
        a = load_rgba(strip)
        for i in (1, 2):
            self.assertTrue((a[:, (i - 1) * 16:i * 16] == load_rgba(frames / f"walk-{i}.png")).all())
        e = self.r.edit("part_move", part="head", frames=["walk:1"], dx=0, dy=1)
        self.assertError(self.r.call("export", what=["assets"], target=e["candidate"]), "E_ARGS")


if __name__ == "__main__":
    unittest.main()
