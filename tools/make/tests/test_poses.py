"""Weapon poses use the same pixel conversion as icons and preserve the 05 icon."""
import json
import math
import shutil
import subprocess
import sys
from pathlib import Path

import numpy as np
import pytest
from PIL import Image, ImageDraw

import aseprite_io
import poses
import status
from request_check import registered_root
from _common import vlm_review
from conftest import ITEM_FIXTURE, read, write
from test_item import base, decision


def confirmed_job(tmp_path, outline, *, icon_span=(3, 11), grip=(4, 7)):
    d = tmp_path / "art" / "make" / "iron_sword"
    shutil.copytree(ITEM_FIXTURE, d)
    spec = read(d / "spec.json")
    spec["item"]["madeFor"] = "knight"
    spec["criteria"]["outline"] = outline
    write(d / "spec.json", spec)
    manifest_path = d / "requests/manifest.json"
    manifest = read(manifest_path)
    manifest["specSha256"] = status.sha256(d / "spec.json")
    manifest["steps"].append({"id": "06-poses", "file": "requests/06-poses.md", "gate": True, "outDir": "06-poses"})
    write(manifest_path, manifest)
    icon = np.zeros((16, 16, 4), np.uint8)
    icon[7, icon_span[0]:icon_span[1]] = (160, 48, 48, 255)
    base(d, icon)
    write(d / "item.json", {"size": 16, "grip": list(grip)})
    status.finish(d, "05-item", "needs_review", checks=[{"id": "fits", "ok": True, "detail": "fits"}])
    decision(d, "confirm")
    folder = d / "06-poses"
    (folder / "sources").mkdir(parents=True)
    (folder / "poses-ref.png").touch()
    return d


def pose_job(tmp_path, outline):
    d = (confirmed_job(tmp_path, outline, icon_span=(1, 15), grip=(7, 7))
         if outline == "darkest" else confirmed_job(tmp_path, outline))
    folder = d / "06-poses"
    endpoints = {"held": (13, 10), "raised": (5, 1), "swing_a": (13, 5), "swing_b": (9, 13)}
    if outline == "darkest":
        endpoints["held"] = (12, 10)
        endpoints["swing_a"] = (12, 5)
        endpoints["swing_b"] = (9, 12)
    start = (7, 7)
    color = (160, 48, 48, 255)
    bounds = {}
    for pose, tip in endpoints.items():
        image = Image.new("RGBA", (16, 16))
        draw = ImageDraw.Draw(image)
        if outline == "darkest":
            # A long break in an otherwise 1px outline, wider than 04's automatic gap repair.
            draw.rectangle((3, 1, 12, 12), fill=color, outline=(16, 16, 16, 255))
            draw.line([(5, 1), (11, 1)], fill=color)
        else:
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
    return d, points, color


def test_pose_export_and_local_grip_fix(tmp_path, monkeypatch):
    d, points, color = pose_job(tmp_path, "none")
    folder = d / "06-poses"
    px, py = points["held"]["grip"]
    patches = folder / "patches/held"
    patches.mkdir(parents=True)
    write(patches / "patches.json", {"patches": [
        {"x": px, "y": py, "before": "#a03030", "after": "#101010", "reason": "손잡이"}
    ]})
    character = registered_root(d) / "knight"
    character.mkdir(parents=True)
    canvas = Image.new("RGBA", (16, 16))
    ImageDraw.Draw(canvas).rectangle((4, 7, 10, 7), fill=(16, 16, 16, 255))
    canvas.save(character / "기준그림.png")
    write(character / "asset.json", {"motions": {"기준그림": {"frameCount": 1,
        "hand": {"version": 1, "source": "marked", "frames": [{"at": [4, 7], "pose": "raised", "layer": "back"}]}}}})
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
    assert read(folder / "export.json") == {
        "version": 1, "asepriteSha256": status.sha256(folder / "iron_sword-poses.aseprite"),
    }
    with Image.open(folder / "review/held-character.png") as preview:
        # The raised pose extends above and left of the base canvas. The base still
        # covers the grip on the contact pixel instead of hiding behind the weapon.
        grip = points["raised"]["grip"]
        tip = points["raised"]["tip"]
        dx, dy = 4 - grip[0], 7 - grip[1]
        left, top = min(0, dx), min(0, dy)
        assert preview.getpixel((dx + tip[0] - left, dy + tip[1] - top)) == color
        assert preview.getpixel((4 - left, 7 - top)) == (16, 16, 16, 255)
    assert status.read_status(d)["steps"]["06-poses"]["state"] == "needs_review"

    with Image.open(folder / "review/held.png") as held:
        new_grip = next([px + 1, y] for y in (py, py + 1) if held.getpixel((px + 1, y)) == color)
    decision(d, "fix", {"poses": {"held": new_grip}}, step="06-poses")
    assert poses.run(d) == 0
    changed = read(folder / "item.json")["poseSet"]["poses"]
    assert changed == {**ledger["poses"], "held": {**ledger["poses"]["held"], "grip": new_grip}}
    assert (d / "04-touch/base.png").read_bytes() == original
    assert read(d / "item.json") == {"size": 16, "grip": [4, 7]}


def test_pose_outline_warnings_allow_export_and_confirmation(tmp_path, monkeypatch):
    d, _, _ = pose_job(tmp_path, "darkest")
    folder = d / "06-poses"
    if not aseprite_io.available(folder):
        pytest.skip("Aseprite is required for the pose export round trip")
    looked = []

    def look(*args):
        looked.append(args[-1])
        write(folder / "review/look.json", {"observations": ""})

    monkeypatch.setattr(poses, "look", look)
    assert poses.run(d, review_by="claude") == 0
    initial = status.read_status(d)["steps"]["06-poses"]
    gap = next(c for c in initial["checks"] if c["id"] == "held.outlineGaps")
    assert gap["ok"] and gap["severity"] == "warning" and gap["count"] > 0
    assert (folder / "iron_sword-poses.aseprite").is_file()
    assert looked == ["claude"]
    assert status.prepare(d)["next"] is None


@pytest.fixture
def pose_review(tmp_path):
    d, points, color = pose_job(tmp_path, "none")
    folder = d / "06-poses"
    if not aseprite_io.available(folder):
        pytest.skip("Aseprite is required for the pose export round trip")
    for source in (folder / "sources").glob("*-v1.png"):
        source.rename(source.with_name(source.name.replace("-v1", "-v2")))
    assert poses.run(d, version=2) == 0
    step = status.read_status(d)["steps"]["06-poses"]
    return d, folder, points, color, step["attempt"]


@pytest.mark.parametrize(("state", "message"), [
    ("needs_review", "Aseprite에서 저장한 무기 자세를 먼저 반영하세요."),
    ("failed", "무기 자세 편집본이 기록과 다릅니다. 무기 자세를 다시 요청하세요."),
], ids=["needs_review", "failed"])
def test_unreflected_pose_save_blocks_run_and_outline_before_changing_review(pose_review, state, message):
    d, folder, _, _, _ = pose_review
    editor = folder / "iron_sword-poses.aseprite"
    record = status.read_status(d)["steps"]["06-poses"]
    status.finish(d, "06-poses", state, outputs=record["outputs"],
                  checks=[{"id": "held.palette", "ok": False, "detail": "팔레트 밖 색"}])
    assert status.prepare(d)["next"] == ("06-poses" if state == "needs_review" else None)
    editor.write_bytes(b"Aseprite save waiting to be reflected")
    review = (d / "status.json").read_bytes()
    snapshot = (folder / "export.json").read_bytes()

    with pytest.raises(status.Stop) as run_refusal:
        poses.run(d, version=2)
    with pytest.raises(status.Stop) as outline_refusal:
        poses.pose_outline(d, "held", 2, accept=True)

    assert str(run_refusal.value) == str(outline_refusal.value) == message
    assert (d / "status.json").read_bytes() == review
    assert (folder / "export.json").read_bytes() == snapshot
    assert editor.read_bytes() == b"Aseprite save waiting to be reflected"


def test_reflect_poses_keeps_editor_and_records_hash_even_on_failed_checks(pose_review, monkeypatch):
    d, folder, points, color, attempt = pose_review
    ase = folder / "iron_sword-poses.aseprite"
    png = folder / "iron_sword.poses.png"
    picture, metadata = aseprite_io.export_animation(ase)
    x, y = points["raised"]["tip"]
    picture.putpixel((0, 0), (52, 36, 12, 0))
    picture.putpixel((16 + x, y), (255, 0, 0, 255))
    monkeypatch.setattr(poses, "export_animation", lambda _: (picture, metadata))
    ase.write_bytes(b"Aseprite save with off-palette color")

    assert poses.reflect(d, attempt) == 1
    record = status.read_status(d)["steps"]["06-poses"]
    assert record["attempt"] == attempt and record["state"] == "needs_review"
    assert [c["id"] for c in record["checks"] if not c["ok"]] == ["raised.palette"]
    assert any(o["file"] == f"06-poses/{ase.name}" for o in record["outputs"])
    assert read(folder / "export.json") == {"version": 2, "asepriteSha256": status.sha256(ase)}
    assert ase.read_bytes() == b"Aseprite save with off-palette color"
    assert read(folder / "patches/raised/patches.json")["patches"] == [
        {"x": x, "y": y, "before": "#a03030", "after": "#ff0000", "reason": "Aseprite에서 손질"}
    ]
    assert Image.open(png).getpixel((0, 0)) == (0, 0, 0, 0)
    assert Image.open(folder / "review/raised.png").getpixel((x, y)) == (255, 0, 0, 255)
    with pytest.raises(ValueError, match="이미"):
        poses.reflect(d, attempt)

    picture.putpixel((16 + x, y), color)
    ase.write_bytes(b"Aseprite save with corrected color")
    assert poses.reflect(d, attempt) == 0
    record = status.read_status(d)["steps"]["06-poses"]
    assert record["attempt"] == attempt and record["state"] == "needs_review"
    assert all(c["ok"] for c in record["checks"])
    assert read(folder / "export.json") == {"version": 2, "asepriteSha256": status.sha256(ase)}
    assert ase.read_bytes() == b"Aseprite save with corrected color"
    assert len(read(folder / "patches/raised/patches.json")["patches"]) == 2
    assert Image.open(png).getpixel((16 + x, y)) == color


def test_reflect_poses_refuses_legacy_record_or_invalid_export_without_changing_review(pose_review, monkeypatch):
    d, folder, points, _, attempt = pose_review
    ase = folder / "iron_sword-poses.aseprite"
    picture, metadata = aseprite_io.export_animation(ase)
    monkeypatch.setattr(poses, "export_animation", lambda _: (picture, metadata))
    snapshot = read(folder / "export.json")
    review = (d / "status.json").read_bytes()
    ase.write_bytes(b"Aseprite save")

    write(folder / "export.json", {"asepriteSha256": snapshot["asepriteSha256"]})
    with pytest.raises(ValueError, match="다시 요청"):
        poses.reflect(d, attempt)
    write(folder / "export.json", snapshot)
    with pytest.raises(ValueError) as refusal:
        poses.reflect(d, attempt + 1)
    assert str(refusal.value) == "현재 무기 자세 확인에서만 Aseprite 저장을 반영할 수 있습니다."
    metadata["frames"].reverse()
    with pytest.raises(ValueError, match="공통 캔버스 좌표"):
        poses.reflect(d, attempt)
    metadata["frames"].reverse()
    picture.putpixel(tuple(points["held"]["tip"]), (160, 48, 48, 128))
    with pytest.raises(ValueError, match="반투명"):
        poses.reflect(d, attempt)
    assert ase.read_bytes() == b"Aseprite save"
    assert (d / "status.json").read_bytes() == review
    assert read(folder / "export.json") == snapshot
    assert not (folder / "patches").exists()


def test_pose_outline_cli_reads_accepts_and_rechecks_without_a_new_attempt(tmp_path):
    d, points, _ = pose_job(tmp_path, "darkest")
    folder = d / "06-poses"
    if not aseprite_io.available(folder):
        pytest.skip("Aseprite is required for the pose export round trip")
    status_file = d / "status.json"
    assert poses.run(d, prepare=True) == 0
    initial = status.read_status(d)["steps"]["06-poses"]

    def cli(*args):
        result = subprocess.run([sys.executable, str(Path(poses.__file__)), str(d), *args],
                                check=True, capture_output=True, text=True)
        return result.stdout

    snapshot = status_file.read_bytes()
    x, y = points["held"]["grip"]
    assert f"{x},{y} #a03030" in cli("--pose", "held", "--read", f"{x},{y}")
    assert "a #a03030" in cli("--pose", "held", "--box", str(x), str(y), "1", "1")
    assert status_file.read_bytes() == snapshot
    for pose in poses.ANGLES:
        original = (folder / "sources" / f"{pose}-v1.png").read_bytes()
        proposal = json.loads(cli("--pose", pose, "--outline"))
        assert proposal["before"]["outlineGaps"] > 0 and proposal["after"]["outlineGaps"] == 0
        assert (d / proposal["review"]).is_file()
        patch_dir = folder / "patches" / pose
        patch_file = patch_dir / "patches.json"
        assert not patch_file.exists()
        assert json.loads(cli("--pose", pose, "--outline-accept"))["added"] == proposal["before"]["outlineGaps"]
        patch = read(patch_file)["patches"][0]
        cell = f"{patch['x']},{patch['y']}"
        assert f"{cell} #101010" in cli("--pose", pose, "--read", cell)
        assert (folder / "sources" / f"{pose}-v1.png").read_bytes() == original
    assert poses.run(d) == 0
    checked = status.read_status(d)["steps"]["06-poses"]
    assert checked["state"] == "needs_review" and checked["attempt"] == initial["attempt"]
    assert all(c["ok"] for c in checked["checks"])
    assert status.prepare(d)["next"] is None
    with pytest.raises(status.Stop, match="확인을 기다립니다"):
        poses.run(d, prepare=True)


def test_prepare_shrinks_oversized_poses_to_confirmed_icon_length(tmp_path):
    d = confirmed_job(tmp_path, "none", icon_span=(2, 13), grip=(2, 7))
    folder = d / "06-poses"
    icon_length = 10
    source_length = 1.5 * icon_length
    for pose, angle in poses.ANGLES.items():
        radians = math.radians(angle)
        dx, dy = math.cos(radians), -math.sin(radians)
        grip = (round(12 - source_length * dx / 2), round(12 - source_length * dy / 2))
        tip = (round(12 + source_length * dx / 2), round(12 + source_length * dy / 2))
        assert math.dist(grip, tip) > icon_length + 2
        source = Image.new("RGBA", (24, 24))
        draw = ImageDraw.Draw(source)
        draw.line([grip, tip], fill=(16, 16, 16, 255), width=3)
        draw.line([grip, tip], fill=(160, 48, 48, 255))
        source.resize((144, 144), Image.Resampling.NEAREST).save(folder / "sources" / f"{pose}-v1.png")

    assert poses.run(d, prepare=True) == 0
    spec = read(d / "spec.json")
    for pose, angle in poses.ANGLES.items():
        with Image.open(folder / "review" / f"{pose}.png") as picture:
            img = np.array(picture)
        ys, xs = np.nonzero(img[..., 3])
        radians = math.radians(angle)
        along = xs * math.cos(radians) - ys * math.sin(radians)
        first, last = along.argmin(), along.argmax()
        grip = (xs[first], ys[first])
        tip = (xs[last], ys[last])
        checks = poses.pose_checks(img, spec, pose, grip, tip, icon_length)
        assert all(check["ok"] for check in checks), checks


def test_pose_geometry_flags_length_angle_and_transparent_grip():
    spec = read(ITEM_FIXTURE / "spec.json")
    img = np.zeros((16, 16, 4), np.uint8)
    img[4:12, 7] = (16, 16, 16, 255)
    checks = {c["id"]: c["ok"] for c in poses.pose_checks(img, spec, "held", [6, 11], [7, 4], 4)}
    assert checks["held.fits"]
    assert not checks["held.points"]
    assert not checks["held.angle"]
    assert not checks["held.length"]
