import json
import sys
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "make"))
from clip_pkg.request import _registration_date, made_spec, write_json


class RegistrationTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.tmp = Path(temp.name)
        self.make = self.tmp / "art" / "make"
        self.folder = self.make / ".animations" / "0123456789abcdef" / "request"
        self.folder.mkdir(parents=True)

    def test_concurrent_status_writers_replace_independent_files(self):
        status = self.folder / "status.json"
        barrier = Barrier(2)
        original = Path.replace

        def replace(temp, target):
            barrier.wait(timeout=5)
            return original(temp, target)

        candidates = [{"state": "review", "message": "검토"}, {"state": "failed", "message": "실패"}]
        with patch.object(Path, "replace", replace), ThreadPoolExecutor(max_workers=2) as pool:
            list(pool.map(lambda candidate: write_json(status, candidate), candidates))
        self.assertIn(json.loads(status.read_text()), candidates)
        self.assertEqual(list(self.folder.iterdir()), [status])

    def test_failed_replace_keeps_status_and_removes_temporary_file(self):
        status = self.folder / "status.json"
        write_json(status, {"state": "review"})
        with patch.object(Path, "replace", side_effect=OSError("rename failed")):
            with self.assertRaises(OSError):
                write_json(status, {"state": "failed"})
        self.assertEqual(json.loads(status.read_text()), {"state": "review"})
        self.assertEqual(list(self.folder.iterdir()), [status])

    def test_registration_date_matches_app_timestamp(self):
        self.assertTrue(_registration_date("2026-11-27T00:00:00.000Z"))
        for date in ("2026-11-27", "2026-11-27T00:00:00Z", "2026-11-27T00:00:00.000+00:00",
                     "2026-W48-5T00:00:00.000Z", "2026-11-27T00:00:00.000Z\n", "2026-02-30T00:00:00.000Z"):
            with self.subTest(date=date):
                self.assertFalse(_registration_date(date))

    def test_made_spec_uses_v2_marker_and_keeps_v1_fallback_for_other_makes(self):
        maker = self.make / "hero"
        maker.mkdir()
        (maker / "spec.json").write_text('{"name":"hero"}')
        dest = self.tmp / "assets" / "characters" / "hero"
        dest.mkdir(parents=True)
        marker = {"version": 1, "sourceId": "source1", "registrationId": "registration1"}
        v2 = {**marker, "version": 2, "outputContractVersion": 1, "asset": "hero",
              "dir": "assets/characters/hero", "revision": 1, "kind": "character",
              "transactionId": "transaction1", "at": "2026-01-01T00:00:00.000Z", "updatedAt": "2026-01-01T00:00:00.000Z",
              "files": {}, "assetJsonFields": []}
        (dest / ".workbench-registration").write_text(json.dumps(marker))
        for kind in ("character", "item", "prop", "material", "tileset", "map", "wall"):
            with self.subTest(kind=kind):
                (maker / "registered-v2.json").write_text(json.dumps({**v2, "kind": kind}))
                self.assertEqual(made_spec(self.folder, "hero"), (maker, {"name": "hero"}))
        (maker / "registered-v2.json").write_text(json.dumps({**v2, "kind": "unknown"}))
        self.assertEqual(made_spec(self.folder, "hero"), (None, None))
        for missing in ("files", "transactionId"):
            with self.subTest(missing=missing):
                (maker / "registered-v2.json").write_text(json.dumps({key: value for key, value in v2.items() if key != missing}))
                self.assertEqual(made_spec(self.folder, "hero"), (None, None))
        picture = "pictures/lamp.png"
        owned = {"role": "output", "sha256": "1" * 64, "writer": "make", "source": picture,
                 "origin": "installed", "state": "active"}
        paired = {**v2, "kind": "map", "files": {picture: owned}}
        for path, hashes, valid in (
            (picture, {"maker": "2" * 64, "game": "3" * 64}, True),
            (picture, {"maker": "2" * 64}, False),
            (picture, {"maker": "2" * 64, "game": "x" * 64}, False),
            (picture, {"maker": "2" * 64, "game": "3" * 64, "extra": True}, False),
            ("pictures/unknown.png", {"maker": "2" * 64, "game": "3" * 64}, False),
        ):
            with self.subTest(path=path, hashes=hashes):
                (maker / "registered-v2.json").write_text(
                    json.dumps({**paired, "retainedFileHashes": {path: hashes}}))
                self.assertEqual(made_spec(self.folder, "hero"), (maker, {"name": "hero"}) if valid else (None, None))
        for path, preserved, valid in (
            ("map-preview.png", ["map-preview.png"], True),
            ("map-preview.png", [], False),
            ("pictures/unknown.png", ["pictures/unknown.png"], False),
        ):
            with self.subTest(path=path, preserved=preserved):
                record = {**paired, "preservedLegacyPaths": preserved,
                          "retainedFileHashes": {path: {"maker": "2" * 64, "game": "3" * 64}}}
                (maker / "registered-v2.json").write_text(json.dumps(record))
                self.assertEqual(made_spec(self.folder, "hero"), (maker, {"name": "hero"}) if valid else (None, None))
        (maker / "registered-v2.json").write_text(json.dumps(v2))
        journal = self.tmp / ".workbench/registration/registration1/transaction1/journal"
        journal.parent.mkdir(parents=True)
        (journal.parents[2] / ".gitignore").write_text("*\n")
        for folder in (v2["dir"], "other/hero"):
            with self.subTest(pending_for=folder):
                journal.write_text(json.dumps({"state": "prepared", "maker": "art/make/hero", "dir": folder}))
                self.assertEqual(made_spec(self.folder, "hero"), (None, None))
        journal.write_text(json.dumps({"state": "complete", "maker": "art/make/hero", "dir": v2["dir"]}))
        self.assertEqual(made_spec(self.folder, "hero"), (maker, {"name": "hero"}))
        (maker / "registered.json").write_text('{"asset":"hero"}')
        (dest / ".workbench-registration").write_text("{}")
        self.assertEqual(made_spec(self.folder, "hero"), (None, None))
        (maker / "registered-v2.json").unlink()
        (dest / ".workbench-registration").unlink()
        self.assertEqual(made_spec(self.folder, "hero"), (maker, {"name": "hero"}))
