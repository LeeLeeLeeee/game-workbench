import argparse
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
from PIL import Image

import clip


class ClipTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.make = Path(self.tmp.name) / "art" / "make"
        self.folder = self.make / ".animations" / "0123456789abcdef" / "request"
        self.folder.mkdir(parents=True)
        self.spec = {"asset": "hero", "frameCount": 2, "frameWidth": 4, "frameHeight": 4, "durationMs": 100,
                     "source": {"palette": ["#304050"]}}

    def frame(self, x):
        image = Image.new("RGBA", (4, 4))
        image.putpixel((x, 2), (48, 64, 80, 255))
        return image

    def test_sheet_uses_one_common_grid_and_preserves_relative_positions(self):
        raw = self.folder / "raw.png"
        sheet = Image.new("RGBA", (20, 10))
        sheet.paste(self.frame(1).resize((8, 8), Image.Resampling.NEAREST), (2, 1))
        sheet.paste(self.frame(2).resize((8, 8), Image.Resampling.NEAREST), (10, 1))
        sheet.save(raw)
        frames, ms, _ = clip.extract(raw, self.spec, columns=2, box=[2, 1, 16, 8], pixel_scale=2)
        self.assertEqual(ms, [100, 100])
        self.assertEqual(frames[0].tobytes(), self.frame(1).tobytes())
        self.assertEqual(frames[1].tobytes(), self.frame(2).tobytes())
        with self.assertRaisesRegex(ValueError, "칸 크기"):
            clip.extract(raw, self.spec, columns=2)

    def test_gif_keeps_composited_frames_and_actual_timing(self):
        raw = self.folder / "raw.gif"
        images = [self.frame(1), self.frame(2)]
        images[0].save(raw, save_all=True, append_images=images[1:], duration=[80, 160],
                       disposal=2, loop=0, optimize=False)
        frames, ms, _ = clip.extract(raw, self.spec)
        self.assertEqual(ms, [80, 160])
        for actual, expected in zip(frames, images):
            self.assertTrue(np.array_equal(np.array(actual), np.array(expected)))
        with self.assertRaisesRegex(ValueError, "GIF 2프레임"):
            clip.extract(raw, {**self.spec, "frameCount": 3})

    def test_palette_and_alpha_repair_are_reported(self):
        image = self.frame(1)
        image.putpixel((1, 2), (50, 60, 90, 180))
        frames, report = clip.normalize([image], ["#304050"], 128)
        self.assertEqual(frames[0].getpixel((1, 2)), (48, 64, 80, 255))
        self.assertEqual(report, {"mappedPixels": 1, "thresholdedPixels": 1, "alphaThreshold": 128})
        with self.assertRaisesRegex(ValueError, "빈 프레임"):
            clip.normalize([Image.new("RGBA", (4, 4))], ["#304050"], 128)

    def test_import_never_overwrites_hand_edits(self):
        draft = self.folder / "draft.aseprite"
        draft.write_bytes(b"hand-edited")
        with self.assertRaisesRegex(ValueError, "덮지 않습니다"):
            clip.import_frames(self.folder, self.spec, argparse.Namespace(only=None, restart=False))
        self.assertEqual(draft.read_bytes(), b"hand-edited")

    def test_review_uses_exported_timing_and_hashes_and_refuses_identical_frames(self):
        (self.folder / "draft.aseprite").write_bytes(b"actual export mocked here; roundtrip is E2E")
        (self.folder / "request.json").write_text(json.dumps(self.spec))
        (self.folder / "review.md").write_text("Checked contact, outline and recovery on both frames; no remaining issues.")
        self.frame(1).save(self.folder / "reference.png")
        sheet = Image.new("RGBA", (8, 4))
        sheet.paste(self.frame(1), (0, 0))
        sheet.paste(self.frame(2), (4, 0))
        data = {"frames": [{"frame": {"x": i*4, "y": 0, "w": 4, "h": 4}, "duration": ms}
                           for i, ms in enumerate([80, 160])]}
        with patch.object(clip.aseprite_io, "export_animation", return_value=(sheet, data)):
            with self.assertRaisesRegex(ValueError, "남은 문제"):
                clip.review(self.folder, self.spec, Path("review.md"), "draft", [])
            clip.review(self.folder, self.spec, Path("review.md"), "ready", [])
        result = json.loads((self.folder / "result.json").read_text())
        self.assertEqual((result["verdict"], result["open"]), ("ready", []))
        self.assertEqual(result["durations"], [80, 160])
        self.assertEqual(result["pngSha256"], clip.digest(self.folder / "sheet.png"))
        self.assertEqual([f["warnings"] for f in result["frameQuality"]["frames"]], [[], []])
        sheet.paste(self.frame(1), (4, 0))
        with patch.object(clip.aseprite_io, "export_animation", return_value=(sheet, data)):
            with self.assertRaisesRegex(ValueError, "모든 프레임"):
                clip.review(self.folder, self.spec, Path("review.md"), "ready", [])

    def test_fit_ignores_a_faint_glow_and_scales_across_and_down_alike(self):
        # Reference: a 2x4 figure standing on row 6 of an 8x8 canvas.
        spec = {**self.spec, "frameWidth": 8, "frameHeight": 8}
        ref = Image.new("RGBA", (8, 8))
        for y in range(3, 7):
            for x in range(3, 5):
                ref.putpixel((x, y), (48, 64, 80, 255))
        # Two 40x40 cells: the figure drawn 5x (10x20) inside a faint glow 3 px wide that a generator adds.
        sheet = Image.new("RGBA", (80, 40))
        for cell in (0, 40):
            for y in range(7, 33):
                for x in range(cell + 12, cell + 28):
                    sheet.putpixel((x, y), (200, 220, 255, 60))
            for y in range(10, 30):
                for x in range(cell + 15, cell + 25):
                    sheet.putpixel((x, y), (48, 64, 80, 255))
        frames, report = clip.fit(clip.cells(sheet, 2, 2, None), spec, ref, False)
        self.assertEqual(report["step"], 5.0)
        self.assertEqual(report["heights"], [4, 4])
        for f in frames:
            ys, xs = np.nonzero(np.array(f)[..., 3])
            self.assertEqual((ys.min(), ys.max(), xs.max() - xs.min() + 1), (3, 6, 2))

    def test_review_says_when_frames_are_the_reference_nudged(self):
        ref = np.zeros((8, 8, 4), np.uint8)
        ref[2:7, 2:5] = (48, 64, 80, 255)
        moved = np.zeros_like(ref)
        moved[1:6, 2:5] = (48, 64, 80, 255)
        drawn = np.zeros_like(ref)
        drawn[3:7, 1:6] = (48, 64, 80, 255)
        self.assertTrue(clip.reference_nudged(moved, ref))
        self.assertFalse(clip.reference_nudged(drawn, ref))
        texts = [w["text"] for w in clip.motion_warnings({"loop": False}, [Image.fromarray(moved), Image.fromarray(drawn)],
                                                         clip.figure_box(ref), int((ref[..., 3] > 0).sum()), ref)]
        self.assertTrue(any(t.startswith("1번이 기준 그림을 몇 칸 옮긴") for t in texts), texts)

    def test_frame_quality_flags_frames_against_the_base(self):
        made = self.make / "hero_make"
        made.mkdir()
        (made / "registered.json").write_text(json.dumps({"version": 1, "asset": "hero", "dir": "assets/characters/hero"}))
        (made / "spec.json").write_text(json.dumps({"criteria": {"mustKeep": ["tusk", {"text": "눈", "color": "#e8c45a"}]}}))
        dark, eye, red, green = (16, 16, 16, 255), (232, 196, 90, 255), (160, 48, 48, 255), (48, 160, 48, 255)
        base = np.zeros((12, 10, 4), np.uint8)
        base[2:11, 3:7] = red
        base[3, 4:6] = eye
        frame = np.zeros_like(base)
        frame[5:11, 3:7] = red                     # 3 rows shorter, no eye
        frame[5:7, 3:5] = dark                     # a 2x2 outline clump
        frame[8, 4] = frame[9, 6] = green          # two stray pixels
        spec = {**self.spec, "source": {"palette": ["#101010", "#e8c45a", "#a03030", "#30a030"]}}
        Image.fromarray(base).save(self.folder / "reference.png")
        got = clip.frame_quality(self.folder, spec, [Image.fromarray(base), Image.fromarray(frame)])
        self.assertEqual(got["base"], {"outlineClumps": 0, "strayPixels": 0, "height": 9, "mustKeep": {"#e8c45a": 2}})
        self.assertEqual([f["warnings"] for f in got["frames"]], [[], [
            "2×2 외곽선 덩어리 1개 (기준 0개): 손질 대상", "둘레 8칸과 색이 다른 칸 2개 (기준 0개): 손질 대상",
            "키 6칸 (기준 9칸)", "눈 #e8c45a 0칸 (기준 2칸)"]])


if __name__ == "__main__":
    unittest.main()
