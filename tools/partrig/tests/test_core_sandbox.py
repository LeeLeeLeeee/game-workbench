"""Tools stay under PARTRIG_ROOT and expose no code execution (spec 5-1, 9)."""
import sys

sys.dont_write_bytecode = True

import json  # noqa: E402
import os  # noqa: E402
import shutil  # noqa: E402
import unittest  # noqa: E402
from pathlib import Path  # noqa: E402

from test_core_kit import SPEC, CoreCase, md5, sha  # noqa: E402

from partrig import schema, tools  # noqa: E402

SPEC_TOOLS = {"rig_read", "variant_rows", "pick", "render", "rig_check", "color_check", "cand_status", "export",
              "variant_new", "variant_patch", "variant_remove", "variant_rename", "anchor_set", "meta_set",
              "part_move", "part_place", "variant_swap", "part_order", "frame_add", "frame_remove",
              "frame_duration", "ramp_set", "palette_remap", "palette_reorder", "accept", "cand_reset", "rig_new",
              "preview_data", "rig_build",
              "anim_read", "anim_render", "anim_pixels", "anim_patch", "anim_copy", "anim_shift", "anim_timing", "anim_undo"}


class Sandbox(CoreCase):
    def test_tool_set_is_the_spec_set(self):
        self.assertEqual(set(schema.TOOLS), SPEC_TOOLS)
        for name, (_, s) in schema.TOOLS.items():
            self.assertIs(s["additionalProperties"], False, name)
            target = "dir" if name == "preview_data" else "char"
            properties = s["properties"]
            if name.startswith("anim_"):
                target = "file"
                self.assertEqual(properties[target], schema.AFILE, name)
                properties = {key: value for key, value in properties.items() if key != target}
            self.assertIn(target, s["required"], name)
            text = json.dumps(properties)
            for word in ("path", "file", "script", "lua", "command"):
                self.assertNotIn(f'"{word}"', text, f"{name} takes {word}")

    def test_char_names_cannot_leave_the_root(self):
        for bad in ("../tiny", "/etc", "Tiny", "a/b", "", "x" * 40):
            env, _ = tools.call("rig_read", {"char": bad})
            self.assertError(env, "E_ARGS")
        env, _ = tools.call("rig_new", {"char": "../evil", **SPEC["rig_new"]})
        self.assertError(env, "E_ARGS")
        self.assertFalse((self.root.parent / "evil").exists())

    def test_symlink_escape_is_refused(self):
        outside = self.tmp / "outside"
        outside.mkdir()
        os.symlink(outside, self.root / "evil")
        env, _ = tools.call("rig_new", {"char": "evil", **SPEC["rig_new"]})
        self.assertError(env, "E_ARGS")
        self.assertEqual(list(outside.iterdir()), [])
        # a derived folder that points outside is refused before anything is written there
        shutil.rmtree(self.r.dir / "cand")
        os.symlink(outside, self.r.dir / "cand")
        before = md5(self.r.file)
        e = self.assertError(self.r.call("part_move", base_sha256=sha(self.r.file), part="head", frames=["walk:1"],
                                         dx=0, dy=1), "E_ARGS")
        self.assertIn("PARTRIG_ROOT", e["message"])
        self.assertEqual(list(outside.iterdir()), [])
        self.assertEqual(md5(self.r.file), before)

    def test_colors_file_must_be_inside_root(self):
        (self.tmp / "pal.gpl").write_text("GIMP Palette\n 26 20 32 outline\n")
        spec = dict(SPEC["rig_new"], colors="../pal.gpl")
        env, _ = tools.call("rig_new", {"char": "other", **spec})
        self.assertError(env, "E_ARGS")
        spec = dict(SPEC["rig_new"], colors="/etc/hosts.gpl")
        env, _ = tools.call("rig_new", {"char": "other", **spec})
        self.assertError(env, "E_ARGS")
        self.assertFalse((self.root / "other").exists())

    def test_root_must_exist(self):
        os.environ["PARTRIG_ROOT"] = str(self.tmp / "missing")
        env, _ = tools.call("rig_read", {"char": "tiny"})
        self.assertError(env, "E_ARGS")
        os.environ.pop("PARTRIG_ROOT")
        env, _ = tools.call("rig_read", {"char": "tiny"})
        self.assertError(env, "E_ARGS")

    def test_unknown_char_lists_choices(self):
        e = self.assertError(tools.call("rig_read", {"char": "mini"})[0], "E_NOT_FOUND")
        self.assertEqual(e["details"]["choices"], ["tiny"])
        self.assertError(tools.call("rig_read", {"char": "tiny", "path": "/etc/passwd"})[0], "E_ARGS")


class Results(CoreCase):
    def test_paths_in_results_are_root_relative(self):
        e = self.r.edit("part_move", part="head", frames=["walk:1"], dx=0, dy=1)
        for v in (e["preview"], self.r.ok("rig_read")["path"]):
            self.assertFalse(Path(v).is_absolute(), v)
            self.assertTrue((self.root / v).is_file(), v)
        self.assertNotIn(str(self.root), json.dumps(e))


if __name__ == "__main__":
    unittest.main()
