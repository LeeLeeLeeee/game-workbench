"""Mask lookup, synthetic atlas assembly and exhaustive neighbour checks, without image generation."""
import shutil
import subprocess
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from pathlib import Path
from threading import Event

import numpy as np
import pytest
from PIL import Image, ImageFilter

import material_tile
import pixel
import status
import tileset
import tileset_edit
from kinds import finalize
from conftest import MAKE, PROP_FIXTURE, read
from tileset_samples import paint, reference_harmonize
from tileset_geometry import ISLAND, RULES, alpha_check, canvas, choose_variant, entries, island_size, mask_at, neighbour_pairs, normalize_blob, patch_positions, position, sample_mask, tile_mask, tile_size, valid_fix, valid_settings

NOW = "2026-11-05T12:00:00.000Z"
SETTINGS = {"tileSize": 16, "layout": 16, "view": "side", "upper": {"source": "words", "description": "grass"}, "lower": {"source": "words", "description": "dirt"}}
COLORS = ["#101010", "#a03030"]
STEPS = status.KIND_STEPS["tileset"][0]


def save_spec(d, settings):
    spec = read(d / "spec.json")
    spec["tileset"] = settings
    h, w = sample_mask(settings).shape
    spec["criteria"].update(grid={"cols": w, "rows": h}, outline="none", palette={"file": None, "colors": COLORS})
    status.write_json_atomic(d / "spec.json", spec)
    manifest = read(d / "requests/manifest.json")
    manifest["specSha256"] = status.sha256(d / "spec.json")
    manifest["view"] = settings["view"]
    status.write_json_atomic(d / "requests/manifest.json", manifest)


@pytest.fixture
def tileset_dir(tmp_path, monkeypatch):
    d = tmp_path / "art/make/grass_dirt"
    shutil.copytree(PROP_FIXTURE, d)
    (d / "prop-ref.png").unlink()
    spec = read(d / "spec.json")
    del spec["prop"]
    spec.update(kind="tileset", char="grass_dirt")
    status.write_json_atomic(d / "spec.json", spec)
    manifest = read(d / "requests/manifest.json")
    manifest["char"] = "grass_dirt"
    manifest["steps"][-1] = {"id": "05-tileset", "file": "requests/05-tileset.md", "gate": True, "outDir": "05-tileset"}
    (d / "requests/05-prop.md").rename(d / "requests/05-tileset.md")
    status.write_json_atomic(d / "requests/manifest.json", manifest)
    save_spec(d, SETTINGS.copy())
    status.write_json_atomic(d / "decisions.json", {"version": 1, "char": "grass_dirt", "decisions": []})
    # The real Aseprite command is covered by touch tests. Keep these geometry tests independent of the app runtime.
    monkeypatch.setattr(finalize, "build", lambda path, img, colors: Image.fromarray(img).save(path, format="PNG"))
    monkeypatch.setattr(finalize, "export", pixel.load_rgba)
    return d


def sample(settings):
    return paint(settings, (16, 16, 16, 255), (160, 48, 48, 255))


def flat_sample(settings):
    mask = sample_mask(settings)
    img = np.zeros((*mask.shape, 4), np.uint8)
    img[mask] = (16, 16, 16, 255)
    return img


def base(d, settings=SETTINGS):
    save_spec(d, settings)
    status.prepare(d, now=NOW)
    (d / "04-touch").mkdir(exist_ok=True)
    Image.fromarray(sample(settings)).save(d / "04-touch/base.png")
    for step in STEPS[:-1]:
        status.finish(d, step, "done", now=NOW)


def decide(d, kind, edits=None, step="05-tileset", reason="경계를 확인했습니다"):
    data = read(d / "decisions.json")
    dec = {"id": f"d{len(data['decisions']) + 1}", "step": step, "kind": kind, "reason": reason, "choice": None, "at": NOW}
    if edits is not None:
        dec["edits"] = edits
    data["decisions"].append(dec)
    status.write_json_atomic(d / "decisions.json", data)


def checks(d):
    return {c["id"]: c for c in status.read_status(d)["steps"]["05-tileset"]["checks"]}


@pytest.mark.parametrize("layout", [16, 47])
def test_order_is_ascending_and_island_has_every_required_mask(layout):
    s = {**SETTINGS, "layout": layout}
    masks = RULES["layouts"][str(layout)]
    assert masks == sorted(set(masks)) and len(masks) == layout
    if layout == 47:
        assert masks == sorted({normalize_blob(i) for i in range(256)})
        assert normalize_blob(170) == 0 and normalize_blob(7) == 7
    else:
        assert masks == list(range(16))
    assert [e["bitmask"] for e in entries(s)] == masks
    for i, entry in enumerate(entries(s)):
        assert entry["index"] == i and entry["atlas"] == [i % 8, i // 8]
        assert mask_at(layout, *entry["source"]) == entry["bitmask"]
    assert all(len(row) == len(ISLAND[0]) for row in ISLAND)


@pytest.mark.parametrize("layout", [16, 47])
@pytest.mark.parametrize("view", ["side", "top-down", "quarter"])
def test_extraction_uses_first_mask_occurrence_and_assembly_uses_the_lookup(layout, view):
    s = {**SETTINGS, "layout": layout, "view": view}
    img = sample(s)
    tw, th = tile_size(s)
    # Different interiors make an incorrect index/source lookup observable.
    for entry in entries(s):
        x, y = position(s, *entry["source"])
        img[y + th // 2, x + tw // 2] = (entry["index"] + 1, 40, 70, 255)
    tiles, lower = tileset.extract(img, s)
    assert len(tiles) == layout
    for entry, tile in zip(entries(s), tiles):
        x, y = position(s, *entry["source"])
        expected = img[y:y + th, x:x + tw].copy()
        expected[~tile_mask(s)] = 0
        assert np.array_equal(tile, expected)
    atlas = tileset.sheet(tiles)
    assert atlas.shape == ((layout + 7) // 8 * th, tw * 8, 4)
    assert all(np.array_equal(a, b) for a, b in zip(tiles, tileset.split(atlas, s)))
    review = tileset.assemble(tiles, lower, s)
    assert alpha_check(review, s)["ok"]
    for entry in entries(s):
        # Same mask at a second location must reuse the extracted tile, not recrop the sample.
        for y in range(island_size(s)[1]):
            for x in range(island_size(s)[0]):
                if mask_at(layout, x, y) != entry["bitmask"]:
                    continue
                px, py = position(s, x, y)
                assert np.array_equal(review[py + th // 2, px + tw // 2], tiles[entry["index"]][th // 2, tw // 2])


@pytest.mark.parametrize("layout", [16, 47])
@pytest.mark.parametrize("direction", ["right", "bottom"])
def test_neighbour_pairs_cover_real_maps_and_exclude_impossible_contacts(layout, direction):
    pairs = set(neighbour_pairs(layout, direction))
    assert len(pairs) > layout and pairs == set(neighbour_pairs(layout, direction))
    masks = RULES["layouts"][str(layout)]
    if layout == 16:
        for a, b in pairs:
            if direction == "right":
                assert bool(masks[a] & 2) == bool(masks[b] & 1)
                assert bool(masks[a] & 4) == bool(masks[b] & 8)
            else:
                assert bool(masks[a] & 8) == bool(masks[b] & 1)
                assert bool(masks[a] & 4) == bool(masks[b] & 2)
        assert len(pairs) == 64
        return
    side, opposite = (4, 64) if direction == "right" else (16, 1)
    for a, b in pairs:
        if a >= 0:
            assert bool(masks[a] & side) == (b >= 0)
        if b >= 0:
            assert bool(masks[b] & opposite) == (a >= 0)
    assert (-1, -1) in pairs and (0, 0) not in pairs
    # Independently sample maps, including raw diagonals suppressed in the blob mask.
    rng = np.random.default_rng(4)
    for _ in range(100):
        rows = [''.join(str(n) for n in row) for row in rng.integers(0, 2, (5, 5))]
        dx, dy = (1, 0) if direction == "right" else (0, 1)
        at = lambda x, y: -1 if mask_at(47, x, y, rows) is None else masks.index(mask_at(47, x, y, rows))
        assert (at(2, 2), at(2 + dx, 2 + dy)) in pairs


@pytest.mark.parametrize("layout", [16, 47])
def test_semantic_borders_match_all_compatible_neighbours(layout):
    s = {**SETTINGS, "layout": layout}
    tiles, lower = tileset.extract(flat_sample(s), s)
    for entry, tile in zip(entries(s), tiles):
        mask = entry["bitmask"]
        if layout == 16:
            corners = [bool(mask & bit) for bit in (1, 2, 4, 8)]
            def border(a, b):
                return np.array([(160, 48, 48, 255) if (a if i < 8 else b) else (16, 16, 16, 255) for i in range(16)], np.uint8)
            tile[0], tile[:, -1], tile[-1], tile[:, 0] = border(corners[0], corners[1]), border(corners[1], corners[2]), border(corners[3], corners[2]), border(corners[0], corners[3])
        else:
            for bit, ys, xs in [(1, 0, slice(1, -1)), (4, slice(1, -1), -1), (16, -1, slice(1, -1)), (64, slice(1, -1), 0)]:
                if mask & bit:
                    tile[ys, xs] = (160, 48, 48, 255)
    if layout == 16:
        lower = tiles[0]
    mismatches, count = tileset.check_neighbours(tiles, lower, s)
    assert count == len(neighbour_pairs(layout, "right")) + len(neighbour_pairs(layout, "bottom"))
    assert mismatches == []
    tiles[0][7, -1] = (255, 255, 255, 255)
    mismatches, _ = tileset.check_neighbours(tiles, lower, s)
    assert any(m["a"] == 0 and m["direction"] == "right" and m["pixels"] == 1 for m in mismatches)


@pytest.mark.parametrize("layout", [16, 47])
@pytest.mark.parametrize("size", [8, 16, 32])
def test_quarter_neighbours_check_diamond_edges_not_transparent_rectangle_edges(layout, size):
    s = {**SETTINGS, "layout": layout, "view": "quarter", "tileSize": size}
    tiles, lower = tileset.extract(flat_sample(s), s)
    assert tileset.check_neighbours(tiles, lower, s)[0] == []
    h = tile_size(s)[1]
    y = int((.5 + .5 / (int(np.ceil(h / 2))) / 2) * h)
    x = np.flatnonzero(tile_mask(s)[y])[-1]
    tiles[0][y, x] = (160, 48, 48, 255)
    mismatch = tileset.check_neighbours(tiles, lower, s)[0]
    assert any(m["a"] == 0 and m["direction"] == "right" for m in mismatch)


def test_quarter_neighbours_check_every_pixel_of_the_stair_step():
    s = {**SETTINGS, "layout": 47, "view": "quarter"}
    tiles, lower = tileset.extract(flat_sample(s), s)
    mask = tile_mask(s)
    bx, by = position(s, 1, 0)
    ax, ay = position(s, 0, 0)
    checked = 0
    for y, x in np.argwhere(mask):
        # Independently find opaque pixels touching the next tile by a horizontal or vertical step.
        touches = any(0 <= y + ay - by + dy < mask.shape[0] and 0 <= x + ax - bx + dx < mask.shape[1] and mask[y + ay - by + dy, x + ax - bx + dx]
                      for dx, dy in ((0, 0), (1, 0), (-1, 0), (0, 1), (0, -1)))
        if not touches:
            continue
        tiles[0][y, x] = (160, 48, 48, 255)
        assert any(m["a"] == 0 and m["direction"] == "right" for m in tileset.check_neighbours(tiles, lower, s)[0])
        tiles[0][y, x] = (16, 16, 16, 255)
        checked += 1
    assert checked > tile_size(s)[1] // 2


@pytest.mark.parametrize("layout,view", [(16, "side"), (47, "top-down"), (47, "quarter")])
def test_finish_exports_lookup_review_and_editable_file_then_waits_for_confirmation(tileset_dir, layout, view):
    s = {**SETTINGS, "layout": layout, "view": view}
    base(tileset_dir, s)
    before = (tileset_dir / "04-touch/base.png").read_bytes()
    assert tileset.run(tileset_dir) == 0
    assert all(c["ok"] for c in checks(tileset_dir).values())
    meta = read(tileset_dir / "tileset.json")
    assert meta["tiles"] == entries(s) and meta["mismatches"] == []
    assert meta["materials"] == {"upper": "words:grass", "lower": "words:dirt"}
    assert meta["godot"]["mode"] == ("MATCH_CORNERS" if layout == 16 else "MATCH_CORNERS_AND_SIDES")
    assert meta["godot"]["shape"] == ("ISOMETRIC" if view == "quarter" else "SQUARE")
    assert meta["godot"]["usage"] == ("dual-grid" if layout == 16 else "per-cell-terrain")
    assert meta["godot"]["layerOffset"] == ([-tile_size(s)[0] / 2, -tile_size(s)[1] / 2] if layout == 16 else [0, 0])
    expected_bits = (["TOP_CORNER", "RIGHT_CORNER", "BOTTOM_CORNER", "LEFT_CORNER"] if layout == 16 else
                     ["TOP_RIGHT_SIDE", "RIGHT_CORNER", "BOTTOM_RIGHT_SIDE", "BOTTOM_CORNER", "BOTTOM_LEFT_SIDE", "LEFT_CORNER", "TOP_LEFT_SIDE", "TOP_CORNER"])
    if view == "quarter":
        assert meta["godot"]["layout"] == "DIAMOND_DOWN"
        assert [b["name"] for b in meta["godot"]["peeringBits"]] == expected_bits
    assert meta["lower"] == ("lower.png" if layout == 47 else None)
    assert (tileset_dir / "tiles.aseprite").exists()
    assert alpha_check(pixel.load_rgba(tileset_dir / "05-tileset/review/island.png"), s)["ok"]
    waiting = status.prepare(tileset_dir)
    assert waiting["next"] is None and "확인" in waiting["stop"]
    decide(tileset_dir, "confirm")
    assert status.prepare(tileset_dir)["handled"] == ["d1"]
    assert status.read_status(tileset_dir)["steps"]["05-tileset"]["state"] == "done"
    assert (tileset_dir / "04-touch/base.png").read_bytes() == before


@pytest.mark.parametrize("layout, file", [(16, "tiles.png"), (47, "tiles.png"), (47, "lower.png")])
def test_confirmation_rejects_stale_png_and_recheck_exports_the_manual_edit(tileset_dir, layout, file):
    d = tileset_dir
    settings = {**SETTINGS, "layout": layout}
    base(d, settings)
    assert tileset.run(d) == 0
    work = d / "05-tileset" / file
    exported = d / file
    old = exported.read_bytes()
    rgba = pixel.load_rgba(work)
    # Change an interior pixel, preserving the mask verdict and the neighbours.
    y, x = 4, 4
    rgba[y, x] = (160, 48, 48, 255) if rgba[y, x, 0] == 16 else (16, 16, 16, 255)
    Image.fromarray(rgba).save(work)
    edited = work.read_bytes()
    assert edited != old
    decide(d, "confirm")
    status.prepare(d, now=NOW)
    rec = status.read_status(d)["steps"]["05-tileset"]
    assert rec["state"] == "needs_review"
    assert rec["handled"] == ["d1"]
    assert "작업 PNG가 바뀌었거나" in rec["message"]
    assert exported.read_bytes() == old

    assert tileset_edit.recheck(d) == 0
    assert work.read_bytes() == edited
    assert np.array_equal(pixel.load_rgba(exported), rgba)
    rec = status.read_status(d)["steps"]["05-tileset"]
    assert rec["workPngSha256"][file] == status.sha256(work)
    decide(d, "confirm")
    status.prepare(d, now=NOW)
    assert status.read_status(d)["steps"]["05-tileset"]["state"] == "done"


@pytest.mark.parametrize("layout, view, rotate", [(16, "quarter", 0), (47, "side", 90)])
def test_material_preview_matches_reinspection_with_fixed_expected_regions(tileset_dir, layout, view, rotate):
    d = tileset_dir
    settings = {**SETTINGS, "layout": layout, "view": view}
    base(d, settings)
    assert tileset.run(d) == 0
    work = d / "05-tileset/tiles.png"
    atlas = pixel.load_rgba(work)
    w, h = tile_size(settings)
    index = 3 if layout == 16 else 15
    x, y = index % 8 * w, index // 8 * h
    target = atlas[y:y + h, x:x + w]
    target[tileset.tile_interior(settings) & (np.indices((h, w))[1] < w // 2)] = (16, 16, 16, 255)
    Image.fromarray(atlas).save(work)
    before = tileset_edit.inspect(d, index)
    predicted = before["maskTransforms"][f"{rotate}:1:0"]
    original = next((f["spans"] for f in before["maskFailures"] if f["tile"] == index), [])
    assert before["maskTransforms"]["0:0:0"] == original
    assert predicted != original

    target[:] = tileset.oriented_tile(target, rotate, True, False).copy()
    Image.fromarray(atlas).save(work)
    after = tileset_edit.inspect(d, index)
    assert predicted == next((f["spans"] for f in after["maskFailures"] if f["tile"] == index), [])

    Image.fromarray(flat_sample(settings)).save(d / "04-touch/base.png")
    unknown = tileset_edit.inspect(d, index)
    assert unknown["masksOk"] is False
    assert unknown["maskFailures"] == []
    assert unknown["maskProblem"] == tileset.MASK_COLOURS_UNKNOWN


def test_local_tile_fix_keeps_both_working_images_and_does_not_touch_the_confirmed_sample(tileset_dir):
    base(tileset_dir, {**SETTINGS, "layout": 47})
    assert tileset.run(tileset_dir) == 0
    before = (tileset_dir / "04-touch/base.png").read_bytes()
    working, lower = tileset_dir / "05-tileset/tiles.png", tileset_dir / "05-tileset/lower.png"
    img = pixel.load_rgba(working)
    img[7, 7] = (160, 48, 48, 255)
    Image.fromarray(img).save(working)
    painted, lower_bytes = working.read_bytes(), lower.read_bytes()
    decide(tileset_dir, "fix", {"tiles": [0, 46]})
    assert status.prepare(tileset_dir)["handled"] == ["d1"]
    assert read(tileset_dir / "05-tileset/edits.json") == {"tiles": [0, 46], "source": "app"}
    assert working.read_bytes() == painted and lower.read_bytes() == lower_bytes
    assert (tileset_dir / "05-tileset/_attempt-1/tileset.json").exists()
    assert tileset.run(tileset_dir) == 0
    assert (tileset_dir / "tiles.png").read_bytes() == painted
    decide(tileset_dir, "redo")
    assert status.prepare(tileset_dir)["next"] == "05-tileset"
    assert working.read_bytes() == painted and lower.read_bytes() == lower_bytes
    assert (tileset_dir / "04-touch/base.png").read_bytes() == before
    assert not (tileset_dir / "05-tileset/edits.json").exists()


@pytest.mark.parametrize("previous_state", ["needs_review", "pending", "running"])
def test_redo_touch_archives_previous_work_and_recuts_the_confirmed_sample(tileset_dir, previous_state):
    settings = {**SETTINGS, "layout": 47}
    base(tileset_dir, settings)
    assert tileset.run(tileset_dir) == 0
    work = tileset_dir / "05-tileset"
    if previous_state == "pending":
        decide(tileset_dir, "fix", {"tiles": [0]})
        assert status.prepare(tileset_dir)["next"] == "05-tileset"
    if previous_state == "running":
        status.start(tileset_dir, "05-tileset")
    for name, color in (("tiles.png", (160, 48, 48, 255)), ("lower.png", (16, 16, 16, 255))):
        img = pixel.load_rgba(work / name)
        img[7, 7] = color
        Image.fromarray(img).save(work / name)
    status.write_json_atomic(work / "edits.json", {"tiles": [0], "source": "app"})
    files = ("tiles.png", "lower.png", "harmonize.json", "edits.json")
    previous = {name: (work / name).read_bytes() for name in files}
    outputs = {name: (tileset_dir / name).read_bytes() for name in files[:2]} if previous_state == "needs_review" else {}
    attempt = status.read_status(tileset_dir)["steps"]["05-tileset"]["attempt"]

    decide(tileset_dir, "redo", step="04-touch")
    assert status.prepare(tileset_dir)["next"] == "04-touch"
    archive = work / f"_attempt-{attempt}"
    assert (archive / "tiles.png").exists()
    assert {name: (archive / name).read_bytes() for name in files} == previous
    assert all((archive / "outputs" / name).read_bytes() == data for name, data in outputs.items())
    assert all(not (work / name).exists() for name in files)
    assert status.prepare(tileset_dir)["handled"] == []
    assert status.read_status(tileset_dir)["steps"]["05-tileset"]["attempt"] == attempt + 1

    updated = sample(settings)
    tile = entries(settings)[-1]
    x, y = position(settings, *tile["source"])
    updated[y + 7, x + 7] = (160, 48, 48, 255)
    Image.fromarray(updated).save(tileset_dir / "04-touch/base.png")
    status.finish(tileset_dir, "04-touch", "needs_review")
    decide(tileset_dir, "confirm", step="04-touch")
    assert status.prepare(tileset_dir)["next"] == "05-tileset"
    assert tileset.run(tileset_dir) == 0
    col, row = tile["atlas"]
    assert tuple(pixel.load_rgba(work / "tiles.png")[row * 16 + 7, col * 16 + 7]) == (160, 48, 48, 255)
    assert tuple(pixel.load_rgba(work / "lower.png")[7, 7]) == (160, 48, 48, 255)
    assert (work / "harmonize.json").exists() and not (work / "edits.json").exists()


def test_picking_another_design_archives_a_pending_tileset_retry(tileset_dir):
    base(tileset_dir)
    assert tileset.run(tileset_dir) == 0
    decide(tileset_dir, "fix", {"tiles": [0]})
    assert status.prepare(tileset_dir)["next"] == "05-tileset"
    work = tileset_dir / "05-tileset"
    files = ("tiles.png", "lower.png", "harmonize.json", "edits.json")
    previous = {name: (work / name).read_bytes() for name in files}
    attempt = status.read_status(tileset_dir)["steps"]["05-tileset"]["attempt"]
    choice = "01-design/design-v2.png"
    (tileset_dir / choice).parent.mkdir(exist_ok=True)
    shutil.copyfile(tileset_dir / "04-touch/base.png", tileset_dir / choice)
    decide(tileset_dir, "pick", step="01-design")
    decisions = read(tileset_dir / "decisions.json")
    decisions["decisions"][-1]["choice"] = choice
    status.write_json_atomic(tileset_dir / "decisions.json", decisions)

    assert status.prepare(tileset_dir)["next"] == "02-pixel"
    archive = work / f"_attempt-{attempt}"
    assert all((archive / name).is_file() for name in files)
    assert {name: (archive / name).read_bytes() for name in files} == previous
    assert all(not (work / name).exists() for name in files)


@pytest.mark.parametrize("check", ["fits", "palette", "alpha", "masks", "aseprite"])
def test_no_failed_final_check_can_be_overridden_by_a_reason(tileset_dir, check):
    base(tileset_dir)
    tileset.run(tileset_dir)
    st = status.read_status(tileset_dir)
    st["steps"]["05-tileset"]["checks"] = [{"id": check, "ok": False, "detail": "실패"}]
    status.write_json_atomic(tileset_dir / "status.json", st)
    decide(tileset_dir, "confirm")
    assert status.prepare(tileset_dir)["handled"] == []


@pytest.mark.parametrize("edits", [{}, {"tiles": []}, {"tiles": [0, 0]}, {"tiles": [16]}, {"tiles": [True]}, {"tiles": [0], "extra": 1}])
def test_invalid_fixes_do_not_archive_work(tileset_dir, edits):
    base(tileset_dir)
    tileset.run(tileset_dir)
    assert not valid_fix(SETTINGS, edits)
    decide(tileset_dir, "fix", edits)
    assert status.prepare(tileset_dir)["next"] is None
    assert not (tileset_dir / "05-tileset/_attempt-1").exists()


def test_invalid_sample_and_working_tiles_offer_the_correct_retry(tileset_dir):
    base(tileset_dir)
    tileset.run(tileset_dir)
    working = tileset_dir / "05-tileset/tiles.png"
    img = pixel.load_rgba(working)
    img[4, 4, 3] = 0
    Image.fromarray(img).save(working)
    assert tileset.run(tileset_dir) == 1
    assert checks(tileset_dir)["confirmedPicture"]["ok"] and not checks(tileset_dir)["alpha"]["ok"]
    assert "마무리의 '다시 요청'" in status.prepare(tileset_dir)["stop"]
    Image.fromarray(sample(SETTINGS)[:-1]).save(tileset_dir / "04-touch/base.png")
    assert tileset.run(tileset_dir) == 1
    assert not checks(tileset_dir)["confirmedPicture"]["ok"]
    assert "픽셀 그림의 '다시 요청'" in status.prepare(tileset_dir)["stop"]


def test_pixel_recovers_full_grid_and_clean_keeps_grain_without_figure_detection(tileset_dir, monkeypatch):
    s = {**SETTINGS, "layout": 47, "view": "quarter"}
    save_spec(tileset_dir, s)
    status.prepare(tileset_dir)
    (tileset_dir / "01-design").mkdir()
    img = sample(s)
    img[100, 100] = (160, 48, 48, 255)
    source = np.repeat(np.repeat(img, 3, axis=0), 3, axis=1)
    Image.fromarray(source).save(tileset_dir / "01-design/picked.png")
    status.finish(tileset_dir, "01-design", "done", [{"file": "01-design/picked.png", "label": "디자인"}])
    monkeypatch.setattr(pixel, "detect_grid", lambda _: pytest.fail("tileset grid is fixed"))
    assert pixel.run(tileset_dir) == 0
    saved = pixel.load_rgba(tileset_dir / "02-pixel/pixel.png")
    assert np.array_equal(saved, img)
    assert all(c["ok"] for c in status.read_status(tileset_dir)["steps"]["02-pixel"]["checks"])
    assert np.array_equal(pixel.load_rgba(tileset_dir / "03-clean/clean.png"), img)


def test_saved_view_is_stable_and_material_sources_are_validated(tileset_dir):
    assert valid_settings(SETTINGS)
    assert valid_settings({**SETTINGS, "upper": {"source": "asset", "name": "grass"}})
    for change in [{"tileSize": True}, {"layout": 17}, {"view": None}, {"lower": {"source": "asset", "name": "../bad"}}]:
        assert not valid_settings({**SETTINGS, **change})
    status.write_json_atomic(tileset_dir.parent / "_game.json", {"version": 1, "view": "quarter", "tileSize": 32})
    assert status.load(tileset_dir)[0]["view"] == "side"


@pytest.mark.parametrize("layout", [16, 47])
@pytest.mark.parametrize("view", ["side", "quarter"])
@pytest.mark.parametrize("grain", [.05, .25])
def test_harmonize_matches_review_probe_changes_only_edges_and_preserves_grain(layout, view, grain):
    s = {**SETTINGS, "layout": layout, "view": view}
    rng = np.random.default_rng(17)
    def colour(mask, x, y, w, h, upper, gx, gy):
        accent = rng.random() < grain
        return (48 if accent else 16, 16, 16, 255) if upper else (160, 80 if accent else 48, 48, 255)
    tiles, lower = tileset.extract(paint(s, None, None, colour), s)
    before = [t.copy() for t in tiles]
    expected, expected_lower = [t.copy() for t in tiles], lower.copy()
    changed, _ = reference_harmonize(expected, expected_lower, s)
    assert tileset.check_neighbours(tiles, lower, s)[0]
    audit = tileset.harmonize(tiles, lower, s)
    assert audit["changedPixels"] == changed > 0
    assert all(np.array_equal(a, b) for a, b in zip(tiles, expected))
    assert np.array_equal(lower, expected_lower)
    edge = np.zeros(tile_mask(s).shape, bool)
    for direction in ("right", "bottom"):
        ay, ax, by, bx = tileset.edge_pairs(s, direction)
        edge[ay, ax] = edge[by, bx] = True
    for original, tile in zip(before, tiles):
        assert np.array_equal(original[~edge], tile[~edge])
    for p in audit["pixels"]:
        assert edge[p["y"], p["x"]] and p["before"] != p["after"]
    assert tileset.check_neighbours(tiles, lower, s)[0] == []
    assert tileset.harmonize(tiles, lower, s)["changedPixels"] == 0


@pytest.mark.parametrize("layout", [16, 47])
@pytest.mark.parametrize("size", [8, 16, 24, 32])
def test_harmonize_flat_quarter_transitions_at_supported_sizes(tileset_dir, layout, size):
    s = {**SETTINGS, "layout": layout, "view": "quarter", "tileSize": size}
    base(tileset_dir, s)
    assert tileset.run(tileset_dir) == 0
    audit = read(tileset_dir / "05-tileset/harmonize.json")
    meta = read(tileset_dir / "tileset.json")
    assert meta["mismatches"] == [] and meta["harmonized"] == audit
    assert audit["changedPixels"] > 0
    assert (tileset_dir / "05-tileset/review/harmonized.png").exists()


def test_a_p5_seamless_material_with_unequal_opposite_edges_is_harmonized(tileset_dir):
    # The P5 seam gate accepts a small colour difference; it does not require copied edges.
    yy, xx = np.indices((16, 16))
    texture = np.full((16, 16, 4), (16, 16, 16, 255), np.uint8)
    texture[(xx + yy) % 4 == 0, :3] = (20, 16, 16)
    assert all(s["ok"] for s in material_tile.seam_scores(texture))
    assert not np.array_equal(texture[:, 0], texture[:, -1])
    material_dir = tileset_dir.parent / "grass"
    material_dir.mkdir()
    Image.fromarray(texture).save(material_dir / "tiles.png")
    s = {**SETTINGS, "upper": {"source": "asset", "name": "grass"}}
    base(tileset_dir, s)
    spec = read(tileset_dir / "spec.json")
    spec["criteria"]["palette"]["colors"].append("#141010")
    status.write_json_atomic(tileset_dir / "spec.json", spec)
    manifest = read(tileset_dir / "requests/manifest.json")
    manifest["specSha256"] = status.sha256(tileset_dir / "spec.json")
    status.write_json_atomic(tileset_dir / "requests/manifest.json", manifest)
    st = status.read_status(tileset_dir)
    st["manifestSha256"] = status.sha256(tileset_dir / "requests/manifest.json")
    status.write_json_atomic(tileset_dir / "status.json", st)
    img = paint(s, None, None, lambda mask, x, y, w, h, up, gx, gy: texture[y, x] if up else (160, 48, 48, 255))
    Image.fromarray(img).save(tileset_dir / "04-touch/base.png")
    assert tileset.run(tileset_dir) == 0
    assert read(tileset_dir / "tileset.json")["harmonized"]["changedPixels"] > 0


@pytest.mark.parametrize("reason,accepted", [(None, False), ("  ", False), ("가" * 2000, True), ("직접 확인했습니다", True)])
def test_hand_edit_is_not_reharmonized_and_only_neighbours_may_use_a_reason(tileset_dir, reason, accepted):
    base(tileset_dir)
    assert tileset.run(tileset_dir) == 0
    audit = read(tileset_dir / "05-tileset/harmonize.json")
    working = tileset_dir / "05-tileset/tiles.png"
    img = pixel.load_rgba(working)
    img[7, 15] = (16, 16, 16, 255)
    Image.fromarray(img).save(working)
    assert tileset.run(tileset_dir) == 1
    assert [c["id"] for c in checks(tileset_dir).values() if not c["ok"]] == ["neighbours"]
    assert np.array_equal(pixel.load_rgba(working), img)
    assert read(tileset_dir / "05-tileset/harmonize.json") == audit
    decide(tileset_dir, "confirm", reason=reason)
    assert status.prepare(tileset_dir)["handled"] == (["d1"] if accepted else [])


@pytest.mark.parametrize("layout", [16, 47])
@pytest.mark.parametrize("size", [9, 15, 17, 63])
def test_odd_quarter_tileset_is_refused_with_a_game_setting_remedy(tileset_dir, layout, size):
    s = {**SETTINGS, "view": "quarter", "layout": layout, "tileSize": size}
    assert not valid_settings(s)
    assert valid_settings({**s, "view": "side"})
    save_spec(tileset_dir, s)
    result = status.prepare(tileset_dir)
    assert result["next"] is None and "짝수" in result["stop"] and "게임 시점" in result["stop"]


@pytest.mark.parametrize("size", [(1024, 1024), (1536, 1024), (1024, 1536)])
@pytest.mark.parametrize("view", ["side", "quarter"])
def test_pixel_finds_bounded_sample_on_standard_canvases(size, view):
    s = {**SETTINGS, "layout": 47, "view": view}
    img = sample(s)
    w, h = size
    scale = min((w - 64) // img.shape[1], (h - 64) // img.shape[0])
    large = np.repeat(np.repeat(img, scale, 0), scale, 1)
    source = np.zeros((h, w, 4), np.uint8)
    x, y = (w - large.shape[1]) // 2, (h - large.shape[0]) // 2
    source[y:y + large.shape[0], x:x + large.shape[1]] = large
    logical, grid = pixel.tileset_grid(source, s)
    assert grid["ok"], grid
    assert np.array_equal(logical, img)


@pytest.mark.parametrize("size", [(1024, 1024), (1536, 1024), (1024, 1536)])
def test_pixel_finds_a_quarter_frame_on_a_distinct_opaque_background(size):
    s = {**SETTINGS, "view": "quarter"}
    img = sample(s)
    w, h = size
    scale = min((w - 64) // img.shape[1], (h - 64) // img.shape[0])
    large = Image.fromarray(img).resize((img.shape[1] * scale, img.shape[0] * scale), Image.NEAREST)
    source = Image.new("RGBA", size, "white")
    source.alpha_composite(large, ((w - large.width) // 2, (h - large.height) // 2))
    logical, grid = pixel.tileset_grid(np.array(source), s)
    assert grid["ok"], grid
    assert np.array_equal(logical, img)


@pytest.mark.parametrize("alpha", [0, 127])
def test_pixel_reports_the_alpha_cause_and_a_design_remedy(tileset_dir, alpha):
    status.prepare(tileset_dir)
    (tileset_dir / "01-design").mkdir()
    img = sample(SETTINGS)
    img[100, 100, 3] = alpha
    Image.fromarray(img).save(tileset_dir / "01-design/picked.png")
    status.finish(tileset_dir, "01-design", "done", [{"file": "01-design/picked.png", "label": "디자인"}])
    assert pixel.run(tileset_dir) == 1
    step = status.read_status(tileset_dir)["steps"]["02-pixel"]
    assert "빈 칸" in step["message"] and "디자인을 다시 요청" in step["message"] and step["cause"] == "design"
    assert any(c["id"] == "alpha" and not c["ok"] and "빈 칸" in c["detail"] for c in step["checks"])


@pytest.mark.parametrize("size,frame", [((1774, 887), (1774, 887)), ((1254, 1254), (1197, 643))])
def test_design_preview_aligns_a_nonstandard_diamond_and_keeps_the_raw_candidate(tileset_dir, size, frame):
    from PIL import ImageFilter

    s = {**SETTINGS, "tileSize": 32, "view": "quarter"}
    save_spec(tileset_dir, s)
    status.prepare(tileset_dir)
    out = tileset_dir / "01-design"
    out.mkdir()
    original = "01-design/design-v1.png"
    source = Image.fromarray(sample(s))
    alpha = source.getchannel("A").filter(ImageFilter.MaxFilter(3))
    expanded = Image.new("RGBA", source.size, (160, 48, 48, 255))
    expanded.paste(source, mask=source.getchannel("A"))
    expanded.putalpha(alpha)
    picture = Image.new("RGBA", size)
    picture.paste(expanded.resize(frame, Image.Resampling.NEAREST),
                  ((size[0] - frame[0]) // 2, (size[1] - frame[1]) // 2))
    picture.save(tileset_dir / original)
    before = status.sha256(tileset_dir / original)

    assert pixel.preview(tileset_dir, original) == 0
    report = read(out / "design-v1.preview.json")
    assert report["ok"], report
    assert status.sha256(tileset_dir / original) == before
    record = read(out / "design-v1.postprocess.json")
    assert record["source"]["sha256"] == before and record["source"]["size"] == list(size)
    normalized = tileset_dir / record["output"]["file"]
    assert status.sha256(normalized) == record["output"]["sha256"]
    assert Image.open(normalized).size == tuple(record["output"]["size"])
    assert record["command"].endswith(f"--preview {original}")
    assert read(out / "checks.json") == report["checks"]
    assert all(c["candidate"] == original for c in report["checks"])
    assert not (tileset_dir / "02-pixel").exists()

    status.finish(tileset_dir, "01-design", "done", [{"file": original, "label": "디자인"}])
    assert pixel.run(tileset_dir) == 0
    placed = pixel.load_rgba(tileset_dir / "02-pixel/pixel.png")
    recorded = np.asarray(Image.open(normalized).resize(source.size, Image.Resampling.NEAREST))
    assert np.array_equal(placed, pixel.to_palette(recorded, COLORS))
    if size == frame:
        assert np.array_equal(placed, sample(s))


def test_design_preview_keeps_standard_diamonds_and_reports_a_real_hole(tileset_dir):
    s = {**SETTINGS, "tileSize": 32, "view": "quarter"}
    save_spec(tileset_dir, s)
    status.prepare(tileset_dir)
    out = tileset_dir / "01-design"
    out.mkdir()
    good = Image.fromarray(sample(s))
    w, h = good.size
    good.resize((w * 4, h * 4), Image.Resampling.NEAREST).save(out / "good.png")
    assert pixel.preview(tileset_dir, "01-design/good.png") == 0
    good_report = read(out / "good.preview.json")
    assert good_report["ok"] and good_report["block"] == [4.0, 4.0]
    assert not (out / "good.postprocess.json").exists()

    broken = pixel.load_rgba(out / "good.png")
    broken[400:420, 800:820, 3] = 0
    broken = Image.fromarray(broken).resize((1774, 887), Image.Resampling.NEAREST)
    broken.save(out / "broken.png")
    assert pixel.preview(tileset_dir, "01-design/broken.png") == 0
    report = read(out / "broken.preview.json")
    assert not report["ok"] and not (out / "broken.postprocess.json").exists()
    alpha = next(c for c in report["checks"] if c["id"] == "alpha")
    assert alpha["candidate"] == "01-design/broken.png" and not alpha["ok"] and "빈 칸" in alpha["detail"]
    assert alpha["issues"] and all(type(issue["tile"]) is int for issue in alpha["issues"])
    assert "어긋났" not in alpha["detail"] and "면 안 빈 칸" in alpha["detail"]
    assert read(out / "checks.json") == good_report["checks"] + report["checks"]


def test_design_preview_counts_a_hole_smaller_than_a_cell(tileset_dir):
    """A few transparent pixels in one cell vanish on the logical grid; the count is the source's (2026-12-07 review)."""
    s = {**SETTINGS, "tileSize": 32, "view": "quarter"}
    save_spec(tileset_dir, s)
    status.prepare(tileset_dir)
    out = tileset_dir / "01-design"
    out.mkdir()
    picture = np.asarray(Image.fromarray(sample(s)).resize((canvas(s)[0] * 4, canvas(s)[1] * 4), Image.Resampling.NEAREST)).copy()
    picture[400:402, 800:802, 3] = 0
    Image.fromarray(picture).save(out / "design-v1.png")

    assert pixel.preview(tileset_dir, "01-design/design-v1.png") == 0
    alpha = next(c for c in read(out / "design-v1.preview.json")["checks"] if c["id"] == "alpha")
    assert not alpha["ok"] and alpha["issues"]
    assert alpha["detail"].startswith("원본 견본의 면 안에 빈 곳이 있습니다(빈 곳이 있는 칸 1개).")


def test_design_preview_does_not_read_a_lowered_patch_as_narrower(tileset_dir):
    """Moved down, the patch's widest row is lower: comparing rows at one height read it as 14 cells narrower."""
    s = {**SETTINGS, "tileSize": 32, "layout": 47, "view": "quarter", "variantPatch": True}
    save_spec(tileset_dir, s)
    status.prepare(tileset_dir)
    out = tileset_dir / "01-design"
    out.mkdir()
    picture = flat_sample(s)
    width = canvas(s)[0]
    picture[4:, width:] = picture[:-4, width:].copy()
    picture[:4, width:] = 0
    Image.fromarray(picture).resize((picture.shape[1] * 4, picture.shape[0] * 4), Image.Resampling.NEAREST).save(out / "design-v1.png")

    assert pixel.preview(tileset_dir, "01-design/design-v1.png") == 0
    alpha = next(c for c in read(out / "design-v1.preview.json")["checks"] if c["id"] == "alpha")
    assert not alpha["ok"]
    assert "오른쪽 견본이 참조보다 아래로 4칸 밀림 (" in alpha["detail"] and "섬이 참조보다" not in alpha["detail"]


def test_design_preview_names_a_narrow_island_instead_of_empty_cells(tileset_dir):
    """1차 쿼터뷰: an island drawn narrower than the frame failed as empty cells and was taken for an alpha problem."""
    s = {**SETTINGS, "tileSize": 32, "layout": 47, "view": "quarter", "variantPatch": True}
    save_spec(tileset_dir, s)
    status.prepare(tileset_dir)
    out = tileset_dir / "01-design"
    out.mkdir()
    picture = flat_sample(s)
    width, height = canvas(s)
    narrow = Image.fromarray(picture[:, :width]).resize((width - 4, height), Image.Resampling.NEAREST)
    picture[:, :width] = 0
    picture[:, :width - 4] = np.asarray(narrow)
    picture[..., 3] = np.where(picture[..., 3] > 0, 252, 0)
    Image.fromarray(picture).resize((picture.shape[1] * 4, picture.shape[0] * 4), Image.Resampling.NEAREST).save(out / "design-v1.png")

    assert pixel.preview(tileset_dir, "01-design/design-v1.png") == 0
    report = read(out / "design-v1.preview.json")
    alpha = next(c for c in report["checks"] if c["id"] == "alpha")
    assert not report["ok"] and not alpha["ok"]
    assert "섬이 참조보다 왼쪽으로 2칸 밀림, 가로 4칸 좁음" in alpha["detail"]
    assert "오른쪽 견본" not in alpha["detail"] and "투명도 문제가 아닙니다" in alpha["detail"]
    assert alpha["detail"].endswith(pixel.MISFIT_ACTION) and report["problems"] == [alpha["detail"]]


def test_recheck_design_promotes_a_fixed_tileset_candidate_of_a_failed_try(tileset_dir):
    s = {**SETTINGS, "tileSize": 32, "view": "quarter"}
    save_spec(tileset_dir, s)
    status.prepare(tileset_dir)
    out = tileset_dir / "01-design"
    out.mkdir()
    design = out / "design-v1.png"
    hole = sample(s)
    hole[100:110, 200:210, 3] = 0
    Image.fromarray(hole).resize((hole.shape[1] * 4, hole.shape[0] * 4), Image.Resampling.NEAREST).save(design)
    status.finish(tileset_dir, "01-design", "failed", message="견본 면에 빈 칸")
    attempt = status.read_status(tileset_dir)["steps"]["01-design"]["attempt"]

    assert pixel.recheck_design(tileset_dir, attempt).startswith("통과한 후보가 없습니다. ")
    assert status.read_status(tileset_dir)["steps"]["01-design"]["state"] == "failed"

    Image.fromarray(sample(s)).resize((hole.shape[1] * 4, hole.shape[0] * 4), Image.Resampling.NEAREST).save(design)
    assert pixel.recheck_design(tileset_dir, attempt) == "후보 1장 통과. 계속할 후보를 고르세요."
    step = status.read_status(tileset_dir)["steps"]["01-design"]
    assert step["state"] == "needs_review" and step["attempt"] == attempt and step["candidates"] == ["01-design/design-v1.png"]
    assert step["checks"] and all(check["ok"] for check in step["checks"])
    with pytest.raises(status.Stop):
        pixel.recheck_design(tileset_dir, attempt)


def test_recheck_design_keeps_visual_exclusions_and_reads_past_a_broken_file(tileset_dir):
    """2026-12-07 review: the recheck rewrote checks.json from the dry runs alone and listed a candidate the agent had
    excluded by eye; one unreadable PNG stopped the whole recheck."""
    s = {**SETTINGS, "tileSize": 32, "view": "quarter"}
    save_spec(tileset_dir, s)
    status.prepare(tileset_dir)
    out = tileset_dir / "01-design"
    out.mkdir()
    good = Image.fromarray(sample(s)).resize((canvas(s)[0] * 4, canvas(s)[1] * 4), Image.Resampling.NEAREST)
    good.save(out / "design-v1.png")
    (out / "design-v2.png").write_bytes(b"not a png")
    exclusion = {"id": "visualExclusion", "ok": False, "candidate": "01-design/design-v1.png", "detail": "참조와 재질 경계가 다릅니다."}
    status.write_json_atomic(out / "checks.json", [exclusion])
    status.finish(tileset_dir, "01-design", "failed", message="그림 판단으로 제외")
    attempt = status.read_status(tileset_dir)["steps"]["01-design"]["attempt"]

    assert pixel.recheck_design(tileset_dir, attempt) == (
        "자동 검사를 통과한 후보 1장은 그림 판단으로 제외돼 있습니다. 후보의 「이대로 쓰기」로 직접 고를 수 있습니다.")
    assert status.read_status(tileset_dir)["steps"]["01-design"]["state"] == "failed"
    checks = read(out / "checks.json")
    assert exclusion in checks
    broken = [c for c in checks if c["candidate"] == "01-design/design-v2.png"]
    assert [c["id"] for c in broken] == ["preview"] and not broken[0]["ok"] and "읽을 수 없습니다" in broken[0]["detail"]

    good.save(out / "design-v3.png")
    assert pixel.recheck_design(tileset_dir, attempt) == "후보 1장 통과. 계속할 후보를 고르세요."
    step = status.read_status(tileset_dir)["steps"]["01-design"]
    assert step["state"] == "needs_review" and step["candidates"] == ["01-design/design-v3.png"]
    assert exclusion in read(out / "checks.json")


@pytest.fixture
def off_size_design(tileset_dir):
    settings = {**SETTINGS, "tileSize": 32, "view": "quarter"}
    save_spec(tileset_dir, settings)
    status.prepare(tileset_dir)
    design = tileset_dir / "01-design/design-v1.png"
    design.parent.mkdir()
    source = Image.fromarray(sample(settings))
    source.putalpha(source.getchannel("A").filter(ImageFilter.MinFilter(3)))
    source.resize((1774, 887), Image.Resampling.NEAREST).save(design)
    return design


@pytest.mark.parametrize("trim,one_side", [(4, False), (6, False), (6, True)])
def test_design_preview_limits_edge_fill_to_one_cell(tileset_dir, off_size_design, trim, one_side):
    settings = read(tileset_dir / "spec.json")["tileset"]
    source = Image.fromarray(sample(settings)).resize((1774, 887), Image.Resampling.NEAREST)
    original_alpha = source.getchannel("A")
    trimmed = original_alpha.filter(ImageFilter.MinFilter(2 * trim + 1))
    if one_side:
        original_alpha.paste(trimmed.crop((0, 0, source.width // 2, source.height // 2)), (0, 0))
        trimmed = original_alpha
    source.putalpha(trimmed)
    source.save(off_size_design)
    before = status.sha256(off_size_design)

    assert pixel.preview(tileset_dir, off_size_design.relative_to(tileset_dir)) == 0
    report = read(off_size_design.with_suffix(".preview.json"))
    alpha = next(c for c in report["checks"] if c["id"] == "alpha")
    assert status.sha256(off_size_design) == before
    status.finish(tileset_dir, "01-design", "done",
                  [{"file": off_size_design.relative_to(tileset_dir).as_posix(), "label": "디자인"}])
    if trim == 6:
        assert not report["ok"], report
        assert not alpha["ok"] and "한 칸" in alpha["detail"] and alpha["issues"]
        sides = "왼쪽 위" if one_side else "왼쪽 위, 오른쪽 위, 왼쪽 아래, 오른쪽 아래"
        assert f"원본 견본의 {sides} 가장자리가 한 칸 넘게 비었습니다(빈 칸 " in alpha["detail"]
        assert pixel.run(tileset_dir) == 1
        step = status.read_status(tileset_dir)["steps"]["02-pixel"]
        assert step["cause"] == "design"
        assert step["checks"] == [{key: value for key, value in alpha.items() if key != "candidate"}]
        assert not off_size_design.with_suffix(".postprocess.json").exists()
        assert not off_size_design.with_suffix(".normalized.png").exists()
        return
    assert report["ok"], report
    assert pixel.run(tileset_dir) == 0
    record = read(off_size_design.with_suffix(".postprocess.json"))
    assert f"{record['filledCells']}칸 채움" in alpha["detail"]
    assert f"{record['clippedCells']}칸 잘라냄" in alpha["detail"]


@pytest.mark.parametrize("prior_record", ["edited", "missing", "invalid"])
def test_design_preview_preserves_previous_normalized_images(tileset_dir, off_size_design, prior_record):
    candidate = off_size_design.relative_to(tileset_dir)
    sidecar = off_size_design.with_suffix(".postprocess.json")
    assert pixel.preview(tileset_dir, candidate) == 0
    first = read(sidecar)["output"]
    saved = tileset_dir / first["file"]
    assert pixel.preview(tileset_dir, candidate) == 0
    assert read(sidecar)["output"] == first

    if prior_record == "edited":
        with Image.open(saved) as image:
            edited = image.copy()
        edited.putpixel((832, 416), (255, 0, 255, 255))
        edited.save(saved)
    elif prior_record == "missing":
        sidecar.unlink()
    else:
        sidecar.write_text("{", encoding="utf-8")
    preserved = status.sha256(saved)
    assert pixel.preview(tileset_dir, candidate) == 0
    assert status.sha256(saved) == preserved
    latest = read(sidecar)["output"]
    assert latest["file"] != first["file"]
    assert latest["sha256"] == status.sha256(tileset_dir / latest["file"])
    assert pixel.preview(tileset_dir, candidate) == 0
    assert read(sidecar)["output"] == latest


@pytest.mark.parametrize("defect", ["thin-hole", "open-slit", "edge-hole"])
def test_design_preview_rejects_full_resolution_alpha_defects(tileset_dir, off_size_design, defect):
    settings = read(tileset_dir / "spec.json")["tileset"]
    source = Image.fromarray(sample(settings))
    if defect == "edge-hole":
        source.putpixel((114, 48), (0, 0, 0, 0))
    img = np.array(source.resize((1774, 887), Image.Resampling.NEAREST))
    if defect == "thin-hole":
        img[365:520, 873:876, 3] = 0
    if defect == "open-slit":
        img[:330, 873:876, 3] = 0
    Image.fromarray(img).save(off_size_design)

    assert pixel.preview(tileset_dir, off_size_design.relative_to(tileset_dir)) == 0
    report = read(off_size_design.with_suffix(".preview.json"))
    assert not report["ok"], report
    assert not off_size_design.with_suffix(".postprocess.json").exists()
    alpha = next(c for c in report["checks"] if c["id"] == "alpha")
    assert not alpha["ok"] and alpha["issues"]


def test_design_normalization_ignores_rgb_in_fully_transparent_pixels(tileset_dir, off_size_design):
    candidate = off_size_design.relative_to(tileset_dir)
    other = candidate.with_name("design-v2.png")
    img = pixel.load_rgba(off_size_design)
    img[img[..., 3] == 0, :3] = (0, 0, 0)
    Image.fromarray(img).save(off_size_design)
    img[img[..., 3] == 0, :3] = (255, 0, 255)
    Image.fromarray(img).save(tileset_dir / other)

    for name in (candidate, other):
        assert pixel.preview(tileset_dir, name) == 0
        assert read(tileset_dir / name.with_suffix(".preview.json"))["ok"]
    first, second = [read(tileset_dir / name.with_suffix(".postprocess.json")) for name in (candidate, other)]
    assert first["filledCells"] and first["filledCells"] == second["filledCells"]
    assert first["output"]["sha256"] == second["output"]["sha256"]
    expected_alpha = sample_mask(read(tileset_dir / "spec.json")["tileset"])
    normalized = pixel.load_rgba(tileset_dir / first["output"]["file"])[::4, ::4]
    assert np.array_equal(normalized[..., 3] == 255, expected_alpha)
    assert np.isin(normalized[expected_alpha, 0], [16, 160]).all()


def test_pixel_run_records_postprocess_without_a_preview(tileset_dir, off_size_design):
    candidate = off_size_design.relative_to(tileset_dir)
    source_hash = status.sha256(off_size_design)
    status.finish(tileset_dir, "01-design", "done", [{"file": candidate.as_posix(), "label": "디자인"}])
    assert pixel.run(tileset_dir) == 0
    sidecar = off_size_design.with_suffix(".postprocess.json")
    assert sidecar.is_file()
    record = read(sidecar)
    assert record["source"] == {"file": candidate.as_posix(), "sha256": source_hash, "size": [1774, 887]}
    assert status.sha256(off_size_design) == source_hash
    assert record["output"]["sha256"] == status.sha256(tileset_dir / record["output"]["file"])
    assert record["command"].endswith(str(tileset_dir.resolve()))
    grid = read(tileset_dir / "02-pixel/grid.json")
    assert grid["postprocess"] == record


def test_overlapping_design_previews_keep_both_candidates_in_checks(tileset_dir, monkeypatch):
    status.prepare(tileset_dir)
    directory = tileset_dir / "01-design"
    directory.mkdir()
    a, b = "01-design/design-v1.png", "01-design/design-v2.png"
    for name in (a, b):
        Image.fromarray(sample(SETTINGS)).save(tileset_dir / name)
    checks_file = directory / "checks.json"
    status.write_json_atomic(checks_file, [])
    a_ready = Event()
    b_ready = Event()
    b_saved = Event()
    write_json = status.write_json_atomic
    convert = pixel.convert

    def convert_then_signal(*args, **kwargs):
        result = convert(*args, **kwargs)
        if a_ready.is_set():
            b_ready.set()
        return result

    def delay_first_write(path, data):
        if Path(path) == checks_file and data[-1]["candidate"] == a:
            a_ready.set()
            assert b_ready.wait(5)
            b_saved.wait(0.5)
        write_json(path, data)
        if Path(path) == checks_file and data[-1]["candidate"] == b:
            b_saved.set()

    monkeypatch.setattr(status, "write_json_atomic", delay_first_write)
    monkeypatch.setattr(pixel, "convert", convert_then_signal)
    with ThreadPoolExecutor(max_workers=2) as pool:
        first = pool.submit(pixel.preview, tileset_dir, a)
        assert a_ready.wait(5)
        second = pool.submit(pixel.preview, tileset_dir, b)
        assert first.result(timeout=5) == second.result(timeout=5) == 0
    expected = [read((tileset_dir / name).with_suffix(".preview.json"))["checks"] for name in (a, b)]
    assert sorted(read(checks_file), key=lambda c: c["candidate"]) == expected[0] + expected[1]


@pytest.mark.parametrize("view", ["side", "quarter"])
def test_near_opaque_design_alpha_reads_as_opaque(tileset_dir, view):
    """image_gen's 252-253 on the face and 1-2 outside the diamond: 0/255 at 128 before the grid, as for characters."""
    s = {**SETTINGS, "view": view}
    save_spec(tileset_dir, s)
    status.prepare(tileset_dir)
    (tileset_dir / "01-design").mkdir()
    img = sample(s)
    noisy = img.copy()
    noisy[..., 3] = np.where(img[..., 3] > 0, 252, 2)
    noisy[100, 100, 3] = 128
    Image.fromarray(noisy).save(tileset_dir / "01-design/picked.png")
    status.finish(tileset_dir, "01-design", "done", [{"file": "01-design/picked.png", "label": "디자인"}])
    assert pixel.run(tileset_dir) == 0, status.read_status(tileset_dir)["steps"]["02-pixel"]
    assert np.array_equal(pixel.load_rgba(tileset_dir / "02-pixel/pixel.png"), img)


def test_pixel_explains_empty_and_wrong_shape_samples():
    s = {**SETTINGS, "view": "quarter"}
    for source, message in [(np.zeros((1024, 1024, 4), np.uint8), "영역을 찾지"),
                            (np.full((1024, 1024, 4), (16, 16, 16, 255), np.uint8), "영역을 찾지")]:
        _, grid = pixel.tileset_grid(source, s)
        assert not grid["ok"] and message in grid["problem"] and "다시 요청" in grid["problem"]


@pytest.mark.parametrize("layout", [16, 47])
@pytest.mark.parametrize("view", ["side", "quarter"])
def test_masks_reject_a_one_colour_sample_and_wrong_corner_or_side(tileset_dir, layout, view):
    s = {**SETTINGS, "layout": layout, "view": view}
    tiles, lower = tileset.extract(flat_sample(s), s)
    assert not tileset.masks_check(tiles, lower, s, tileset_dir)["ok"]
    tiles, lower = tileset.extract(sample(s), s)
    tileset.harmonize(tiles, lower, s)
    assert tileset.masks_check(tiles, lower, s, tileset_dir)["ok"]
    # Replace a mixed tile's interior by lower material; keep its edges intact.
    edge = tile_mask(s).copy()
    for direction in ("right", "bottom"):
        ay, ax, by, bx = tileset.edge_pairs(s, direction)
        edge[ay, ax] = edge[by, bx] = False
    tiles[1][edge] = (160, 48, 48, 255)
    assert not tileset.masks_check(tiles, lower, s, tileset_dir)["ok"]


@pytest.mark.parametrize("layout", [16, 47])
def test_masks_uses_shades_in_the_confirmed_sample_and_records_wrong_colours(tileset_dir, layout):
    s = {**SETTINGS, "layout": layout, "upper": {"source": "asset", "name": "mine_rock"},
         "lower": {"source": "asset", "name": "mine_floor"}}
    base(tileset_dir, s)
    for name, colour in (("mine_rock", (150, 138, 124, 255)), ("mine_floor", (11, 10, 12, 255))):
        registered = tileset_dir.parent / name
        registered.mkdir()
        Image.new("RGBA", (16, 16), colour).save(registered / "tiles.png")
    rock_shade, floor_shade = (53, 48, 47, 255), (117, 108, 97, 255)
    confirmed = paint(s, rock_shade, floor_shade)
    Image.fromarray(confirmed).save(tileset_dir / "04-touch/base.png")
    tiles, lower = tileset.extract(confirmed, s)
    tileset.harmonize(tiles, lower, s)
    assert tileset.masks_check(tiles, lower, s, tileset_dir)["ok"]

    tiles[1][1:-1, 1:-1] = floor_shade
    assert tileset.check_neighbours(tiles, lower, s)[0] == []
    check = tileset.masks_check(tiles, lower, s, tileset_dir)
    assert not check["ok"]
    assert check["issues"] == [{"tile": 1, "color": "#756c61", "material": "lower"}]


@pytest.mark.parametrize("view", ["side", "quarter"])
def test_masks_check_the_separate_lower_tile_interior(tileset_dir, view):
    s = {**SETTINGS, "layout": 47, "view": view}
    base(tileset_dir, s)
    tiles, lower = tileset.extract(sample(s), s)
    tileset.harmonize(tiles, lower, s)
    interior = tile_mask(s).copy()
    for direction in ("right", "bottom"):
        ay, ax, by, bx = tileset.edge_pairs(s, direction)
        interior[ay, ax] = interior[by, bx] = False
    lower[interior] = (16, 16, 16, 255)
    assert tileset.check_neighbours(tiles, lower, s)[0] == []
    check = tileset.masks_check(tiles, lower, s, tileset_dir)
    assert not check["ok"] and "아래 바탕" in check["detail"]
    assert check["issues"] == [{"tile": -1, "color": "#101010", "material": "upper"}]


def test_masks_keeps_one_colour_material_distinct_when_the_other_uses_a_few_pixels_of_it(tileset_dir):
    settings = {**SETTINGS, "layout": 47}
    base(tileset_dir, settings)
    img = sample(settings)
    x, y = position(settings, *entries(settings)[-1]["source"])
    img[y + 7, x + 7] = (160, 48, 48, 255)
    Image.fromarray(img).save(tileset_dir / "04-touch/base.png")
    tiles, lower = tileset.extract(img, settings)
    assert tileset.masks_check(tiles, lower, settings, tileset_dir)["ok"]


@pytest.mark.parametrize("layout", [16, 47])
def test_masks_uses_the_relative_share_of_colours_found_in_both_materials(tileset_dir, layout):
    settings = {**SETTINGS, "layout": layout, "tileSize": 32}
    base(tileset_dir, settings)
    rock, crack, tunnel, ember = (150, 138, 124, 255), (42, 30, 23, 255), (11, 10, 12, 255), (198, 106, 49, 255)
    img = paint(settings, rock, tunnel)
    w, h = tile_size(settings)
    cols, rows = island_size(settings)
    full = entries(settings)[-1]["bitmask"]
    empty = 0 if layout == 16 else None
    for y in range(rows):
        for x in range(cols):
            bitmask = mask_at(layout, x, y)
            px, py = position(settings, x, y)
            tile = img[py:py + h, px:px + w]
            if bitmask == full:
                tile[2:9, 2:30] = crack
                tile[10, 10] = tunnel
            if bitmask == empty:
                tile[10, 10] = crack
                tile[11, 11] = ember
    Image.fromarray(img).save(tileset_dir / "04-touch/base.png")
    tiles, lower = tileset.extract(img, settings)

    assert tileset.masks_check(tiles, lower, settings, tileset_dir)["ok"]
    tiles[-1][1:10, 23:31] = tunnel
    result = tileset.masks_check(tiles, lower, settings, tileset_dir)
    assert not result["ok"]
    assert result["issues"] == [{"tile": layout - 1, "color": "#0b0a0c", "material": "lower"}]


def test_aseprite_only_failure_has_its_own_message_and_nonzero_exit(tileset_dir, monkeypatch):
    base(tileset_dir)
    assert tileset.run(tileset_dir) == 0
    passed = checks(tileset_dir)["aseprite"]["detail"]
    def missing(*args):
        raise FileNotFoundError("aseprite")
    monkeypatch.setattr(finalize, "build", missing)
    assert tileset.run(tileset_dir) == 1
    assert [c["id"] for c in checks(tileset_dir).values() if not c["ok"]] == ["aseprite"]
    assert checks(tileset_dir)["aseprite"]["detail"] != passed
    stop = status.prepare(tileset_dir)["stop"]
    assert "편집" in stop and "타일을" not in stop and "경계" not in stop


def test_sixteen_lower_is_derived_from_the_current_working_tile_on_every_run(tileset_dir):
    base(tileset_dir)
    assert tileset.run(tileset_dir) == 0
    working = tileset_dir / "05-tileset/tiles.png"
    img = pixel.load_rgba(working)
    img[7, 7] = (16, 16, 16, 255)
    Image.fromarray(img).save(working)
    assert tileset.run(tileset_dir) == 0
    assert np.array_equal(pixel.load_rgba(tileset_dir / "lower.png"), img[:16, :16])


def test_finishing_reports_changed_lower_without_publishing_stale_results(tileset_dir, monkeypatch):
    base(tileset_dir, {**SETTINGS, "layout": 47})
    assert tileset.run(tileset_dir) == 0
    working = tileset_dir / "05-tileset/lower.png"
    output = tileset_dir / "lower.png"
    before = output.read_bytes()
    manual = pixel.load_rgba(working)
    manual[7, 7] = (16, 16, 16, 255) if manual[7, 7, 0] == 160 else (160, 48, 48, 255)
    check_neighbours = tileset.check_neighbours

    def save_while_checking(*args):
        Image.fromarray(manual).save(working)
        return check_neighbours(*args)

    monkeypatch.setattr(tileset, "check_neighbours", save_while_checking)
    assert tileset.run(tileset_dir) == 1
    assert np.array_equal(pixel.load_rgba(working), manual)
    assert output.read_bytes() == before
    step = status.read_status(tileset_dir)["steps"]["05-tileset"]
    assert step["state"] == "failed" and step["cause"] == "tool"
    assert "lower.png" in step["message"]


def test_finishing_checks_for_changes_after_encoding_the_derived_lower(tileset_dir, monkeypatch):
    base(tileset_dir)
    assert tileset.run(tileset_dir) == 0
    atlas = tileset_dir / "05-tileset/tiles.png"
    lower = tileset_dir / "05-tileset/lower.png"
    img = pixel.load_rgba(atlas)
    img[7, 7] = (16, 16, 16, 255)
    Image.fromarray(img).save(atlas)
    manual = pixel.load_rgba(lower)
    manual[8, 8] = (16, 16, 16, 255)
    save = Image.Image.save

    def save_while_encoding(image, fp, *args, **kwargs):
        if isinstance(fp, BytesIO) and image.size == (16, 16):
            save(Image.fromarray(manual), lower)
        return save(image, fp, *args, **kwargs)

    monkeypatch.setattr(Image.Image, "save", save_while_encoding)
    assert tileset.run(tileset_dir) == 1
    assert np.array_equal(pixel.load_rgba(lower), manual)


def test_fortyseven_lower_can_be_marked_for_a_fix(tileset_dir):
    s = {**SETTINGS, "layout": 47}
    base(tileset_dir, s)
    assert tileset.run(tileset_dir) == 0
    assert valid_fix(s, {"tiles": [-1]}) and not valid_fix(SETTINGS, {"tiles": [-1]})
    decide(tileset_dir, "fix", {"tiles": [-1]})
    assert status.prepare(tileset_dir)["handled"] == ["d1"]
    assert read(tileset_dir / "05-tileset/edits.json")["tiles"] == [-1]


@pytest.mark.skipif(not shutil.which("zsh"), reason="gen.sh is a zsh script")
def test_generation_wrapper_attaches_the_island_and_both_material_tiles(tileset_dir, tmp_path):
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    # A stub captures the invocation; this test never calls an image generator.
    (bin_dir / "codex").write_text('#!/bin/sh\nprintf "%s\\n" "$@" > "$GEN_ARGS"\ncp "$GEN_IMAGE" design-v1.png\n')
    (bin_dir / "codex").chmod(0o755)
    img = tmp_path / "generated.png"
    Image.fromarray(sample(SETTINGS)).save(img)
    references = ["tileset-ref.png", "upper-ref.png", "lower-ref.png"]
    for name in references:
        shutil.copy(img, tileset_dir / name)
    prompt = "Create ONE island sample. Fill square tiles completely; keep diamond corners transparent.\n"
    (tileset_dir / "requests/01-design.md").write_text(f"```text\n{prompt}```\n")
    args = tmp_path / "args.txt"
    env = {"PATH": f"{bin_dir}:/usr/bin:/bin", "GEN_IMAGE": str(img), "GEN_ARGS": str(args)}
    out = subprocess.run(["zsh", str(MAKE / "gen.sh"), str(tileset_dir), "design-v1"], env=env, capture_output=True, text=True)
    assert out.returncode == 0, out.stdout + out.stderr
    rec = read(tileset_dir / "01-design/design-v1.json")
    assert rec["prompt"] == prompt
    assert rec["references"] == [str(tileset_dir / name) for name in references]
    invocation = args.read_text()
    assert invocation.splitlines().count("-i") == 3
    assert "follow the prompt's tile footprint and opacity rules" in invocation
    assert "request a transparent background" not in invocation


@pytest.mark.parametrize(("count", "expected"), [
    (0, [1]), (1, [3, 2]), (2, [3, 1, 1]), (3, [9, 2, 2, 2]), (4, [6, 1, 1, 1, 1]),
])
def test_new_variants_default_to_sixty_percent_base(tmp_path, count, expected):
    tile = np.zeros((2, 4, 4), np.uint8)
    variants = {"upper": [tile] * count, "lower": []}
    strip = np.zeros((2, 4 * count, 4), np.uint8)
    assert tileset.variant_metadata(tmp_path, variants, strip)["weights"] == {"upper": expected, "lower": [1]}


@pytest.mark.parametrize("layout", [16, 47])
def test_finish_exports_distinct_pure_tiles_with_base_edges_and_saves_weights(tileset_dir, layout):
    d = tileset_dir
    settings = {**SETTINGS, "layout": layout, "view": "quarter"}
    if layout == 47:
        settings["variantPatch"] = True
    base(d, settings)
    w, h = tile_size(settings)
    img = np.zeros((*sample_mask(settings).shape, 4), np.uint8)
    island = sample(settings)
    img[:island.shape[0], :island.shape[1]] = island
    pure = {side: [] for side in ("upper", "lower")}
    for y in range(island_size(settings)[1]):
        for x in range(island_size(settings)[0]):
            mask = mask_at(layout, x, y)
            if mask == 15 and layout == 16:
                pure["upper"].append(position(settings, x, y))
            if mask == (0 if layout == 16 else None):
                pure["lower"].append(position(settings, x, y))
    if layout == 47:
        patch = list(patch_positions(settings))
        pure["upper"] = [patch[i] for i in (5, 6, 9, 10)]
        for x, y in patch:
            img[y:y + h, x:x + w][tile_mask(settings)] = (16, 16, 16, 255)
    for side, color in (("upper", (160, 48, 48, 255)), ("lower", (16, 16, 16, 255))):
        for i, (x, y) in enumerate(pure[side][-3:]):
            part = img[y:y + h, x:x + w]
            # Two different interior marks. The third repeats the second.
            for cy, cx in np.argwhere(tileset.tile_interior(settings))[min(i, 1) * 4:][:4]:
                part[cy, cx] = color
    Image.fromarray(img).save(d / "04-touch/base.png")
    assert tileset.run(d) == 0
    data = read(d / "tileset.json")["variants"]
    assert data == {"file": "variants.png", "upper": 2, "lower": 2,
                    "weights": {"upper": [3, 1, 1], "lower": [3, 1, 1]}}
    strip = pixel.load_rgba(d / "variants.png")
    atlas = pixel.load_rgba(d / "tiles.png")
    index = layout - 1
    upper = atlas[index // 8 * h:index // 8 * h + h, index % 8 * w:index % 8 * w + w]
    lower = pixel.load_rgba(d / "lower.png")
    interior = tileset.tile_interior(settings)
    for i, plain in enumerate((upper, upper, lower, lower)):
        tile = strip[:, i * w:(i + 1) * w]
        np.testing.assert_array_equal(tile[~interior], plain[~interior])
        assert np.any(tile[interior] != plain[interior])
    attempt = status.read_status(d)["steps"]["05-tileset"]["attempt"]
    edit = {"attempt": attempt, "expected": data["weights"], "weights": {"upper": [0, 2, 1], "lower": [1, 0, 1]}}
    tileset.save_weights(d, edit)
    assert read(d / "tileset.json")["variants"]["weights"] == edit["weights"]
    upper_tiles, lower_tiles = np.split(strip, 2, axis=1)
    variants = {"upper": np.split(upper_tiles, 2, axis=1), "lower": np.split(lower_tiles, 2, axis=1)}
    assert tileset.variant_metadata(d / "05-tileset", variants, strip)["weights"] == edit["weights"]
    with pytest.raises(status.Stop, match="저장된 비율이 바뀌었습니다"):
        tileset.save_weights(d, edit)


def test_consecutive_seeds_choose_independent_patterns():
    weights = [1] * 5
    patterns = [[choose_variant(seed, x, y, weights) for y in range(12) for x in range(16)]
                for seed in (1, 2, 3)]
    for a, b in ((0, 1), (0, 2), (1, 2)):
        same = sum(left == right for left, right in zip(patterns[a], patterns[b])) / 192
        assert abs(same - 1 / len(weights)) < 0.08


def test_variants_preserve_seams_when_the_interior_changes_color(tmp_path):
    w, h = tile_size(SETTINGS)
    base_color = (16, 16, 16, 255)
    base_tile = np.empty((h, w, 4), np.uint8)
    base_tile[:] = base_color
    sample = np.empty((*sample_mask(SETTINGS).shape, 4), np.uint8)
    sample[:] = base_color
    candidate = np.empty_like(base_tile)
    candidate[:] = (160, 48, 48, 255)
    Image.fromarray(candidate).save(tmp_path / "lower-variants.png")
    variants, error = tileset.extra_tiles(sample, [base_tile], base_tile, SETTINGS, tmp_path, COLORS)

    assert error is None
    assert len(variants["lower"]) == 1 and not variants["upper"]
    interior = tileset.tile_interior(SETTINGS)
    variant = variants["lower"][0]
    np.testing.assert_array_equal(variant[interior], candidate[interior])
    np.testing.assert_array_equal(variant[~interior], base_tile[~interior])
