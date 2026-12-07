import argparse
from contextlib import redirect_stderr
from io import StringIO
import json
import os
import re
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
from PIL import Image

import clip
from clip_pkg import request as clip_request
from clip_pkg import review as clip_review
from clip_pkg import scope as clip_scope
from clip_pkg import user_poses
from test_markup import write_markup_snapshot


class ClipTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.make = Path(self.tmp.name).resolve() / "art" / "make"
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

    def test_png_starts_with_the_base_motion_timings(self):
        raw = self.folder / "raw.png"
        sheet = Image.new("RGBA", (8, 4))
        sheet.paste(self.frame(1), (0, 0))
        sheet.paste(self.frame(2), (4, 0))
        sheet.save(raw)
        _, ms, _ = clip.extract(raw, {**self.spec, "durations": [80, 160]}, columns=2)
        self.assertEqual(ms, [80, 160])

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

    def import_args(self, raw, **changes):
        return argparse.Namespace(**{"only": None, "restart": False, "raw": raw, "columns": 2, "box": None, "pixel_scale": 1,
                                     "resize": False, "fit": False, "ground": False, "alpha_threshold": 128, "out": None,
                                     "no_clean": False, **changes})

    def test_failed_restart_keeps_draft_and_import_record(self):
        draft = self.folder / "draft.aseprite"
        imported = self.folder / "import.json"
        draft.write_bytes(b"user pixels")
        imported.write_text('{"version": 1}')
        with self.assertRaisesRegex(ValueError, "생성 원본 파일이 없습니다"):
            clip.import_frames(self.folder, self.spec, self.import_args(Path("missing.png"), restart=True))
        self.assertEqual(draft.read_bytes(), b"user pixels")
        self.assertEqual(imported.read_text(), '{"version": 1}')
        self.assertEqual(list(self.folder.glob("draft-previous-*")), [])

    def test_import_cleans_each_frame_and_takes_the_raw_name_from_the_work_folder(self):
        spec = {**self.spec, "frameWidth": 8, "frameHeight": 8, "source": {"palette": ["#101010", "#a03030"]}}
        sheet = Image.new("RGBA", (16, 8))
        for cell in (0, 8):
            for y in range(2, 7):
                for x in range(cell + 2, cell + 6):
                    edge = y in (2, 6) or x in (cell + 2, cell + 5)
                    sheet.putpixel((x, y), (16, 16, 16, 255) if edge else (160, 48, 48, 255))
        sheet.putpixel((8 + 7, 0), (160, 48, 48, 255))     # a floating dot in frame 2
        sheet.save(self.folder / "raw-v1.png")
        attempts = []
        def save_candidate(output, frames, palette, durations):
            attempts.append(output)
            if len(attempts) == 1:
                raise OSError("save interrupted")
            output.write_bytes(b"candidate")
        with patch.object(clip.aseprite_io, "build_animation", side_effect=save_candidate) as build:
            got = clip.import_frames(self.folder, spec, self.import_args(Path("raw-v1.png")))
        self.assertEqual(build.call_count, 2)
        self.assertEqual(Image.open(self.folder / "frame-1.png").getpixel((7, 0))[3], 0)
        record = json.loads((self.folder / "import.json").read_text())
        self.assertEqual(record["raw"], "raw-v1.png")
        self.assertEqual((record["clean"]["outline"], record["clean"]["frames"][1]["dots"]), ("darkest", 1))
        self.assertEqual(got["clean"]["changedPx"][1], 1)
        (self.folder / "draft.aseprite").unlink(missing_ok=True)
        with patch.object(clip.aseprite_io, "build_animation", side_effect=lambda output, *_: output.write_bytes(b"candidate")):
            clip.import_frames(self.folder, spec, self.import_args(self.folder / "raw-v1.png", no_clean=True))
        self.assertEqual(Image.open(self.folder / "frame-1.png").getpixel((7, 0))[3], 255)
        self.assertIsNone(json.loads((self.folder / "import.json").read_text())["clean"])

    def test_minutes_count_from_this_runs_start_not_from_saving_the_request(self):
        spec = {**self.spec, "createdAt": "2026-01-01T00:00:00Z"}
        self.assertGreater(clip.elapsed(self.folder, spec)["minutes"], 60)
        clip.write_json(self.folder / "run.json", {"version": 1, "startedAt": clip.datetime.now(clip.timezone.utc).isoformat()})
        self.assertEqual(clip.elapsed(self.folder, spec), {"minutes": 0, "left": clip.LIMIT_MINUTES})
        self.assertEqual(clip.metrics(self.folder, spec)["minutes"], 0)
        self.assertIsNone(clip.elapsed(self.folder / "missing", self.spec))

    def test_import_never_overwrites_hand_edits(self):
        draft = self.folder / "draft.aseprite"
        draft.write_bytes(b"hand-edited")
        with self.assertRaisesRegex(ValueError, "덮지 않습니다"):
            clip.import_frames(self.folder, self.spec, argparse.Namespace(only=None, restart=False))
        self.assertEqual(draft.read_bytes(), b"hand-edited")

    def preserve_draft(self):
        saved = self.folder / ".baseline"
        saved.mkdir()
        for name in ("draft.aseprite", "rig-plan.json", "import.json", "parts-rig"):
            source = self.folder / name
            if source.is_dir():
                shutil.copytree(source, saved / name)
            elif source.is_file():
                shutil.copyfile(source, saved / name)
        digest = clip.digest(saved / "draft.aseprite")
        clip.write_json(self.folder / "previous.json", {"asepriteSha256": digest})
        return digest

    def test_start_follows_the_preserved_branch_for_partial_requests(self):
        full = {**self.spec, "motion": "walk", "body": "biped"}
        scoped = {**full, "targetFrames": [2]}
        (self.folder / "rig").mkdir()
        (self.folder / "rig" / "rig.json").write_text("{}")
        (self.folder / "draft.aseprite").write_bytes(b"PNG import")
        clip.write_json(self.folder / "import.json", {"raw": "raw-v1.png"})
        self.preserve_draft()
        with patch.object(clip.aseprite_io, "check", return_value={"route": "local"}):
            self.assertEqual(clip_request.start(self.folder, full)["branch"], "rig")
            self.assertEqual(clip_request.start(self.folder, scoped)["branch"], "draw")
            # The original idle can also be a PNG, even though a new idle would start from hold.
            self.assertEqual(clip_request.start(self.folder, {**scoped, "motion": "idle"})["branch"], "draw")
            clip.write_json(self.folder / ".baseline" / "import.json", {"hold": "hold.json"})
            self.assertEqual(clip_request.start(self.folder, scoped)["branch"], "hold")

    def test_start_routes_idle_with_user_poses_to_rig(self):
        idle = {**self.spec, "motion": "idle", "body": "biped"}
        (self.folder / "rig").mkdir()
        (self.folder / "rig" / "rig.json").write_text("{}")
        (self.folder / "draft.aseprite").write_bytes(b"hold")
        clip.write_json(self.folder / "import.json", {"hold": "hold.json"})
        self.preserve_draft()
        with patch.object(clip.aseprite_io, "check", return_value={"route": "local"}):
            self.assertEqual(clip_request.start(self.folder, idle)["branch"], "hold")
            clip.write_json(self.folder / "user-poses.json", {"version": 1})
            self.assertEqual(clip_request.start(self.folder, idle)["branch"], "rig")
            self.assertEqual(clip_request.start(self.folder, {**idle, "targetFrames": [2]})["branch"], "rig")

    def test_start_stops_before_falling_back_to_hold_if_the_pose_attachment_is_missing(self):
        idle = {**self.spec, "motion": "idle", "body": "biped", "attachments": {"userPoses": {"sha256": "unused"}}}
        (self.folder / "rig").mkdir()
        (self.folder / "rig" / "rig.json").write_text("{}")
        with patch.object(clip.aseprite_io, "check") as check:
            with self.assertRaisesRegex(ValueError, "user-poses.json"):
                clip_request.start(self.folder, idle)
            check.assert_not_called()
        self.assertFalse((self.folder / "run.json").exists())

    def test_start_recovers_a_legacy_baseline_only_from_the_matching_prior_draft(self):
        spec = {**self.spec, "motion": "run", "targetFrames": [2]}
        prior = self.folder.with_name("previous")
        prior.mkdir()
        old = prior / "draft.aseprite"
        draft = self.folder / old.name
        old.write_bytes(b"inherited draft")
        draft.write_bytes(b"current draft with touch-ups")
        clip.write_json(self.folder / "previous.json", {
            "folder": prior.relative_to(self.folder.parents[4]).as_posix(), "asepriteSha256": clip.digest(old)})
        saved = self.folder / ".baseline" / old.name
        (self.folder / "parts-rig").mkdir()
        (prior / "parts-rig").mkdir()
        (prior / "parts-rig" / "variant.json").write_text("{}")
        plan = self.folder / "poses.json"
        plan.write_text('{"poses": []}')
        clip.write_json(self.folder / "import.json", {"rig": {"plan": plan.name, "planSha256": clip.digest(plan)}})
        with patch.object(clip.aseprite_io, "check", return_value={"route": "local"}):
            start = clip_request.start(self.folder, spec)
            self.assertEqual((start["targetFrames"], start["branch"]), ([2], "rig"))
            self.assertEqual(saved.read_bytes(), b"inherited draft")
            self.assertEqual((saved.parent / "rig-plan.json").read_bytes(), plan.read_bytes())
            self.assertEqual((self.folder / "rig-plan.json").read_bytes(), plan.read_bytes())
            self.assertTrue((saved.parent / "parts-rig" / "variant.json").is_file())
            self.assertEqual((saved.parent / "import.json").read_bytes(), (self.folder / "import.json").read_bytes())
            saved.unlink()
            old.write_bytes(b"changed previous draft")
            (self.folder / "run.json").unlink()
            with self.assertRaisesRegex(ValueError, "전체 동작으로 다시 요청"):
                clip_request.start(self.folder, spec)
            self.assertFalse(saved.exists())
            self.assertFalse((self.folder / "run.json").exists())
        self.assertEqual(draft.read_bytes(), b"current draft with touch-ups")

    def test_partial_patch_preserves_four_exported_cuts_and_review_detects_outside_edit(self):
        spec = {**self.spec, "version": 1, "id": self.folder.name, "frameCount": 6, "targetFrames": [3, 6]}
        clip.write_json(self.folder / "request.json", spec)
        old_ms = [80, 85, 90, 95, 100, 105]
        original = []
        sheet = Image.new("RGBA", (24, 4))
        for i in range(6):
            file = self.folder / f"old-{i}.png"
            self.frame(i % 2).save(file)
            original.append(file)
            sheet.paste(self.frame(2 + i % 2), (i * 4, 0))
        self.frame(0).save(self.folder / "reference.png")
        sheet.save(self.folder / "raw-v2.png")
        draft = self.folder / "draft.aseprite"
        clip.aseprite_io.build_animation(draft, original, spec["source"]["palette"], old_ms)
        baseline = self.folder / ".baseline" / "draft.aseprite"
        digest = self.preserve_draft()
        with self.assertRaises(clip_scope.ScopeConflict) as conflict:
            clip.import_frames(self.folder, spec, self.import_args(Path("missing.png"), only=[2, 3]))
        self.assertEqual(conflict.exception.details["affectedFrames"], [2])
        with self.assertRaisesRegex(ValueError, "--restart"):
            clip.import_frames(self.folder, spec, self.import_args(Path("missing.png"), restart=True))
        clip.import_frames(self.folder, spec, self.import_args(Path("raw-v2.png"), only=[3, 6], out="fix", columns=6, no_clean=True))
        self.assertEqual(clip.digest(draft), digest)
        before_ms, before = clip_scope.split_export(spec, *clip.aseprite_io.export_animation(draft))
        self.assertEqual(before_ms, old_ms)
        clip_scope.patch_import(self.folder, spec, "fix")
        after_ms, after = clip_scope.split_export(spec, *clip.aseprite_io.export_animation(draft))
        self.assertEqual(after_ms, [80, 85, 100, 95, 100, 100])
        for i in range(6):
            expected = self.frame(2 + i % 2) if i + 1 in (3, 6) else before[i]
            self.assertEqual(after[i].tobytes(), expected.tobytes(), f"frame {i + 1}")
        record = json.loads((self.folder / "import.json").read_text())
        self.assertEqual(set(record["frameSources"]), {"3", "6"})
        self.assertEqual(clip.digest(baseline), digest)

        (self.folder / "review.md").write_text("Checked all frames after replacing frames three and six.")
        clip.review(self.folder, spec, Path("review.md"), "draft", ["Check the pose."])
        self.assertEqual(json.loads((self.folder / "result.json").read_text())["revision"],
                         {"redrawn": [3, 6], "retimed": [3, 6]})
        changed = self.folder / "edited.aseprite"
        clip.aseprite_io.patch_frames(draft, changed, (4, 4), 6, {2: (original[0], after_ms[1])})
        changed.replace(draft)
        protected = [draft, self.folder / "sheet.png", self.folder / "result.json"]
        before_recheck = [clip.digest(path) for path in protected]
        with patch.object(sys, "argv", ["clip.py", "recheck", str(self.folder)]):
            with self.assertRaisesRegex(SystemExit, "1"):
                clip.main("animation")
        state = json.loads((self.folder / "status.json").read_text())
        self.assertEqual((state["state"], state["cause"], state["affectedFrames"]), ("review", "recheck-scope", [2]))
        self.assertEqual([clip.digest(path) for path in protected], before_recheck)

        clip.aseprite_io.patch_frames(draft, changed, (4, 4), 6, {2: (original[0], 86)})
        changed.replace(draft)
        with patch.object(sys, "argv", ["clip.py", "review", str(self.folder), "--notes", "review.md", "--verdict", "ready"]):
            with self.assertRaisesRegex(SystemExit, "1"):
                clip.main("animation")
        state = json.loads((self.folder / "status.json").read_text())
        self.assertEqual((state["state"], state["cause"]), ("failed", "scope"))
        self.assertEqual((state["affectedFrames"], state["suggestedTargetFrames"]), ([2], [2, 3, 6]))
        with patch.object(sys, "argv", ["clip.py", "heartbeat", str(self.folder)]):
            with self.assertRaisesRegex(SystemExit, "1"):
                clip.main("animation")
        self.assertEqual(json.loads((self.folder / "status.json").read_text()), state)
        self.assertEqual(clip.digest(baseline), digest)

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
        self.seen(natural=True)
        check_path = self.folder / "human-check.json"
        check = {
            "version": 1, "stage": "animation",
            "subject": [{"path": "reference.png", "sha256": clip.digest(self.folder / "reference.png")}],
            "items": [{"id": f"item-{i}", "what": "디딘 발", "why": "바닥에 닿는지", "where": [{"frames": [3]}]}
                      for i in range(3)],
        }
        with patch.object(clip.aseprite_io, "export_animation", side_effect=[OSError("export interrupted"), (sheet, data), (sheet, data), (sheet, data)]) as export:
            with self.assertRaisesRegex(ValueError, "남은 문제"):
                clip.review(self.folder, self.spec, Path("review.md"), "draft", [])
            clip.write_json(check_path, check)
            with self.assertRaisesRegex(ValueError, "human-check.json.+where.frames"):
                clip.review(self.folder, self.spec, Path("review.md"), "ready", [])
            export.assert_not_called()
            self.assertFalse((self.folder / "result.json").exists())
            for item in check["items"]:
                item["where"] = [{"frames": [1, 2]}]
            valid_digest = check["subject"][0]["sha256"]
            check["subject"][0]["sha256"] = "0" * 64
            clip.write_json(check_path, check)
            with self.assertRaisesRegex(ValueError, "subject의 SHA-256이 지금 그림과 다릅니다"):
                clip.review(self.folder, self.spec, Path("review.md"), "ready", [])
            export.assert_not_called()
            check["subject"][0]["sha256"] = valid_digest
            clip.write_json(check_path, check)
            clip.review(self.folder, self.spec, Path("review.md"), "ready", [])
            self.assertEqual(export.call_count, 2)
            result = json.loads((self.folder / "result.json").read_text())
            self.assertNotIn("handSha256", result)
            with_hand = {**self.spec, "hand": True}
            clip.write_json(self.folder / "request.json", with_hand)
            clip.review(self.folder, with_hand, Path("review.md"), "ready", [])
            draft = json.loads((self.folder / "result.json").read_text())
            self.assertEqual(draft["verdict"], "draft")
            self.assertIn("hand.json", draft["open"][0])
            self.assertNotIn("handSha256", draft)
            hand_path = self.folder / "hand.json"
            clip.write_json(hand_path, {
                "version": 1, "source": "marked",
                "frames": [{"at": [1, 2], "pose": "held", "layer": "back"}, None],
            })
            clip.review(self.folder, with_hand, Path("review.md"), "ready", [])
            result = json.loads((self.folder / "result.json").read_text())
            self.assertEqual(result["handSha256"], clip.digest(hand_path))
        self.assertEqual((result["verdict"], result["open"]), ("ready", []))
        self.assertEqual(result["durations"], [80, 160])
        self.assertEqual(result["pngSha256"], clip.digest(self.folder / "sheet.png"))
        self.assertEqual([f["warnings"] for f in result["frameQuality"]["frames"]], [[], []])
        check_path.unlink()
        sheet.paste(self.frame(1), (4, 0))
        with patch.object(clip.aseprite_io, "export_animation", return_value=(sheet, data)) as export, redirect_stderr(StringIO()) as stderr:
            with self.assertRaisesRegex(ValueError, "모든 프레임"):
                clip.review(self.folder, self.spec, Path("review.md"), "ready", [])
            export.assert_called_once()
        self.assertIn("human-check.json이 없습니다", stderr.getvalue())

    def test_recheck_keeps_edits_and_durations_and_only_reseals_a_valid_sheet(self):
        draft, result, sheet_file, state = (self.folder / name for name in
                                           ("draft.aseprite", "result.json", "sheet.png", "status.json"))
        draft.write_bytes(b"first export")
        self.spec["hand"] = True
        clip.write_json(self.folder / "request.json", {**self.spec, "version": 1, "id": self.folder.name})
        notes = "두 컷의 디딘 발과 팔의 움직임을 확인했습니다."
        problems = ["1번: 디딘 발이 미끄러집니다.", "2번: 팔이 몸에 가립니다."]
        reminder = "손으로 고친 그림을 재생해서 확인하세요."
        (self.folder / "review.md").write_text(notes)
        self.frame(1).save(self.folder / "reference.png")
        sheet = Image.new("RGBA", (8, 4))
        sheet.paste(self.frame(1), (0, 0))
        sheet.paste(self.frame(2), (4, 0))
        data = {"frames": [{"frame": {"x": i * 4, "y": 0, "w": 4, "h": 4}, "duration": ms}
                           for i, ms in enumerate([80, 160])]}
        with patch.object(clip.aseprite_io, "export_animation", return_value=(sheet, data)):
            clip.review(self.folder, self.spec, Path("review.md"), "draft", problems)
        sealed = self.folder / ".sealed"
        first_seal = sealed / (clip.digest(draft) + ".aseprite")
        self.assertEqual(first_seal.read_bytes(), b"first export")
        previous_open = json.loads(result.read_bytes())["open"]
        self.assertEqual(previous_open[-3:], [*problems, "손 정보(hand.json)가 없거나 프레임 수·좌표·자세가 맞지 않습니다."])
        previous = [file.read_bytes() for file in (result, sheet_file, state)]
        (self.folder / "review.md").unlink()
        draft.write_bytes(b"hand edit")
        with self.assertRaisesRegex(clip_request.UnreviewedSave, "손질"):
            clip_request.require_draft(self.folder, restart=True)
        self.assertEqual(draft.read_bytes(), b"hand edit")
        sheet.paste(self.frame(3), (4, 0))
        with patch.object(sys, "argv", ["clip.py", "recheck", str(self.folder)]), \
                patch.object(clip.aseprite_io, "export_animation", return_value=(sheet, data)), \
                patch.object(clip_review, "last_look", side_effect=AssertionError("model evidence must not be read")):
            data["frames"][1]["duration"] = 120
            with patch("sys.stdout", new_callable=StringIO) as output, self.assertRaisesRegex(SystemExit, "1"):
                clip.main("animation")
            self.assertEqual(json.loads(output.getvalue())["error"],
                             "컷 시간이 지난 검사와 다릅니다. Aseprite에서 시간을 되돌리고 다시 검사하세요. "
                             "시간은 그다음 앱의 컷별 시간에서 바꾸세요.")
            self.assertEqual([file.read_bytes() for file in (result, sheet_file, state)], previous)
            self.assertEqual(draft.read_bytes(), b"hand edit")
            self.assertEqual(list(sealed.glob("*.aseprite")), [first_seal])
            data["frames"][1]["duration"] = 160
            def save_during_check(*args):
                facts = clip.frame_quality(*args)
                draft.write_bytes(b"new save")
                return facts

            with patch.object(clip_review, "frame_quality", side_effect=save_during_check):
                with patch("sys.stdout", new_callable=StringIO) as output, self.assertRaisesRegex(SystemExit, "1"):
                    clip.main("animation")
            self.assertIn("검사하는 동안", output.getvalue())
            self.assertEqual([file.read_bytes() for file in (result, sheet_file, state)], previous)
            self.assertEqual(draft.read_bytes(), b"new save")
            self.assertEqual(list(sealed.glob("*.aseprite")), [first_seal])
            with patch.object(clip_review, "status", side_effect=OSError("write interrupted")), \
                    patch("sys.stderr", new_callable=StringIO), patch("sys.stdout", new_callable=StringIO) as output, \
                    self.assertRaisesRegex(SystemExit, "1"):
                clip.main("animation")
            self.assertIn("검사 결과를 저장하지 못했습니다", output.getvalue())
            self.assertEqual([file.read_bytes() for file in (result, sheet_file, state)], previous)
            self.assertEqual(draft.read_bytes(), b"new save")
            clip.main("animation")
        checked = json.loads(result.read_bytes())
        self.assertEqual((checked["review"], checked["verdict"], checked["look"]), (notes, "draft", None))
        self.assertEqual(checked["open"], [*previous_open, reminder])
        self.assertEqual(checked["durations"], [80, 160])
        self.assertEqual(checked["asepriteSha256"], clip.digest(draft))
        self.assertEqual(checked["pngSha256"], clip.digest(sheet_file))
        self.assertNotEqual(sheet_file.read_bytes(), previous[1])
        self.assertEqual(draft.read_bytes(), b"new save")
        self.assertEqual((sealed / (checked["asepriteSha256"] + ".aseprite")).read_bytes(), b"new save")
        self.assertEqual(first_seal.read_bytes(), b"first export")
        draft.write_bytes(b"another hand edit")
        with patch.object(clip.aseprite_io, "export_animation", return_value=(sheet, data)):
            clip_review.recheck(self.folder, self.spec)
        self.assertEqual(json.loads(result.read_bytes())["open"], [*previous_open, reminder])

    def test_restore_cut_puts_one_redrawn_cut_back_on_every_layer_and_undo_returns_every_checked_file(self):
        spec = {**self.spec, "version": 1, "id": self.folder.name, "frameCount": 4, "targetFrames": [2, 3], "hand": True}
        clip.write_json(self.folder / "request.json", spec)
        draft = self.folder / "draft.aseprite"
        ms = [80, 90, 100, 110]

        def effect(x):
            image = Image.new("RGBA", (4, 4))
            image.putpixel((x, 0), (48, 64, 80, 255))
            return image

        def build(target, bodies, spark):
            files = []
            for i, x in enumerate(bodies):
                body = self.folder / f"body-{len(files)}-{x}.png"
                self.frame(x).save(body)
                fx = {}
                if i + 1 in spark:
                    fx["fx_spark"] = self.folder / f"spark-{i}-{spark[i + 1]}.png"
                    effect(spark[i + 1]).save(fx["fx_spark"])
                files.append({"ms": ms[i], "body": str(body), "fx": {k: str(v) for k, v in fx.items()}})
            with tempfile.TemporaryDirectory() as tmp:
                job = Path(tmp) / "in.json"
                job.write_text(json.dumps({"file": str(target), "canvas": [4, 4], "palette": spec["source"]["palette"],
                                           "fx": ["fx_spark"], "frames": files, "tags": []}))
                clip.aseprite_io.run(["-b", "--script-param", f"in={job}", "--script",
                                      str(clip.aseprite_io.HERE / "build.lua")])

        held = {"at": [1, 2], "pose": "held", "layer": "front"}
        raised = {"at": [2, 1], "pose": "raised", "layer": "back"}
        build(draft, [0, 1, 0, 1], {3: 3})
        clip.write_json(self.folder / "hand.json", {"version": 1, "source": "marked", "frames": [held] * 4})
        self.preserve_draft()
        shutil.copyfile(self.folder / "hand.json", self.folder / ".baseline" / "hand.json")
        build(draft, [0, 2, 3, 1], {3: 2})
        clip.write_json(self.folder / "hand.json", {"version": 1, "source": "marked", "frames": [held, raised, raised, held]})
        self.frame(0).save(self.folder / "reference.png")
        (self.folder / "review.md").write_text("두 컷을 다시 그리고 네 컷을 모두 재생해 확인했습니다.")
        clip.review(self.folder, spec, Path("review.md"), "draft", ["2번: 팔을 더 올려야 합니다."])
        result_file = self.folder / "result.json"
        checked = json.loads(result_file.read_bytes())
        self.assertEqual(checked["revision"], {"redrawn": [2, 3], "retimed": []})
        checked_draft = clip.digest(draft)
        _, saved = clip_scope.split_export(spec, *clip.aseprite_io.export_animation(self.folder / ".baseline" / "draft.aseprite"))
        _, before = clip_scope.split_export(spec, *clip.aseprite_io.export_animation(draft))

        def run(*args):
            with patch.object(sys, "argv", ["clip.py", *args]), patch("sys.stdout", new_callable=StringIO) as output:
                try:
                    clip.main("animation")
                except SystemExit:
                    pass
            return json.loads(output.getvalue())

        # A hand edit checked again left the general reminder; a restore puts the cut's own in its place.
        checked["open"].append("손으로 고친 그림을 재생해서 확인하세요.")
        clip.write_json(result_file, checked)
        protected = [draft, result_file, self.folder / "sheet.png", self.folder / "hand.json", self.folder / "status.json"]
        unchanged = [p.read_bytes() for p in protected]

        def moves_fail_at(n):
            calls = []

            def move(source, target):
                calls.append(target)
                if len(calls) == n:
                    raise OSError("disk full")
                os.replace(source, target)
            return patch("clip_pkg.restore._move", side_effect=move)
        self.assertIn("새로 그린 컷이 아닙니다", run("restore-cut", str(self.folder), "1")["error"])
        self.assertIn("취소할 컷 되돌리기가 없습니다", run("restore-cut", str(self.folder), "--undo")["error"])
        with patch("clip_pkg.restore._review_export", side_effect=ValueError("기준 팔레트 밖 색이 있습니다.")):
            self.assertEqual(run("restore-cut", str(self.folder), "3")["error"], "기준 팔레트 밖 색이 있습니다.")
        self.assertEqual([p.read_bytes() for p in protected], unchanged)
        draft.write_bytes(unchanged[0] + b"saved")
        self.assertIn("저장한 그림이 있습니다", run("restore-cut", str(self.folder), "3")["error"])
        draft.write_bytes(unchanged[0])
        mismatched = self.folder / "plain.aseprite"
        clip.aseprite_io.build_animation(mismatched, [self.folder / "reference.png"] * 4, spec["source"]["palette"], ms)
        with self.assertRaisesRegex(ValueError, "다시 요청하세요"):
            clip.aseprite_io.restore_frames(draft, mismatched, self.folder / "out.aseprite", (4, 4), 4, 3)
        grouped, script = self.folder / "grouped.aseprite", self.folder / "group.lua"
        script.write_text(f'local s = app.open("{draft}")\nlocal g = s:newGroup()\ng.name = "parts"\n'
                          f's.layers[1].parent = g\ns:saveAs("{grouped}")\n')
        clip.aseprite_io.run(["-b", "--script", str(script)])
        with self.assertRaisesRegex(ValueError, "다시 요청하세요"):
            clip.aseprite_io.restore_frames(grouped, grouped, self.folder / "out.aseprite", (4, 4), 4, 3)
        self.assertEqual([p.read_bytes() for p in protected[:-1]], unchanged[:-1])
        # A failure once the draft is in place, and a move that fails half way, leave all five files as they were.
        with patch("clip_pkg.review.status", side_effect=OSError("status write failed")), redirect_stderr(StringIO()):
            self.assertFalse(run("restore-cut", str(self.folder), "3")["ok"])
        self.assertEqual([p.read_bytes() for p in protected], unchanged)
        with moves_fail_at(2):
            self.assertFalse(run("restore-cut", str(self.folder), "3")["ok"])
        self.assertEqual([p.read_bytes() for p in protected], unchanged)
        self.assertFalse((self.folder / ".restore-cut").exists())

        with patch("clip_pkg.review.metrics", return_value={"minutes": 241}):
            restored = run("restore-cut", str(self.folder), "3")
        self.assertTrue(restored["ok"], restored)
        after_ms, after = clip_scope.split_export(spec, *clip.aseprite_io.export_animation(draft))
        self.assertEqual(after_ms, ms)
        self.assertEqual(after[2].tobytes(), saved[2].tobytes())
        for i in (0, 1, 3):
            self.assertEqual(after[i].tobytes(), before[i].tobytes(), f"frame {i + 1}")
        result = json.loads(result_file.read_bytes())
        self.assertEqual(result["revision"], {"redrawn": [2], "retimed": []})
        self.assertEqual(result["restoredCut"], {"frame": 3, "fromAsepriteSha256": checked_draft})
        self.assertEqual((result["verdict"], result["open"][-1]), ("draft", "3번을 수정 전 그림으로 되돌렸습니다. 재생해서 확인하세요."))
        self.assertIn("2번: 팔을 더 올려야 합니다.", result["open"])
        self.assertNotIn("손으로 고친 그림을 재생해서 확인하세요.", result["open"])
        self.assertEqual(result["metrics"], checked["metrics"])
        self.assertEqual(json.loads((self.folder / "hand.json").read_bytes())["frames"], [held, raised, held, held])
        self.assertEqual(json.loads((self.folder / "status.json").read_bytes())["state"], "review")

        # A second cut whose check fails leaves the first restore and its undo as they were.
        first_restore = [p.read_bytes() for p in protected]
        with patch("clip_pkg.review.status", side_effect=OSError("status write failed")), redirect_stderr(StringIO()):
            self.assertFalse(run("restore-cut", str(self.folder), "2")["ok"])
        self.assertEqual([p.read_bytes() for p in protected], first_restore)
        with moves_fail_at(3):
            self.assertFalse(run("restore-cut", str(self.folder), "--undo")["ok"])
        self.assertEqual([p.read_bytes() for p in protected], first_restore)
        undone = run("restore-cut", str(self.folder), "--undo")
        self.assertTrue(undone["ok"], undone)
        self.assertEqual([p.read_bytes() for p in protected], unchanged)
        self.assertFalse((self.folder / ".restore-cut").exists())
        self.assertIn("취소할 컷 되돌리기가 없습니다", run("restore-cut", str(self.folder), "--undo")["error"])
        self.assertIn("하나만", run("restore-cut", str(self.folder), "3", "--undo")["error"])

        self.assertTrue(run("restore-cut", str(self.folder), "3")["ok"])
        restored_draft = draft.read_bytes()
        draft.write_bytes(restored_draft + b"saved")
        self.assertIn("저장한 그림이 있어 취소할 수 없습니다", run("restore-cut", str(self.folder), "--undo")["error"])
        self.assertEqual(json.loads((self.folder / "status.json").read_bytes())["state"], "review")
        draft.write_bytes(restored_draft)
        self.assertTrue(run("restore-cut", str(self.folder), "--undo")["ok"])
        self.assertEqual([p.read_bytes() for p in protected], unchanged)
        self.assertTrue(run("restore-cut", str(self.folder), "3")["ok"])
        clip.review(self.folder, spec, Path("review.md"), "draft", ["다시 확인합니다."])
        self.assertFalse((self.folder / ".restore-cut").exists())
        self.assertIn("취소할 컷 되돌리기가 없습니다", run("restore-cut", str(self.folder), "--undo")["error"])

        previous = json.loads((self.folder / "previous.json").read_bytes())
        clip.write_json(self.folder / "previous.json", {**previous, "asepriteSha256": "0" * 64})
        kept = [p.read_bytes() for p in protected]
        self.assertIn("보존 사본을 확인할 수 없습니다", run("restore-cut", str(self.folder), "2")["error"])
        self.assertEqual([p.read_bytes() for p in protected], kept)

    def test_failed_frames_look_records_tool_failure(self):
        (self.folder / "draft.aseprite").write_bytes(b"draft")
        clip.write_json(self.folder / "request.json", {**self.spec, "version": 1, "id": self.folder.name})
        with patch.object(sys, "argv", ["clip.py", "look", str(self.folder), "frames", "--by", "codex"]), \
                patch.object(clip.aseprite_io, "export_animation", side_effect=OSError("export interrupted")) as export:
            with self.assertRaisesRegex(SystemExit, "1"):
                clip.main("animation")
        self.assertEqual(export.call_count, 2)
        status = json.loads((self.folder / "status.json").read_text())
        self.assertEqual((status["state"], status["cause"]), ("failed", "tool"))
        self.assertIn("export interrupted", status["message"])
        self.assertEqual((self.folder / "draft.aseprite").read_bytes(), b"draft")

    def seen(self, natural, problems=(), stage="frames", n=1):
        """A look of the current draft by another model, as clip.look writes it."""
        out = self.folder / "look" / f"{stage}-{n}"
        out.mkdir(parents=True, exist_ok=True)
        (out / "look.json").write_text(json.dumps({
            "version": 1, "stage": stage, "by": "codex", "model": "m", "draftSha256": clip.digest(self.folder / "draft.aseprite"),
            "frames": [], "readsAs": "내려치기", "matchesRequest": True, "problems": list(problems), "natural": natural}))

    def test_look_rejects_a_missing_frames_summary(self):
        out = self.folder / "look" / "frames-1"
        out.mkdir(parents=True)
        answer = {"readsAs": "내려치기", "matchesRequest": True, "natural": True, "problems": []}
        with patch.object(clip_review, "run_review_command", return_value=(json.dumps(answer), 0)):
            with self.assertRaisesRegex(ValueError, "필수 항목 frames"):
                clip.look_ask("claude", "prompt", [], out)

    def test_look_shows_another_model_only_the_request_and_the_pictures(self):
        self.spec.update({"motion": "attack", "purpose": "한 번 치기", "brief": "두 손 내려찍기", "loop": False})
        (self.folder / "draft.aseprite").write_bytes(b"draft")
        (self.folder / "plan.md").write_text("먼 팔은 몸 뒤로 숨긴다")      # the agent's intent: never shown
        sheet = Image.new("RGBA", (8, 4))
        sheet.paste(self.frame(1), (0, 0))
        sheet.paste(self.frame(2), (4, 0))
        data = {"frames": [{"duration": 80}, {"duration": 160}]}
        asked = []

        def model(cmd, **kw):
            asked.append(cmd)
            # both answers see the far arm vanish (frames 1 apart); only the first one minds a small body wobble and sees
            # a knee bend the wrong way, which shows at once
            n = int(re.search(r"answer-(\d)", " ".join(cmd)).group(1)) if cmd[0] == "codex" else 2 - len(asked) % 2
            vanish = {"kind": "읽힘", "part": "먼 쪽 팔", "severity": "visible", "frames": [2] if n == 1 else [1], "what": "뒤 팔이 사라짐"}
            wobble = {"kind": "물리", "part": "몸통", "severity": "minor", "frames": [1], "what": "몸이 살짝 흔들림"}
            knee = {"kind": "몸 구조", "part": "가까운 쪽 다리", "severity": "visible", "frames": [2], "what": "무릎이 반대로 꺾임"}
            answer = {"frames": [{"frame": 1, "sees": "팔 둘"}, {"frame": 2, "sees": "팔 하나"}], "readsAs": "한 팔 휘두르기",
                      "matchesRequest": False, "problems": [vanish, wobble, knee] if n == 1 else [vanish], "natural": False}
            if cmd[0] == "codex":
                Path(cmd[cmd.index("-o") + 1]).write_text(json.dumps(answer))
                return argparse.Namespace(returncode=0, stdout="", stderr="")
            return argparse.Namespace(returncode=0, stdout=json.dumps({"result": "답: " + json.dumps(answer, ensure_ascii=False)}), stderr="")
        with patch.object(clip.aseprite_io, "export_animation", side_effect=[OSError("export interrupted"), (sheet, data), (sheet, data)]), \
                patch.object(clip.subprocess, "run", side_effect=model):
            got = clip.look(self.folder, self.spec, "frames", None, "codex")
            again = clip.look(self.folder, self.spec, "frames", None, "claude")
        self.assertEqual((got["natural"], got["problems"][0]["frames"], again["look"]), (False, [1, 2], "look/frames-2"))
        self.assertEqual([(q["what"], q["both"]) for q in got["problems"]],
                         [("뒤 팔이 사라짐", True), ("몸이 살짝 흔들림", False), ("무릎이 반대로 꺾임", False)])
        self.assertEqual(len(asked), 4)                       # the same model twice, apart, for each look
        codex, claude = asked[0], asked[2]
        self.assertEqual(sorted(Path(c[c.index("-o") + 1]).name for c in asked[:2]), ["answer-1.json", "answer-2.json"])
        prompt = codex[-1]
        self.assertIn("그린 대상: hero", prompt)
        self.assertIn("visible", prompt)
        self.assertIn("두 손 내려찍기", prompt)
        self.assertIn("80, 160", prompt)
        self.assertIn("몸 구조", prompt)
        self.assertNotIn("먼 팔은 몸 뒤로", prompt + claude[2])
        pictures = [Path(codex[i + 1]).name for i, a in enumerate(codex) if a == "-i"]
        self.assertEqual(pictures, ["strip.png", "onion.png"])
        self.assertNotIn("기준과 다름", prompt)          # no reference.png in the work folder yet: nothing to compare with
        self.assertEqual(codex[codex.index("-s") + 1], "read-only")
        self.assertEqual(Image.open(self.folder / "look/frames-1/strip.png").size[1] > 4 * 4, True)

        # review takes the last look of this exact draft as it is: problems on top, never ready
        (self.folder / "review.md").write_text("Checked contact, outline and recovery on both frames; no remaining issues.")
        (self.folder / "request.json").write_text(json.dumps(self.spec))
        self.frame(1).save(self.folder / "reference.png")
        with patch.object(clip.aseprite_io, "export_animation", return_value=(sheet, {"frames": [
                {"frame": {"x": i * 4, "y": 0, "w": 4, "h": 4}, "duration": ms} for i, ms in enumerate([80, 160])]})):
            clip.review(self.folder, self.spec, Path("review.md"), "ready", [])
            result = json.loads((self.folder / "result.json").read_text())
            # the minor wobble only one answer saw is a note; the visible knee one answer saw is a problem all the same
            self.assertEqual((result["verdict"], result["open"]), ("draft", [
                "다른 모델: 요청과 다른 동작으로 보임 — 한 팔 휘두르기", "다른 모델(읽힘): 1, 2번: 뒤 팔이 사라짐", "다른 모델(몸 구조): 2번: 무릎이 반대로 꺾임"]))
            # a remark the agent passes over, with its reason, is no longer open but shows as a warning: only on the
            # frames it names
            for frames, kept in (([5], True), ([2], False)):
                (self.folder / "look-accepted.json").write_text(json.dumps([{"part": "먼 쪽 팔", "kind": "읽힘", "frames": frames, "reason": "몸 뒤로 도는 순간"}]))
                with patch.object(clip.subprocess, "run", side_effect=model):
                    accepted = clip.look(self.folder, self.spec, "frames", None, "codex")
                self.assertEqual("accepted" not in accepted["problems"][0], kept)
            (self.folder / "look-accepted.json").write_text(json.dumps([{"part": "먼 쪽 팔", "kind": "읽힘", "reason": "프레임 없음"}]))
            with patch.object(clip.subprocess, "run", side_effect=model), self.assertRaisesRegex(ValueError, "프레임"):
                clip.look(self.folder, self.spec, "frames", None, "codex")
            (self.folder / "look-accepted.json").write_text(json.dumps([{"part": "먼 쪽 팔", "kind": "읽힘", "frames": [2], "reason": "몸 뒤로 도는 순간"}]))
            clip.review(self.folder, self.spec, Path("review.md"), "ready", [])
            result = json.loads((self.folder / "result.json").read_text())
            self.assertEqual(result["open"], ["다른 모델: 요청과 다른 동작으로 보임 — 한 팔 휘두르기", "다른 모델(몸 구조): 2번: 무릎이 반대로 꺾임"])
            self.assertIn("넘어간 지적 — 다른 모델(읽힘): 1, 2번: 뒤 팔이 사라짐 — 이유: 몸 뒤로 도는 순간", [w["text"] for w in result["warnings"]])
            (self.folder / "draft.aseprite").write_bytes(b"touched after the look")
            clip.review(self.folder, self.spec, Path("review.md"), "ready", [])
            result = json.loads((self.folder / "result.json").read_text())
            self.assertEqual((result["verdict"], result["open"]), ("draft", ["다른 모델이 이 작업본을 보지 않았습니다(clip.py look frames)"]))

    def test_look_names_what_was_drawn_from_the_make_request(self):
        made = self.make / "hero_make"
        made.mkdir()
        (made / "registered.json").write_text(json.dumps({"asset": "hero"}))
        (made / "spec.json").write_text(json.dumps({"criteria": {"description": "다리 8개 거미 마왕"}}))
        (self.folder / "draft.aseprite").write_bytes(b"draft")
        sheet = Image.new("RGBA", (8, 4))
        sheet.paste(self.frame(1), (0, 0))
        sheet.paste(self.frame(2), (4, 0))
        prompts = []

        def ask(by, prompt, pictures, out, n):
            prompts.append(prompt)
            return {"frames": [], "readsAs": "걷기", "matchesRequest": True, "problems": [], "natural": True}, "m"
        with patch.object(clip.aseprite_io, "export_animation", return_value=(sheet, {"frames": [{"duration": 80}, {"duration": 80}]})), \
                patch.object(clip_review, "look_ask", side_effect=ask):
            clip.look(self.folder, {**self.spec, "motion": "walk"}, "frames", None, "codex")
        self.assertEqual(len(prompts), 2)
        self.assertIn("그린 대상: 다리 8개 거미 마왕\n", prompts[0])

    def test_look_sheets_cut_to_the_box_every_frame_shares(self):
        # a 4x6 figure stepping 3 cells on a 200x200 canvas: the whole canvas would show it at 1x
        frames = []
        for x in (100, 103):
            image = Image.new("RGBA", (200, 200))
            for y in range(150, 156):
                for dx in range(4):
                    image.putpixel((x + dx, y), (48, 64, 80, 255))
            frames.append(image)
        clip.look_sheets(frames, [100, 100], True, self.folder)
        strip = Image.open(self.folder / "strip.png")
        w, h = 7 + 4, 6 + 4                                  # columns 100-106 and rows 150-155, 2 cells round
        self.assertEqual(strip.size, (2 * (w * 6 + 12), h * 6 + 24))
        self.assertEqual(strip.getpixel((2 * 6 + 3, 20 + 2 * 6 + 3))[:3], (48, 64, 80))   # frame 1's first cell, 6x

    def spider_rig(self):
        """A part rig on the app's spider template (fixtures/spider-skeleton.json = its skeleton.json plus bone ends):
        each part a capsule of its bones' flesh with an outline, lower legs pointed, far legs darker."""
        sk = json.loads((Path(__file__).with_name("fixtures") / "spider-skeleton.json").read_text())
        rig = {k: sk[k] for k in ("version", "char", "body", "canvas", "ground_y", "height", "bones", "ik", "slots", "rest")}
        rig["symbols"] = {".": None, "1": "#101010", "2": "#806040", "3": "#504030"}
        (self.folder / "rig" / "parts").mkdir(parents=True)
        W, H = sk["canvas"]
        yy, xx = np.mgrid[0:H, 0:W]
        bones = {b["name"]: b for b in sk["bones"]}
        for slot in sk["slots"]:
            on = np.zeros((H, W), bool)
            for name in slot["bones"]:
                (ax, ay), (bx, by), r = bones[name]["pivot"], sk["ends"][name], bones[name]["radius"]
                if r == 0:
                    continue
                t = np.clip(((xx - ax) * (bx - ax) + (yy - ay) * (by - ay)) / max(1, (bx - ax) ** 2 + (by - ay) ** 2), 0, 1)
                taper = 1 - 0.8 * t if name.endswith("_lo") else 1      # a leg ends in a point, like a drawn spider's
                on |= np.hypot(xx - ax - t * (bx - ax), yy - ay - t * (by - ay)) <= r * taper
            on &= yy <= sk["ground_y"]
            p = np.pad(on, 1)
            edge = on & ~(p[:-2, 1:-1] & p[2:, 1:-1] & p[1:-1, :-2] & p[1:-1, 2:])
            ys, xs = np.nonzero(on)
            fill = "3" if "_far" in slot["name"] else "2"
            rows = ["".join("." if not on[y, x] else "1" if edge[y, x] else fill for x in range(xs.min(), xs.max() + 1))
                    for y in range(ys.min(), ys.max() + 1)]
            (self.folder / "rig" / "parts" / f"{slot['part']}.json").write_text(json.dumps({"at": [int(xs.min()), int(ys.min())], "rows": rows}))
        (self.folder / "rig" / "rig.json").write_text(json.dumps(rig))
        return rig

    def test_stride_shift_moves_a_whole_stride_inside_the_reach_once(self):
        hip = np.array([50.0, 50.0])
        # ground 30 below: the fold (inner 34) keeps |x - 50| >= 16, the reach (60) keeps it <= 51.96
        self.assertEqual(clip.stride_shift(hip, (34, 60), 60, 8, 80, 1), 14)     # 52-60 too near: out to 66-74
        self.assertEqual(clip.stride_shift(hip, (34, 60), 80, 8, 80, 1), 0)      # 72-80 already fits
        self.assertEqual(clip.stride_shift(hip, (34, 60), 110, 8, 80, 1), -9)    # 102-110 too far: back to 93-101
        self.assertEqual(clip.stride_shift(hip, (34, 60), 40, 8, 80, -1), -6)    # behind the hip, out the back
        self.assertEqual(clip.stride_shift(hip, (34, 60), 60, 40, 80, 1), 0)     # longer than the band: left to pulled

    def test_gait_writes_a_walk_plan_that_passes_the_plan_check_and_builds_on_the_ground(self):
        import motion_check
        rig = self.spider_rig()
        spec = {**self.spec, "motion": "walk", "frameCount": 8, "loop": True, "frameWidth": rig["canvas"][0],
                "frameHeight": rig["canvas"][1], "source": {"palette": [c for c in rig["symbols"].values() if c]}}
        near = "leg1_near,leg3_near,leg2_far,leg4_far"
        far = "leg2_near,leg4_near,leg1_far,leg3_far"
        got = clip.gait(self.folder, spec, f"{near}|{far}", 2, 3, "poses.json")
        self.assertEqual((got["centre"], got["planted"]), ("own", 5))   # a custom body steps round its own ends
        # near 3 points almost at the camera (2026-11-22 anatomy template): short from the side, it stands at the edge of
        # its fold, so its whole stride is moved out once and planted frames still go back 2 a frame
        self.assertTrue(got["moved"] and all(m.split()[0] == "leg3_near" for m in got["moved"]), got["moved"])
        # what is still pushed out alone is lifted (frames 6-8 of this group's turn), off the ground
        self.assertTrue(all(p.split()[0] in ("6번", "7번", "8번") for p in got["pulled"]), got["pulled"])
        plan = json.loads((self.folder / "poses.json").read_text())
        self.assertEqual(([p["frame"] for p in plan["poses"]], plan["loop"], plan["travel"]), (list(range(1, 9)), True, 2))
        ends = [p["ik"]["leg1_near"] for p in plan["poses"]]
        rest = rig["ik"]["leg1_near"]["end"]
        # planted frames 1-5 go back 2 cells a frame round the registered end; 6-8 lifted, highest in the middle
        self.assertEqual([e[0] - rest[0] for e in ends[:5]], [4, 2, 0, -2, -4])
        self.assertEqual([rest[1] - e[1] for e in ends[5:]], [2, 3, 2])
        # the other group lands as this one lifts: four ends always down, eight at each change
        self.assertEqual([p["note"].split(" · ")[0].count(",") + 1 for p in plan["poses"]], [8, 4, 4, 4, 8, 4, 4, 4])
        # a planted end only rises where the built leg would reach under the ground (gait_settle), a cell or two
        for p in plan["poses"]:
            for c in p["note"].split(" · ")[0][len("디딤: "):].split(", "):
                self.assertIn(rig["ik"][c]["end"][1] - p["ik"][c][1], (0, 1, 2), f"{p['frame']} {c}")
        self.assertTrue(all(r.endswith("+1") for r in got["raised"]), got["raised"])
        fails, _ = motion_check.check_plan(motion_check.Plan(self.folder / "rig", plan), True, None)
        self.assertEqual(fails, [])
        # built as rigbuild builds it, every frame stands on the ground row; turned thin legs break the 외곽선 기준
        # (outline) until rigoutline tidies their shapes
        Image.new("RGBA", tuple(rig["canvas"])).save(self.folder / "reference.png")
        with patch.object(clip.aseprite_io, "build_animation", side_effect=lambda draft, *_: draft.write_bytes(b"built")):
            built = clip.rig_build(self.folder, spec, "poses.json", False)
        self.assertTrue(built["plan"]["pass"], built["plan"]["fails"])
        self.assertEqual(sorted(set(built["frames"]["failRules"]) - {"clean", "outline"}), [], built["frames"]["fails"])
        with self.assertRaisesRegex(ValueError, "덮지 않습니다"):
            clip.gait(self.folder, spec, f"{near}|{far}", 2, 3, "poses.json")
        with self.assertRaisesRegex(ValueError, "없는 IK 사슬: leg9_near"):
            clip.gait(self.folder, spec, "leg9_near|leg1_far", 2, 3, "other.json")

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

    def test_review_says_when_a_main_colour_shrinks_against_the_reference(self):
        # lamp_keeper_v2's walk (glass-cellar, 2026-12-07): the first draft turned the teal apron grey, the registered
        # redraw kept it. Frames as clip.py import --fit --ground cut them from the first generated sheet.
        here = Path(__file__).with_name("fixtures") / "lamp-keeper-walk"
        ref = np.array(Image.open(here / "reference.png").convert("RGBA"))

        def colour_notes(sheet):
            frames = np.array(Image.open(here / sheet).convert("RGBA"))
            images = [Image.fromarray(frames[:, i * 41:(i + 1) * 41]) for i in range(8)]
            warnings = clip.motion_warnings({"loop": True}, images, clip.figure_box(ref), int((ref[..., 3] > 0).sum()), ref)
            return [w for w in warnings if "계열 색" in w["text"]]
        first = colour_notes("first-draft.png")
        self.assertEqual([w["frame"] for w in first], list(range(1, 9)))
        self.assertTrue(first[0]["text"].startswith("청록 계열 색(#") and "(기준 17%)" in first[0]["text"], first[0])
        self.assertIn("자세나 가림으로 보이는 넓이만 달라졌을 수도", first[0]["text"])
        self.assertEqual(colour_notes("registered.png"), [])

    def test_look_shows_the_reference_and_asks_about_facing_and_colours(self):
        # the first lamp_keeper_v2 walk turned side-on and lost its teal apron; the reviewer only had the frames to go by
        (self.folder / "draft.aseprite").write_bytes(b"draft")
        self.frame(1).save(self.folder / "reference.png")
        sheet = Image.new("RGBA", (8, 4))
        sheet.paste(self.frame(1), (0, 0))
        sheet.paste(self.frame(2), (4, 0))
        asked = []

        def ask(by, prompt, pictures, out, n):
            asked.append((prompt, [p.name for p in pictures]))
            turned = {"kind": "기준과 다름", "part": "몸 전체", "severity": "visible", "frames": [1, 2], "what": "옆모습으로 돎"}
            return {"frames": [], "readsAs": "걷기", "matchesRequest": True, "problems": [turned], "natural": False}, "m"
        with patch.object(clip.aseprite_io, "export_animation", return_value=(sheet, {"frames": [{"duration": 80}, {"duration": 80}]})), \
                patch.object(clip_review, "look_ask", side_effect=ask):
            got = clip.look(self.folder, {**self.spec, "motion": "walk"}, "frames", None, "codex")
        prompt, pictures = asked[0]
        self.assertEqual(pictures, ["strip.png", "onion.png", "reference.png"])
        self.assertIn("기준 그림과 같은 방향을 보는지", prompt)
        self.assertIn("옷·머리·피부의 색 자체가 기준 그림과 같은지", prompt)
        self.assertIn("보이는 넓이만 달라진 것은 넣지 않습니다", prompt)   # a bent knee or an arm over the clothes is no colour change
        self.assertIn("기준과 다름", prompt)
        self.assertEqual((got["problems"][0]["kind"], got["problems"][0]["both"]), ("기준과 다름", True))
        start = Image.open(self.folder / "look/frames-1/reference.png")
        strip = Image.open(self.folder / "look/frames-1/strip.png")
        self.assertEqual(start.size[1], strip.size[1] - 24)        # the reference at the frames' scale

    # A dark-edged red block, rows 1..8 and columns 2..6 of an 8x10 canvas: the registered original for hold.
    FIGURE = ["........", "..11111.", "..12221.", "..12221.", "..12221.", "..12221.", "..12221.", "..12221.",
              "..11111.", "........"]

    def hold_setup(self):
        colours = {"1": (16, 16, 16, 255), "2": (160, 48, 48, 255)}
        original = np.array([[colours.get(c, (0, 0, 0, 0)) for c in row] for row in self.FIGURE], np.uint8)
        home = Path(self.tmp.name) / "assets" / "characters" / "hero"
        home.mkdir(parents=True)
        Image.fromarray(original).save(home / "기준그림.png")
        spec = {**self.spec, "motion": "idle", "body": "biped", "frameCount": 3, "frameWidth": 8, "frameHeight": 10,
                "source": {"palette": ["#101010", "#a03030", "#e8c45a"]}}
        return spec, original

    def hold(self, spec, frames, restart=False):
        (self.folder / "hold.json").write_text(json.dumps({"frames": frames}))
        with patch.object(clip.aseprite_io, "build_animation", side_effect=lambda output, *_: output.write_bytes(b"candidate")) as build:
            got = clip.hold(self.folder, spec, Path("hold.json"), restart)
        build.assert_called_once()
        return got, [np.array(Image.open(self.folder / f"frame-{i}.png").convert("RGBA")) for i in range(len(frames))]

    def test_partial_hold_applies_only_actual_changes_and_keeps_hand_edits(self):
        spec, _ = self.hold_setup()
        spec["frameCount"] = 6
        plan = [{}, {"rows": [[1, 4, -1]]}, {}, {}, {}, {}]
        path = self.folder / "hold.json"
        clip.write_json(path, {"frames": plan})
        clip.hold(self.folder, spec, path, False)
        draft = self.folder / "draft.aseprite"
        script = self.folder / "manual.lua"
        script.write_text("""
local sprite = assert(app.open(app.params.file))
for _, n in ipairs({2, 3, 6}) do
    local cel = sprite.layers[1]:cel(n)
    local image = cel.image:clone()
    image:putPixel(1, 1, app.pixelColor.rgba(232, 196, 90, 255))
    cel.image = image
    sprite.frames[n].duration = 0.14
end
sprite:saveAs(app.params.file)
""")
        clip.aseprite_io.run(["-b", "--script-param", f"file={draft}", "--script", str(script)])
        self.preserve_draft()
        before_ms, before = clip_scope.split_export(spec, *clip.aseprite_io.export_animation(draft))
        self.assertEqual(before_ms, [100, 140, 140, 100, 100, 140])
        for n in (2, 3, 6):
            self.assertTrue((np.array(before[n - 1]) == (232, 196, 90, 255)).all(axis=-1).any())
        partial = {**spec, "targetFrames": [3, 6]}
        plan[2]["ms"] = 130
        plan[1]["ms"] = 170  # outside scope; neither the draft nor the applied plan should take this
        clip.write_json(path, {"frames": plan})
        self.assertEqual(clip.hold(self.folder, partial, path, False)["frames"], [3])
        after_ms, after = clip_scope.split_export(spec, *clip.aseprite_io.export_animation(draft))
        before_ms[2] = 130
        self.assertEqual(after_ms, before_ms)
        self.assertEqual([frame.tobytes() for frame in after], [frame.tobytes() for frame in before])
        record = json.loads((self.folder / "import.json").read_text())
        self.assertEqual(record["hold"][1:3], [{"rows": [[1, 4, -1]]}, {"ms": 130}])
        self.assertEqual(clip.hold(self.folder, partial, path, False)["frames"], [])

        plan[2]["rows"] = [[1, 4, -1]]
        clip.write_json(path, {"frames": plan})
        saved = draft.read_bytes()
        with self.assertRaisesRegex(ValueError, "3번 컷.*손수정"):
            clip.hold(self.folder, partial, path, False)
        self.assertEqual(draft.read_bytes(), saved)

    def test_hold_moves_rows_of_the_registered_original_and_fills_only_the_seams(self):
        spec, original = self.hold_setup()
        self.assertEqual(clip.branch(spec)["branch"], "hold")
        self.assertEqual(clip.branch({**spec, "motion": "walk"})["branch"], "draw")
        got, frames = self.hold(spec, [{}, {"rows": [[1, 4, -1]], "ms": 240},
                                       {"rows": [[0, 4, 1]], "recolor": {"#a03030": "#e8c45a"}}])
        self.assertTrue(np.array_equal(frames[0], original))
        # Up: the top edge is a row higher and the row the move left open inside the body takes the original's colour.
        self.assertEqual((tuple(frames[1][0, 4]), tuple(frames[1][4, 4]), tuple(frames[1][4, 2])),
                         ((16, 16, 16, 255), (160, 48, 48, 255), (16, 16, 16, 255)))
        # Down: nothing of the old top edge comes back above the figure; the recolour comes last.
        self.assertEqual((frames[2][1, 4, 3], tuple(frames[2][5, 4])), (0, (232, 196, 90, 255)))
        self.assertEqual(got["seamFilled"], [0, 5, 0])
        record = json.loads((self.folder / "import.json").read_text())
        self.assertEqual((record["base"], record["durations"], record["hold"][1]["rows"]), ("기준그림.png", [100, 240, 100], [[1, 4, -1]]))
        draft = self.folder / "draft.aseprite"
        clip.aseprite_io.build_animation(draft, [self.folder / f"frame-{i}.png" for i in range(3)],
                                        spec["source"]["palette"], record["durations"])
        self.preserve_draft()
        clip.write_json(self.folder / "hold.json", {"frames": [{}, {"ms": 260}, {}]})
        clip.hold(self.folder, {**spec, "targetFrames": [2]}, Path("hold.json"), False)
        times, result = clip_scope.split_export(spec, *clip.aseprite_io.export_animation(draft))
        self.assertEqual(times, [100, 260, 100])
        for i in (0, 2):
            self.assertEqual(result[i].tobytes(), frames[i].tobytes())
        self.assertEqual(result[1].tobytes(), original.tobytes())
        (self.folder / "draft.aseprite").write_bytes(b"hand-edited")
        with self.assertRaisesRegex(ValueError, "덮지 않습니다"):
            self.hold(spec, [{}, {"rows": [[1, 4, -1]]}, {}])
        with self.assertRaisesRegex(ValueError, "회전"):
            self.hold(spec, [{}, {"rot": {"top": 10}}, {}], restart=True)
        with self.assertRaisesRegex(ValueError, "팔레트"):
            self.hold(spec, [{}, {"recolor": {"#a03030": "#ffffff"}}, {}], restart=True)
        self.assertEqual((self.folder / "draft.aseprite").read_bytes(), b"hand-edited")

    def test_direction_hold_uses_its_snapshot_and_base_motion_timing(self):
        spec, original = self.hold_setup()
        south = np.flip(original, axis=1).copy()
        south[3, 4] = (232, 196, 90, 255)
        Image.fromarray(south).save(self.folder / "reference.png")
        spec.update(motion="idle-s", of="idle", direction="s", sourceMotion="기준그림-s",
                    durations=[75, 140, 225], hand=True)
        home = Path(self.tmp.name) / "assets" / "characters" / "hero"
        clip.write_json(home / "asset.json", {"motions": {"기준그림": {"hand": {
            "version": 1, "source": "rig", "frames": [{"at": [4, 2], "pose": "held", "layer": "front"}],
        }}}})
        self.assertEqual(clip.branch(spec)["branch"], "hold")
        stderr = StringIO()
        with redirect_stderr(stderr):
            _, frames = self.hold(spec, [{}, {"rows": [[1, 4, -1]]}, {}])
        self.assertTrue(np.array_equal(frames[0], south))
        self.assertFalse((self.folder / "hand.json").exists())
        self.assertIn("clip.py hand --set", stderr.getvalue())
        record = json.loads((self.folder / "import.json").read_text())
        self.assertEqual((record["base"], record["durations"]), ("reference.png", [75, 140, 225]))

    def test_hold_reports_how_to_mark_the_hand_when_the_reference_has_no_grip(self):
        spec, _ = self.hold_setup()
        stderr = StringIO()
        with redirect_stderr(stderr):
            self.hold({**spec, "hand": True}, [{}, {"rows": [[1, 4, -1]]}, {}])
        self.assertFalse((self.folder / "hand.json").exists())
        self.assertIn("기준 그림에 손 정보가 없고", stderr.getvalue())
        self.assertIn("clip.py hand --set", stderr.getvalue())

    def test_hold_uses_registered_hand_for_original_and_moves_it_with_the_row_band(self):
        spec, _ = self.hold_setup()
        spec["hand"] = True
        base = {"at": [4, 2], "pose": "held", "layer": "front"}
        clip.write_json(self.folder / "hand-reference.json", {"version": 1, "source": "rig", "frames": [base]})
        self.hold(spec, [{}, {"rows": [[1, 4, -1]]}, {"rows": [[0, 4, 1]]}])
        result = json.loads((self.folder / "hand.json").read_text())
        self.assertEqual(result, {"version": 1, "source": "hold", "frames": [
            base, {**base, "at": [4, 1]}, {**base, "at": [4, 3]},
        ]})

    def test_hold_protects_all_registered_pixels_at_their_moved_positions(self):
        spec, original = self.hold_setup()
        red = (160, 48, 48, 255)
        original[1, 0] = original[9, 0] = red
        home = Path(self.tmp.name) / "assets" / "characters" / "hero"
        Image.fromarray(original).save(home / "기준그림.png")
        made = self.make / "hero_make"
        touch = made / "04-touch"
        touch.mkdir(parents=True)
        clip.write_json(made / "registered.json", {"asset": "hero"})
        clip.write_json(made / "spec.json", {"criteria": {
            "outline": "darkest", "palette": {"file": "", "colors": spec["source"]["palette"]},
        }})
        clip.write_json(touch / "patches.json", {"patches": [
            {"x": 0, "y": 1, "before": ".", "after": "#a03030", "reason": "의도한 점"},
        ]})

        rig = self.folder / "rig"
        (rig / "parts").mkdir(parents=True)
        clip.write_json(rig / "rig.json", {
            "canvas": [8, 10], "symbols": {".": None, "1": "#101010", "2": "#a03030"},
            "bones": [{"name": "root", "parent": None, "pivot": [4, 8]}],
            "slots": [{"name": "body", "bone": "root", "part": "body"}],
        })
        rows = ["2" + row[1:] if i in (1, 9) else row for i, row in enumerate(self.FIGURE)]
        clip.write_json(rig / "parts" / "body.json", {"at": [0, 0], "rows": rows})
        _, frames = self.hold(spec, [{}, {"rows": [[1, 4, -1], [9, 9, -1]]}, {"move": {"root": [1, 0]}}])
        np.testing.assert_array_equal(frames[0], original)
        self.assertEqual([tuple(frames[i][y, x]) for i, (y, x) in enumerate([(1, 0), (0, 0), (1, 1)])], [red] * 3)
        self.assertEqual([tuple(frames[i][y, x]) for i, (y, x) in enumerate([(9, 0), (8, 0), (9, 1)])], [red] * 3)

    def test_hold_rig_translation_keeps_alpha_254(self):
        spec, original = self.hold_setup()
        original[2, 4, 3] = 254
        home = Path(self.tmp.name) / "assets" / "characters" / "hero"
        Image.fromarray(original).save(home / "기준그림.png")
        rig_dir = self.folder / "rig"
        rig_dir.mkdir()
        rig = {
            "canvas": [8, 10],
            "bones": [{"name": "root", "parent": None, "pivot": [4, 8]}],
            "slots": [{"name": "body", "bone": "root", "part": "body"}],
        }
        clip.write_json(rig_dir / "rig.json", rig)
        parts = {"body": {"at": [0, 0], "img": original.copy()}}
        with patch("rig2d.load", return_value=(rig, parts)):
            _, frames = self.hold(spec, [{}, {"move": {"root": [1, 0]}}, {}])
        self.assertEqual(tuple(frames[1][2, 5]), (160, 48, 48, 254))

    def test_hold_cleans_new_seam_cells_even_with_a_stale_touch_record(self):
        spec, original = self.hold_setup()
        speck = (164, 48, 48, 255)
        original[4, 4] = speck
        spec["source"]["palette"].append("#a43030")
        home = Path(self.tmp.name) / "assets" / "characters" / "hero"
        Image.fromarray(original).save(home / "기준그림.png")
        made = self.make / "hero_make"
        touch = made / "04-touch"
        touch.mkdir(parents=True)
        clip.write_json(made / "registered.json", {"asset": "hero"})
        clip.write_json(made / "spec.json", {"criteria": {
            "outline": "darkest", "palette": {"file": "", "colors": spec["source"]["palette"]},
        }})
        clip.write_json(touch / "patches.json", {"patches": [
            {"x": 4, "y": 4, "before": "#a43030", "after": "#e8c45a", "reason": "미등록 수정"},
        ]})

        _, frames = self.hold(spec, [{}, {"rows": [[1, 4, -1]]}, {}])
        self.assertEqual(tuple(frames[1][4, 4]), (160, 48, 48, 255))
        self.assertEqual(tuple(frames[1][3, 4]), speck)

    def test_hold_moves_rig_parts_like_the_rows_and_reviews_without_the_nudged_warning(self):
        spec, original = self.hold_setup()
        rig = self.folder / "rig"
        (rig / "parts").mkdir(parents=True)
        (rig / "rig.json").write_text(json.dumps({
            "canvas": [8, 10], "ground_y": 8, "symbols": {".": None, "1": "#101010", "2": "#a03030"},
            "bones": [{"name": "root", "parent": None, "pivot": [4, 8]}, {"name": "top", "parent": "root", "pivot": [4, 4]}],
            "slots": [{"name": "low", "bone": "root", "part": "low"}, {"name": "high", "bone": "top", "part": "high"}]}))
        (rig / "parts" / "high.json").write_text(json.dumps({"at": [2, 1], "rows": [r[2:7] for r in self.FIGURE[1:5]]}))
        (rig / "parts" / "low.json").write_text(json.dumps({"at": [2, 5], "rows": [r[2:7] for r in self.FIGURE[5:9]]}))
        _, rows = self.hold(spec, [{}, {"rows": [[1, 4, -1]]}, {}])
        with self.assertRaisesRegex(ValueError, "없는 뼈 arm"):
            self.hold(spec, [{}, {"move": {"arm": [0, -1]}}, {}])
        _, moved = self.hold(spec, [{}, {"move": {"top": [0, -1]}}, {}], restart=True)
        self.assertTrue(np.array_equal(moved[1], rows[1]))
        for held in ((), range(1, len(moved) + 1)):
            texts = [w["text"] for w in clip.motion_warnings({"loop": False}, [Image.fromarray(f) for f in moved],
                                                             clip.figure_box(original), int((original[..., 3] > 0).sum()),
                                                             original, held)]
            self.assertEqual(any("옮긴 것" in t for t in texts), not held, texts)

    def test_fixed_poses_check_the_plan_transition_path_times_and_the_exported_pixels(self):
        golem = Path(__file__).resolve().parent / "tests/fixtures/rock_golem"
        reference = self.folder / "reference.png"
        shutil.copyfile(golem / "기준그림.png", reference)
        rig = self.folder / "rig"
        shutil.copytree(golem / "rig-a9", rig)
        symbols = json.loads((rig / "rig.json").read_bytes())["symbols"]
        with Image.open(reference) as image:
            width, height = image.size
        plan = json.loads((golem / "plans/attack.json").read_bytes())
        for p in plan["poses"]:
            for name in ("arm_near_up", "arm_near_lo"):
                p.get("order", {}).pop(name, None)
        source_sha = clip.digest(reference)
        rig_sha = user_poses.rig_digest(rig)
        spec = {"asset": "rock_golem", "motion": "attack", "body": "biped", "frameCount": 8, "frameWidth": width,
                "frameHeight": height, "durationMs": 100, "sourceMotion": "base", "sourceFrame": 0,
                "source": {"sha256": source_sha, "palette": sorted({c for c in symbols.values() if c})}, "attachments": {}}

        def save_poses():
            file = self.folder / "user-poses.json"
            poses = [{key: value for key, value in p.items() if key != "ms"} for p in plan["poses"][1:3]]
            poses[0]["note"] = "발을 디딘 자세 그대로"
            clip.write_json(file, {"version": 1, "rigSha256": rig_sha, "source": {"motion": "base", "frame": 0, "sha256": source_sha},
                                   "canvas": [width, height], "poses": poses})
            spec["attachments"]["userPoses"] = {"sha256": clip.digest(file), "rigSha256": rig_sha}

        path = self.folder / "path.json"
        clip.write_json(path, {"version": 1, "startFrame": 2, "endFrame": 5, "intervals": [90, 110, 60]})
        spec["attachments"]["path"] = {"sha256": clip.digest(path)}
        plan_file = self.folder / "poses.json"
        save_poses()
        third = plan["poses"][2]
        third["rot"]["torso"] += 1
        clip.write_json(plan_file, plan)
        for check in (lambda: clip.rig_plan(self.folder, spec, plan_file.name),
                      lambda: clip.rig_build(self.folder, spec, plan_file.name, False)):
            with self.assertRaisesRegex(ValueError, "3번 고정 자세의 rot"):
                check()
        third["rot"]["torso"] -= 1
        third["ms"] += 1
        clip.write_json(plan_file, plan)
        with self.assertRaisesRegex(ValueError, "path.json"):
            clip.rig_plan(self.folder, spec, plan_file.name)
        third["ms"] -= 1

        # Move the foot targets and body across the floor, without changing the approved pose after saving it.
        shifted = [third["move"]["root"], *third["ik"].values()]
        for point in shifted:
            point[0] += 6
        save_poses()
        clip.write_json(plan_file, plan)
        report = clip.rig_plan(self.folder, spec, plan_file.name)
        self.assertFalse(report["pass"])
        self.assertEqual(report["poseConflict"]["frames"], [2, 3])
        status = json.loads((self.folder / "status.json").read_bytes())
        self.assertEqual(status["cause"], "pose-conflict")
        self.assertEqual(status["poseConflict"], report["poseConflict"])
        clip_request.status(self.folder, "working", "에이전트가 제작 중입니다.")
        clip_request.status(self.folder, "failed", "다른 실패")
        self.assertEqual(json.loads((self.folder / "status.json").read_bytes()), status)
        # Before this fix the plan report carried the original contact settings, but status did not.
        clip.write_json(self.folder / "status.json", {k: v for k, v in status.items() if k != "poseContact"})
        clip.write_json(plan_file, {**plan, "ground": "none", "travel": -6})
        try:
            with self.subTest(legacy_conflict=True):
                self.assertFalse(clip.rig_plan(self.folder, spec, plan_file.name)["pass"])
        finally:
            clip.write_json(self.folder / "status.json", status)
            clip.write_json(plan_file, plan)
        for override in ({"ground": "none"}, {"ground": "none", "travel": -6}):
            with self.subTest(override=override):
                clip.write_json(plan_file, {**plan, **override})
                try:
                    retest = clip.rig_plan(self.folder, spec, plan_file.name)
                    self.assertFalse(retest["pass"])
                    self.assertEqual(retest["poseConflict"]["frames"], [2, 3])
                    self.assertEqual(json.loads((self.folder / "status.json").read_bytes())["cause"], "pose-conflict")
                finally:
                    clip.write_json(plan_file, plan)
        with self.assertRaisesRegex(ValueError, "꼭 고칠 곳"):
            clip.rig_build(self.folder, spec, plan_file.name, False)
        for point in shifted:
            point[0] -= 6
        save_poses()
        clip.write_json(plan_file, plan)
        self.assertTrue(clip.rig_plan(self.folder, spec, plan_file.name)["pass"])
        self.assertEqual(json.loads((self.folder / "status.json").read_bytes())["state"], "working")
        clip.rig_build(self.folder, spec, plan_file.name, False)
        clip.write_json(self.folder / "request.json", spec)
        notes = self.folder / "review.md"
        notes.write_text("고정 컷의 부위 자세를 이어받아 재조립한 실제 그림을 확인했습니다.")
        clip.review(self.folder, spec, notes, "draft", ["시험용 동작"])
        result = json.loads((self.folder / "result.json").read_bytes())
        self.assertEqual(result["fixedPoses"]["sha256"], spec["attachments"]["userPoses"]["sha256"])
        self.assertEqual(result["poseOverlay"]["joints"].keys(), {"2", "3"})

        draft = self.folder / "draft.aseprite"
        durations, images = clip_scope.split_export(spec, *clip.aseprite_io.export_animation(draft))

        with self.subTest(review="the working request cannot drop fixed poses"):
            # The app keeps its approved hashes outside the directory sent to the agent.
            approval = self.folder.with_name(f"{self.folder.name}.attachments.json")
            clip.write_json(approval, {"version": 1, "id": self.folder.name, "attachments": spec["attachments"]})
            edited_spec = {**spec, "attachments": {"path": spec["attachments"]["path"]}}
            clip.write_json(self.folder / "request.json", edited_spec)
            try:
                for name, check in (
                    ("rigplan", lambda: clip.rig_plan(self.folder, edited_spec, plan_file.name)),
                    ("rigbuild", lambda: clip.rig_build(self.folder, edited_spec, plan_file.name, False)),
                    ("review", lambda: clip.review(self.folder, edited_spec, notes, "draft", ["시험용 동작"])),
                ):
                    with self.subTest(command=name), self.assertRaisesRegex(ValueError, r"user-poses\.json"):
                        check()
            finally:
                approval.unlink()
                clip.write_json(self.folder / "request.json", spec)

        with self.subTest(review="re-exporting with reversed base layers changes the fixed drawing order"):
            from outline_rules import Rig

            data_dir = self.folder / "parts-rig" / spec["asset"]
            layer_file = data_dir / "parts" / "parts.json"
            original_layers = layer_file.read_bytes()
            original_draft = draft.read_bytes()
            layers = json.loads(original_layers)
            for layer in layers["layers"]:
                layer["layer"] = len(layers["layers"]) + 1 - layer["layer"]
            clip.write_json(layer_file, layers)
            try:
                reversed_rig = Rig(data_dir, rig, spec["motion"])
                redrawn = [Image.fromarray(reversed_rig.render(reversed_rig.compose(parts))) for parts in reversed_rig.frames()]
                self.assertNotEqual(images[1].tobytes(), redrawn[1].tobytes())
                pngs = [self.folder / f"reordered-{i}.png" for i in range(len(redrawn))]
                for png, image in zip(pngs, redrawn):
                    image.save(png)
                draft.unlink()
                clip.aseprite_io.build_animation(draft, pngs, spec["source"]["palette"], durations)
                with self.assertRaisesRegex(ValueError, "고정 컷.*그리기 순서"):
                    clip.review(self.folder, spec, notes, "draft", ["시험용 동작"])
            finally:
                layer_file.write_bytes(original_layers)
                draft.write_bytes(original_draft)

        snapshot, markup, _ = write_markup_snapshot(self.folder, 2, images[1], (0, 0))
        color = (*bytes.fromhex(spec["source"]["palette"][0][1:]), 255)

        def patch_pixel(frame, point, pixel):
            image = images[frame - 1]
            image.putpixel(point, pixel)
            edited = self.folder / "edited.png"
            image.save(edited)
            replaced = self.folder / "edited.aseprite"
            clip.aseprite_io.patch_frames(draft, replaced, (width, height), 8, {frame: (edited, durations[frame - 1])})
            replaced.replace(draft)

        def review():
            return clip.review(self.folder, spec, notes, "draft", ["시험용 동작"])

        self.assertEqual(images[1].getpixel((0, 0))[3], 0)
        patch_pixel(2, (0, 0), color)
        with self.assertRaisesRegex(ValueError, "고정 컷 2번의 픽셀"):
            review()
        protected = [draft, self.folder / "sheet.png", self.folder / "result.json"]
        before_recheck = [clip.digest(path) for path in protected]
        with self.assertRaises(ValueError) as error:
            clip_review.recheck(self.folder, spec)
        self.assertEqual(str(error.exception),
                         "고정한 자세 2번 컷이 바뀌었습니다. Aseprite에서 그 컷을 되돌리고 다시 검사하세요. "
                         "자세는 그다음 핵심 자세 편집에서 고치세요.")
        self.assertEqual([clip.digest(path) for path in protected], before_recheck)

        spec["attachments"]["markup"] = [markup]
        clip.write_json(self.folder / "request.json", spec)
        self.assertEqual(review()["verdict"], "draft")
        result = json.loads((self.folder / "result.json").read_bytes())
        self.assertIn("fixedPoses", result)

        for frame, point in [(2, (1, 0)), (3, (0, 0))]:
            with self.subTest(frame=frame, point=point):
                before = images[frame - 1].getpixel(point)
                self.assertEqual(before[3], 0)
                patch_pixel(frame, point, color)
                with self.assertRaisesRegex(ValueError, f"고정 컷 {frame}번의 픽셀"):
                    review()
                patch_pixel(frame, point, before)

        (snapshot / "mask.png").write_bytes(b"changed after start")
        with self.assertRaisesRegex(ValueError, "2번.*mask.png"):
            review()

    def test_rig_branch_builds_the_planned_motion_from_the_part_rig_and_keeps_touch_ups(self):
        golem = Path(__file__).resolve().parent / "tests/fixtures/rock_golem"
        original = golem / "기준그림.png"
        home = Path(self.tmp.name) / "assets" / "characters" / "rock_golem"
        home.mkdir(parents=True)
        shutil.copy(original, home / "기준그림.png")
        shutil.copytree(golem / "rig-a9", self.folder / "rig")   # the rig plan A9 was made on
        made = self.make / "rock_golem"
        made.mkdir()
        shutil.copy(golem / "registered.json", made)
        shutil.copy(golem / "spec.json", made)
        plan = json.loads((golem / "plans/attack.json").read_text())
        for p in plan["poses"]:                  # the near arm stays in front of the torso (A9 sent it behind: rule side)
            for k in ("arm_near_up", "arm_near_lo"):
                p.get("order", {}).pop(k, None)
        (self.folder / "poses.json").write_text(json.dumps(plan))
        symbols = json.loads((self.folder / "rig" / "rig.json").read_text())["symbols"]
        w, h = Image.open(original).size
        spec = {"asset": "rock_golem", "motion": "attack", "body": "biped", "frameCount": 8, "frameWidth": w,
                "frameHeight": h, "durationMs": 100, "source": {"palette": sorted({c for c in symbols.values() if c})}}
        self.assertEqual(clip.branch(spec, True)["branch"], "rig")
        self.assertEqual(clip.branch({**spec, "motion": "idle"}, True)["branch"], "hold")
        self.assertEqual(clip.branch(spec, False)["branch"], "draw")
        self.assertTrue(clip.rig_plan(self.folder, spec, "poses.json")["pass"])

        def build(restart=False):
            with patch.object(clip.aseprite_io, "build_animation",
                              side_effect=lambda draft, *_: Path(draft).write_bytes(b"built")) as aseprite:
                got = clip.rig_build(self.folder, spec, "poses.json", restart)
            return got, aseprite.call_args.args[3]
        got, durations = build()
        # Untouched turned parts still have the rotation's rough cells (the 외곽선 기준, clean): the touch-up is for that.
        self.assertEqual([r for r in got["frames"]["failRules"] if r not in ("clean", "outline")], [], got["frames"]["fails"])
        self.assertEqual(durations, [90, 90, 110, 60, 120, 150, 110, 110])
        first = np.array(Image.open(self.folder / "frame-0.png").convert("RGBA"))
        self.assertTrue(np.array_equal(first, np.array(Image.open(original).convert("RGBA"))))   # starts as registered
        draft = self.folder / "draft.aseprite"
        imported = self.folder / "import.json"
        previous_import = imported.read_bytes()
        self.assertIn("rig", json.loads(previous_import))
        with patch.object(clip.aseprite_io, "build_animation", side_effect=OSError("save interrupted")):
            with self.assertRaisesRegex(OSError, "save interrupted"):
                clip.rig_build(self.folder, spec, "poses.json", True)
        self.assertEqual(draft.read_bytes(), b"built")
        self.assertEqual(imported.read_bytes(), previous_import)
        self.assertEqual(list(self.folder.glob("draft-previous-*")), [])

        # A cell of the chest core is found in its variant file; a touch-up there shows in the next build.
        y, x = map(int, np.argwhere(np.all(first[..., :3] == (0xc0, 0x60, 0x2e), axis=-1) & (first[..., 3] > 0))[0])
        where = clip.rig_where(self.folder, spec, 1, x, y)
        at = where["front"]
        self.assertEqual(where["legend"][at["symbol"]].split()[0], "#c0602e")
        variant = self.folder / at["file"]
        data = json.loads(variant.read_text())
        row = list(data["rows"][at["row"]])
        row[at["column"]] = "1"
        data["rows"][at["row"]] = "".join(row)
        touch_up = json.dumps(data)

        def save_shape_during_build(candidate, *_):
            variant.write_text(touch_up)
            candidate.write_bytes(b"new draft")

        with patch.object(clip.aseprite_io, "build_animation", side_effect=save_shape_during_build):
            with self.assertRaisesRegex(ValueError, "모양 파일.*다시 rigbuild"):
                clip.rig_build(self.folder, spec, "poses.json", False)
        self.assertEqual(variant.read_text(), touch_up)
        self.assertEqual(draft.read_bytes(), b"built")
        self.assertEqual(imported.read_bytes(), previous_import)

        got, _ = build()
        self.assertEqual((json.loads(variant.read_text())["rows"][at["row"]][at["column"]], got["variants"]["new"]), ("1", []))
        again = np.array(Image.open(self.folder / "frame-0.png").convert("RGBA"))
        self.assertFalse(np.array_equal(again[y, x], first[y, x]))

        # rigoutline holds turned shapes to the 외곽선 기준 (closed, one cell thick, no seam lines) and puts back what the
        # registered pose shows: the chest touch-up above was on such a cell, so frame 1 is the original again.
        def outline_faults(fails):
            return sum(int(re.search(r"(\d+)곳", f).group(1)) for f in fails if "외곽선 기준" in f)
        before = outline_faults(got["frames"]["fails"])
        closed = clip.rig_outline(self.folder, spec)
        self.assertTrue(closed["cells"] + closed["standard"]["cells"] > 0, closed)
        self.assertGreaterEqual(closed["restored"], 1)
        got, _ = build()
        self.assertTrue(np.array_equal(np.array(Image.open(self.folder / "frame-0.png").convert("RGBA")), first))
        self.assertLess(outline_faults(got["frames"]["fails"]), before)

        # A scoped rig rebuild patches an actual draft while keeping the untargeted rig poses and exported cuts.
        clip.aseprite_io.build_animation(draft, [self.folder / f"frame-{i}.png" for i in range(8)],
                                        spec["source"]["palette"], durations)
        hand_edits = {}
        for n in (3, 6):
            file = self.folder / f"manual-{n}.png"
            with Image.open(self.folder / f"frame-{n - 1}.png") as original_frame:
                edited = original_frame.convert("RGBA")
            self.assertEqual(edited.getpixel((0, 0))[3], 0)
            edited.putpixel((0, 0), (48, 64, 80, 255))
            edited.save(file)
            hand_edits[n] = (file, None)
        edited_draft = self.folder / "edited.aseprite"
        clip.aseprite_io.patch_frames(draft, edited_draft, (w, h), 8, hand_edits)
        edited_draft.replace(draft)
        self.preserve_draft()
        partial = {**spec, "targetFrames": [3, 6]}
        plan["poses"][1]["ms"] = 130
        clip.write_json(self.folder / "poses.json", plan)
        with self.assertRaises(clip_scope.ScopeConflict) as conflict:
            clip.rig_plan(self.folder, partial, "poses.json")
        self.assertEqual(conflict.exception.details["affectedFrames"], [2])
        plan["poses"][1]["ms"] = durations[1]
        plan["poses"][2]["ms"] = 130
        clip.write_json(self.folder / "poses.json", plan)
        before_ms, before_frames = clip_scope.split_export(spec, *clip.aseprite_io.export_animation(draft))
        previous_draft = draft.read_bytes()
        previous_import = imported.read_bytes()
        previous_shape = variant.read_bytes()
        patch_frames = clip.aseprite_io.patch_frames

        def remove_shape_during_patch(*args):
            patch_frames(*args)
            variant.unlink()

        with patch.object(clip.aseprite_io, "patch_frames", side_effect=remove_shape_during_patch):
            with self.assertRaisesRegex(ValueError, "모양 파일.*다시 rigbuild"):
                clip.rig_build(self.folder, partial, "poses.json", False)
        self.assertFalse(variant.exists())
        self.assertEqual(draft.read_bytes(), previous_draft)
        self.assertEqual(imported.read_bytes(), previous_import)
        variant.write_bytes(previous_shape)

        clip.rig_build(self.folder, partial, "poses.json", False)
        after_ms, after_frames = clip_scope.split_export(spec, *clip.aseprite_io.export_animation(draft))
        before_ms[2] = 130
        self.assertEqual(after_ms, before_ms)
        for i in range(8):
            self.assertEqual(after_frames[i].tobytes(), before_frames[i].tobytes(), f"frame {i + 1}")
        after = draft.read_bytes()
        plan["poses"][2]["move"]["root"][0] -= 1
        clip.write_json(self.folder / "poses.json", plan)
        with self.assertRaisesRegex(ValueError, "3번 컷.*손수정"):
            clip.rig_build(self.folder, partial, "poses.json", False)
        self.assertEqual(draft.read_bytes(), after)

        # Replacing the unchanged body preserves the separate visible gear, frame 3's hand-set time, and frame 6.
        clip.aseprite_io.patch_frames(draft, edited_draft, (w, h), 8, {3: (self.folder / "frame-2.png", 140)})
        edited_draft.replace(draft)
        script = self.folder / "gear.lua"
        script.write_text('''
local sprite = app.open(app.params.file)
local gear = sprite:newLayer()
gear.name = "gear"
local image = Image(1, 1, ColorMode.RGB)
image:drawPixel(0, 0, app.pixelColor.rgba(60, 100, 200, 255))
sprite:newCel(gear, 3, image, Point(0, 0))
sprite:saveAs(app.params.file)
''')
        clip.aseprite_io.run(["-b", "--script-param", f"file={draft}", "--script", str(script)])
        _, geared_frames = clip_scope.split_export(spec, *clip.aseprite_io.export_animation(draft))
        self.assertEqual(geared_frames[2].getpixel((0, 0)), (60, 100, 200, 255))
        clip.rig_build(self.folder, partial, "poses.json", False)
        changed_ms, changed_frames = clip_scope.split_export(spec, *clip.aseprite_io.export_animation(draft))
        after_ms[2] = 140
        self.assertEqual(changed_ms, after_ms)
        for i in range(8):
            unchanged = changed_frames[i].tobytes() == geared_frames[i].tobytes()
            self.assertEqual(unchanged, i != 2, f"frame {i + 1}")
        self.assertEqual(changed_frames[2].getpixel((0, 0)), (60, 100, 200, 255))

        # A draft changed after the build is not rebuilt over; --restart keeps it beside the new one.
        (self.folder / "draft.aseprite").write_bytes(b"hand-edited")
        with self.assertRaisesRegex(ValueError, "덮지 않습니다"):
            build()
        build(restart=True)
        self.assertEqual((self.folder / "draft-previous-1.aseprite").read_bytes(), b"hand-edited")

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

    def test_frame_quality_counts_clumps_against_the_registered_original_when_a_draft_is_the_reference(self):
        dark, red = (16, 16, 16, 255), (160, 48, 48, 255)
        original = np.zeros((12, 10, 4), np.uint8)
        original[2:11, 3:7] = red
        draft = original.copy()
        draft[4:6, 3:5] = dark                     # the picked draft frame has a 2x2 outline clump
        draft[0:2, 3:7] = red                      # and stands 2 rows taller
        home = Path(self.tmp.name) / "assets" / "characters" / "hero"
        home.mkdir(parents=True)
        Image.fromarray(original).save(home / "기준그림.png")
        Image.fromarray(draft).save(self.folder / "reference.png")
        spec = {**self.spec, "source": {"palette": ["#101010", "#a03030"]}}
        got = clip.frame_quality(self.folder, spec, [Image.fromarray(draft)])
        self.assertEqual((got["baseFile"], got["base"]["outlineClumps"], got["base"]["height"]), ("기준그림.png", 0, 11))
        self.assertEqual(got["frames"][0]["warnings"], ["2×2 외곽선 덩어리 1개 (등록 원본 0개): 손질 대상"])


if __name__ == "__main__":
    unittest.main()
