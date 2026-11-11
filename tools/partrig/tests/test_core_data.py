"""preview_data and rig_build on a copy of the v2 mini data folder (examples/part-lab/art)."""
import sys

sys.dont_write_bytecode = True

import json  # noqa: E402
import os  # noqa: E402
import shutil  # noqa: E402
import tempfile  # noqa: E402
import unittest  # noqa: E402
from pathlib import Path  # noqa: E402

import numpy as np  # noqa: E402
from test_core_kit import PKG  # noqa: E402

from partrig import imaging, schema, tools  # noqa: E402

LAB = PKG.parent.parent / "examples" / "part-lab"
MINI = LAB / "assets" / "characters" / "mini"


def px_diff(a: np.ndarray, b: np.ndarray) -> int:
    return -1 if a.shape != b.shape else int(np.any(a != b, axis=2).sum())


class DataFolder(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="partrig-data-"))
        self.root = self.tmp / "root"
        for sub in ("art/parts", "art/motions"):
            shutil.copytree(LAB / sub, self.root / sub)
        shutil.copy(LAB / "art" / "mini.colors.json", self.root / "art" / "mini.colors.json")
        (self.root / "palettes").mkdir()
        shutil.copy(LAB / "palettes" / "mini.gpl", self.root / "palettes" / "mini.gpl")
        self._env = {k: os.environ.get(k) for k in ("PARTRIG_ROOT", "PARTRIG_CHECKS", "ASEPRITE")}
        os.environ["PARTRIG_ROOT"] = str(self.root)
        os.environ.pop("PARTRIG_CHECKS", None)  # the real checks: 0 FAIL / 0 WARN is part of the result

    def tearDown(self):
        for k, v in self._env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        shutil.rmtree(self.tmp, ignore_errors=True)

    def call(self, tool: str, **args) -> dict:
        env, self.images = tools.call(tool, args)
        return env

    def ok(self, tool: str, **args) -> dict:
        env = self.call(tool, **args)
        self.assertTrue(env["ok"], json.dumps(env.get("error"))[:800])
        return env

    def error(self, env: dict, code: str) -> dict:
        self.assertFalse(env["ok"], f"expected {code}")
        self.assertEqual(env["error"]["code"], code, json.dumps(env["error"])[:800])
        return env["error"]

    def edit_json(self, rel: str, change) -> None:
        p = self.root / "art" / rel
        d = json.loads(p.read_text())
        change(d)
        p.write_text(json.dumps(d))

    def test_listed_with_schema(self):
        listed = {t["name"]: t for t in schema.tool_list()}
        for name in ("preview_data", "rig_build"):
            self.assertEqual(listed[name]["inputSchema"]["type"], "object")
        self.assertEqual(listed["preview_data"]["inputSchema"]["required"], ["dir"])
        self.assertEqual(listed["rig_build"]["inputSchema"]["required"], ["char", "dir"])

    def test_preview_equals_mini_without_aseprite(self):
        os.environ["ASEPRITE"] = str(self.tmp / "no-aseprite")  # any Aseprite run would fail
        r = self.ok("preview_data", dir="art", bg=["light", "dark", "green"])
        self.assertEqual((r["char"], r["checks"]["fail"], r["checks"]["warn"], r["problems"]), ("mini", 0, 0, []))
        self.assertEqual(list(r["heights"].values()), [48, 47, 47, 48, 47, 47, 48, 48, 47, 47, 48, 48])
        frames = self.root / r["frames_dir"]
        for tag, n in (("idle", 4), ("walk", 8)):
            got = np.concatenate([imaging.load_rgba(frames / f"{tag}-{i}.png") for i in range(1, n + 1)], axis=1)
            self.assertEqual(px_diff(imaging.load_rgba(MINI / f"{tag}.png"), got), 0, tag)
        for scale in (1, 4):
            for bg in ("light", "dark", "green"):
                self.assertIn(f"art/build/preview/contact-{scale}x-{bg}.png", r["paths"])
                self.assertIn(f"art/build/preview/walk-{scale}x-{bg}.png", r["paths"])
        self.assertTrue(all((self.root / p).is_file() for p in r["paths"]))
        self.assertEqual([x.name for x in self.images], ["contact-4x-light.png"])  # the MCP result image
        self.assertFalse((self.root / "art" / "mini.aseprite").exists())
        one = self.ok("preview_data", dir="art", tags=["walk"], scale=8, bg="green", out="art/build/p2")
        self.assertEqual(one["paths"], ["art/build/p2/walk-8x-green.png", "art/build/p2/contact-8x-green.png"])
        self.assertEqual(list(one["heights"]), [f"walk:{i}" for i in range(1, 9)])
        self.error(self.call("preview_data", dir="art", tags=["run"]), "E_NOT_FOUND")
        self.error(self.call("preview_data", dir="../x"), "E_ARGS")
        shutil.copytree(self.root / "art", self.tmp / "outside" / "art")
        (self.root / "away").symlink_to(self.tmp / "outside")
        self.assertIn("escapes", self.error(self.call("preview_data", dir="away/art"), "E_ARGS")["message"])

    def test_rig_build_equals_mini(self):
        r = self.ok("rig_build", char="mini", dir="art", export=True)
        self.assertEqual((r["path"], r["variants"], r["frames"]), ("art/mini.aseprite", 32, 12))
        self.assertEqual((r["checks"]["fail"], r["checks"]["warn"]), (0, 0), r["checks"]["findings"][:3])
        for tag in ("idle", "walk"):
            got = imaging.load_rgba(self.root / "assets" / "characters" / "mini" / f"{tag}.png")
            self.assertEqual(px_diff(imaging.load_rgba(MINI / f"{tag}.png"), got), 0, tag)
        for p in ("art/build/review/walk-4x-light.png", "art/build/review/render-8x-dark.png",
                  "art/build/sheets/walk.json", "art/build/review/idle-4x.gif"):
            self.assertIn(p, r["paths"])
        log = [json.loads(x) for x in (self.root / "art" / "edits" / "log.jsonl").read_text().splitlines()]
        self.assertEqual([e["event"] for e in log], ["new", "build"])
        self.assertEqual((log[0]["sha256"], log[1]["sha256"]), (r["sha256"], r["sha256"]))
        self.assertIn("art/parts/leg_far.heel.json", log[1]["data"])
        # the file is now an ordinary rig: other tools read it without a new dump
        self.assertEqual(self.ok("rig_read", char="mini")["sha256"], r["sha256"])
        e = self.error(self.call("rig_build", char="mini", dir="art"), "E_EXISTS")
        self.assertIn("delete art/mini.aseprite", e["message"])

    def test_problems_name_the_file(self):
        self.edit_json("parts/torso.base.json", lambda d: d["rows"].__setitem__(0, "z" + d["rows"][0][1:]))
        self.edit_json("parts/arm_near.down.json", lambda d: d["rows"].__setitem__(3, d["rows"][3][:-1]))
        self.edit_json("motions/walk.json", lambda d: d["frames"][0]["parts"][2].__setitem__("variant", "nope"))
        for tool, args in (("preview_data", {}), ("rig_build", {"char": "mini"})):
            e = self.error(self.call(tool, dir="art", **args), "E_BAD_SYMBOL")
            got = {(p["file"], p["code"]) for p in e["details"]["problems"]}
            self.assertEqual(got, {("art/parts/torso.base.json", "E_BAD_SYMBOL"),
                                   ("art/parts/arm_near.down.json", "E_ARGS"),
                                   ("art/motions/walk.json", "E_NOT_FOUND")})
            bad = next(p for p in e["details"]["problems"] if p["code"] == "E_BAD_SYMBOL")
            self.assertEqual(bad["at"], [0, 0])
            rows = next(p for p in e["details"]["problems"] if p["file"].endswith("arm_near.down.json"))
            self.assertIn("row(s) [3]", rows["msg"])
            walk = next(p for p in e["details"]["problems"] if p["file"].endswith("walk.json"))
            self.assertIn("walk:1 leg_near: no variant 'nope'", walk["msg"])
        self.assertFalse((self.root / "art" / "mini.aseprite").exists())
        self.assertFalse((self.root / "art" / "edits").exists())

    def test_budget_breach_is_a_problem_of_its_file(self):
        self.edit_json("parts/leg_near.lift.json", lambda d: d["budget"].__setitem__("dh", [0, 0]))
        r = self.ok("preview_data", dir="art")
        self.assertGreaterEqual(r["checks"]["fail"], 1)
        p = next(p for p in r["problems"] if p["check"] == "R5")
        self.assertEqual((p["file"], p["level"]), ("art/parts/leg_near.lift.json", "FAIL"))
        self.assertIn("leg_near.lift dh", p["msg"])

    def test_from_remap_rows_must_match(self):
        self.edit_json("parts/leg_far.heel.json", lambda d: d["remap"].pop(0))  # trousers.1 stays
        e = self.error(self.call("preview_data", dir="art"), "E_ARGS")
        self.assertEqual(e["details"]["problems"][0]["file"], "art/parts/leg_far.heel.json")
        self.assertIn("rows differ from leg_near.heel + remap", e["details"]["problems"][0]["msg"])


if __name__ == "__main__":
    unittest.main()
