import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "make"))
from clip_pkg.request import _registration_date, made_spec


class RegistrationTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.tmp = Path(temp.name)
        self.make = self.tmp / "art" / "make"
        self.folder = self.make / ".animations" / "0123456789abcdef" / "request"
        self.folder.mkdir(parents=True)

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
        (maker / "registered-v2.json").write_text(json.dumps(v2))
        (dest / ".workbench-registration").write_text(json.dumps(marker))
        self.assertEqual(made_spec(self.folder, "hero"), (maker, {"name": "hero"}))
        for missing in ("files", "transactionId"):
            with self.subTest(missing=missing):
                (maker / "registered-v2.json").write_text(json.dumps({key: value for key, value in v2.items() if key != missing}))
                self.assertEqual(made_spec(self.folder, "hero"), (None, None))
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
