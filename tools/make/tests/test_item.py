"""Item manifests, square pixel placement, comparisons and final outputs without a skeleton or image generation."""
import shutil
import subprocess

import numpy as np
import pytest
from PIL import Image

import clean
import item
from kinds import finalize  # the Aseprite round trip of 05-item (WP-2.3c)
import pixel
import status
import touch
from conftest import ITEM_FIXTURE, read

NOW = "2026-11-05T12:00:00.000Z"
STEPS = status.KIND_STEPS["item"][0]


def test_kind_registries_cover_the_same_ready_kinds_and_steps():
    # Wall sheets use their own grid fitter. Maps skip sprite cleanup and touch review.
    assert set(pixel.KIND_PIXELS) == set(status.KIND_STEPS) - {"map", "wall"}
    for registry in (touch.KIND_REVIEWS, touch.COMPARISON_KEYS):
        assert set(registry) == set(status.KIND_STEPS) - {"map"}
    assert status.KIND_STEPS["map"] == (("01-design", "02-pixel", "05-map"), ("05-map",))
    assert set(status.STEP_RULES) == {s for orders in status.KIND_STEPS.values() for order in orders for s in order}


@pytest.fixture
def item_dir(tmp_path):
    d = tmp_path / "art" / "make" / "iron_sword"
    shutil.copytree(ITEM_FIXTURE, d)
    return d


def picture():
    img = np.zeros((16, 16, 4), np.uint8)
    img[4:12, 4:12] = (16, 16, 16, 255)
    img[5:11, 5:11] = (160, 48, 48, 255)
    return img


def base(d, img=None):
    img = picture() if img is None else img
    status.prepare(d, now=NOW)
    (d / "04-touch").mkdir(exist_ok=True)
    Image.fromarray(img).save(d / "04-touch" / "base.png")
    for s in STEPS[:-1]:
        status.finish(d, s, "done", now=NOW)
    return img


def fake_cli(monkeypatch, img):
    monkeypatch.setattr(finalize, "build", lambda file, *_: file.write_bytes(b"single layer"))
    monkeypatch.setattr(finalize, "export", lambda _: img.copy())


def decision(d, kind, edits=None, step="05-item"):
    file = read(d / "decisions.json")
    dec = {"id": f"d{len(file['decisions']) + 1}", "step": step, "kind": kind,
           "reason": "다시 맞춰 주세요" if kind == "redo" else None, "choice": None, "at": NOW}
    if edits is not None:
        dec["edits"] = edits
    file["decisions"].append(dec)
    status.write_json_atomic(d / "decisions.json", file)


def checks(d):
    return {c["id"]: c for c in read(d / "05-item" / "checks.json")}


def test_item_manifest_never_reads_a_skeleton(item_dir):
    _, spec, skeleton, st, _ = status.load(item_dir)
    assert spec["kind"] == "item" and skeleton is None and not (item_dir / "skeleton.json").exists()
    assert tuple(st["steps"]) == STEPS
    assert status.prepare(item_dir, now=NOW)["next"] == "01-design"
    assert status.input_files(st, "05-item") == ["04-touch/base.png"]


def test_item_rejects_character_manifest_before_writing_status(item_dir):
    manifest = read(item_dir / "requests" / "manifest.json")
    manifest["steps"][-1]["id"] = "05-joints"
    status.write_json_atomic(item_dir / "requests" / "manifest.json", manifest)
    assert "단계 목록" in status.prepare(item_dir)["stop"]
    assert not (item_dir / "status.json").exists()


@pytest.mark.parametrize("width,height,size", [(4, 2, 16), (40, 20, 16), (9, 50, 24), (35, 35, 32), (4, 6, 48)])
def test_place_item_fits_centers_and_keeps_aspect(width, height, size):
    img = np.zeros((height + 4, width + 4, 4), np.uint8)
    img[2:-2, 2:-2] = (160, 48, 48, 255)
    out = pixel.place_item(img, size)
    assert out.shape == (size, size, 4) and pixel.fits(out)
    ys, xs = np.nonzero(out[..., 3])
    scale = min(1, (size - 2) / max(width, height))
    w, h = max(1, round(width * scale)), max(1, round(height * scale))
    assert (xs.min(), ys.min(), len(set(xs)), len(set(ys))) == ((size - w) // 2, (size - h) // 2, w, h)
    assert pixel.off_palette(out, ["#a03030"]) == 0


def test_place_item_refuses_empty_and_fits_refuses_the_ring():
    assert pixel.place_item(np.zeros((10, 10, 4), np.uint8), 16) is None
    thin = np.zeros((100, 100, 4), np.uint8)
    thin[[0, -1], :] = thin[:, [0, -1]] = (160, 48, 48, 255)
    out = pixel.place_item(thin, 16)
    assert out is not None and pixel.fits(out)
    assert len(pixel.components(out[..., 3] > 0)) == 1
    img = picture()
    img[0, 4] = (16, 16, 16, 255)
    assert not pixel.fits(img)


def test_pixel_item_uses_fit_instead_of_character_height(item_dir, monkeypatch):
    status.prepare(item_dir)
    (item_dir / "01-design").mkdir()
    logical = np.zeros((16, 16, 4), np.uint8)
    logical[7:9, 4:12] = (160, 48, 48, 255)
    Image.fromarray(logical).save(item_dir / "01-design" / "picked.png")
    status.finish(item_dir, "01-design", "done", [{"file": "01-design/picked.png", "label": "디자인"}])
    grid = {"logicalSize": [16, 16], "blockSize": [16, 16], "fitScore": 1, "gridContrast": 1, "squareSearch": False}
    monkeypatch.setattr(pixel, "detect_grid", lambda _: (logical, grid))
    assert pixel.run(item_dir) == 0
    rec = status.read_status(item_dir)["steps"]["02-pixel"]
    assert rec["state"] == "done"
    assert "fits" in {c["id"] for c in rec["checks"]} and "height" not in {c["id"] for c in rec["checks"]}
    assert (pixel.load_rgba(item_dir / "02-pixel" / "pixel.png") == logical).all()


def test_clean_and_touch_accept_items_and_compare_only_same_size(item_dir, touch_roundtrip):
    status.prepare(item_dir)
    (item_dir / "02-pixel").mkdir()
    Image.fromarray(picture()).save(item_dir / "02-pixel" / "pixel.png")
    status.finish(item_dir, "01-design", "done")
    status.finish(item_dir, "02-pixel", "done")
    assert clean.run(item_dir) == 0
    assert touch.run(item_dir) == 0
    assert Image.open(item_dir / "04-touch/review/base-1x-light.png").size == (16, 16)
    same = None
    for name, kind, size in (("same", "item", 16), ("larger", "item", 32), ("hero", "character", 16)):
        d = item_dir.parent / name
        (d / "04-touch").mkdir(parents=True)
        Image.fromarray(picture()).save(d / "04-touch/base.png")
        status.write_json_atomic(d / "spec.json", {"kind": kind, "item": {"size": size}})
        if name == "same":
            same = d / "04-touch/base.png"
    assert list(touch.comparison_items(item_dir, read(item_dir / "spec.json"))) == [same]
    assert touch.run(item_dir) == 0
    assert Image.open(item_dir / "04-touch/review/base-1x-light.png").size == (36, 16)
    assert Image.open(item_dir / "04-touch/review/base-4x-dark.png").size == (144, 64)


def test_item_final_outputs_keep_base_immutable(item_dir, monkeypatch):
    img = base(item_dir)
    before = (item_dir / "04-touch/base.png").read_bytes()
    fake_cli(monkeypatch, img)
    assert item.run(item_dir, [8, 10]) == 0
    assert read(item_dir / "item.json") == {"size": 16, "grip": [8, 10]}
    assert (pixel.load_rgba(item_dir / "iron_sword.png") == img).all()
    assert (item_dir / "iron_sword.aseprite").read_bytes() == b"single layer"
    assert (item_dir / "04-touch/base.png").read_bytes() == before
    assert all(c["ok"] for c in checks(item_dir).values())
    rec = status.read_status(item_dir)["steps"]["05-item"]
    assert rec["state"] == "needs_review" and rec["inputs"] == {"04-touch/base.png": status.sha256(item_dir / "04-touch/base.png")}
    for scale in (1, 4):
        for bg in ("light", "dark"):
            assert Image.open(item_dir / f"05-item/review/icon-{scale}x-{bg}.png").size == (16 * scale, 16 * scale)
    assert "마무리 단계가 확인을 기다립니다" in status.prepare(item_dir)["stop"]


@pytest.mark.parametrize("operation", ["build", "export"])
def test_item_finalization_retries_only_the_failed_operation(item_dir, monkeypatch, operation):
    fake_cli(monkeypatch, base(item_dir))
    calls = []
    originals = {name: getattr(finalize, name) for name in ("build", "export")}

    def once(name, *args):
        calls.append(name)
        if name == operation and calls.count(name) == 1:
            raise OSError("Aseprite가 한 번 끊겼습니다")
        return originals[name](*args)

    for name in originals:
        monkeypatch.setattr(finalize, name, lambda *args, name=name: once(name, *args))
    assert item.run(item_dir, [8, 10]) == 0
    assert calls.count(operation) == 2 and len(calls) == 3


def test_unheld_item_has_no_grip(item_dir, monkeypatch):
    spec = read(item_dir / "spec.json")
    spec["item"]["held"] = False
    status.write_json_atomic(item_dir / "spec.json", spec)
    manifest = read(item_dir / "requests/manifest.json")
    manifest["specSha256"] = status.sha256(item_dir / "spec.json")
    status.write_json_atomic(item_dir / "requests/manifest.json", manifest)
    fake_cli(monkeypatch, base(item_dir))
    assert item.run(item_dir, [5, 6]) == 0
    assert read(item_dir / "item.json")["grip"] is None


@pytest.mark.parametrize("grip", [None, [-1, 3], [16, 3], [1.5, 3], [True, 3]])
def test_held_item_requires_a_whole_pixel_grip(item_dir, monkeypatch, grip):
    fake_cli(monkeypatch, base(item_dir))
    assert item.run(item_dir, grip) == 1
    assert not checks(item_dir)["grip"]["ok"]
    assert status.read_status(item_dir)["steps"]["05-item"]["state"] == "failed"


@pytest.mark.parametrize("failure", ["fits", "palette", "outlineGaps", "alpha", "aseprite", "export-size"])
def test_item_final_checks_fail_without_confirmable_output(item_dir, monkeypatch, failure):
    img = picture()
    if failure == "fits":
        img[0, 4] = (16, 16, 16, 255)
    if failure == "palette":
        img[8, 8] = (255, 255, 255, 255)
    if failure == "outlineGaps":
        img[4, 8] = (160, 48, 48, 255)
    if failure == "alpha":
        img[8, 8, 3] = 128
    fake_cli(monkeypatch, base(item_dir, img))
    if failure == "aseprite":
        def missing(*_):
            raise OSError("Aseprite 실행 파일 없음")
        monkeypatch.setattr(finalize, "build", missing)
    if failure == "export-size":
        monkeypatch.setattr(finalize, "export", lambda _: np.zeros((2, 2, 4), np.uint8))
    assert item.run(item_dir, [8, 10]) == 1
    assert not checks(item_dir)["aseprite" if failure == "export-size" else failure]["ok"]
    step = status.read_status(item_dir)["steps"]["05-item"]
    assert step["state"] == "failed"
    assert step.get("cause") == ("tool" if failure == "aseprite" else None)


def test_grip_fix_archives_final_outputs_and_preserves_prior_steps(item_dir, monkeypatch):
    fake_cli(monkeypatch, base(item_dir))
    assert item.run(item_dir, [8, 10]) == 0
    before = status.read_status(item_dir)["steps"].copy()
    png = (item_dir / "04-touch/base.png").read_bytes()
    decision(item_dir, "fix", {"grip": [7, 11]})
    out = status.prepare(item_dir, now=NOW)
    assert out["next"] == "05-item" and out["handled"] == ["d1"] and out["fixes"][0]["edits"] == {"grip": [7, 11]}
    assert read(item_dir / "05-item/grip.json") == {"grip": [7, 11], "source": "app"}
    for file in ("iron_sword.png", "iron_sword.aseprite", "item.json"):
        assert (item_dir / "05-item/_attempt-1" / file).exists() and not (item_dir / file).exists()
    for s in STEPS[:-1]:
        assert status.read_status(item_dir)["steps"][s] == before[s]
    assert item.run(item_dir, [1, 1]) == 0
    assert read(item_dir / "item.json")["grip"] == [7, 11]
    assert item.run(item_dir, [2, 2]) == 0
    assert read(item_dir / "item.json")["grip"] == [7, 11]
    assert (item_dir / "04-touch/base.png").read_bytes() == png


def test_item_confirm_stops_if_base_changed(item_dir, monkeypatch):
    fake_cli(monkeypatch, base(item_dir))
    assert item.run(item_dir, [8, 10]) == 0
    Image.fromarray(np.zeros((16, 16, 4), np.uint8)).save(item_dir / "04-touch/base.png")
    decision(item_dir, "confirm")
    assert "확정할 수 없습니다" in status.prepare(item_dir)["stop"]
    assert status.read_status(item_dir)["steps"]["05-item"]["state"] == "needs_review"


@pytest.mark.parametrize("count", [1, 2])
def test_place_item_drops_specks_before_centering(count):
    img = np.zeros((30, 30, 4), np.uint8)
    img[8:16, 8:16] = (160, 48, 48, 255)
    img[0, :count] = (160, 48, 48, 255)
    assert (pixel.place_item(img, 16) == picture_without_outline()).all()


def picture_without_outline():
    img = np.zeros((16, 16, 4), np.uint8)
    img[4:12, 4:12] = (160, 48, 48, 255)
    return img


@pytest.mark.parametrize("horizontal", [False, True])
def test_oversize_item_preserves_a_single_pixel_detail(horizontal):
    img = np.zeros((90, 30, 4), np.uint8)
    img[1:89, 2:28] = (16, 16, 16, 255)
    img[45, 15] = (160, 48, 48, 255)
    if horizontal:
        img = img.transpose(1, 0, 2)
    out = pixel.place_item(img, 32, (16, 16, 16))
    assert pixel.fits(out)
    assert ((out[..., :3] == (160, 48, 48)).all(2) & (out[..., 3] == 255)).sum() == 1


def test_agent_grip_can_change_on_every_run_and_after_a_plain_redo(item_dir, monkeypatch, capsys):
    fake_cli(monkeypatch, base(item_dir))
    assert item.run(item_dir, [8, 10]) == 0
    assert not (item_dir / "05-item/grip.json").exists()
    assert item.run(item_dir, [3, 3]) == 0
    assert read(item_dir / "item.json")["grip"] == [3, 3]
    decision(item_dir, "fix", {"grip": [7, 11]})
    status.prepare(item_dir, now=NOW)
    assert item.run(item_dir, [1, 1]) == 0
    assert "앱에서 보낸 잡는 점 [7, 11]" in capsys.readouterr().err
    decision(item_dir, "redo")
    assert status.prepare(item_dir, now=NOW)["next"] == "05-item"
    assert not (item_dir / "05-item/grip.json").exists()
    assert item.run(item_dir, [2, 4]) == 0
    assert read(item_dir / "item.json")["grip"] == [2, 4]


def test_legacy_agent_grip_file_does_not_override_cli(item_dir, monkeypatch):
    fake_cli(monkeypatch, base(item_dir))
    (item_dir / "05-item").mkdir()
    status.write_json_atomic(item_dir / "05-item/grip.json", {"grip": [1, 1]})
    assert item.run(item_dir, [8, 10]) == 0
    assert read(item_dir / "item.json")["grip"] == [8, 10]


@pytest.mark.parametrize("failure,detail", [("size", "16×16가 아님"), ("empty", "빈 그림"), ("ring", "가장자리에 닿음: 위")])
def test_touch_checks_fit_before_confirmation(item_dir, failure, detail, touch_roundtrip):
    status.prepare(item_dir)
    (item_dir / "03-clean").mkdir()
    img = picture()
    if failure == "size":
        img = img[:15]
    if failure == "empty":
        img[:] = 0
    if failure == "ring":
        img[0, 4] = (16, 16, 16, 255)
    Image.fromarray(img).save(item_dir / "03-clean/clean.png")
    for step in STEPS[:3]:
        status.finish(item_dir, step, "done", now=NOW)
    assert touch.run(item_dir) == 0
    status.finish(item_dir, "04-touch", "needs_review", checks=read(item_dir / "04-touch/checks.json"))
    rec = status.read_status(item_dir)["steps"]["04-touch"]
    fit = next(c for c in rec["checks"] if c["id"] == "fits")
    assert not fit["ok"] and detail in fit["detail"]
    decision(item_dir, "confirm", step="04-touch")
    assert "맞지" in status.prepare(item_dir)["stop"]
    assert status.read_status(item_dir)["steps"]["04-touch"]["state"] == "needs_review"


def test_grip_guides_show_the_actual_picture_then_the_chosen_point(item_dir, monkeypatch, touch_roundtrip):
    status.prepare(item_dir)
    (item_dir / "03-clean").mkdir()
    Image.fromarray(picture()).save(item_dir / "03-clean/clean.png")
    status.finish(item_dir, "01-design", "done")
    status.finish(item_dir, "02-pixel", "done")
    status.finish(item_dir, "03-clean", "done")
    assert touch.run(item_dir) == 0
    guide = np.array(Image.open(item_dir / "04-touch/review/grip.png"))
    assert tuple(guide[24 + 6 * 12 + 6, 24 + 6 * 12 + 6]) == (160, 48, 48, 255)
    assert not ((guide[..., :3] == (255, 59, 112)).all(2)).any()
    status.finish(item_dir, "04-touch", "done")
    fake_cli(monkeypatch, picture())
    assert item.run(item_dir, [8, 10]) == 0
    marked = np.array(Image.open(item_dir / "05-item/review/grip.png"))
    assert tuple(marked[24 + 10 * 12 + 6, 24 + 8 * 12 + 6]) == (255, 59, 112, 255)


def test_non_held_item_has_no_guide_and_rejects_fix_before_archiving(item_dir, monkeypatch):
    spec = read(item_dir / "spec.json")
    spec["item"]["held"] = False
    status.write_json_atomic(item_dir / "spec.json", spec)
    manifest = read(item_dir / "requests/manifest.json")
    manifest["specSha256"] = status.sha256(item_dir / "spec.json")
    status.write_json_atomic(item_dir / "requests/manifest.json", manifest)
    fake_cli(monkeypatch, base(item_dir))
    assert item.run(item_dir) == 0
    assert not (item_dir / "05-item/review/grip.png").exists()
    before = (item_dir / "iron_sword.png").read_bytes()
    decision(item_dir, "fix", {"grip": [1, 1]})
    assert "잡는 점" in status.prepare(item_dir)["stop"]
    assert (item_dir / "iron_sword.png").read_bytes() == before
    assert not (item_dir / "05-item/_attempt-1").exists()


def test_view_change_requires_new_requests_only_before_starting(item_dir):
    status.write_json_atomic(item_dir.parent / "_game.json", {"version": 1, "view": "quarter"})
    assert "시점이 바뀌었습니다" in status.prepare(item_dir)["stop"]
    assert not (item_dir / "status.json").exists()
    status.write_json_atomic(item_dir.parent / "_game.json", {"version": 1, "view": "side"})
    assert status.prepare(item_dir)["next"] == "01-design"
    status.write_json_atomic(item_dir.parent / "_game.json", {"version": 1, "view": "quarter"})
    assert status.prepare(item_dir)["next"] == "01-design"


@pytest.mark.skipif(not shutil.which("aseprite"), reason="Aseprite CLI required")
def test_real_item_aseprite_is_one_layer_and_exports_identical_pixels(item_dir):
    img = base(item_dir)
    assert item.run(item_dir, [8, 10]) == 0
    ase = item_dir / "iron_sword.aseprite"
    # Aseprite applies an option to the files after it: --list-layers goes before the file.
    layers = subprocess.run(["aseprite", "-b", "--list-layers", str(ase)], capture_output=True, text=True, check=True)
    assert layers.stdout.strip().splitlines() == ["base"]
    assert (finalize.export(ase) == img).all()


def test_weapon_length_is_checked_before_05_confirmation(item_dir, monkeypatch):
    spec_path = item_dir / "spec.json"
    spec = read(spec_path)
    spec["item"]["madeFor"] = "knight"
    spec["criteria"]["outline"] = "none"
    status.write_json_atomic(spec_path, spec)
    manifest_path = item_dir / "requests/manifest.json"
    manifest = read(manifest_path)
    manifest["specSha256"] = status.sha256(spec_path)
    manifest["steps"].append({"id": "06-poses", "file": "requests/06-poses.md", "gate": True, "outDir": "06-poses"})
    status.write_json_atomic(manifest_path, manifest)
    img = np.zeros((16, 16, 4), np.uint8)
    for x in range(1, 15):
        img[15 - x, x] = (160, 48, 48, 255)
    fake_cli(monkeypatch, base(item_dir, img))
    assert item.run(item_dir, [1, 14]) == 1
    assert not checks(item_dir)["poseLength"]["ok"]
    assert "약 16.0px" in checks(item_dir)["poseLength"]["detail"]
    assert item.run(item_dir, [4, 11]) == 0
    assert checks(item_dir)["poseLength"]["ok"]


def test_05_reports_character_scale_and_shows_unscaled_weapon_on_top(tmp_path, monkeypatch):
    d = tmp_path / "art/make/iron_sword"
    shutil.copytree(ITEM_FIXTURE, d)
    spec = read(d / "spec.json")
    spec["item"]["madeFor"] = "knight"
    spec["criteria"]["outline"] = "none"
    status.write_json_atomic(d / "spec.json", spec)
    manifest = read(d / "requests/manifest.json")
    manifest["specSha256"] = status.sha256(d / "spec.json")
    manifest["steps"].append({"id": "06-poses", "file": "requests/06-poses.md", "gate": True, "outDir": "06-poses"})
    status.write_json_atomic(d / "requests/manifest.json", manifest)

    (tmp_path / ".workbench").mkdir()
    status.write_json_atomic(tmp_path / ".workbench/settings.json", {"characterDir": "actors"})
    character = tmp_path / "actors/knight"
    character.mkdir(parents=True)
    canvas = np.zeros((20, 20, 4), np.uint8)
    canvas[4:16, 2:9] = (16, 16, 16, 255)
    Image.fromarray(canvas).save(character / "기준그림.png")
    status.write_json_atomic(character / "asset.json", {"motions": {"기준그림": {"frameCount": 1,
        "hand": {"version": 1, "source": "rig", "frames": [{"at": [8, 11], "pose": "held", "layer": "front"}]}}}})
    icon = np.zeros((16, 16, 4), np.uint8)
    icon[6:9, 2:14] = (160, 48, 48, 255)
    fake_cli(monkeypatch, base(d, icon))
    assert item.run(d, [3, 7]) == 0
    assert checks(d)["weaponScale"] == {"id": "weaponScale", "ok": True,
        "detail": "캐릭터 키 12px · 무기 길이 10.0px (0.84) · 자루 두께 약 3px"}
    assert status.read_status(d)["steps"]["05-item"]["state"] == "needs_review"
    with Image.open(d / "05-item/review/held-character.png") as preview:
        assert preview.getpixel((8, 11)) == (160, 48, 48, 255)
        assert preview.getpixel((18, 11)) == (160, 48, 48, 255)


def test_weapon_placement_uses_the_01_length_without_filling_the_cell(tmp_path):
    spec = {"kind": "item", "item": {"size": 32, "madeFor": "knight"}}
    manifest = {"weaponTargetLength": 19}
    assert pixel.weapon_target_length(tmp_path, spec, manifest) == 19
    (tmp_path / "01-design").mkdir()
    status.write_json_atomic(tmp_path / pixel.WEAPON_LENGTH_FILE, {"length": 17})
    target = pixel.weapon_target_length(tmp_path, spec, manifest)
    assert target == 17
    source = np.zeros((24, 60, 4), np.uint8)
    source[11:14, 6:54] = (160, 48, 48, 255)
    placed = pixel.place_item(source, 32, target_length=target)
    assert placed.shape == (32, 32, 4)
    left, _, right, _ = Image.fromarray(placed).getbbox()
    assert right - left == target + 3
    assert left == (32 - (right - left)) // 2
    assert pixel.weapon_target_length(tmp_path, {"kind": "item", "item": {"size": 32}}, manifest) is None
