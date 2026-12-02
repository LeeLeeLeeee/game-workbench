"""Animation retry snapshots must survive independently of the preceding request."""
import hashlib
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from PIL import Image

import clip
from clip_pkg.request import start


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


class MarkupTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name).resolve() / "retry"
        job = "00000000-0000-4000-8000-000000000001"
        key = hashlib.sha256(f"{job}/2".encode()).hexdigest()
        self.snapshot = self.folder / ".markup" / key / "rev-1"
        self.snapshot.mkdir(parents=True)
        Image.new("RGBA", (4, 4)).save(self.snapshot / "source.png")
        mask = Image.new("L", (4, 4))
        mask.putpixel((1, 2), 255)
        mask.save(self.snapshot / "mask-1.png")
        mask.save(self.snapshot / "mask.png")
        self.ref = {"id": key, "revision": 1, "frame": 2}
        self.record = {
            "version": 1, "id": key, "revision": 1,
            "source": {"kind": "animation", "file": "sheet.png", "attempt": 1, "width": 4, "height": 4,
                       "sha256": digest(self.snapshot / "source.png"),
                       "animation": {"jobId": job, "frame": 2, "sheetSha256": "a" * 64}},
            "maskSha256": digest(self.snapshot / "mask.png"),
            "marks": [{"text": "손을 밝게", "mask": "mask-1.png", "bounds": [1, 2, 1, 2],
                       "maskSha256": digest(self.snapshot / "mask-1.png")}],
        }
        self.write_record()
        self.spec = {"motion": "swing", "frameCount": 2, "frameWidth": 4, "frameHeight": 4,
                     "attachments": {"markup": [self.ref]}}

    def write_record(self):
        file = self.snapshot / "markup.json"
        clip.write_json(file, self.record)
        self.ref["sha256"] = digest(file)

    def test_start_checks_snapshot_before_aseprite_or_start_record(self):
        with patch.object(clip.aseprite_io, "check", return_value={"route": "local"}) as check:
            self.assertEqual(start(self.folder, self.spec)["branch"], "draw")
            check.assert_called_once()
            (self.folder / "run.json").unlink()
            check.reset_mock()
            (self.snapshot / "mask-1.png").write_bytes(b"changed")
            with self.assertRaisesRegex(ValueError, r"2번.*mask-1.png"):
                start(self.folder, self.spec)
            check.assert_not_called()
            self.assertFalse((self.folder / "run.json").exists())

    def test_valid_hashes_do_not_allow_a_broken_png(self):
        (self.snapshot / "mask.png").write_bytes(b"not a PNG")
        self.record["maskSha256"] = digest(self.snapshot / "mask.png")
        self.write_record()
        with self.assertRaisesRegex(ValueError, r"2번.*mask.png"):
            start(self.folder, self.spec)
