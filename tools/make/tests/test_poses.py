"""Weapon poses use the same pixel conversion as icons and preserve the 05 icon."""
import shutil

import numpy as np
import pytest
from PIL import Image, ImageDraw

import aseprite_io
import poses
import status
from _common import vlm_review
from conftest import ITEM_FIXTURE, read, write
from test_item import base, decision


def test_pose_export_and_local_grip_fix(tmp_path, monkeypatch):
    d = tmp_path / "art" / "make" / "iron_sword"
    shutil.copytree(ITEM_FIXTURE, d)
    spec = read(d / "spec.json")
    spec["item"]["madeFor"] = "knight"
    spec["criteria"]["outline"] = "none"
    write(d / "spec.json", spec)
    manifest_path = d / "requests/manifest.json"
    manifest = read(manifest_path)
    manifest["specSha256"] = status.sha256(d / "spec.json")
    manifest["steps"].append({"id": "06-poses", "file": "requests/06-poses.md", "gate": True, "outDir": "06-poses"})
    write(manifest_path, manifest)
    icon = np.zeros((16, 16, 4), np.uint8)
    icon[7, 4:11] = (160, 48, 48, 255)
    base(d, icon)
    write(d / "item.json", {"size": 16, "grip": [4, 7]})
    status.finish(d, "05-item", "needs_review", checks=[{"id": "fits", "ok": True, "detail": "fits"}])
    decision(d, "confirm")
    folder = d / "06-poses"
    (folder / "sources").mkdir(parents=True)
    (folder / "poses-ref.png").touch()
    endpoints = {"held": (13, 10), "raised": (5, 1), "swing_a": (13, 5), "swing_b": (9, 13)}
    start = (7, 7)
    color = (160, 48, 48, 255)
    bounds = {}
    for pose, tip in endpoints.items():
        image = Image.new("RGBA", (16, 16))
        draw = ImageDraw.Draw(image)
        draw.line([start, tip], fill=(16, 16, 16, 255), width=3)
        draw.line([start, tip], fill=color)
        bounds[pose] = image.getbbox()
        image.resize((144, 144), Image.Resampling.NEAREST).save(folder / "sources" / f"{pose}-v1.png")

    assert status.prepare(d)["next"] == "06-poses"
    assert poses.run(d, prepare=True) == 0
    points = {}
    for pose, tip in endpoints.items():
        with Image.open(folder / "review" / f"{pose}.png") as img:
            left, top, _, _ = img.getbbox()
        dx, dy = left - bounds[pose][0], top - bounds[pose][1]
        points[pose] = {"grip": [start[0] + dx, start[1] + dy], "tip": [tip[0] + dx, tip[1] + dy]}
        assert (folder / "review" / f"{pose}-grid.png").exists()
    write(folder / "poses.json", {"poses": points})
    px, py = points["held"]["grip"]
    patches = folder / "patches/held"
    patches.mkdir(parents=True)
    write(patches / "patches.json", {"patches": [
        {"x": px, "y": py, "before": "#a03030", "after": "#101010", "reason": "손잡이"}
    ]})
    character = status.registered_root(d) / "knight"
    character.mkdir(parents=True)
    Image.fromarray(icon).save(character / "기준그림.png")
    write(character / "asset.json", {"motions": {"기준그림": {"hand": {"frames": [{"at": [4, 7]}]}}}})
    if not aseprite_io.available(folder):
        pytest.skip("Aseprite is required for the pose export round trip")
    original = (d / "04-touch/base.png").read_bytes()
    def review(_command, by, _work, pictures, _prompt, **_paths):
        assert by == "claude"
        assert [path.name for path in pictures] == ["iron_sword.poses.png", "base.png", "held-character.png"]
        assert all(path.is_file() for path in pictures)
        assert status.read_status(d)["steps"]["06-poses"]["state"] == "running"
        return {"sameItem": True, "directionsMatch": True, "observations": ""}, "review-fixture"

    monkeypatch.setattr(vlm_review, "ask_review", review)
    assert poses.run(d, review_by="claude") == 0
    assert read(folder / "review/look.json")["model"] == "review-fixture"
    ledger = read(folder / "item.json")["poseSet"]
    assert ledger["madeFor"] == "knight"
    for cell, (pose, angle) in enumerate(poses.ANGLES.items()):
        assert ledger["poses"][pose] == {**points[pose], "cell": cell, "angle": angle}
    with Image.open(folder / ledger["sheet"]) as sheet:
        assert sheet.size == (64, 16)
        assert sheet.getpixel((px, py)) == (16, 16, 16, 255)
    assert (folder / "iron_sword-poses.aseprite").exists()
    assert (folder / "review/held-character.png").exists()
    assert status.read_status(d)["steps"]["06-poses"]["state"] == "needs_review"

    with Image.open(folder / "review/held.png") as held:
        new_grip = next([px + 1, y] for y in (py, py + 1) if held.getpixel((px + 1, y)) == color)
    decision(d, "fix", {"poses": {"held": new_grip}}, step="06-poses")
    assert poses.run(d) == 0
    changed = read(folder / "item.json")["poseSet"]["poses"]
    assert changed == {**ledger["poses"], "held": {**ledger["poses"]["held"], "grip": new_grip}}
    assert (d / "04-touch/base.png").read_bytes() == original
    assert read(d / "item.json") == {"size": 16, "grip": [4, 7]}


def test_pose_geometry_flags_length_angle_and_transparent_grip():
    spec = read(ITEM_FIXTURE / "spec.json")
    img = np.zeros((16, 16, 4), np.uint8)
    img[4:12, 7] = (16, 16, 16, 255)
    checks = {c["id"]: c["ok"] for c in poses.pose_checks(img, spec, "held", [6, 11], [7, 4], 4)}
    assert checks["held.fits"]
    assert not checks["held.points"]
    assert not checks["held.angle"]
    assert not checks["held.length"]
