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
        self.folder = Path(self.tmp.name)
        self.spec = {"frameCount": 2, "frameWidth": 4, "frameHeight": 4, "durationMs": 100,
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
        frames, ms = clip.extract(raw, self.spec, columns=2, box=[2, 1, 16, 8], pixel_scale=2)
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
        frames, ms = clip.extract(raw, self.spec)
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
            clip.import_frames(self.folder, self.spec, argparse.Namespace())
        self.assertEqual(draft.read_bytes(), b"hand-edited")

    def test_review_uses_exported_timing_and_hashes_and_refuses_identical_frames(self):
        (self.folder / "draft.aseprite").write_bytes(b"actual export mocked here; roundtrip is E2E")
        (self.folder / "request.json").write_text(json.dumps(self.spec))
        (self.folder / "review.md").write_text("Checked contact, outline and recovery on both frames; no remaining issues.")
        sheet = Image.new("RGBA", (8, 4))
        sheet.paste(self.frame(1), (0, 0))
        sheet.paste(self.frame(2), (4, 0))
        data = {"frames": [{"frame": {"x": i*4, "y": 0, "w": 4, "h": 4}, "duration": ms}
                           for i, ms in enumerate([80, 160])]}
        with patch.object(clip.aseprite_io, "export_animation", return_value=(sheet, data)):
            clip.review(self.folder, self.spec, Path("review.md"))
        result = json.loads((self.folder / "result.json").read_text())
        self.assertEqual(result["durations"], [80, 160])
        self.assertEqual(result["pngSha256"], clip.digest(self.folder / "sheet.png"))
        sheet.paste(self.frame(1), (4, 0))
        with patch.object(clip.aseprite_io, "export_animation", return_value=(sheet, data)):
            with self.assertRaisesRegex(ValueError, "모든 프레임"):
                clip.review(self.folder, self.spec, Path("review.md"))


if __name__ == "__main__":
    unittest.main()
