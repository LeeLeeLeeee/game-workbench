"""anim_* tools on a real animation draft (built like clip.py import does): reads, checked edits, undo."""
import sys

sys.dont_write_bytecode = True

import json  # noqa: E402
import os  # noqa: E402
import shutil  # noqa: E402
import tempfile  # noqa: E402
import unittest  # noqa: E402
from pathlib import Path  # noqa: E402

from PIL import Image  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "make"))
import aseprite_io  # noqa: E402

from partrig import tools  # noqa: E402

RED, BLUE, DARK = "#c83c3c", "#3c64c8", "#202028"
W, H = 8, 6


def png(path: Path, pixels: dict) -> Path:
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    for (x, y), hex_ in pixels.items():
        img.putpixel((x, y), tuple(int(hex_[i:i + 2], 16) for i in (1, 3, 5)) + (255,))
    img.save(path)
    return path


class Anim(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="partrig-anim-test-"))
        self.addCleanup(shutil.rmtree, self.root, True)
        old = os.environ.get("PARTRIG_ROOT")
        os.environ["PARTRIG_ROOT"] = str(self.root)
        self.addCleanup(lambda: os.environ.__setitem__("PARTRIG_ROOT", old) if old else os.environ.pop("PARTRIG_ROOT", None))
        # Frame 1: a red pixel at (1, 1); frame 2: a red pixel at (2, 1); reference: red at (1, 1), dark at (1, 2).
        frames = [png(self.root / "f0.png", {(1, 1): RED}), png(self.root / "f1.png", {(2, 1): RED})]
        png(self.root / "reference.png", {(1, 1): RED, (1, 2): DARK})
        aseprite_io.build_animation(self.root / "draft.aseprite", frames, [RED, BLUE, DARK], [100, 120])

    def call(self, tool, **args):
        env, images = tools.call(tool, {"file": "draft.aseprite", **args})
        return env, images

    def ok(self, tool, **args):
        env, images = self.call(tool, **args)
        self.assertTrue(env["ok"], env.get("error"))
        return env, images

    def error(self, tool, code, **args):
        env, _ = self.call(tool, **args)
        self.assertFalse(env["ok"])
        self.assertEqual(env["error"]["code"], code, env["error"])
        return env["error"]

    def test_read_pixels_and_render(self):
        env, images = self.ok("anim_read")
        self.assertEqual(env["canvas"], [W, H])
        self.assertEqual(env["frames"], [{"frame": 1, "ms": 100}, {"frame": 2, "ms": 120}])
        self.assertEqual(env["reference"], "reference.png")
        self.assertIn(RED, env["palette"])
        self.assertTrue(images and images[0].is_file())
        px, _ = self.ok("anim_pixels", frame=2, rect=[0, 0, 4, 2])
        self.assertEqual(px["rows"], ["....", "..a."])
        self.assertEqual(px["legend"], {"a": RED})
        _, images = self.ok("anim_render", frames=[2], onion=True, scale=2)
        self.assertTrue(images[0].is_file())
        self.error("anim_render", "E_NOT_FOUND", frames=[3])

    def test_patch_checks_before_and_palette_then_undo(self):
        sha = self.ok("anim_read")[0]["sha256"]
        draft = (self.root / "draft.aseprite").read_bytes()
        bad = self.error("anim_patch", "E_BEFORE_MISMATCH", base_sha256=sha, frame=1,
                         edits=[{"x": 1, "y": 1, "before": ".", "after": BLUE}])
        self.assertEqual(bad["details"]["mismatches"][0]["actual"], RED)
        self.error("anim_patch", "E_COLOR", base_sha256=sha, frame=1, edits=[{"x": 1, "y": 1, "before": RED, "after": "#00ff00"}])
        self.assertEqual((self.root / "draft.aseprite").read_bytes(), draft, "a refused edit changes nothing")
        env, images = self.ok("anim_patch", base_sha256=sha, frame=1,
                              edits=[{"x": 1, "y": 1, "before": RED, "after": BLUE}, {"x": 3, "y": 3, "before": ".", "after": DARK}])
        self.assertEqual([(c["frame"], c["px"]) for c in env["changed"]], [(1, 2)])
        self.assertTrue(images[0].is_file())
        self.assertEqual(self.ok("anim_pixels", frame=1, rect=[1, 1, 3, 3])[0]["rows"], ["b..", "...", "..c"])
        self.error("anim_patch", "E_STALE", base_sha256=sha, frame=1, edits=[{"x": 0, "y": 0, "before": ".", "after": RED}])
        env, _ = self.ok("anim_undo", base_sha256=env["sha256"])
        self.assertEqual(env["sha256"], sha)
        self.assertEqual(env["frames"], [1])
        self.error("anim_undo", "E_NO_EFFECT", base_sha256=sha)

    def test_undo_refuses_a_newer_manual_save_outside_the_partial_scope(self):
        draft = self.root / "draft.aseprite"
        (self.root / "request.json").write_text(json.dumps({"frameCount": 2, "targetFrames": [2]}))
        sha = self.ok("anim_read")[0]["sha256"]
        self.ok("anim_timing", base_sha256=sha, frames=[2], ms=80)
        manual = self.root / "manual.aseprite"
        painted = png(self.root / "painted.png", {(1, 1): BLUE})
        aseprite_io.patch_frames(draft, manual, (W, H), 2, {1: (painted, None)})
        manual.replace(draft)
        saved = draft.read_bytes()
        fresh_sha = self.ok("anim_read")[0]["sha256"]
        self.error("anim_undo", "E_STALE", base_sha256=fresh_sha)
        self.assertEqual(draft.read_bytes(), saved)
        self.assertEqual(self.ok("anim_pixels", frame=1)[0]["legend"], {"b": BLUE})

    def test_grouped_body_is_selected_and_ambiguous_edits_require_a_layer(self):
        script = self.root / "group.lua"
        script.write_text("""
local sprite = app.open(app.params.file)
local body = sprite.layers[1]
body.parent = sprite:newGroup()
body.parent.parent = sprite:newGroup()
local gear = sprite:newLayer()
gear.name = "gear"
local image = Image(1, 1, ColorMode.RGB)
image:drawPixel(0, 0, app.pixelColor.rgba(60, 100, 200, 255))
sprite:newCel(gear, 1, image, Point(4, 2))
sprite:saveAs(app.params.file)
""")
        draft = self.root / "draft.aseprite"
        args = ["-b", "--script-param", f"file={draft}"]
        aseprite_io.run([*args, "--script", str(script)])
        info = self.ok("anim_read")[0]
        self.assertIn("body", [layer["name"] for layer in info["layers"]])
        self.ok("anim_shift", base_sha256=info["sha256"], frames=[1], dx=1, dy=0)
        self.assertEqual(self.ok("anim_pixels", layer="body", frame=1, rect=[1, 1, 2, 1])[0]["rows"], [".a"])
        self.assertEqual(self.ok("anim_pixels", layer="gear", frame=1, rect=[4, 2, 2, 1])[0]["rows"], ["b."])

        rename = self.root / "rename.lua"
        rename.write_text("""
local sprite = app.open(app.params.file)
for _, group in ipairs(sprite.layers) do
  if group.isGroup then group.layers[1].layers[1].name = "coat" end
end
sprite:saveAs(app.params.file)
""")
        aseprite_io.run([*args, "--script", str(rename)])
        saved = draft.read_bytes()
        sha = self.ok("anim_read")[0]["sha256"]
        self.error("anim_shift", "E_ARGS", base_sha256=sha, frames=[1], dx=1, dy=0)
        self.assertEqual(draft.read_bytes(), saved)
        self.ok("anim_shift", layer="coat", base_sha256=sha, frames=[1], dx=1, dy=0)

    def test_copy_shift_timing(self):
        sha = self.ok("anim_read")[0]["sha256"]
        # The reference's dark pixel under the red one, into frame 2 one cell to the right.
        env, _ = self.ok("anim_copy", base_sha256=sha, frame=2, **{"from": "reference"}, rect=[1, 1, 1, 2], at=[2, 1])
        rows = self.ok("anim_pixels", frame=2, rect=[2, 1, 1, 2])[0]
        self.assertEqual([rows["legend"][c] for c in "".join(rows["rows"])], [RED, DARK])
        env, _ = self.ok("anim_shift", base_sha256=env["sha256"], frames=[1], dx=1, dy=0)
        self.assertEqual(self.ok("anim_pixels", frame=1, rect=[1, 1, 2, 1])[0]["rows"], [".a"])
        self.error("anim_shift", "E_NO_EFFECT", base_sha256=env["sha256"], frames=[1], dx=0, dy=0)
        # Only the area moves: frame 2's dark cell (2, 2) goes up over the red one, which the area does not hold.
        env, _ = self.ok("anim_shift", base_sha256=env["sha256"], frames=[2], dx=0, dy=-1, rect=[2, 2, 1, 1])
        rows = self.ok("anim_pixels", frame=2, rect=[2, 1, 1, 2])[0]
        self.assertEqual([rows["legend"].get(c, c) for c in "".join(rows["rows"])], [DARK, "."])
        env, _ = self.ok("anim_timing", base_sha256=env["sha256"], frames=[2], ms=60)
        self.assertEqual(self.ok("anim_read")[0]["frames"][1]["ms"], 60)
        self.assertEqual(len(list((self.root / ".partrig-anim" / "history").glob("*.aseprite"))), 4)

    def test_pose_renders_and_a_whole_reference_are_not_frames(self):
        sha = self.ok("anim_read")[0]["sha256"]
        (self.root / "pose").mkdir()
        png(self.root / "pose" / "pose-1.png", {(1, 1): RED})
        self.assertEqual(self.error("anim_copy", "E_ARGS", base_sha256=sha, frame=1, **{"from": "pose/pose-1.png"}, rect=[0, 0, W, H])
                         ["details"]["reason"], "reference only")
        self.assertEqual(self.error("anim_copy", "E_ARGS", base_sha256=sha, frame=1, **{"from": "reference"}, rect=[0, 0, W, H])
                         ["details"]["reason"], "too large for the reference")

    def test_partial_scope_allows_reading_and_rejects_an_outside_timing_edit(self):
        asset = self.root / "draft.aseprite"
        baseline = self.root / ".baseline" / "draft.aseprite"
        baseline.parent.mkdir()
        shutil.copyfile(asset, baseline)
        (self.root / "request.json").write_text(json.dumps({"frameCount": 2, "targetFrames": [2]}))
        sha = self.ok("anim_read")[0]["sha256"]
        self.error("anim_read", "E_ARGS", file=".baseline/draft.aseprite")
        sha = self.ok("anim_timing", base_sha256=sha, frames=[2], ms=80)[0]["sha256"]
        self.error("anim_timing", "E_SCOPE", base_sha256=sha, frames=[1, 2], ms=120)
        state = json.loads((self.root / "status.json").read_text())
        self.assertEqual((state["cause"], state["affectedFrames"], state["suggestedTargetFrames"]), ("scope", [1], [1, 2]))
        self.error("anim_timing", "E_SCOPE", base_sha256=sha, frames=[2], ms=120)
        self.assertEqual(self.ok("anim_read")[0]["sha256"], sha)
        self.assertEqual(self.ok("anim_read")[0]["frames"], [{"frame": 1, "ms": 100}, {"frame": 2, "ms": 80}])


if __name__ == "__main__":
    unittest.main()
