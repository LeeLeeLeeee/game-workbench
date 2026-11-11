"""Regressions for the independent review probes C-F: tampered candidate, tag names with path parts,
two characters in one folder, an unused near-duplicate colour, absolute paths in internal errors."""
import sys

sys.dont_write_bytecode = True

import contextlib  # noqa: E402
import io  # noqa: E402
import json  # noqa: E402
import os  # noqa: E402
import shutil  # noqa: E402
import unittest  # noqa: E402

from test_core_kit import CoreCase, checks, md5, run_fixture_lua, sha  # noqa: E402

from partrig import mcp, tools  # noqa: E402

REVIEW = {"by": "ai", "verdict": "not_worse", "note": "test"}


@contextlib.contextmanager
def real_checks():
    os.environ.pop("PARTRIG_CHECKS", None)
    try:
        yield
    finally:
        os.environ["PARTRIG_CHECKS"] = "off"


class TamperedCandidate(CoreCase):
    def test_accept_and_next_edit_refuse_a_changed_candidate(self):
        base = sha(self.r.file)
        e = self.r.edit("part_move", part="head", frames=["idle:2"], dx=0, dy=1)
        cfile = self.r.dir / "cand" / e["candidate"] / "tiny.aseprite"
        run_fixture_lua("review/tamper_cand.lua", cfile)
        with checks():
            err = self.assertError(self.r.call("accept", candidate=e["candidate"], base_sha256=base, request="x",
                                               review=REVIEW), "E_STALE")
        self.assertEqual((err["details"]["candidate"], err["details"]["recorded_sha256"]), (e["candidate"], e["sha256"]))
        self.assertEqual(err["details"]["current_sha256"], sha(cfile))
        self.assertEqual(sha(self.r.file), base)
        # an edit on top of it is refused too, even with the file's current sha as base
        self.assertError(self.r.call("frame_duration", base_sha256=sha(cfile), frames=["walk:*"], ms=150), "E_STALE")
        self.r.ok("cand_reset")

    def test_changed_candidate_colors_json(self):
        base = sha(self.r.file)
        e = self.r.edit("frame_duration", frames=["walk:*"], ms=150)
        colors = self.r.dir / "cand" / e["candidate"] / "tiny.colors.json"
        c = json.loads(colors.read_text())
        c["parts"]["head"].append("cloth")
        colors.write_text(json.dumps(c))
        with checks():
            err = self.assertError(self.r.call("accept", candidate=e["candidate"], base_sha256=base, request="x",
                                               review=REVIEW), "E_STALE")
        self.assertIn("colors.json", err["message"])


class TagNames(CoreCase):
    def test_path_in_a_tag_name_is_refused_before_aseprite_exports(self):
        run_fixture_lua("review/rename_tag.lua", self.r.file, name="../../../../escape_probe")
        before = md5(self.r.file)
        res = self.r.ok("rig_read", inline=True)
        self.assertGreaterEqual(res["warnings"], 1)
        r0 = [w for w in res["rig"]["warnings"] if w["check"] == "R0" and "escape_probe" in w["msg"]]
        self.assertEqual([w["level"] for w in r0], ["FAIL"])
        for tool, args in (("render", {"frames": ["walk:1"]}), ("export", {"what": ["frames"]}),
                           ("part_move", {"base_sha256": sha(self.r.file), "part": "head", "frames": ["walk:1"],
                                          "dx": 0, "dy": 1})):
            err = self.assertError(self.r.call(tool, **args), "E_NOT_PART_RIG")
            self.assertIn("escape_probe", err["message"])
        with real_checks():
            rep = self.r.ok("rig_check")
        self.assertTrue(any(f["check"] == "R0" and f["level"] == "FAIL" and "escape_probe" in f["msg"]
                            for f in rep["findings"]))
        self.assertTrue(any(f["check"] == "R1" and f["level"] == "WARN" for f in rep["findings"]))
        self.assertEqual(sorted(p.name for p in self.tmp.rglob("escape_probe*")), [])
        self.assertEqual(md5(self.r.file), before)
        self.assertEqual(self.cand_dirs(), [])

    def test_layer_names(self):
        rig = {"tags": [{"name": "walk"}], "layers": [{"name": "eye"}, {"name": "_ref"}, {"name": "Layer 1"},
                                                      {"name": "a/b"}, {"name": "walk\n"}]}
        from partrig import rig_build
        self.assertEqual(rig_build.bad_names(rig), ["layer 'Layer 1'", "layer 'a/b'", "layer 'walk\\n'"])


class OneCharacterPerFolder(CoreCase):
    def test_second_character_in_a_folder_is_refused(self):
        (self.r.dir / "bob.aseprite").write_bytes(self.r.file.read_bytes())
        for name in ("tiny", "bob"):
            err = self.assertError(tools.call("cand_status", {"char": name})[0], "E_ARGS")
            self.assertIn("one character per folder", err["message"])
        (self.r.dir / "bob.aseprite").unlink()
        self.r.ok("cand_status")
        spec = json.loads((self.r.dir / "tiny.colors.json").read_text())
        before = sorted(p.name for p in self.r.dir.iterdir())
        rig = self.r.rig()
        args = {"char": "bob", "dir": "tiny", "canvas": rig["canvas"], "ground_y": 14, "base_tag": "idle",
                "colors": spec, "parts": [{"name": "body", "tile_size": [4, 5], "parent": None, "attach": None,
                                           "base_variant": "base"}],
                "tags": [{"name": "idle", "frames": 1, "ms": 100}]}
        with checks():
            err = self.assertError(tools.call("rig_new", args)[0], "E_ARGS")
        self.assertIn("tiny.aseprite", err["message"])
        self.assertEqual(sorted(p.name for p in self.r.dir.iterdir()), before)


class UnusedNearColour(CoreCase):
    def test_reorder_drops_an_unused_near_duplicate(self):
        run_fixture_lua("review/near_colour.lua", self.r.file)
        with real_checks():
            cc = self.r.ok("color_check")
            a2 = [f for f in cc["findings"] if f["check"] == "A2"]
            self.assertEqual([(f["level"], f["data"]["de"]) for f in a2], [("FAIL", 1.01)])
            dry = self.r.ok("palette_reorder", base_sha256=sha(self.r.file), dry_run=True)
            self.assertEqual(dry["dropped"], [8])
            e = self.r.edit("palette_reorder")
            self.assertEqual((e["changed"]["px"], e["dropped"], len(e["palette"])), (0, [8], 8))
            cc = self.r.ok("color_check", target="head")
        self.assertEqual([f for f in cc["findings"] if f["check"] in ("A1", "A2")], [])

    def test_a_drawn_near_duplicate_still_blocks(self):
        run_fixture_lua("review/near_colour.lua", self.r.file, use="head")
        with real_checks():
            err = self.assertError(self.r.call("palette_reorder", base_sha256=sha(self.r.file), dry_run=True),
                                   "E_CHECK_FAIL")
        self.assertEqual([f["check"] for f in err["details"]["findings"]], ["A2"])


class InternalErrors(CoreCase):
    def test_internal_error_hides_the_root(self):
        out = io.StringIO()
        saved = tools.call

        def boom(*a, **k):
            raise FileNotFoundError(f"[Errno 2] No such file: '{self.root}/tiny/cand/c0001/tiny.aseprite'")
        tools.call = boom
        try:
            with contextlib.redirect_stderr(io.StringIO()):
                mcp.Server(out).handle_line(json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tools/call",
                                                        "params": {"name": "rig_read", "arguments": {}}}))
        finally:
            tools.call = saved
        msg = json.loads(out.getvalue())["error"]
        self.assertEqual(msg["code"], -32603)
        self.assertNotIn(str(self.root), msg["message"])
        self.assertIn("'tiny/cand/c0001/tiny.aseprite'", msg["message"])


if __name__ == "__main__":
    unittest.main()
