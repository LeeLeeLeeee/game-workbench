"""Props use the app's request fixture, grounded pixels and local placement fixes without image generation."""
import shutil
import subprocess

import numpy as np
import pytest
from PIL import Image

import clean
import pixel
import prop
from kinds import finalize  # the Aseprite round trip of 05-prop (WP-2.3c)
import status
import touch
from conftest import PROP_FIXTURE, read
from prop_geometry import canvas, default_placement, diamond, valid_fix, valid_settings
from prop_preview import PAD, collision_hint, suggested_collision, tile_sheet

NOW = "2026-11-05T12:00:00.000Z"
STEPS = status.KIND_STEPS["prop"][0]
SETTINGS = {"footprint": [1, 1], "tileSize": 16, "heightAllowance": 2, "shadow": False}


@pytest.fixture
def prop_dir(tmp_path):
    d = tmp_path / "art" / "make" / "oak_tree"
    shutil.copytree(PROP_FIXTURE, d)
    return d


def picture():
    img = np.zeros((48, 16, 4), np.uint8)
    img[24:48, 4:12] = (16, 16, 16, 255)
    img[25:47, 5:11] = (160, 48, 48, 255)
    return img


def base(d, img=None):
    img = picture() if img is None else img
    status.prepare(d, now=NOW)
    (d / "04-touch").mkdir(exist_ok=True)
    Image.fromarray(img).save(d / "04-touch/base.png")
    for step in STEPS[:-1]:
        status.finish(d, step, "done", now=NOW)
    return img


def fake_cli(monkeypatch, img):
    monkeypatch.setattr(finalize, "build", lambda file, *_: file.write_bytes(b"single layer"))
    monkeypatch.setattr(finalize, "export", lambda _: img.copy())


def decision(d, kind, edits=None, step="05-prop"):
    data = read(d / "decisions.json")
    dec = {"id": f"d{len(data['decisions']) + 1}", "step": step, "kind": kind,
           "reason": "다시 맞춰 주세요" if kind == "redo" else None, "choice": None, "at": NOW}
    if edits is not None:
        dec["edits"] = edits
    data["decisions"].append(dec)
    status.write_json_atomic(d / "decisions.json", data)


def checks(d):
    return {c["id"]: c for c in read(d / "05-prop/checks.json")}


def test_prop_fixture_has_five_steps_no_skeleton_and_only_picture_input(prop_dir):
    _, spec, skeleton, st, _ = status.load(prop_dir)
    assert spec["kind"] == "prop" and skeleton is None
    assert not (prop_dir / "skeleton.json").exists()
    assert (prop_dir / "prop-ref.png").exists()
    assert tuple(st["steps"]) == STEPS and STEPS[-1] == "05-prop"
    assert status.input_files(st, "05-prop") == ["04-touch/base.png"]
    assert status.prepare(prop_dir, now=NOW)["next"] == "01-design"


@pytest.mark.parametrize("change", [{"footprint": [0, 1]}, {"footprint": [1, 9]}, {"footprint": [True, 1]},
                                  {"tileSize": 7}, {"tileSize": 65}, {"tileSize": 16.5},
                                  {"heightAllowance": -1}, {"heightAllowance": 9}, {"shadow": "yes"},
                                  {"view": "front"}, {"view": None}])
def test_invalid_settings_stop_before_writing_status(prop_dir, change):
    spec = read(prop_dir / "spec.json")
    spec["prop"].update(change)
    status.write_json_atomic(prop_dir / "spec.json", spec)
    assert not valid_settings(spec["prop"])
    assert status.prepare(prop_dir)["next"] is None
    assert not (prop_dir / "status.json").exists()


def test_default_geometry_and_edge_coordinates():
    assert canvas(SETTINGS) == (16, 48)
    assert default_placement(SETTINGS) == {"footprint": [1, 1], "tileSize": 16, "anchor": [8, 48],
                                           "collision": {"x": 0, "y": 32, "width": 16, "height": 16}}
    assert valid_fix(SETTINGS, {"anchor": [16, 48]})
    assert valid_fix(SETTINGS, {"collision": {"x": 4, "y": 40, "width": 8, "height": 8}})


@pytest.mark.parametrize("cols,rows,tile", [(1, 8, 16), (8, 1, 16), (2, 3, 24), (2, 1, 9)])
def test_quarter_diamond_uses_true_tile_scale(cols, rows, tile):
    settings = {**SETTINGS, "footprint": [cols, rows], "tileSize": tile, "view": "quarter"}
    vertices = np.array(diamond(settings))
    assert np.ptp(vertices[:, 0]) == (cols + rows) * tile / 2
    assert np.ptp(vertices[:, 1]) == (cols + rows) * tile / 4
    width, height = canvas(settings)
    assert width == int(np.ceil((cols + rows) * tile / 2))
    assert height == int(np.ceil((cols + rows) * tile / 4 + 2 * tile))
    assert default_placement(settings)["collision"] == {"x": 0, "y": 2 * tile, "width": width, "height": height - 2 * tile}


@pytest.mark.parametrize("width,height", [(4, 8), (40, 20), (9, 100), (120, 80)])
def test_pixel_placement_grounds_and_keeps_aspect_without_enlarging(width, height):
    img = np.zeros((height + 4, width + 4, 4), np.uint8)
    img[2:-2, 2:-2] = (160, 48, 48, 255)
    out = pixel.place_prop(img, SETTINGS)
    assert out.shape == (48, 16, 4) and pixel.prop_fits_check(out, SETTINGS)["ok"]
    ys, xs = np.nonzero(out[..., 3])
    assert ys.max() == 47 and xs.min() == (16 - len(set(xs))) // 2
    assert len(set(xs)) <= width and len(set(ys)) <= height
    assert abs(len(set(xs)) / len(set(ys)) - width / height) <= 1 / len(set(ys)) + 1e-9
    assert pixel.off_palette(out, ["#a03030"]) == 0


def test_pixel_placement_removes_specks_and_preserves_single_pixel_details():
    img = np.zeros((90, 30, 4), np.uint8)
    img[1:89, 2:28] = (16, 16, 16, 255)
    img[45, 15] = (160, 48, 48, 255)
    img[0, 0] = (160, 48, 48, 255)
    out = pixel.place_prop(img, SETTINGS, (16, 16, 16))
    assert pixel.prop_fits_check(out, SETTINGS)["ok"]
    assert ((out[..., :3] == (160, 48, 48)).all(2) & (out[..., 3] == 255)).sum() == 1
    assert pixel.place_prop(np.zeros((16, 16, 4), np.uint8), SETTINGS) is None


def test_pixel_prop_branch_uses_derived_canvas_and_ground_check(prop_dir, monkeypatch):
    status.prepare(prop_dir)
    (prop_dir / "01-design").mkdir()
    logical = picture()
    Image.fromarray(logical).save(prop_dir / "01-design/picked.png")
    status.finish(prop_dir, "01-design", "done", [{"file": "01-design/picked.png", "label": "디자인"}])
    grid = {"logicalSize": [16, 48], "blockSize": [16, 16], "fitScore": 1, "gridContrast": 1, "squareSearch": False}
    monkeypatch.setattr(pixel, "detect_grid", lambda _: (logical, grid))
    assert pixel.run(prop_dir) == 0
    rec = status.read_status(prop_dir)["steps"]["02-pixel"]
    assert rec["state"] == "done" and {c["id"] for c in rec["checks"]} >= {"fits"}
    assert (pixel.load_rgba(prop_dir / "02-pixel/pixel.png") == logical).all()


def test_clean_touch_and_comparisons_keep_prop_canvas_settings(prop_dir, touch_roundtrip):
    status.prepare(prop_dir)
    (prop_dir / "02-pixel").mkdir()
    Image.fromarray(picture()).save(prop_dir / "02-pixel/pixel.png")
    status.finish(prop_dir, "01-design", "done")
    status.finish(prop_dir, "02-pixel", "done")
    assert clean.run(prop_dir) == 0
    assert touch.run(prop_dir) == 0
    assert "fits" in [c["id"] for c in read(prop_dir / "04-touch/checks.json")]
    guide = np.array(Image.open(prop_dir / "04-touch/review/placement.png"))
    assert guide.shape[:2] == (48 * 4 + PAD * 2, 16 * 4 + PAD * 2)
    same = None
    for name, kind, change in (("same", "prop", {}), ("wide", "prop", {"footprint": [2, 1]}),
                               ("tile", "prop", {"tileSize": 32}), ("tall", "prop", {"heightAllowance": 3}),
                               ("item", "item", {})):
        d = prop_dir.parent / name
        (d / "04-touch").mkdir(parents=True)
        Image.fromarray(picture()).save(d / "04-touch/base.png")
        status.write_json_atomic(d / "spec.json", {"kind": kind, "prop": {**SETTINGS, **change}})
        if name == "same":
            same = d / "04-touch/base.png"
    assert list(touch.comparison_items(prop_dir, read(prop_dir / "spec.json"))) == [same]


@pytest.mark.parametrize("exit_frame", [False, True])
def test_final_default_outputs_review_and_confirmation_keep_picture_immutable(prop_dir, monkeypatch, exit_frame):
    frame = {"exitFrame": True} if exit_frame else {}
    if exit_frame:
        spec_path = prop_dir / "spec.json"
        spec = read(spec_path)
        spec["prop"].update(frame)
        status.write_json_atomic(spec_path, spec)
        manifest_path = prop_dir / "requests/manifest.json"
        manifest = read(manifest_path)
        manifest["specSha256"] = status.sha256(spec_path)
        status.write_json_atomic(manifest_path, manifest)
    img = base(prop_dir)
    before = (prop_dir / "04-touch/base.png").read_bytes()
    fake_cli(monkeypatch, img)
    assert prop.run(prop_dir) == 0
    assert read(prop_dir / "prop.json") == {**default_placement(SETTINGS), **frame}
    assert (pixel.load_rgba(prop_dir / "oak_tree.png") == img).all()
    assert (prop_dir / "oak_tree.aseprite").read_bytes() == b"single layer"
    assert (prop_dir / "04-touch/base.png").read_bytes() == before
    assert all(c["ok"] for c in checks(prop_dir).values())
    for scale in (1, 4):
        for bg in ("light", "dark"):
            guide = np.array(Image.open(prop_dir / f"05-prop/review/placement-{scale}x-{bg}.png"))
            assert guide.shape[:2] == (48 * scale + PAD * 2, 16 * scale + PAD * 2)
            assert tuple(guide[PAD + 48 * scale, PAD + 8 * scale]) == (255, 59, 112, 255)
            assert tuple(guide[PAD + 32 * scale, PAD]) == (39, 201, 142, 255)
    rec = status.read_status(prop_dir)["steps"]["05-prop"]
    assert rec["state"] == "needs_review" and rec["inputs"] == {"04-touch/base.png": status.sha256(prop_dir / "04-touch/base.png")}
    decision(prop_dir, "confirm")
    assert status.prepare(prop_dir)["handled"] == ["d1"]
    assert status.read_status(prop_dir)["steps"]["05-prop"]["state"] == "done"


@pytest.mark.parametrize("anchor,collision,key", [([-1, 48], None, "anchor"), ([1.5, 2], None, "anchor"),
                                                  ([True, 2], None, "anchor"), (None, [0, 31, 16, 16], "collision"),
                                                  (None, [0, 32, 17, 16], "collision"), (None, [0, 32, 0, 16], "collision")])
def test_invalid_agent_placement_is_failed_not_confirmable(prop_dir, monkeypatch, anchor, collision, key):
    fake_cli(monkeypatch, base(prop_dir))
    status.write_json_atomic(prop_dir / "prop.json", default_placement(SETTINGS))
    assert prop.run(prop_dir, anchor, collision) == 1
    assert not checks(prop_dir)[key]["ok"]
    assert status.read_status(prop_dir)["steps"]["05-prop"]["state"] == "failed"
    assert not (prop_dir / "prop.json").exists()
    assert (prop_dir / "oak_tree.png").exists()
    assert "prop.json" not in {out["file"] for out in status.read_status(prop_dir)["steps"]["05-prop"]["outputs"]}


@pytest.mark.parametrize("failure", ["fits", "palette", "alpha", "outlineGaps", "aseprite", "export-size"])
def test_final_checks_reject_bad_pixels_and_exports(prop_dir, monkeypatch, failure):
    img = picture()
    if failure == "fits":
        img[-1] = 0
    if failure == "palette":
        img[30, 6] = (255, 255, 255, 255)
    if failure == "alpha":
        img[30, 6, 3] = 128
    if failure == "outlineGaps":
        img[24, 8] = (160, 48, 48, 255)
    fake_cli(monkeypatch, base(prop_dir, img))
    if failure == "aseprite":
        def missing(*_):
            raise OSError("Aseprite 실행 파일 없음")
        monkeypatch.setattr(finalize, "build", missing)
    if failure == "export-size":
        monkeypatch.setattr(finalize, "export", lambda _: np.zeros((2, 2, 4), np.uint8))
    assert prop.run(prop_dir) == 1
    assert not checks(prop_dir)["aseprite" if failure == "export-size" else failure]["ok"]
    if failure in status.PICTURE_CHECKS:
        assert "픽셀 그림" in status.prepare(prop_dir)["stop"]


@pytest.mark.parametrize("field,value,anchor,box", [
    ("anchor", [9, 48], [1, 1], [0, 32, 1, 1]),
    ("collision", {"x": 5, "y": 41, "width": 6, "height": 7}, [2, 48], [0, 32, 1, 1]),
])
def test_partial_app_fixes_own_only_sent_fields_and_survive_reason_redo(prop_dir, monkeypatch, field, value, anchor, box):
    fake_cli(monkeypatch, base(prop_dir))
    assert prop.run(prop_dir, [7, 47], [4, 40, 8, 8]) == 0
    old = status.read_status(prop_dir)["steps"]
    before = (prop_dir / "04-touch/base.png").read_bytes()
    decision(prop_dir, "fix", {field: value})
    out = status.prepare(prop_dir, now=NOW)
    assert out["next"] == "05-prop" and out["handled"] == ["d1"]
    carry = {field: value, "source": {field: "app"}}
    assert read(prop_dir / "05-prop/placement.json") == carry
    for file in ("oak_tree.png", "oak_tree.aseprite", "prop.json"):
        assert (prop_dir / "05-prop/_attempt-1" / file).exists() and not (prop_dir / file).exists()
    for step in STEPS[:-1]:
        assert status.read_status(prop_dir)["steps"][step] == old[step]
    expected = {**default_placement(SETTINGS), "anchor": anchor, "collision": dict(zip(("x", "y", "width", "height"), box)), field: value}
    assert prop.run(prop_dir, anchor, box) == 0
    assert read(prop_dir / "prop.json") == expected
    assert (prop_dir / "04-touch/base.png").read_bytes() == before
    decision(prop_dir, "redo")
    assert status.prepare(prop_dir)["next"] == "05-prop"
    assert read(prop_dir / "05-prop/placement.json") == carry
    assert prop.run(prop_dir, [3, 48], [1, 33, 2, 2]) == 0
    expected = {**default_placement(SETTINGS), "anchor": [3, 48], "collision": {"x": 1, "y": 33, "width": 2, "height": 2}, field: value}
    assert read(prop_dir / "prop.json") == expected


def test_legacy_source_app_still_owns_both_fields(prop_dir, monkeypatch):
    fake_cli(monkeypatch, base(prop_dir))
    carry = {"anchor": [9, 48], "collision": {"x": 4, "y": 40, "width": 8, "height": 8}, "source": "app"}
    (prop_dir / "05-prop").mkdir()
    status.write_json_atomic(prop_dir / "05-prop/placement.json", carry)
    assert prop.run(prop_dir, [1, 1], [0, 32, 1, 1]) == 0
    assert read(prop_dir / "prop.json") == {**default_placement(SETTINGS), **{k: carry[k] for k in ("anchor", "collision")}}
    decision(prop_dir, "redo")
    assert status.prepare(prop_dir)["next"] == "05-prop"
    assert read(prop_dir / "05-prop/placement.json")["source"] == {"anchor": "app", "collision": "app"}


@pytest.mark.parametrize("edits", [{}, {"anchor": [17, 48]}, {"anchor": [1.5, 2]}, {"grip": [1, 2]},
                                 {"collision": {"x": 0, "y": 31, "width": 16, "height": 16}}])
def test_invalid_app_fixes_stop_before_archiving(prop_dir, monkeypatch, edits):
    fake_cli(monkeypatch, base(prop_dir))
    assert prop.run(prop_dir) == 0
    before = (prop_dir / "oak_tree.png").read_bytes()
    decision(prop_dir, "fix", edits)
    assert status.prepare(prop_dir)["next"] is None
    assert (prop_dir / "oak_tree.png").read_bytes() == before
    assert not (prop_dir / "05-prop/_attempt-1").exists()


@pytest.mark.parametrize("change", ["pixels", "aseprite"])
def test_final_confirm_rechecks_confirmed_picture_inputs(prop_dir, monkeypatch, change):
    fake_cli(monkeypatch, base(prop_dir))
    assert prop.run(prop_dir) == 0
    if change == "pixels":
        Image.fromarray(np.zeros((48, 16, 4), np.uint8)).save(prop_dir / "04-touch/base.png")
    else:
        (prop_dir / "04-touch/base.aseprite").write_bytes(b"changed")
        status.write_json_atomic(prop_dir / "04-touch/touch.json", {"aseprite": "old"})
    decision(prop_dir, "confirm")
    assert "확정할 수 없습니다" in status.prepare(prop_dir)["stop"]
    assert status.read_status(prop_dir)["steps"]["05-prop"]["state"] == "needs_review"


@pytest.mark.parametrize("failure", ["size", "empty", "ground", "margin"])
def test_touch_blocks_confirmation_until_prop_sits_on_ground(prop_dir, failure, touch_roundtrip):
    img = picture()
    if failure == "size":
        img = img[:47]
    if failure == "empty":
        img[:] = 0
    if failure == "ground":
        img[-1] = 0
    if failure == "margin":
        img[0, 4] = (16, 16, 16, 255)
    status.prepare(prop_dir)
    (prop_dir / "03-clean").mkdir()
    Image.fromarray(img).save(prop_dir / "03-clean/clean.png")
    for step in STEPS[:3]:
        status.finish(prop_dir, step, "done", now=NOW)
    assert touch.run(prop_dir) == 0
    rec_checks = read(prop_dir / "04-touch/checks.json")
    assert not next(c for c in rec_checks if c["id"] == "fits")["ok"]
    status.finish(prop_dir, "04-touch", "needs_review", checks=rec_checks)
    decision(prop_dir, "confirm", step="04-touch")
    assert "맞지" in status.prepare(prop_dir)["stop"]
    assert status.read_status(prop_dir)["steps"]["04-touch"]["state"] == "needs_review"


@pytest.mark.parametrize("failure,detail", [("size", "그림 크기 16×47px, 기준 16×48px"),
                                          ("empty", "비어"), ("ground", "바닥선"),
                                          ("top", "위 가장자리"), ("left", "왼쪽 가장자리"),
                                          ("right", "오른쪽 가장자리")])
def test_prop_fits_explains_the_exact_problem(failure, detail):
    img = picture()
    if failure == "size":
        img = img[:47]
    if failure == "empty":
        img[:] = 0
    if failure == "ground":
        img[-1] = 0
    point = {"top": (0, 4), "left": (25, 0), "right": (25, 15)}.get(failure)
    if point:
        img[point] = (16, 16, 16, 255)
    check = pixel.prop_fits_check(img, SETTINGS)
    assert not check["ok"] and detail in check["detail"]


def test_placement_sheet_has_ruler_grid_over_opaque_pixels_and_anchor_on_top():
    img = np.full((48, 16, 4), (16, 16, 16, 255), np.uint8)
    box = {"x": 4, "y": 40, "width": 8, "height": 8}
    sheet = np.array(tile_sheet(img, SETTINGS, [4, 40], box, scale=4))
    # Grid is visible over the opaque picture, while a neighbouring pixel keeps its colour.
    assert tuple(sheet[PAD + 16 * 4, PAD + 5 * 4]) != (16, 16, 16, 255)
    assert tuple(sheet[PAD + 17 * 4, PAD + 5 * 4]) == (16, 16, 16, 255)
    assert (sheet[:PAD - 5, PAD:, :3] != (52, 56, 64)).any()
    assert (sheet[PAD:, :PAD - 5, :3] != (52, 56, 64)).any()
    assert tuple(sheet[PAD + 40 * 4, PAD + 4 * 4]) == (255, 59, 112, 255)


def test_collision_hint_uses_opaque_lowest_rows_and_never_changes_default(capsys, prop_dir, monkeypatch):
    img = picture()
    img[46, 2] = (16, 16, 16, 128)
    assert suggested_collision(img, SETTINGS) == {"x": 4, "y": 45, "width": 8, "height": 3}
    assert "--collision 4 45 8 3" in collision_hint(img, SETTINGS)
    assert suggested_collision(np.zeros_like(img), SETTINGS) is None
    assert "제안하지 못했습니다" in collision_hint(np.zeros_like(img), SETTINGS)
    fake_cli(monkeypatch, base(prop_dir))
    assert prop.run(prop_dir) == 0
    assert "--collision 4 45 8 3" in capsys.readouterr().out
    assert read(prop_dir / "prop.json") == default_placement(SETTINGS)


def test_game_camera_is_checked_before_start_but_tile_changes_do_not_resize_props(prop_dir):
    game = prop_dir.parent / "_game.json"
    status.write_json_atomic(game, {"version": 1, "view": "side", "tileSize": 32})
    assert status.prepare(prop_dir)["next"] == "01-design"
    assert read(prop_dir / "spec.json")["prop"]["tileSize"] == 16
    status.write_json_atomic(game, {"version": 1, "view": "quarter", "tileSize": 32})
    assert status.prepare(prop_dir)["next"] == "01-design"


def test_stored_prop_view_keeps_requests_current_when_game_view_changes(prop_dir):
    spec = read(prop_dir / "spec.json")
    spec["prop"]["view"] = "side"
    status.write_json_atomic(prop_dir / "spec.json", spec)
    manifest = read(prop_dir / "requests/manifest.json")
    manifest["specSha256"] = status.sha256(prop_dir / "spec.json")
    status.write_json_atomic(prop_dir / "requests/manifest.json", manifest)
    status.write_json_atomic(prop_dir.parent / "_game.json", {"version": 1, "view": "quarter", "tileSize": 32})
    assert status.prepare(prop_dir)["next"] == "01-design"
    assert canvas(read(prop_dir / "spec.json")["prop"]) == (16, 48)


@pytest.mark.skipif(not shutil.which("aseprite"), reason="Aseprite CLI required")
def test_real_prop_aseprite_is_one_layer_and_exports_identical_pixels(prop_dir):
    img = base(prop_dir)
    assert prop.run(prop_dir) == 0
    ase = prop_dir / "oak_tree.aseprite"
    layers = subprocess.run(["aseprite", "-b", "--list-layers", str(ase)], capture_output=True, text=True, check=True)
    assert layers.stdout.strip().splitlines() == ["base"]
    assert (finalize.export(ase) == img).all()


def test_light_prop_stores_its_light_at_the_brightest_pixels_and_keeps_the_app_point(prop_dir, monkeypatch):
    spec_path = prop_dir / "spec.json"
    spec = read(spec_path)
    spec["prop"]["light"] = {"color": "warm", "range": "medium"}
    status.write_json_atomic(spec_path, spec)
    manifest_path = prop_dir / "requests/manifest.json"
    manifest = read(manifest_path)
    manifest["specSha256"] = status.sha256(spec_path)
    status.write_json_atomic(manifest_path, manifest)
    fake_cli(monkeypatch, base(prop_dir))
    assert valid_settings(spec["prop"]) and not valid_settings({**spec["prop"], "light": {"color": "blue", "range": "medium"}})
    assert prop.run(prop_dir) == 0
    # The red body (x 5–10, y 25–46) is brighter than its dark outline; its middle is (8, 36).
    assert read(prop_dir / "prop.json")["light"] == {"color": "#ffc773", "radius": 96, "at": [8, 36]}
    assert valid_fix(spec["prop"], {"light": [8, 30]}) and not valid_fix(SETTINGS, {"light": [8, 30]})
    decision(prop_dir, "fix", {"light": [8, 30]})
    assert status.prepare(prop_dir, now=NOW)["next"] == "05-prop"
    assert prop.run(prop_dir) == 0
    assert read(prop_dir / "prop.json")["light"]["at"] == [8, 30]


def test_finishing_turns_the_light_on_or_off_and_a_later_fix_keeps_the_moved_point(prop_dir, monkeypatch):
    fake_cli(monkeypatch, base(prop_dir))
    assert prop.run(prop_dir) == 0
    assert "light" not in read(prop_dir / "prop.json")
    # The request had no light; the finishing screen turns it on.
    assert valid_fix(SETTINGS, {"glow": {"color": "white", "range": "small"}})
    assert not valid_fix(SETTINGS, {"light": [8, 30]}) and valid_fix(SETTINGS, {"glow": {"color": "white", "range": "small"}, "light": [8, 30]})
    decision(prop_dir, "fix", {"glow": {"color": "white", "range": "small"}, "light": [8, 30]})
    assert status.prepare(prop_dir, now=NOW)["next"] == "05-prop"
    assert prop.run(prop_dir) == 0
    assert read(prop_dir / "prop.json")["light"] == {"color": "#ffffff", "radius": 64, "at": [8, 30]}
    # A later fix of only the collision box keeps the light and its moved point.
    decision(prop_dir, "fix", {"collision": {"x": 4, "y": 40, "width": 8, "height": 8}})
    assert status.prepare(prop_dir, now=NOW)["next"] == "05-prop"
    assert read(prop_dir / "05-prop/placement.json")["source"] == {
        "glow": "app", "light": "app", "collision": "app", "savedLight": "app"
    }
    assert prop.run(prop_dir) == 0
    assert read(prop_dir / "prop.json")["light"]["at"] == [8, 30]
    # Turning it off removes the light.
    decision(prop_dir, "fix", {"glow": None})
    assert status.prepare(prop_dir, now=NOW)["next"] == "05-prop"
    assert prop.run(prop_dir) == 0
    assert "light" not in read(prop_dir / "prop.json")


def test_geometry_fix_preserves_custom_light_and_point_fix_only_moves_it(prop_dir, monkeypatch):
    fake_cli(monkeypatch, base(prop_dir))
    assert prop.run(prop_dir) == 0
    meta_path = prop_dir / "prop.json"
    custom = {"color": "#Ab3412", "radius": 75.5, "at": [7, 32]}
    status.write_json_atomic(meta_path, {**read(meta_path), "light": custom})

    decision(prop_dir, "fix", {"collision": {"x": 4, "y": 40, "width": 8, "height": 8}})
    assert status.prepare(prop_dir, now=NOW)["next"] == "05-prop"
    assert prop.run(prop_dir) == 0
    assert read(meta_path)["light"] == custom

    decision(prop_dir, "fix", {"light": [8, 30]})
    assert status.prepare(prop_dir, now=NOW)["next"] == "05-prop"
    assert prop.run(prop_dir) == 0
    assert read(meta_path)["light"] == {**custom, "at": [8, 30]}


@pytest.mark.parametrize("radius", [0, -1, False, None, 9_007_199_254_740_992])
def test_finishing_rejects_invalid_app_glow_before_writing_prop_json(prop_dir, monkeypatch, radius):
    fake_cli(monkeypatch, base(prop_dir))
    assert prop.run(prop_dir) == 0
    meta_path = prop_dir / "prop.json"
    previous = meta_path.read_bytes()
    status.write_json_atomic(prop_dir / "05-prop/placement.json", {
        "source": {"glow": "app"}, "glow": {"color": "white", "range": radius},
    })
    assert prop.run(prop_dir) == 1
    assert "빛 설정" in checks(prop_dir)["glow"]["detail"]
    assert meta_path.read_bytes() == previous


def test_default_light_point_prefers_the_flame_over_paler_wax():
    from prop_geometry import default_light_at
    img = np.zeros((40, 16, 4), np.uint8)
    img[10:36, 5:11] = (242, 232, 207, 255)   # wax, as bright as the flame tip but not warm
    img[4:9, 7:9] = (240, 199, 94, 255)       # flame
    img[2:4, 7:9] = (255, 244, 214, 255)      # flame core, pale
    # The flame rows 4–8 (not the pale core or the wax) decide: middle row 6.
    assert default_light_at(img) == [8, 6]
    # Without any warm colour the brightest pixels decide (a white lamp glass over a dimmer body), rows 2–8.
    img[10:36, 5:11] = (150, 140, 120, 255)
    img[2:9, 7:9] = (255, 255, 255, 255)
    assert default_light_at(img) == [8, 5]


def test_a_light_turned_on_while_finishing_can_have_only_its_point_moved_next_time(prop_dir, monkeypatch):
    fake_cli(monkeypatch, base(prop_dir))
    assert prop.run(prop_dir) == 0
    decision(prop_dir, "fix", {"glow": {"color": "warm", "range": "small"}})
    assert status.prepare(prop_dir, now=NOW)["next"] == "05-prop"
    assert prop.run(prop_dir) == 0
    assert read(prop_dir / "prop.json")["light"]["radius"] == 64
    # The request never had a light, but the finished prop has one: moving only its point is a valid fix.
    from prop_geometry import finished_settings
    assert finished_settings(prop_dir, SETTINGS)["light"] == {"color": "warm", "range": "small"}
    decision(prop_dir, "fix", {"light": [8, 30]})
    assert status.prepare(prop_dir, now=NOW)["next"] == "05-prop"
    assert prop.run(prop_dir) == 0
    assert read(prop_dir / "prop.json")["light"] == {"color": "#ffc773", "radius": 64, "at": [8, 30]}


def test_default_light_point_prefers_the_flame_over_a_brass_stand():
    from prop_geometry import default_light_at
    img = np.zeros((80, 32, 4), np.uint8)
    img[17, 15] = (240, 199, 94, 255)
    img[46:70, 13:15] = (224, 178, 122, 255)
    assert default_light_at(img) == [15, 17]


def test_completed_prop_gets_light_in_one_finishing_run_without_changing_placement(prop_dir, monkeypatch):
    fake_cli(monkeypatch, base(prop_dir))
    anchor, box = [7, 47], [4, 40, 8, 8]
    assert prop.run(prop_dir, anchor=anchor, collision=box) == 0
    old_meta = read(prop_dir / "prop.json")
    decision(prop_dir, "confirm")
    assert status.prepare(prop_dir, now=NOW)["next"] is None
    base_png = (prop_dir / "04-touch/base.png").read_bytes()

    decision(prop_dir, "fix", {"glow": {"color": "white", "range": "small"}})
    assert status.prepare(prop_dir, now=NOW)["next"] == "05-prop"
    assert prop.run(prop_dir) == 0
    assert read(prop_dir / "prop.json") == {**old_meta, "light": {"color": "#ffffff", "radius": 64, "at": [8, 36]}}
    assert read(prop_dir / "05-prop/_attempt-1/prop.json") == old_meta
    assert (prop_dir / "04-touch/base.png").read_bytes() == base_png

    decision(prop_dir, "confirm")
    assert status.prepare(prop_dir, now=NOW)["next"] is None
    decision(prop_dir, "fix", {"glow": None})
    assert status.prepare(prop_dir, now=NOW)["next"] == "05-prop"
    assert prop.run(prop_dir) == 0
    assert read(prop_dir / "prop.json") == old_meta
