import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import clip
import rig2d
from clip_pkg import hand
from PIL import Image


class HandTests(unittest.TestCase):
    def test_rig_uses_the_solved_end_and_slot_order_with_pose_overrides(self):
        rig = {
            "bones": [
                {"name": "torso", "parent": None, "pivot": [8, 8]},
                {"name": "upper", "parent": "torso", "pivot": [9, 8]},
                {"name": "lower", "parent": "upper", "pivot": [12, 8]},
            ],
            "slots": [{"name": "torso", "bone": "torso"}, {"name": "glove", "bone": "lower"}],
            "ik": {"arm_near": {"bones": ["upper", "lower"], "end": [15, 8]}},
        }
        poses = [
            ({}, "held", "front"),
            ({"world": {"lower": 410}, "order": {"glove": -1}}, "swing_a", "back"),
            ({"ik": {"arm_near": [10, 4]}, "hand": {"pose": "raised", "layer": "back"}}, "raised", "back"),
        ]
        for pose, expected_pose, layer in poses:
            with self.subTest(pose=pose):
                world = rig2d.solve(rig, rig2d.pose_channels(pose))
                end = [round(value) for value in rig2d.ik_ends(rig, world)["arm_near"]]
                self.assertEqual(hand.rig_hand(rig, pose), {"at": end, "pose": expected_pose, "layer": layer})
        self.assertIsNone(hand.rig_hand(rig, {"hand": None}))
        with self.assertRaisesRegex(ValueError, "hand"):
            hand.rig_hand(rig, {"hand": {"pose": "invalid", "layer": "back"}})

    def test_mark_preserves_outside_frames_and_previews_grip_from_snapshot(self):
        spec = {"frameCount": 2, "frameWidth": 8, "frameHeight": 8, "hand": True, "targetFrames": [2]}
        first = {"at": [2, 2], "pose": "held", "layer": "front"}
        second = {"at": [3, 3], "pose": "held", "layer": "front"}
        with tempfile.TemporaryDirectory() as temp:
            folder = Path(temp)
            baseline = folder / ".baseline"
            baseline.mkdir()
            saved = {"version": 1, "source": "rig", "frames": [first, None]}
            for dest in (baseline, folder):
                clip.write_json(dest / "hand.json", saved)
            with self.assertRaisesRegex(ValueError, "1"):
                hand.hand_command(folder, spec, ["1", "3", "3", "held", "front"])
            hand.hand_command(folder, spec, ["2", "3", "3", "held", "front"])
            self.assertEqual(hand.load_hand(folder, spec)[0], {"version": 1, "source": "marked", "frames": [first, second]})
            self.assertEqual(hand.reviewed_hand(folder, spec), ({"handSha256": clip.digest(folder / "hand.json")}, None))

            sheet = Image.new("RGBA", (16, 8))
            weapon = Image.new("RGBA", (64, 16))
            weapon.putpixel((8, 8), (10, 220, 40, 255))
            weapon.save(folder / "hand-weapon.png")
            clip.write_json(folder / "hand-weapon.json", {
                "size": 16, "poseSet": {"poses": {"held": {"cell": 0, "grip": [4, 4]}}},
            })
            data = {"frames": [{"frame": {"x": i * 8, "y": 0, "w": 8, "h": 8}, "duration": 100} for i in range(2)]}
            with patch.object(clip.aseprite_io, "export_animation", return_value=(sheet, data)):
                self.assertEqual(hand.hand_command(folder, spec, None), {"file": "hand-check.png"})
            with Image.open(folder / "hand-check.png") as png:
                self.assertEqual(png.size, (240, 120))
                self.assertEqual(png.getpixel((3 * 22, 3 * 22)), (10, 220, 40, 255))
                self.assertEqual(png.getpixel((120 + 3 * 23, 3 * 23)), (10, 220, 40, 255))
