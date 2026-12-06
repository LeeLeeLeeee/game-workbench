"""Seam measurements, opaque tile canvases and local fixes without image generation."""
import shutil

import numpy as np
import pytest
from PIL import Image, PngImagePlugin

import clean
import material_tile as material
import pixel
import status
import touch
from conftest import PROP_FIXTURE, read
from material_geometry import edges, fits_check, valid_fix, valid_settings

NOW = "2026-11-05T12:00:00.000Z"
SETTINGS = {"tileSize": 16, "repeat": "both", "variants": 3, "view": "side"}
STEPS = status.KIND_STEPS["material"][0]
COLORS = ["#101010", "#a03030"]


def save_spec(d, spec):
    status.write_json_atomic(d / "spec.json", spec)
    manifest = read(d / "requests/manifest.json")
    manifest["specSha256"] = status.sha256(d / "spec.json")
    status.write_json_atomic(d / "requests/manifest.json", manifest)


@pytest.fixture
def material_dir(tmp_path):
    d = tmp_path / "art/make/stone_floor"
    shutil.copytree(PROP_FIXTURE, d)
    (d / "prop-ref.png").unlink()
    spec = read(d / "spec.json")
    del spec["prop"]
    spec.update(kind="material", char="stone_floor", material=SETTINGS.copy())
    spec["criteria"].update(grid={"cols": 32, "rows": 32}, outline="none", description="Worn stone floor")
    manifest = read(d / "requests/manifest.json")
    manifest["char"] = "stone_floor"
    manifest["steps"][-1] = {"id": "05-material", "file": "requests/05-material.md", "gate": True, "outDir": "05-material"}
    (d / "requests/05-prop.md").rename(d / "requests/05-material.md")
    status.write_json_atomic(d / "requests/manifest.json", manifest)
    save_spec(d, spec)
    status.write_json_atomic(d / "decisions.json", {"version": 1, "char": "stone_floor", "decisions": []})
    return d


def picture(size=16):
    return np.full((size, size, 4), (16, 16, 16, 255), np.uint8)


@pytest.fixture
def texture_tiles():
    y, x = np.indices((16, 16))
    palette = np.array([(60, 64, 70), (140, 148, 160)], np.uint8)
    def rgba(indices):
        tile = picture()
        tile[..., :3] = palette[indices]
        return tile
    brick = rgba(((y % 4 == 3) | ((x + 4 * (y // 4 % 2)) % 8 == 7)).astype(int))
    weave = rgba((x // 2 + y // 2) % 2)
    planks = rgba(((x % 4 == 3) | ((y + (x // 4 % 2) * 4) % 8 == 7)).astype(int))
    plate = rgba(np.zeros((16, 16), int))
    plate[0, :, :3] = plate[:, 0, :3] = 180
    plate[-1, :, :3] = plate[:, -1, :3] = 20
    copied = weave.copy()
    copied[:, -1] = copied[:, 0]
    copied[-1] = copied[0]
    return {"brick": brick, "weave": weave, "planks": planks, "bevel-rim plate": plate,
            "noise": rgba(np.random.default_rng(7).integers(0, 2, (16, 16))),
            "broken-phase brick": brick[:, :15], "copied-edge": copied}


def base(d, img=None):
    img = picture() if img is None else img
    status.prepare(d, now=NOW)
    (d / "04-touch").mkdir(exist_ok=True)
    Image.fromarray(img).save(d / "04-touch/base.png")
    for step in STEPS[:-1]:
        status.finish(d, step, "done", now=NOW)
    return img


def decision(d, kind, edits=None, reason=None, step="05-material"):
    data = read(d / "decisions.json")
    dec = {"id": f"d{len(data['decisions']) + 1}", "step": step, "kind": kind,
           "reason": reason if reason is not None else "이음새를 고쳐 주세요" if kind == "redo" else None, "choice": None, "at": NOW}
    if edits is not None:
        dec["edits"] = edits
    data["decisions"].append(dec)
    status.write_json_atomic(d / "decisions.json", data)


def checks(d):
    return {c["id"]: c for c in read(d / "05-material/checks.json")}


def test_material_has_five_steps_no_references_and_a_picture_only_input(material_dir):
    _, spec, skeleton, st, _ = status.load(material_dir)
    assert spec["kind"] == "material" and skeleton is None
    assert not (material_dir / "skeleton.json").exists()
    assert not (material_dir / "prop-ref.png").exists()
    assert tuple(st["steps"]) == STEPS and STEPS[-1] == "05-material"
    assert status.input_files(st, "05-material") == ["04-touch/base.png"]
    assert status.prepare(material_dir)["next"] == "01-design"


@pytest.mark.parametrize("change", [{"tileSize": 7}, {"tileSize": 65}, {"tileSize": True}, {"tileSize": 16.5},
                                    {"repeat": "diagonal"}, {"variants": 0}, {"variants": 5}, {"variants": True},
                                    {"variants": 1.5}, {"view": None}, {"view": "front"}])
def test_invalid_material_settings_stop_before_writing_status(material_dir, change):
    spec = read(material_dir / "spec.json")
    spec["material"].update(change)
    save_spec(material_dir, spec)
    assert not valid_settings(spec["material"])
    assert status.prepare(material_dir)["next"] is None
    assert not (material_dir / "status.json").exists()


@pytest.mark.parametrize("repeat,expected", [("horizontal", ["left", "right"]), ("vertical", ["top", "bottom"]),
                                          ("both", ["left", "right", "top", "bottom"])])
def test_flat_and_periodic_tiles_pass_each_requested_edge(repeat, expected):
    flat = picture()
    periodic = flat.copy()
    periodic[np.indices((16, 16)).sum(0) % 2 == 0, :3] = (160, 48, 48)
    assert edges(repeat) == expected
    for tile in (flat, periodic):
        scores = material.seam_scores(tile, repeat)
        assert [s["edge"] for s in scores] == expected
        assert all(s["ok"] and 0 <= s["score"] <= 1 for s in scores)
        assert all(s["threshold"] >= 8 for s in scores)


def test_gradient_wrap_fails_horizontal_edges_but_not_vertical_edges():
    tile = picture()
    tile[..., :3] = np.arange(16)[None, :, None] * 12
    scores = {s["edge"]: s for s in material.seam_scores(tile)}
    assert scores["left"]["difference"] == 180
    assert scores["left"]["inside"] == 12
    assert scores["left"]["threshold"] == 22
    assert not scores["left"]["ok"] and scores["left"]["score"] > 1
    assert scores["right"]["score"] == scores["left"]["score"]
    assert scores["top"]["ok"] and scores["bottom"]["ok"]
    assert all(s["ok"] for s in material.seam_scores(tile, "vertical"))


def test_single_bad_border_is_not_hidden_by_a_sharp_interior_stripe():
    tile = picture()
    tile[:, 7:9, :3] = 255
    tile[:, -1, :3] = 96
    scores = material.seam_scores(tile, "horizontal")
    assert all(s["inside"] == 0 and s["difference"] == 80 and not s["ok"] for s in scores)


def test_absolute_seam_threshold_is_inclusive():
    tile = picture()
    tile[:, -1, :3] = 24
    assert all(s["ok"] and s["score"] == 1 for s in material.seam_scores(tile, "horizontal"))
    tile[:, -1, :3] = 25
    assert all(not s["ok"] for s in material.seam_scores(tile, "horizontal"))


@pytest.mark.parametrize("name", ["brick", "weave", "planks"])
def test_periodic_structures_pass_or_warn_at_every_cut_phase(texture_tiles, name):
    for y in range(16):
        for x in range(16):
            tile = np.roll(np.roll(texture_tiles[name], y, axis=0), x, axis=1)
            assert all(s["severity"] != "fail" for s in material.seam_scores(tile)), (name, x, y)


def test_noise_and_sparse_bevel_rim_remain_available_for_visual_review(texture_tiles):
    assert all(s["ok"] for s in material.seam_scores(texture_tiles["noise"]))
    assert all(s["severity"] == "fail" for s in material.seam_scores(texture_tiles["bevel-rim plate"]))


@pytest.mark.parametrize("name", ["copied-edge", "broken-phase brick"])
@pytest.mark.parametrize("near", [False, True])
def test_duplicated_wrap_on_a_textured_tile_warns_even_with_a_zero_score(texture_tiles, name, near):
    tile = texture_tiles[name].copy()
    if near:
        tile[:, -1, :3] += 1
    scores = material.seam_scores(tile, "horizontal")
    assert all(s["ok"] and s["severity"] == "warning" and s["score"] < 0.1 for s in scores)
    assert all(s["detail"] == "가장자리 줄이 겹쳐 보일 수 있습니다" for s in scores)


@pytest.mark.parametrize("size,count", [(8, 4), (16, 1), (16, 3), (64, 4)])
def test_variants_are_small_deterministic_palette_edits_with_identical_edges(size, count):
    tile = picture(size)
    before = tile.copy()
    row = material.make_variants(tile, count, COLORS)
    tiles = np.split(row, count, axis=1)
    assert row.shape == (size, size * count, 4)
    assert np.array_equal(row, material.make_variants(tile, count, COLORS))
    assert np.array_equal(tile, before)
    assert len({t.tobytes() for t in tiles}) == count
    assert material.identical_edges(tiles) and pixel.off_palette(row, COLORS) == 0
    assert material.variants_check(tiles)["ok"]
    for variant in tiles[1:]:
        changed = np.any(variant != tile, axis=2)
        assert max(4, int(np.ceil((size - 2) ** 2 * 0.015))) <= changed.sum() <= size * size / 4
        assert np.any(changed[:-1, :-1] & changed[1:, :-1] & changed[:-1, 1:])
        assert all(s["ok"] for s in material.seam_scores(variant))


@pytest.mark.parametrize("difference", [0, 2, 3])
def test_nearly_identical_variants_warn_and_do_not_pass(difference):
    a, b = picture(), picture()
    b[4, 4:4 + difference, :3] = (160, 48, 48)
    check = material.variants_check([a, b])
    assert not check["ok"] and check["severity"] == "warning"
    assert "변형이 거의 같습니다" in check["detail"]


def test_variant_edges_are_constrained_only_on_the_repeating_axis():
    a, b = picture(), picture()
    b[0, 2:6, :3] = (160, 48, 48)
    assert material.identical_edges([a, b], "horizontal")
    assert not material.identical_edges([a, b], "vertical")
    assert not material.identical_edges([a, b], "both")


@pytest.mark.parametrize("shape", [(16, 16), (32, 32), (16, 48), (128, 128)])
def test_pixel_canvas_is_a_tile_or_row_without_figure_placement(material_dir, monkeypatch, shape):
    status.prepare(material_dir)
    (material_dir / "01-design").mkdir()
    logical = np.full((*shape, 4), (160, 48, 48, 255), np.uint8)
    Image.fromarray(logical).save(material_dir / "01-design/picked.png")
    status.finish(material_dir, "01-design", "done", [{"file": "01-design/picked.png", "label": "디자인"}])
    monkeypatch.setattr(pixel, "detect_grid", lambda _: pytest.fail("exact and flat tiles do not need figure/grid fitting"))
    assert pixel.run(material_dir) == 0
    saved = pixel.load_rgba(material_dir / "02-pixel/pixel.png")
    assert saved.shape == (16, 48 if shape == (16, 48) else 16, 4)
    assert (saved == (160, 48, 48, 255)).all()
    assert all(c["ok"] for c in status.read_status(material_dir)["steps"]["02-pixel"]["checks"])


@pytest.mark.parametrize("alpha,ok", [(253, True), (128, True), (127, False), (0, False)])
def test_near_opaque_alpha_is_opaque_and_only_a_real_hole_fails(material_dir, alpha, ok):
    """image_gen leaves 252-253 on opaque pixels: 02 reads alpha at 128 first, so only a real hole fails, as the
    design's fault."""
    status.prepare(material_dir)
    (material_dir / "01-design").mkdir()
    logical = np.full((32, 32, 4), (160, 48, 48, 252), np.uint8)
    logical[5, 7, 3] = alpha
    Image.fromarray(logical).save(material_dir / "01-design/picked.png")
    status.finish(material_dir, "01-design", "done", [{"file": "01-design/picked.png", "label": "디자인"}])
    assert pixel.run(material_dir) == (0 if ok else 1)
    rec = status.read_status(material_dir)["steps"]["02-pixel"]
    assert next(c for c in rec["checks"] if c["id"] == "alpha")["ok"] == ok
    assert rec.get("cause") == (None if ok else "design")
    if ok:
        assert (pixel.load_rgba(material_dir / "02-pixel/pixel.png")[..., 3] == 255).all()
        assert status.read_status(material_dir)["steps"]["03-clean"]["state"] == "done", "03 runs right after 02"


def test_pixel_keeps_representative_detail_and_accepts_an_explicit_logical_offset():
    swatch = np.full((32, 32, 4), (160, 48, 48, 255), np.uint8)
    for y in range(32):
        swatch[y, max(0, y - 1):min(32, y + 2)] = (16, 16, 16, 255)
    spec = {"material": SETTINGS}
    place = pixel.KIND_PIXELS["material"]
    result, size, fit, problem = place(pixel.PlacementContext(swatch, spec, None, None))
    assert size == (16, 16) and fit["ok"] and problem is None
    assert np.count_nonzero(result[..., 0] == 16) >= 10
    chosen, _, _, problem = place(pixel.PlacementContext(swatch, spec, None, None, offset=(4, 7)))
    assert problem is None and np.array_equal(chosen, swatch[7:23, 4:20])
    assert "0–16" in place(pixel.PlacementContext(swatch, spec, None, None, offset=(17, 0)))[-1]
    row = material.make_variants(picture(), 3, COLORS)
    result, size, _, _ = place(pixel.PlacementContext(row, spec, None, None))
    assert size == (48, 16) and np.array_equal(result, row)
    assert place(pixel.PlacementContext(picture(8), spec, None, None))[-1] is not None


def test_tile_choice_uses_seam_score_before_contrast(texture_tiles):
    tile = texture_tiles["weave"]
    swatch = np.tile(tile, (2, 2, 1))
    swatch[:16, -1, :3] = 255
    chosen = pixel.material_pixels(pixel.PlacementContext(swatch, {"material": SETTINGS}, None, None))[0]
    assert max(s["score"] for s in material.seam_scores(chosen)) <= max(s["score"] for s in material.seam_scores(tile))


@pytest.mark.parametrize("pattern,scale", [("weave", 16), ("planks", 8), ("noise", 4)])
def test_known_material_grid_recovers_magnified_texture_without_detection(texture_tiles, pattern, scale, monkeypatch):
    logical = np.tile(texture_tiles[pattern], (2, 2, 1))
    source = np.repeat(np.repeat(logical, scale, axis=0), scale, axis=1)
    monkeypatch.setattr(pixel, "detect_grid", lambda _: pytest.fail("material grid is specified by the request"))
    restored, grid = pixel.material_grid(source, SETTINGS)
    assert grid["ok"] and grid["logicalSize"] == [32, 32]
    assert np.array_equal(restored, logical)


def test_known_grid_handles_a_nearly_flat_swatch_and_fractional_render_size():
    logical = picture(32)
    logical[11:13, 21:23, :3] = (160, 48, 48)
    source = np.array(Image.fromarray(logical).resize((500, 500), Image.Resampling.NEAREST))
    restored, grid = pixel.material_grid(source, SETTINGS)
    assert grid["ok"] and grid["logicalSize"] == [32, 32]
    assert np.array_equal(restored, logical)


def test_grid_failure_is_real_and_explains_the_known_grid(material_dir):
    status.prepare(material_dir)
    (material_dir / "01-design").mkdir()
    source = np.random.default_rng(3).integers(0, 256, (128, 128, 4), np.uint8)
    source[..., 3] = 255
    Image.fromarray(source).save(material_dir / "01-design/picked.png")
    pixel.preview(material_dir, "01-design/picked.png")
    preview = read(material_dir / "01-design/picked.preview.json")
    status.finish(material_dir, "01-design", "done", [{"file": "01-design/picked.png", "label": "디자인"}])
    assert pixel.run(material_dir) == 1
    rec = status.read_status(material_dir)["steps"]["02-pixel"]
    assert rec["state"] == "failed" and rec["checks"][0]["id"] == "grid" and not rec["checks"][0]["ok"]
    assert "격자는 32×32칸" in rec["message"]
    assert preview["ok"] is False
    assert preview["problems"] == [rec["message"]]
    assert not pixel.material_grid(picture(64)[:, :48], SETTINGS)[1]["ok"]


def test_clean_preserves_every_texture_grain_including_wrapped_edge_pixels(material_dir):
    spec = read(material_dir / "spec.json")
    colors = ["#285428", "#3a7034", "#548c46"]
    spec["criteria"]["palette"]["colors"] = colors
    save_spec(material_dir, spec)
    status.prepare(material_dir)
    (material_dir / "02-pixel").mkdir()
    tile = picture()
    tile[..., :3] = np.array([(40, 84, 40), (58, 112, 52), (84, 140, 70)])[np.random.default_rng(7).choice(3, (16, 16), p=[0.7, 0.2, 0.1])]
    Image.fromarray(tile).save(material_dir / "02-pixel/pixel.png")
    for stage in ("01-design", "02-pixel"):
        status.finish(material_dir, stage, "done")
    assert clean.run(material_dir) == 0
    assert np.array_equal(pixel.load_rgba(material_dir / "03-clean/clean.png"), tile)


def test_clean_and_touch_never_apply_outline_rules_even_for_legacy_criteria(material_dir, monkeypatch, touch_roundtrip):
    spec = read(material_dir / "spec.json")
    spec["criteria"]["outline"] = "darkest"
    save_spec(material_dir, spec)
    status.prepare(material_dir)
    (material_dir / "02-pixel").mkdir()
    Image.fromarray(picture()).save(material_dir / "02-pixel/pixel.png")
    monkeypatch.setattr(clean, "inner_doubles", lambda *_: pytest.fail("material has no outline"))
    monkeypatch.setattr(clean, "outline_gaps", lambda *_: pytest.fail("material has no outline"))
    for stage in ("01-design", "02-pixel"):
        status.finish(material_dir, stage, "done")
    assert clean.run(material_dir) == 0
    monkeypatch.setattr(touch, "inner_doubles", lambda *_: pytest.fail("material has no outline"))
    monkeypatch.setattr(touch, "outline_gaps", lambda *_: pytest.fail("material has no outline"))
    assert touch.run(material_dir) == 0
    result = read(material_dir / "04-touch/checks.json")
    assert all(c["ok"] for c in result if c["id"] in ("fits", "alpha", "outline2px", "outlineGaps"))
    assert np.array_equal(pixel.load_rgba(material_dir / "04-touch/base.png"), picture())


def test_final_outputs_seam_scores_tiled_reviews_and_confirmation_keep_base_immutable(material_dir):
    base(material_dir)
    before = (material_dir / "04-touch/base.png").read_bytes()
    assert material.run(material_dir) == 0
    meta = read(material_dir / "material.json")
    assert {key: meta[key] for key in ("tileSize", "repeat", "variants")} == {key: SETTINGS[key] for key in ("tileSize", "repeat", "variants")}
    assert len(meta["seams"]) == 3 and all(c["ok"] for c in checks(material_dir).values())
    row = pixel.load_rgba(material_dir / "tiles.png")
    assert row.shape == (16, 48, 4)
    review = pixel.load_rgba(material_dir / "05-material/review/tiled-3x3-4x.png")
    assert review.shape == (192, 192, 4)
    assert np.array_equal(review[::4, ::4], np.tile(row[:, :16], (3, 3, 1)))
    assert (material_dir / "05-material/review/tiled-3-3x3-4x.png").exists()
    rec = status.read_status(material_dir)["steps"]["05-material"]
    assert {output["file"] for output in rec["outputs"]} == {"tiles.png", "material.json"}
    assert rec["state"] == "needs_review" and rec["inputs"] == {"04-touch/base.png": status.sha256(material_dir / "04-touch/base.png")}
    decision(material_dir, "confirm")
    assert status.prepare(material_dir)["handled"] == ["d1"]
    assert status.read_status(material_dir)["steps"]["05-material"]["state"] == "done"
    assert (material_dir / "04-touch/base.png").read_bytes() == before


@pytest.mark.parametrize("failure", ["seams", "edges", "variants", "alpha", "palette", "fits"])
def test_failed_final_checks_block_confirmation(material_dir, failure):
    row = material.make_variants(picture(), 3, COLORS)
    if failure == "seams":
        for i in range(3):
            row[:, i * 16 + 15, :3] = (160, 48, 48)
    if failure == "edges":
        row[4, 16, :3] = (160, 48, 48)
    if failure == "variants":
        row[:, 16:32] = row[:, :16]
    if failure == "alpha":
        row[5, 5, 3] = 128
    if failure == "palette":
        row[5, 5, :3] = (255, 255, 255)
    if failure == "fits":
        row = row[:15]
    base(material_dir, row)
    assert material.run(material_dir) == (1 if failure in ("alpha", "palette", "fits") else 0)
    rec = status.read_status(material_dir)["steps"]["05-material"]
    assert not next(c for c in rec["checks"] if c["id"] == failure)["ok"]
    assert rec["state"] == ("failed" if failure in ("alpha", "palette", "fits") else "needs_review")
    decision(material_dir, "confirm")
    assert status.prepare(material_dir)["next"] is None
    assert status.read_status(material_dir)["steps"]["05-material"]["state"] == rec["state"]


@pytest.mark.parametrize("reason,allowed", [(None, False), ("  ", False), ("x" * 2000, True),
                                           ("빛나는 테두리가 반복되는 의도한 무늬입니다.", True)])
def test_seam_failure_alone_can_be_confirmed_with_a_reason(material_dir, texture_tiles, reason, allowed):
    spec = read(material_dir / "spec.json")
    spec["material"]["variants"] = 1
    spec["criteria"]["palette"]["colors"] = ["#3c4046", "#b4b4b4", "#141414"]
    save_spec(material_dir, spec)
    base(material_dir, texture_tiles["bevel-rim plate"])
    before = (material_dir / "04-touch/base.png").read_bytes()
    assert material.run(material_dir) == 0
    assert [c["id"] for c in checks(material_dir).values() if not c["ok"]] == ["seams"]
    decision(material_dir, "confirm", reason=reason)
    prepared = status.prepare(material_dir)
    assert prepared["handled"] == (["d1"] if allowed else [])
    assert status.read_status(material_dir)["steps"]["05-material"]["state"] == ("done" if allowed else "needs_review")
    assert (material_dir / "04-touch/base.png").read_bytes() == before


@pytest.mark.parametrize("failure", ["fits", "palette", "alpha", "variants", "edges"])
def test_a_seam_reason_never_overrides_other_failures(material_dir, failure):
    base(material_dir)
    assert material.run(material_dir) == 0
    st = status.read_status(material_dir)
    st["steps"]["05-material"]["checks"] = [{"id": "seams", "ok": False, "severity": "fail", "detail": "이음새"},
                                               {"id": failure, "ok": False, "detail": "기준에 맞지 않음"}]
    status.write_json_atomic(material_dir / "status.json", st)
    decision(material_dir, "confirm", reason="테두리는 의도한 무늬입니다.")
    assert status.prepare(material_dir)["handled"] == []
    assert status.read_status(material_dir)["steps"]["05-material"]["state"] == "needs_review"


@pytest.mark.parametrize("failure", ["alpha", "palette", "fits"])
def test_working_tile_failures_offer_finish_redo_and_preserve_the_confirmed_picture(material_dir, failure):
    base(material_dir)
    assert material.run(material_dir) == 0
    before = (material_dir / "04-touch/base.png").read_bytes()
    tile = pixel.load_rgba(material_dir / "05-material/tiles.png")
    if failure == "alpha":
        tile[4, 4, 3] = 0
    if failure == "palette":
        tile[4, 4, :3] = 255
    if failure == "fits":
        tile = tile[:, :-1]
    Image.fromarray(tile).save(material_dir / "05-material/tiles.png")
    assert material.run(material_dir) == 1
    assert checks(material_dir)["confirmedPicture"]["ok"] and not checks(material_dir)[failure]["ok"]
    assert checks(material_dir)[failure]["detail"] in status.read_status(material_dir)["steps"]["05-material"]["message"]
    assert "마무리의 '다시 요청'" in status.prepare(material_dir)["stop"]
    assert (material_dir / "04-touch/base.png").read_bytes() == before
    assert status.read_status(material_dir)["steps"]["04-touch"]["state"] == "done"


def test_invalid_confirmed_picture_routes_back_to_pixel_review(material_dir):
    tile = picture()
    tile[4, 4, 3] = 0
    base(material_dir, tile)
    assert material.run(material_dir) == 1
    assert not checks(material_dir)["confirmedPicture"]["ok"]
    assert "빈 칸이나 반투명한 칸 1개" in status.read_status(material_dir)["steps"]["05-material"]["message"]
    assert "픽셀 그림의 '다시 요청'" in status.prepare(material_dir)["stop"]


def test_material_pixel_confirmation_blocks_holes_before_finish(material_dir):
    base(material_dir)
    status.finish(material_dir, "04-touch", "needs_review", checks=[{"id": "fits", "ok": True, "detail": "16×16px"},
                                                                 {"id": "alpha", "ok": False, "detail": "빈 칸 1개"}])
    decision(material_dir, "confirm", step="04-touch")
    assert status.prepare(material_dir)["handled"] == []
    assert status.read_status(material_dir)["steps"]["04-touch"]["state"] == "needs_review"


def test_local_fix_and_reason_redo_preserve_manual_pixels_and_earlier_steps(material_dir):
    base(material_dir)
    assert material.run(material_dir) == 0
    old = status.read_status(material_dir)["steps"]
    before = (material_dir / "04-touch/base.png").read_bytes()
    working = material_dir / "05-material/tiles.png"
    edited = pixel.load_rgba(working)
    edited[10, 10, :3] = (160, 48, 48)
    Image.fromarray(edited).save(working)
    painted = working.read_bytes()
    decision(material_dir, "fix", {"edges": ["left", "bottom"]})
    assert status.prepare(material_dir)["handled"] == ["d1"]
    assert working.read_bytes() == painted
    assert read(material_dir / "05-material/edits.json") == {"edges": ["left", "bottom"], "source": "app"}
    for step in STEPS[:-1]:
        assert status.read_status(material_dir)["steps"][step] == old[step]
    assert (material_dir / "05-material/_attempt-1/tiles.png").exists()
    assert (material_dir / "05-material/_attempt-1/material.json").exists()
    assert not (material_dir / "tiles.png").exists()
    assert material.run(material_dir) == 0
    assert (material_dir / "tiles.png").read_bytes() == painted
    decision(material_dir, "redo")
    assert status.prepare(material_dir)["next"] == "05-material"
    assert working.read_bytes() == painted
    assert read(material_dir / "05-material/edits.json")["edges"] == ["left", "bottom"]
    assert material.run(material_dir) == 0
    assert (material_dir / "04-touch/base.png").read_bytes() == before


@pytest.mark.parametrize("edits", [{}, {"edges": []}, {"edges": ["left", "left"]}, {"edges": ["centre"]},
                                  {"edges": ["left"], "grip": [0, 0]}])
def test_invalid_edge_fixes_stop_before_archiving(material_dir, edits):
    base(material_dir)
    assert material.run(material_dir) == 0
    before = (material_dir / "tiles.png").read_bytes()
    decision(material_dir, "fix", edits)
    assert status.prepare(material_dir)["next"] is None
    assert (material_dir / "tiles.png").read_bytes() == before
    assert not (material_dir / "05-material/_attempt-1").exists()
    assert not valid_fix(SETTINGS, edits)
    assert not valid_fix({**SETTINGS, "repeat": "horizontal"}, {"edges": ["top"]})


def test_confirm_rechecks_base_and_saved_view_survives_game_setting_changes(material_dir):
    status.write_json_atomic(material_dir.parent / "_game.json", {"version": 1, "view": "quarter", "tileSize": 32})
    assert status.prepare(material_dir)["next"] == "01-design"
    assert read(material_dir / "spec.json")["material"]["tileSize"] == 16
    base(material_dir)
    assert material.run(material_dir) == 0
    Image.fromarray(picture(8)).save(material_dir / "04-touch/base.png")
    decision(material_dir, "confirm")
    assert "확정할 수 없습니다" in status.prepare(material_dir)["stop"]


@pytest.mark.parametrize("shape,opaque", [((16, 16), True), ((16, 48), True), ((32, 32), True), ((16, 15), True), ((16, 16), False)])
def test_touch_checks_material_dimensions_and_full_opacity(shape, opaque):
    img = np.full((*shape, 4), (16, 16, 16, 255), np.uint8)
    if not opaque:
        img[0, 0, 3] = 0
    result = {c["id"]: c["ok"] for c in touch.material_review(None, img, {"material": SETTINGS})}
    assert result == {"fits": shape in ((16, 16), (16, 48)), "alpha": opaque}
    assert fits_check(img, SETTINGS)["ok"] == result["fits"]
    assert f"그림 {shape[1]}×{shape[0]}px" in fits_check(img, SETTINGS)["detail"]


def test_material_keeps_the_full_working_png_bytes(material_dir):
    tile = base(material_dir)
    working = material_dir / "05-material/tiles.png"
    working.parent.mkdir()
    metadata = PngImagePlugin.PngInfo()
    metadata.add_text("Aseprite", "hand-edited")
    Image.fromarray(np.tile(tile, (1, 3, 1))).save(working, pnginfo=metadata)
    original = working.read_bytes()

    assert material.run(material_dir) == 0
    assert working.read_bytes() == original
    assert (material_dir / "tiles.png").read_bytes() == original


def test_material_preserves_a_save_during_checks(material_dir, monkeypatch):
    tile = base(material_dir)
    working = material_dir / "05-material/tiles.png"
    working.parent.mkdir()
    Image.fromarray(tile).save(working)
    assert material.run(material_dir) == 0
    exported = (material_dir / "tiles.png").read_bytes()
    changed = np.tile(tile, (1, 3, 1))
    changed[2, 2, :3] = (160, 48, 48)
    check = material.picture_checks

    def save_while_checking(img, settings, colors):
        if img.shape[1] == 48:
            Image.fromarray(changed).save(working)
        return check(img, settings, colors)

    monkeypatch.setattr(material, "picture_checks", save_while_checking)
    assert material.run(material_dir) == 1
    assert np.array_equal(pixel.load_rgba(working), changed)
    assert (material_dir / "tiles.png").read_bytes() == exported


def test_material_archive_keeps_both_working_and_exported_pngs(material_dir):
    base(material_dir)
    assert material.run(material_dir) == 0
    working = material_dir / "05-material/tiles.png"
    exported = (material_dir / "tiles.png").read_bytes()
    pixels = pixel.load_rgba(working)
    pixels[2, 2, :3] = (160, 48, 48)
    Image.fromarray(pixels).save(working)
    edited = working.read_bytes()

    decision(material_dir, "redo", step="02-pixel")
    assert status.prepare(material_dir)["handled"] == ["d1"]
    archive = working.parent / "_attempt-1"
    assert (archive / "tiles.png").read_bytes() == edited
    assert (archive / "outputs/tiles.png").read_bytes() == exported


@pytest.mark.parametrize(("fit", "detail"), [(0.8484, "84.84%입니다"), (0.84999, "85.00%입니다"), (0.85, None)])
def test_material_grid_reports_colour_match_at_the_boundary(monkeypatch, fit, detail):
    monkeypatch.setattr(pixel, "block_mode", lambda *args: (picture(32), fit))
    _, grid = pixel.material_grid(picture(64), SETTINGS)
    assert grid["ok"] is (detail is None)
    if detail:
        assert detail in grid["problem"]
        assert "칸이 또렷한 견본으로 다시 요청하세요" in grid["problem"]
    else:
        assert grid["problem"] is None


@pytest.mark.parametrize(("sample", "detail"), [(picture(31), "작습니다"), (picture(64)[:, :48], "가로세로 비율")])
def test_material_grid_reports_dimensions_before_colour(sample, detail):
    _, grid = pixel.material_grid(sample, SETTINGS)
    assert not grid["ok"] and detail in grid["problem"]
    assert "85%" not in grid["problem"]
