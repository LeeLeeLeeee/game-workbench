"""The live worker uses the same pixels and joints as the clip tools."""
import base64
import io
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "make"))
import rig2d
from clip_pkg.rig_ops import pose
from pose_preview import Preview

RIG = HERE.parents[1] / "examples/part-lab/skel/sk_sword"


def snapshot(folder):
    rig = json.loads((folder / "rig.json").read_text())
    parts = {s["part"]: json.loads((folder / "parts" / f'{s["part"]}.json').read_text())
             for s in rig["slots"] if s["part"]}
    return rig, parts


def pixels(image):
    return np.asarray(Image.open(io.BytesIO(base64.b64decode(image.split(",")[1]))))


def test_preview_pixels_match_clip_for_setup_rotation_and_ik(tmp_path):
    (tmp_path / "rig").symlink_to(RIG, target_is_directory=True)
    rig, parts = snapshot(RIG)
    preview = Preview()
    preview.load("a", rig, parts)
    keys = [{"frame": 1}, {"frame": 2, "rot": {"torso": 17}, "ik": {"leg_near": [88, 129]}},
            {"frame": 3, "ik": {"leg_near": [191, 155]}, "order": {"sword": 99}, "turn": True}]
    (tmp_path / "poses.json").write_text(json.dumps({"poses": keys}))
    pose(tmp_path, {"frameWidth": 192, "frameHeight": 160, "frameCount": 3}, "poses.json", False)
    for key in keys:
        live = preview.render(key, {})
        expected = np.asarray(Image.open(tmp_path / "pose" / f'pose-{key["frame"]}.png'))
        np.testing.assert_array_equal(pixels(live["image"]), expected)
        world = rig2d.solve(rig, rig2d.pose_channels(key))
        for name, (_, at) in world.items():
            np.testing.assert_allclose(live["joints"][name]["at"], at)
    assert preview.render(keys[1], {})["ends"]["leg_near"]["gap"] < 0.5
    assert preview.render(keys[2], {})["ends"]["leg_near"]["gap"] > 0.5


def test_ground_snap_lands_on_the_line_even_when_clipped_or_at_half_pixels():
    rig, parts = snapshot(RIG)
    preview = Preview()
    for ground, dy in ((150, 0.5), (151, 13.5)):
        preview.load(str(ground), {**rig, "ground_y": ground}, parts)
        key = {"move": {"root": [0, dy]}, "rot": {"torso": 17}, "ik": {"leg_near": [88, 129 + dy]}}
        live = preview.render(key, {})
        if dy > 1:
            assert live["clipped"] > 0
            assert live["bottom"] >= rig["canvas"][1]
        offset = live["groundOffset"]
        assert offset != 0
        key["move"]["root"][1] += offset
        key["ik"]["leg_near"][1] += offset
        grounded = preview.render(key, {})
        assert grounded["bottom"] == ground
        assert np.nonzero(pixels(grounded["image"])[..., 3])[0].max() == ground
        assert grounded["groundOffset"] == 0
        assert grounded["clipped"] == 0


def test_cache_is_reused_for_a_hash_and_isolated_between_rigs():
    rig, parts = snapshot(RIG)
    preview = Preview()
    preview.load("a", rig, parts)
    key = {"rot": {"torso": 20}}
    first = preview.render(key, {})
    upscale = preview.cache["torso"]
    preview.load("a", rig, parts)
    preview.render(key, {})
    assert preview.cache["torso"] is upscale
    other = {**rig, "symbols": {name: "#aaee44" if color else None for name, color in rig["symbols"].items()}}
    preview.load("b", other, parts)
    assert preview.render(key, {})["image"] != first["image"]
    assert preview.cache["torso"] is not upscale


def test_ndjson_keeps_serving_after_an_invalid_pose_and_returns_weapon_tip():
    rig, parts = snapshot(RIG)
    messages = [
        {"id": 1, "op": "load", "sha": "a", "rig": rig, "parts": parts},
        {"id": 2, "op": "render", "pose": {"ik": {"leg_near": ["bad", 120]}}, "tips": {}},
        {"id": 3, "op": "render", "pose": {"rot": {"sword": 90}}, "tips": {"sword": [1, 2]}},
    ]
    output = subprocess.run([sys.executable, str(HERE / "pose_preview.py")],
                            input="".join(json.dumps(m) + "\n" for m in messages),
                            text=True, capture_output=True, check=True, timeout=10)
    loaded, invalid, drawn = map(json.loads, output.stdout.splitlines())
    assert loaded["value"]["weapons"][0]["slot"] == "sword"
    assert invalid["id"] == 2 and "error" in invalid
    assert drawn["id"] == 3
    pivot = next(b["pivot"] for b in rig["bones"] if b["name"] == "sword")
    at = np.array(parts["sword"]["at"]) + [1, 2]
    expected = pivot + rig2d.rot(at - pivot, 90)
    np.testing.assert_allclose(drawn["value"]["tips"]["sword"], expected)
