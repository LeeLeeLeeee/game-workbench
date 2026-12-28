"""Synthetic maps: colour classification, P6 tile conventions, prop placement and local fixes."""
import hashlib
import json
import shutil
import subprocess
import sys
import tracemalloc
from pathlib import Path

import numpy as np
import pytest
from PIL import Image, ImageDraw, ImageFilter

import decisions as make_decisions
import map as map_tool
import map_geometry as geom
import map_terrain
import pixel
import status
from request_check import spec_matches
from conftest import PROP_FIXTURE, read
from layer47.cases import baseline_cases, cover, draw, expected_cases, inputs, motion_cases, pair
from map_geometry import apply_fix, blob_mask, canvas, classify, colour_map, corner_position, position, render_ground, render_preview, valid_fix, valid_layout, valid_settings
from map_walls import exit_sprites, piece_for, wall_sprites
from tileset_geometry import RULES, entries, tile_mask, tile_size

NOW = "2026-11-05T12:00:00.000Z"
SETTINGS = {"size": [8, 8], "tileSize": 16, "view": "side", "tilesets": [], "props": [], "description": "마을 숲길"}
TERRAINS = [{"id": "grass", "name": "풀", "color": "#205020"}, {"id": "dirt", "name": "흙", "color": "#805030"}]


def render(s, terrain, terrains, sets, placements, props):
    ground, missing, junctions = render_ground(s, terrain, terrains, sets)
    preview, geometry = render_preview(s, ground, placements, props)
    return preview, geometry, missing, junctions


@pytest.fixture
def map_dir(tmp_path):
    d = tmp_path / "art/make/village"
    shutil.copytree(PROP_FIXTURE, d)
    (d / "prop-ref.png").unlink()
    spec = read(d / "spec.json")
    del spec["prop"]
    spec.update(kind="map", char="village", map=SETTINGS.copy())
    spec["criteria"].update(grid={"cols": 8, "rows": 8}, outline="none", palette={"file": None, "colors": [t["color"] for t in TERRAINS]})
    status.write_json_atomic(d / "spec.json", spec)
    manifest = read(d / "requests/manifest.json")
    manifest.update(char="village", specSha256=status.sha256(d / "spec.json"), view="side")
    manifest["steps"] = [{"id": step, "file": f"requests/{step}.md", "outDir": step, "gate": step != "02-pixel"} for step in status.ROOM_STEPS[0]]
    status.write_json_atomic(d / "requests/manifest.json", manifest)
    status.write_json_atomic(d / "decisions.json", {"version": 1, "char": "village", "decisions": []})
    return d


def settings(d, s):
    spec = read(d / "spec.json")
    spec["map"] = s
    spec["criteria"]["grid"] = dict(zip(("cols", "rows"), s["size"]))
    status.write_json_atomic(d / "spec.json", spec)
    manifest = read(d / "requests/manifest.json")
    manifest.update(specSha256=status.sha256(d / "spec.json"), view=s["view"])
    status.write_json_atomic(d / "requests/manifest.json", manifest)


def prepare_pixel_design(d, image=None):
    status.prepare(d)
    design = d / "01-design/design.png"
    design.parent.mkdir(exist_ok=True)
    if image is None:
        image = Image.new("RGBA", (128, 128), "#205020")
    image.save(design)
    status.finish(d, "01-design", "done", [{"file": "01-design/design.png", "label": "디자인"}])
    return design


def base(d):
    status.prepare(d, now=NOW)
    (d / "02-pixel").mkdir(exist_ok=True)
    Image.new("RGBA", (8, 8), "#205020").save(d / "02-pixel/pixel.png")
    status.finish(d, "01-design", "done", now=NOW)
    # A legacy room completed before the app stored terrain.json.
    st = status.read_status(d)
    st["steps"]["02-pixel"].update(state="done", endedAt=NOW)
    status.save(d, st, NOW)


def decide(d, kind, edits=None, step="05-map", **extra):
    decisions = read(d / "decisions.json")
    dec = {"id": f"d{len(decisions['decisions']) + 1}", "step": step, "kind": kind, "reason": "길과 나무를 수정", "choice": None, "at": NOW, **extra}
    if edits is not None:
        dec["edits"] = edits
    decisions["decisions"].append(dec)
    status.write_json_atomic(d / "decisions.json", decisions)


def start_doodle_editable_map(d):
    manifest_path = d / "requests/manifest.json"
    manifest = read(manifest_path)
    manifest["roomDoodleEditable"] = True
    shutil.copy(d / "spec.json", d / "requests/map-spec.json")
    status.write_json_atomic(manifest_path, manifest)
    status.prepare(d, now=NOW)
    return manifest


@pytest.mark.parametrize("with_draft", [False, True])
def test_map_unchanged_draft_pointer_still_requires_the_original_spec_bytes(map_dir, with_draft):
    d = map_dir
    path = d / "spec.json"
    spec = read(path)
    if with_draft:
        spec["roomDoodle"] = write_draft_revision(d)
        status.write_json_atomic(path, spec)
        manifest = read(d / "requests/manifest.json")
        manifest["specSha256"] = status.sha256(path)
        status.write_json_atomic(d / "requests/manifest.json", manifest)
    manifest = start_doodle_editable_map(d)
    path.write_text(json.dumps(spec), encoding="utf-8")
    assert not spec_matches(d, spec, manifest)
    if with_draft:
        spec.pop("roomDoodle")
        status.write_json_atomic(path, spec)
        assert spec_matches(d, spec, manifest)
        (d / ".room-doodle/rev-2.json").unlink()
        assert not spec_matches(d, spec, manifest)


def write_draft_revision(d):
    draft_path = d / ".room-doodle/rev-2.json"
    draft_path.parent.mkdir(exist_ok=True)
    status.write_json_atomic(draft_path, {"version": 1, "revision": 2, "cells": []})
    return {"revision": 2, "sha256": status.sha256(draft_path)}


def test_map_changed_draft_pointer_requires_a_matching_revision_file(map_dir):
    d = map_dir
    manifest = start_doodle_editable_map(d)
    spec = read(d / "spec.json")
    draft = write_draft_revision(d)
    for invalid in (None, {"revision": 0, "sha256": "bad"},
                    {**draft, "sha256": "1" * 64}, {**draft, "revision": 3}):
        changed = {**spec, "roomDoodle": invalid}
        status.write_json_atomic(d / "spec.json", changed)
        assert not spec_matches(d, changed, manifest)
    changed = {**spec, "roomDoodle": draft}
    status.write_json_atomic(d / "spec.json", changed)
    assert spec_matches(d, changed, manifest)
    status.write_json_atomic(d / ".room-doodle/rev-2.json", {"version": 1, "revision": 1})
    assert not spec_matches(d, changed, manifest)
    changed["roomDoodle"]["sha256"] = status.sha256(d / ".room-doodle/rev-2.json")
    status.write_json_atomic(d / "spec.json", changed)
    assert not spec_matches(d, changed, manifest)


def test_map_redo_accepts_only_the_pinned_manifest_and_draft_pointer_change(map_dir):
    d = map_dir
    manifest_path = d / "requests/manifest.json"
    manifest = start_doodle_editable_map(d)
    st = status.read_status(d)
    st["steps"]["01-design"].update(state="needs_review", candidates=["01-design/design-v1.png"])
    status.save(d, st, NOW)

    spec = read(d / "spec.json")
    draft = write_draft_revision(d)
    status.write_json_atomic(d / "spec.json", {**spec, "roomDoodle": draft})
    manifest["roomDoodleDraft"] = draft
    status.write_json_atomic(manifest_path, manifest)
    assert "status.json" in status.prepare(d, now=NOW)["stop"]
    decide(d, "redo", step="01-design", roomDoodleManifestSha256=status.sha256(manifest_path))
    status.write_json_atomic(d / "spec.json", {**spec, "roomDoodle": draft, "styleRef": "other"})
    assert "기준이 바뀌었습니다" in status.prepare(d, now=NOW)["stop"]
    status.write_json_atomic(d / "spec.json", {**spec, "roomDoodle": draft})
    status.prepare(d, now=NOW)
    final = status.read_status(d)
    assert final["manifestSha256"] == status.sha256(manifest_path)
    assert final["steps"]["01-design"]["handled"] == ["d1"]
    assert final["steps"]["02-pixel"]["state"] == "pending"


def synthetic_set(layout=16, view="side", upper="grass", lower="dirt", size=16):
    s = {**SETTINGS, "view": view, "tileSize": size}
    w, h = tile_size(s)
    mask = tile_mask(s)
    tiles = {}
    for i, bits in enumerate(RULES["layouts"][str(layout)]):
        a = np.zeros((h, w, 4), np.uint8)
        a[mask] = (i + 20, 100, 40, 255)
        tiles[bits] = Image.fromarray(a)
    lower_img = Image.new("RGBA", (w, h), "#805030") if layout == 47 else tiles[0]
    return {"layout": layout, "upper": upper, "lower": lower, "tiles": tiles, "lowerImage": lower_img}


def finished_tileset(d, name, layout=16, upper="grass", lower="dirt"):
    path = d.parent / name
    path.mkdir()
    ts = {"tileSize": 16, "view": "side", "layout": layout, "upper": {"source": "asset", "name": upper}, "lower": {"source": "asset", "name": lower}}
    status.write_json_atomic(path / "spec.json", {"kind": "tileset", "tileset": ts})
    status.write_json_atomic(path / "status.json", {"steps": {"05-tileset": {"state": "done"}}})
    status.write_json_atomic(path / "tileset.json", {"version": 1, **ts, "tileWidth": 16, "tileHeight": 16, "columns": 8, "tiles": entries(ts), "pairs": 128, "mismatches": []})
    resource = synthetic_set(layout, upper=upper, lower=lower)
    atlas = Image.new("RGBA", (128, ((layout + 7) // 8) * 16))
    for i, image in enumerate(resource["tiles"].values()):
        atlas.alpha_composite(image, (i % 8 * 16, i // 8 * 16))
    atlas.save(path / "tiles.png")
    resource["lowerImage"].save(path / "lower.png")



def install_motion(registered, meta):
    motion_dir = registered / "motion"
    motion_dir.mkdir()
    for part in ("tiles", "lower"):
        first = Image.open(registered / (part + ".png")).convert("RGBA")
        sheet = Image.new("RGBA", (first.width, first.height * 4))
        sheet.paste(first, (0, 0))
        for k in range(1, 4):
            layer = np.array(first)
            layer[:, :, 1][layer[:, :, 3] > 0] += k
            sheet.paste(Image.fromarray(layer), (0, first.height * k))
        sheet.save(motion_dir / (part + ".png"))
    motion = {"version": 1, "side": "lower", "cuts": 4, "durations": [80, 100, 120, 140],
              "files": {"tiles": "motion/tiles.png", "lower": "motion/lower.png"}}
    status.write_json_atomic(registered / "tileset.json", {**meta, "motion": motion})
    return motion


@pytest.mark.parametrize("design_background", [False, True], ids=["plain", "design-background"])
def test_registered_motion_bakes_and_cleans_up_without_changing_the_still_map(map_dir, design_background):
    name = "ground"
    settings(map_dir, {**SETTINGS, "view": "top-down", "tilesets": [name]})
    finished_tileset(map_dir, name)
    maker = map_dir.parent / name
    meta = read(maker / "tileset.json")
    meta.update(view="top-down", materials={"upper": "asset:grass", "lower": "asset:dirt"})
    spec = read(maker / "spec.json")
    spec["tileset"]["view"] = "top-down"
    status.write_json_atomic(maker / "spec.json", spec)
    status.write_json_atomic(maker / "tileset.json", meta)
    base(map_dir)
    if design_background:
        prepare_pixel_design(map_dir)
        status.write_json_atomic(map_dir / "02-pixel/terrain.json", {
            "version": 1, "classifiedTileset": name, "designBackground": True,
            "terrains": [{**terrain, "id": f"asset:{terrain['id']}"} for terrain in TERRAINS],
            "terrain": [["asset:dirt"] * 8 for _ in range(8)],
        })
    assert map_tool.run(map_dir, no_props=True) == 0
    ground = map_dir / "map-ground.png"
    output = map_dir / "map.json"
    still_ground, still_output = ground.read_bytes(), output.read_bytes()

    registered = map_dir.parents[2] / "assets/characters" / name
    registered.parent.mkdir(parents=True)
    maker.rename(registered)
    motion = install_motion(registered, meta)
    decide(map_dir, "redo")
    assert map_tool.run(map_dir, no_props=True) == 0

    baked = map_dir / "map-ground-motion.png"
    map_output = read(output)
    assert ground.read_bytes() == still_ground
    if design_background:
        assert map_output["pictures"][0]["id"] == "design-background"
    assert map_output["ground"]["motion"]["groups"][0]["durations"] == motion["durations"]
    with Image.open(baked) as atlas:
        assert atlas.mode == "RGBA" and atlas.width == 64
    files = ("tileset.json", "tiles.png", "motion/tiles.png", "motion/lower.png")
    assert map_output["materialRevisions"]["tilesets"] == {
        name: map_tool.material_revision([status.sha256(registered / file) for file in files])
    }
    assert read(map_dir / "05-map/placement.json")["ground"] == map_output["ground"]
    assert any(entry["file"] == baked.name for entry in status.read_status(map_dir)["steps"]["05-map"]["outputs"])

    status.write_json_atomic(registered / "tileset.json", meta)
    decide(map_dir, "redo")
    assert map_tool.run(map_dir, no_props=True) == 0
    assert ground.read_bytes() == still_ground
    assert output.read_bytes() == still_output
    assert not baked.exists()


@pytest.mark.parametrize("damage", ["missing", "corrupt"])
def test_bakes_static_ground_when_a_linked_motion_strip_is_unreadable(map_dir, damage):
    settings(map_dir, {**SETTINGS, "view": "top-down", "tilesets": ["water"]})
    finished_tileset(map_dir, "water")
    registered = map_dir.parents[2] / "assets/characters/water"
    registered.parent.mkdir(parents=True)
    (map_dir.parent / "water").rename(registered)
    meta = read(registered / "tileset.json")
    meta.update(view="top-down", materials={"upper": "asset:grass", "lower": "asset:dirt"})
    install_motion(registered, meta)
    base(map_dir)
    assert map_tool.run(map_dir, no_props=True) == 0
    still = (map_dir / "map-ground.png").read_bytes()
    strip = registered / "motion/lower.png"
    if damage == "missing":
        strip.unlink()
    else:
        strip.write_bytes(b"broken PNG")
    decide(map_dir, "redo")
    assert map_tool.run(map_dir, no_props=True) == 0
    assert (map_dir / "map-ground.png").read_bytes() == still
    assert "motion" not in read(map_dir / "map.json")["ground"]
    assert not (map_dir / "map-ground-motion.png").exists()


def test_mixed_room_records_the_hand_edited_registered_tileset_hash(map_dir):
    settings(map_dir, {**SETTINGS, "view": "top-down", "tilesets": ["ground", "water"]})
    finished_tileset(map_dir, "ground")
    finished_tileset(map_dir, "water", lower="water")
    root = map_dir.parents[2] / "assets/characters"
    for name in ("ground", "water"):
        maker = map_dir.parent / name
        registered = root / name
        spec = read(maker / "spec.json")
        spec["tileset"]["view"] = "top-down"
        status.write_json_atomic(maker / "spec.json", spec)
        meta = read(maker / "tileset.json")
        meta.update(view="top-down", materials={"upper": "asset:grass", "lower": "asset:" + ("dirt" if name == "ground" else "water")})
        status.write_json_atomic(maker / "tileset.json", meta)
        shutil.copytree(maker, registered)
        if name == "water":
            install_motion(registered, meta)
            shutil.rmtree(maker)
        else:
            with Image.open(registered / "tiles.png") as image:
                image.putpixel((0, 0), (9, 8, 7, 255))
                image.save(registered / "tiles.png")
    base(map_dir)
    assert map_tool.run(map_dir, no_props=True) == 0
    hashes = read(map_dir / "map.json")["materialRevisions"]["tilesets"]
    assert hashes["ground"] == map_tool.material_revision([
        status.sha256(root / "ground" / file) for file in ("tileset.json", "tiles.png")
    ])


def default_placement(prop):
    from prop_geometry import canvas
    w, h = canvas(prop)
    top = prop["heightAllowance"] * prop["tileSize"]
    return {"footprint": prop["footprint"], "tileSize": prop["tileSize"], "anchor": [w // 2, h],
            "collision": {"x": 0, "y": top, "width": w, "height": h - top}}


def finished_prop(d, view="side"):
    from prop_geometry import canvas
    path = d.parent / "tree"
    path.mkdir()
    prop = {"footprint": [1, 1], "heightAllowance": 1, "tileSize": 16, "view": view, "shadow": False}
    status.write_json_atomic(path / "spec.json", {"kind": "prop", "prop": prop})
    status.write_json_atomic(path / "status.json", {"steps": {"05-prop": {"state": "done"}}})
    status.write_json_atomic(path / "prop.json", default_placement(prop))
    Image.new("RGBA", tuple(canvas(prop)), "red").save(path / "tree.png")


def test_room_brightness_reaches_the_game_map(map_dir):
    base(map_dir)
    assert map_tool.run(map_dir, no_props=True) == 0
    placement = read(map_dir / "05-map/placement.json")
    status.write_json_atomic(map_dir / "05-map/placement.json", {**placement, "brightness": 55})
    decide(map_dir, "redo")
    status.prepare(map_dir)

    assert map_tool.run(map_dir, no_props=True) == 0
    assert read(map_dir / "map.json")["brightness"] == 55
    assert read(map_dir / "05-map/placement.json")["brightness"] == 55


def test_campfire_stays_when_the_room_picture_is_made_again(map_dir):
    base(map_dir)
    assert map_tool.run(map_dir, no_props=True) == 0
    assert "rest" not in read(map_dir / "map.json")
    placement = read(map_dir / "05-map/placement.json")
    status.write_json_atomic(map_dir / "05-map/placement.json", {**placement, "rest": [48, 64]})
    decide(map_dir, "redo")
    status.prepare(map_dir)

    assert map_tool.run(map_dir, no_props=True) == 0
    assert read(map_dir / "map.json")["rest"] == [48, 64]
    assert read(map_dir / "05-map/placement.json")["rest"] == [48, 64]


def test_editor_only_choices_stay_when_the_room_picture_is_made_again(map_dir):
    base(map_dir)
    assert map_tool.run(map_dir, no_props=True) == 0
    path = map_dir / "05-map/placement.json"
    placement = read(path)
    kept = placement["terrains"][0]["id"]
    details = {"hidden": [{"tileset": "ground", "terrain": kept, "place": "inside", "at": [1, 1]}],
               "pinned": [{"tileset": "ground", "terrain": kept, "piece": "stone", "at": [2, 1]}]}
    editor = {"unusedWallSets": ["old_wall"], "nextOrder": 7, "resizeChanges": [{"added": [2, 0], "anchor": [0, 0]}],
              "doodleApplied": {"ref": {"revision": 1}, "manifestSha256": "0" * 64, "pass": [], "exits": []}}
    # The app cannot open a room whose decoration names a terrain the room no longer has.
    gone = {"tileset": "ground", "terrain": "gone", "place": "inside", "at": [3, 1]}
    status.write_json_atomic(path, {**placement, **editor, "terrainDetailEdits": {**details, "hidden": [*details["hidden"], gone]}})
    decide(map_dir, "redo")
    status.prepare(map_dir)

    assert map_tool.run(map_dir, no_props=True) == 0
    work, output = read(path), read(map_dir / "map.json")
    assert work["terrainDetailEdits"] == output["terrainDetailEdits"] == details
    assert {key: work.get(key) for key in editor} == editor
    assert not editor.keys() & output.keys()


def test_room_saved_in_the_editor_while_the_pictures_are_written_is_kept(map_dir, monkeypatch):
    base(map_dir)
    assert map_tool.run(map_dir, no_props=True) == 0
    path = map_dir / "05-map/placement.json"
    decide(map_dir, "redo")
    write = map_tool.write_png_atomic

    def save_meanwhile(file, image):
        write(file, image)
        if file.name == "map-preview.png":
            status.write_json_atomic(path, {**read(path), "seed": 77})

    monkeypatch.setattr(map_tool, "write_png_atomic", save_meanwhile)
    assert map_tool.run(map_dir) != 0
    assert read(path)["seed"] == 77
    monkeypatch.setattr(map_tool, "write_png_atomic", write)
    decide(map_dir, "redo")
    status.prepare(map_dir)
    assert map_tool.run(map_dir) == 0
    assert read(path)["seed"] == read(map_dir / "map.json")["seed"] == 77


def test_tileset_taken_out_of_the_room_stays_out_when_the_picture_is_made_again(map_dir):
    finished_tileset(map_dir, "ground")
    settings(map_dir, {**SETTINGS, "tilesets": ["ground"]})
    base(map_dir)
    assert map_tool.run(map_dir, no_props=True) == 0
    path = map_dir / "05-map/placement.json"
    placement = read(path)
    assert [link["name"] for link in placement["tilesets"]] == ["ground"]
    status.write_json_atomic(path, {**placement, "tilesets": [], "unusedTilesets": ["ground"]})
    decide(map_dir, "redo")
    status.prepare(map_dir)

    assert map_tool.run(map_dir, no_props=True) == 0
    assert read(path)["unusedTilesets"] == ["ground"]
    assert read(path)["tilesets"] == read(map_dir / "map.json")["tilesets"] == []


@pytest.mark.parametrize("low", [True, False, None])
def test_quarter_front_wall_preference_survives_redo_before_painting_walls(map_dir, low):
    settings(map_dir, {**SETTINGS, "view": "quarter"})
    base(map_dir)
    assert map_tool.run(map_dir, no_props=True) == 0
    path = map_dir / "05-map/placement.json"
    draft = read(path)
    assert draft.pop("lowFrontWalls") is True
    assert draft.pop("brightOutside") is True
    if low is not None:
        draft["lowFrontWalls"] = low
        draft["brightOutside"] = low
    status.write_json_atomic(path, draft)
    decide(map_dir, "redo")
    status.prepare(map_dir)
    assert map_tool.run(map_dir, no_props=True) == 0
    assert read(map_dir / "map.json").get("lowFrontWalls") is low
    assert read(path).get("lowFrontWalls") is low
    assert read(path).get("brightOutside") is low
    assert read(map_dir / "map.json").get("brightOutside") is low


def test_quarter_map_ignores_legacy_shadow_data(map_dir):
    settings(map_dir, {**SETTINGS, "view": "quarter"})
    base(map_dir)
    assert map_tool.run(map_dir, no_props=True) == 0
    path = map_dir / "05-map/placement.json"
    output = map_dir / "map.json"
    preview = (map_dir / "map-preview.png").read_bytes()
    shadows = {"shadowPalette": ["#101820"], "wallShades": [{"set": "old", "at": [1, 1], "piece": 2}]}
    maker_shadows = {**shadows, "shadowPalette": ["#202830"]}
    status.write_json_atomic(path, {**read(path), **shadows})
    status.write_json_atomic(output, {**read(output), **maker_shadows})
    status.write_json_atomic(map_dir / ".map-output.json", {"version": 1, "sha256": hashlib.sha256(output.read_bytes()).hexdigest()})
    decide(map_dir, "redo")
    assert map_tool.run(map_dir, no_props=True) == 0
    for file, original in ((path, shadows), (output, maker_shadows)):
        rewritten = read(file)
        assert map_tool.json_bytes({key: rewritten[key] for key in original}) == map_tool.json_bytes(original)
    assert (map_dir / "map-preview.png").read_bytes() == preview


@pytest.mark.parametrize("source", ["work", "maker", "game"])
def test_unknown_map_version_keeps_files_byte_for_byte(map_dir, source, capsys):
    base(map_dir)
    assert map_tool.run(map_dir, no_props=True) == 0
    capsys.readouterr()
    installed = map_dir.parents[2] / "assets/characters/village/map.json"
    layout = map_dir / "05-map/placement.json"
    output = map_dir / "map.json"
    path = {"work": layout, "maker": output, "game": installed}[source]
    newer = {**read(layout if source == "work" else output), "version": 4, "heights": [[1]], "exits": [{"id": "east", "cell": [7, 0]}]}
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(newer, indent=4) + "\n", encoding="utf-8")
    decide(map_dir, "redo")
    paths = [map_dir / name for name in ("status.json", "05-map/placement.json", "map.json", "map-ground.png", "map-preview.png")]
    if source == "game":
        paths.append(installed)
    before = [path.read_bytes() for path in paths]
    assert map_tool.run(map_dir, no_props=True) == 1
    guidance = "이 방 형식을 지원하는 최신 Workbench로 업데이트한 뒤 방을 다시 여세요."
    message = capsys.readouterr().out
    assert "지원하지 않는 맵 형식(4판)" in message
    assert guidance in message
    assert [path.read_bytes() for path in paths] == before

    stop = status.prepare(map_dir)["stop"]
    assert "지원하지 않는 맵 형식(4판)" in stop
    assert guidance in stop
    assert [path.read_bytes() for path in paths] == before


def test_side_terrain_defaults_block_ground_that_also_reaches_the_ceiling():
    terrains = [
        {"id": "rock", "name": "갯바위"},
        {"id": "mist", "name": "안개"},
        {"id": "ledge", "name": "발판", "pass": "platform"},
    ]
    grid = [["rock"] * 8] + [["rock", *(["mist"] * 6), "rock"] for _ in range(6)]
    grid.append(["rock", "mist", "ledge", "rock", "rock", "rock", "rock", "rock"])

    styles = map_terrain.suggested_styles(SETTINGS, {"terrains": terrains, "terrain": grid})

    assert {style["id"]: style["pass"] for style in styles} == {
        "rock": "block", "mist": "walk", "ledge": "platform",
    }


@pytest.mark.parametrize("ground_rows", [4, 5])
def test_side_terrain_defaults_block_ground_covering_half_or_more(ground_rows):
    terrains = [{"id": "rock", "name": "바위"}, {"id": "sky", "name": "하늘"}]
    grid = [["sky"] * 8 for _ in range(8 - ground_rows)] + [["rock"] * 8 for _ in range(ground_rows)]

    styles = map_terrain.suggested_styles(SETTINGS, {"terrains": terrains, "terrain": grid})

    assert {style["id"]: style["pass"] for style in styles} == {"rock": "block", "sky": "walk"}


@pytest.mark.parametrize(("column", "passage"), [(0, "block"), (3, "walk")])
def test_side_terrain_defaults_for_background_column(column, passage):
    terrains = [{"id": "rock", "name": "바위"}, {"id": "sky", "name": "하늘"}, {"id": "fall", "name": "폭포"}]
    grid = [[material] * column + ["fall"] + [material] * (7 - column) for material in ["sky"] * 6 + ["rock"] * 2]

    styles = map_terrain.suggested_styles(SETTINGS, {"terrains": terrains, "terrain": grid})

    assert {style["id"]: style["pass"] for style in styles} == {"rock": "block", "sky": "walk", "fall": passage}


def test_classification_uses_nearest_rgb_and_stable_ties():
    source = Image.fromarray(np.array([[(33, 79, 33), (130, 81, 48), (80, 80, 40)]], np.uint8))
    assert classify(source, TERRAINS) == [["grass", "dirt", "grass"]]


@pytest.mark.parametrize("view", ["side", "top-down", "quarter"])
def test_colour_map_has_exactly_one_opaque_palette_pixel_per_tile(view):
    s = {**SETTINGS, "view": view}
    image = Image.new("RGBA", canvas(s))
    tile = np.zeros((*tile_mask(s).shape, 4), np.uint8)
    tile[tile_mask(s)] = (33, 79, 33, 255)
    for y in range(8):
        for x in range(8):
            image.alpha_composite(Image.fromarray(tile), position(s, x, y))
    result, _ = colour_map(np.array(image), s, [t["color"] for t in TERRAINS])
    assert result.size == (8, 8) and result.getextrema()[3] == (255, 255)
    assert result.getpixel((0, 0)) == (32, 80, 32, 255)


@pytest.mark.parametrize("s", [{**SETTINGS, "size": [7, 8]}, {**SETTINGS, "size": [8, 129]}, {**SETTINGS, "size": [True, 8]}, {**SETTINGS, "view": "quarter", "tileSize": 15}, {**SETTINGS, "tilesets": ["../bad"]}, {**SETTINGS, "props": ["tree", "tree"]}])
def test_invalid_settings_are_refused(s):
    assert not valid_settings(s)


def corner_mask(terrain, x, y, upper):
    # P6 corners are NW=1 NE=2 SE=4 SW=8, around the corner at x,y.
    return sum(bit for dx, dy, bit in ((-1, -1, 1), (0, -1, 2), (0, 0, 4), (-1, 0, 8)) if geom.cell(terrain, x + dx, y + dy) == upper)


def test_blob_and_dual_grid_masks_follow_p6():
    terrain = [["dirt"] * 3 for _ in range(3)]
    terrain[1][1] = terrain[0][1] = terrain[1][2] = "grass"
    assert blob_mask(terrain, 1, 1) == 5  # N + E; NE is lower, so no diagonal.
    terrain[0][2] = "grass"
    assert blob_mask(terrain, 1, 1) == 7
    assert corner_mask([["grass", "dirt"], ["dirt", "grass"]], 1, 1, "grass") == 5
    assert corner_position(SETTINGS, 1, 1) == (8, 8)
    assert corner_position({**SETTINGS, "view": "quarter"}, 1, 1) == (56, 4)


@pytest.mark.parametrize("layout", [16, 47])
@pytest.mark.parametrize("view", ["side", "quarter"])
def test_preview_uses_real_tile_at_the_p6_position(layout, view):
    s = {**SETTINGS, "view": view}
    terrain = [["grass"] * 4 + ["dirt"] * 4 for _ in range(8)]
    ts = synthetic_set(layout, view)
    preview, geometry, missing, junctions = render(s, terrain, TERRAINS, [ts], [], {})
    assert geometry == {"size": list(canvas(s)), "origin": [0, 0]} and not missing and junctions == 0
    if layout == 16:
        x, y = corner_position(s, 4, 4)
        mask = corner_mask(terrain, 4, 4, "grass")
    else:
        x, y = position(s, 3, 4)
        mask = blob_mask(terrain, 3, 4)
    w, h = tile_size(s)
    assert preview.getpixel((x + w // 2, y + h // 2)) == ts["tiles"][mask].getpixel((w // 2, h // 2))


def test_missing_pair_is_a_colour_block_edge_and_is_reported():
    terrain = [["grass"] * 4 + ["dirt"] * 4 for _ in range(8)]
    ts = synthetic_set(16, upper="grass", lower="water")
    preview, _, missing, _ = render(SETTINGS, terrain, TERRAINS, [ts], [], {})
    assert missing == [{"a": "dirt", "b": "grass"}]
    assert preview.getpixel((3 * 16 + 8, 4 * 16 + 8)) == (32, 80, 32, 255)
    assert preview.getpixel((4 * 16 + 8, 4 * 16 + 8)) == (128, 80, 48, 255)


def test_prop_anchor_is_at_the_cell_bottom_and_overhang_is_not_clipped():
    terrain = [["grass"] * 8 for _ in range(8)]
    image = Image.new("RGBA", (16, 32), "red")
    preview, geometry, _, _ = render(SETTINGS, terrain, TERRAINS, [], [{"name": "tree", "x": 0, "y": 0}], {"tree": {"image": image, "anchor": [8, 32]}})
    assert geometry == {"size": [128, 144], "origin": [0, 16]}
    assert preview.getpixel((8, 0)) == (255, 0, 0, 255)
    assert preview.getpixel((8, 31)) == (255, 0, 0, 255)
    assert preview.getpixel((8, 32)) == (32, 80, 32, 255)


def test_resources_union_shared_materials_and_keep_real_atlas_order(map_dir):
    finished_tileset(map_dir, "grass_dirt")
    finished_tileset(map_dir, "grass_water", 47, "grass", "water")
    s = {**SETTINGS, "tilesets": ["grass_dirt", "grass_water"]}
    terrains, sets, props, inputs = map_tool.resources(map_dir, s)
    assert [t["id"] for t in terrains] == ["asset:grass", "asset:dirt", "asset:water"]
    assert len(sets) == 2 and not props and "../grass_water/lower.png" in inputs
    assert sets[1]["tiles"][255].getpixel((8, 8)) == (66, 100, 40, 255)


def test_registered_tileset_colour_map_can_be_confirmed_through_game_path_alias(map_dir):
    name = "grass_dirt"
    finished_tileset(map_dir, name)
    game = map_dir.parents[2]
    registered = game / "assets/characters" / name
    registered.parent.mkdir(parents=True)
    shutil.copytree(map_dir.parent / name, registered)
    alias = game / "alias"
    alias.symlink_to(game, target_is_directory=True)
    room = alias / map_dir.relative_to(game)
    settings(room, {**SETTINGS, "tilesets": [name]})
    prepare_pixel_design(room)

    assert pixel.run(room) == 0
    draft = map_terrain.review(room)
    map_terrain.confirm(room, draft["revision"], [], side_choice="first")
    assert status.read_status(room)["steps"]["02-pixel"]["state"] == "done"
    assert status.prepare(room)["next"] == "05-map"


def test_aixel_tileset_without_maker_folder_gives_its_library_terrains(map_dir):
    # A new room may pick an aixel tileset: it lives only in the registered folder, its terrains named by the aixel materials.
    name = "aixel_grass_lake"
    finished_tileset(map_dir, name)
    registered = map_dir.parents[2] / "assets/characters" / name
    registered.parent.mkdir(parents=True)
    (map_dir.parent / name).rename(registered)
    library, grass = "012389a0-6062-4fbb-a738-7aadc4ce8c7f", "ad400538-b5e9-4633-be97-b4635181de25"
    status.write_json_atomic(registered / ".workbench-registration", {
        "version": 1, "kind": "tileset", "source": {"type": "asset-tool", "libraryId": library, "assetId": grass, "exportVersion": 1},
        "materials": {"upper": {"source": "asset", "assetId": grass, "name": "풀밭"}, "lower": {"source": "words", "description": "호수"}}})
    terrains, sets, _, inputs = map_tool.resources(map_dir, {**SETTINGS, "tilesets": [name]})
    assert [(t["id"], t["name"]) for t in terrains] == [(f"aixel:{library}/{grass}", "풀밭"), ("words:호수", "호수")]
    assert [(ts["name"], ts["upper"], ts["lower"]) for ts in sets] == [(name, f"aixel:{library}/{grass}", "words:호수")]
    assert any(file.endswith(f"/{name}/tileset.json") for file in inputs)


def registered_empty_tileset(d, name, view, layout, upper, lower):
    path = d.parents[2] / "assets/characters" / name
    path.mkdir(parents=True)
    ts = {"tileSize": 16, "view": view, "layout": layout}
    w, h = tile_size(ts)
    status.write_json_atomic(path / "tileset.json", {
        "version": 1, **ts, "tileWidth": w, "tileHeight": h, "columns": 8,
        "tiles": entries(ts), "pairs": 0, "mismatches": [],
    })
    status.write_json_atomic(path / ".workbench-registration", {
        "version": 1, "kind": "tileset", "source": {"type": "asset-tool", "libraryId": "library"},
        "materials": {"upper": {"source": "words", "description": upper}, "lower": lower},
    })
    atlas = Image.new("RGBA", (8 * w, ((layout + 7) // 8) * h), "#205020")
    if layout == 16:
        atlas.paste((0, 0, 0, 0), (0, 0, w, h))
    atlas.save(path / "tiles.png")
    Image.new("RGBA", (w, h)).save(path / "lower.png")
    return path


@pytest.mark.parametrize("view", ["side", "top-down", "quarter"])
def test_room_starts_with_one_shared_empty_lower_or_null(map_dir, view):
    names = ["floor_a", "floor_b", "floor_c"]
    upper_names = ["빈 곳", "돌", "풀"]
    for name, layout, upper, lower in zip(names, [16, 47, 16], upper_names, [
        {"source": "empty"}, {"source": "words", "description": "공기"}, {"source": "words", "description": "허공"},
    ]):
        registered_empty_tileset(map_dir, name, view, layout, upper, lower)
    settings(map_dir, {**SETTINGS, "view": view, "tilesets": names})
    image, _, _, box = quarter_concept() if view == "quarter" else (None, None, None, None)
    prepare_pixel_design(map_dir, image)
    assert pixel.run(map_dir, box=box) == 0
    draft = map_terrain.review(map_dir)
    upper_ids = ["words:" + label for label in upper_names]
    lower_id = "empty:lower" if view == "side" else None
    links = [{"name": name, "upper": upper, "lower": lower_id} for name, upper in zip(names, upper_ids)]
    assert draft["settings"]["links"] == links
    assert {t["id"] for t in draft["terrains"]} == set(upper_ids + ([lower_id] if lower_id else []))
    map_terrain.confirm(map_dir, draft["revision"], [], design_background=False, settings=draft["settings"], side_choice="first")
    assert map_tool.run(map_dir, no_props=True) == 0
    output = read(map_dir / "map.json")
    assert output["tilesets"] == links
    assert [t["id"] for t in output["terrains"] if t.get("draw") is False] == ([lower_id] if lower_id else [])


@pytest.mark.parametrize("layout", [16, 47])
def test_later_motion_cut_keeps_a_lower_terrain(map_dir, layout):
    name = "floor_motion"
    lower = {"source": "words", "description": "물"}
    path = registered_empty_tileset(map_dir, name, "top-down", layout, "돌", lower)
    motion = install_motion(path, read(path / "tileset.json"))
    s = {**SETTINGS, "view": "top-down", "tilesets": [name]}
    assert map_tool.resources(map_dir, s)[1][0]["lowerEmpty"]
    file = path / motion["files"]["tiles" if layout == 16 else "lower"]
    with Image.open(file) as png:
        image = png.convert("RGBA")
    y = image.height // motion["cuts"]
    image.paste("#296580", (0, y, 16, y + 16))
    image.save(file)
    terrains, sets, _, _ = map_tool.resources(map_dir, s)
    assert not sets[0]["lowerEmpty"]
    assert sets[0]["lower"] == "words:물"
    assert terrains[-1] == {"id": "words:물", "name": "물", "color": "#296580"}


@pytest.mark.parametrize("view", ["top-down", "quarter"])
@pytest.mark.parametrize("layout", [16, 47])
def test_reclassifying_an_empty_lower_uses_only_the_upper_tile(map_dir, view, layout):
    name = "floor_empty"
    registered_empty_tileset(map_dir, name, view, layout, "돌", {"source": "empty"})
    settings(map_dir, {**SETTINGS, "view": view})
    image, _, _, box = quarter_concept() if view == "quarter" else (None, None, None, None)
    prepare_pixel_design(map_dir, image)
    assert pixel.run(map_dir, box=box) == 0
    draft = map_terrain.review(map_dir)
    comparison = map_terrain.preview_classification(map_dir, draft["revision"], [], name)
    assert {cell for row in comparison["terrain"] for cell in row} == {"words:돌"}
    assert [t["id"] for t in comparison["terrains"]] == ["words:돌"]
    applied = map_terrain.preview_classification(map_dir, draft["revision"], [], name, applied_token=comparison["token"])
    links = [{"name": name, "upper": "words:돌", "lower": None}]
    assert applied["settings"]["links"] == links
    map_terrain.confirm(map_dir, draft["revision"], [], settings=applied["settings"], reclassification={
        "tileset": name, "cells": [], "token": applied["token"],
    })
    assert map_tool.run(map_dir, no_props=True) == 0
    assert read(map_dir / "map.json")["tilesets"] == links


def test_reassembles_old_side_room_byte_for_byte_and_retains_new_string_link(map_dir):
    name = "floor_old"
    registered_empty_tileset(map_dir, name, "side", 16, "돌", {"source": "words", "description": "공기"})
    settings(map_dir, {**SETTINGS, "tilesets": [name]})
    prepare_pixel_design(map_dir)
    (map_dir / "02-pixel").mkdir()
    # A saved colour table from before the empty-lower policy used the original material ID.
    status.write_json_atomic(map_dir / map_terrain.TERRAIN, {
        "version": 1,
        "terrains": [{"id": "words:돌", "name": "돌", "color": "#205020"},
                     {"id": "words:공기", "name": "공기", "color": "#000000"}],
        "terrain": [["words:돌"] * 8 for _ in range(8)],
    })
    assert pixel.run(map_dir) == 0
    draft = map_terrain.review(map_dir)
    map_terrain.confirm(map_dir, draft["revision"], [], settings=draft["settings"], side_choice="first")
    assert map_tool.run(map_dir, no_props=True) == 0
    path = map_dir / "05-map/placement.json"
    previous = read(path)
    assert "terrainOrder" not in previous and previous["tilesets"][0]["lower"] == "words:공기"
    files = [path, *(map_dir / file for file in ("map.json", "map-ground.png", "map-preview.png"))]
    before = [file.read_bytes() for file in files]
    decide(map_dir, "redo")
    assert status.prepare(map_dir)["next"] == "05-map"
    assert map_tool.run(map_dir) == 0
    assert [file.read_bytes() for file in files] == before

    registered_empty_tileset(map_dir, "floor_added", "side", 47, "풀", {"source": "empty"})
    new_terrains = [{"id": "grass", "name": "풀", "color": "#205020", "pass": "walk"},
                    {"id": "sky", "name": "빈 곳", "color": "#000000", "pass": "walk", "draw": False}]
    previous["terrains"].extend(new_terrains)
    previous["tilesets"].append({"name": "floor_added", "upper": "grass", "lower": "sky"})
    previous["terrainEdits"] = [{"x": 0, "y": 0, "terrain": "grass"}, {"x": 1, "y": 0, "terrain": "sky"}]
    previous["terrain"][0][:2] = ["grass", "sky"]
    status.write_json_atomic(path, previous)
    decide(map_dir, "redo")
    assert status.prepare(map_dir)["next"] == "05-map"
    assert map_tool.run(map_dir) == 0
    for result in (read(path), read(map_dir / "map.json")):
        assert "terrainOrder" not in result
        assert result["tilesets"] == previous["tilesets"]
        assert result["terrains"][-2:] == new_terrains
        assert result["terrain"][0][:2] == ["grass", "sky"]


def test_colour_review_preserves_manual_null_until_a_link_changes(map_dir):
    name = "floor_overlay"
    registered_empty_tileset(map_dir, name, "top-down", 16, "돌", {"source": "empty"})
    settings(map_dir, {**SETTINGS, "view": "top-down"})
    prepare_pixel_design(map_dir)
    assert pixel.run(map_dir) == 0
    draft = map_terrain.review(map_dir)
    grass, stone = [t["id"] for t in draft["terrains"]]
    previous_link = {"name": name, "upper": stone, "lower": grass}
    map_terrain.confirm(map_dir, draft["revision"], [], settings={**draft["settings"], "links": [previous_link]})
    assert map_tool.run(map_dir, no_props=True) == 0
    path = map_dir / "05-map/placement.json"
    previous = read(path)
    manual_link = {**previous_link, "lower": None}
    status.write_json_atomic(path, {**previous, "tilesets": [manual_link]})
    decide(map_dir, "redo")
    assert status.prepare(map_dir)["next"] == "05-map"
    assert map_tool.run(map_dir) == 0
    assert read(path)["tilesets"] == [manual_link]
    draft = map_terrain.review(map_dir)
    new_link = {"name": name, "upper": grass, "lower": stone}
    map_terrain.confirm(map_dir, draft["revision"], [], settings={**draft["settings"], "links": [new_link]})
    decide(map_dir, "redo")
    assert status.prepare(map_dir)["next"] == "05-map"
    assert map_tool.run(map_dir) == 0
    assert read(path)["tilesets"] == [new_link]
    decide(map_dir, "redo")
    assert status.prepare(map_dir)["next"] == "05-map"
    assert map_tool.run(map_dir) == 0
    assert read(path)["tilesets"] == [new_link]


@pytest.mark.parametrize("alpha", [0, 255])
def test_map_reassembles_saved_overlay_and_terrain_order(map_dir, alpha):
    name = "grass_overlay"
    finished_tileset(map_dir, name)
    atlas_path = map_dir.parent / name / "tiles.png"
    with Image.open(atlas_path) as source:
        atlas = source.convert("RGBA")
    atlas.paste((77, 55, 22, 0), (0, 0, 16, 16))
    atlas.putpixel((0, 0), (77, 55, 22, alpha))
    atlas.save(atlas_path)
    base(map_dir)
    assert map_tool.run(map_dir, no_props=True) == 0
    path = map_dir / "05-map/placement.json"
    previous = read(path)
    previous["terrains"].append({"id": "grass", "name": "풀", "color": "#205021", "pass": "walk"})
    previous["terrains"][1]["draw"] = False
    previous["terrainOrder"] = [previous["terrains"][1]["id"], previous["terrains"][0]["id"], "grass"]
    previous["tilesets"] = [{"name": name, "upper": "grass", "lower": None}]
    previous["terrainEdits"] = [{"x": 0, "y": 0, "terrain": "grass"}]
    previous["terrain"][0][0] = "grass"
    status.write_json_atomic(path, previous)
    decide(map_dir, "redo")
    assert status.prepare(map_dir)["next"] == "05-map"
    output = map_dir / "map.json"
    assert map_tool.run(map_dir, no_props=True) == (0 if alpha == 0 else 1)
    if alpha:
        assert not output.exists()
        assert "아래 타일이 빈 곳" in read(map_dir / "status.json")["steps"]["05-map"]["message"]
        return
    for saved in (read(path), read(output)):
        assert saved["terrainOrder"] == previous["terrainOrder"]
        assert saved["tilesets"] == previous["tilesets"]
        assert saved["terrain"][0][0] == "grass"


def test_colour_map_waits_for_confirmation(map_dir):
    status.prepare(map_dir)
    (map_dir / "01-design").mkdir()
    Image.new("RGBA", (320, 320), "#205020").save(map_dir / "01-design/picked.png")
    status.finish(map_dir, "01-design", "done", [{"file": "01-design/picked.png", "label": "컨셉"}])
    assert pixel.run(map_dir) == 0
    assert Image.open(map_dir / "02-pixel/pixel.png").size == (8, 8)
    assert not (map_dir / "03-clean").exists() and not (map_dir / "04-touch").exists()
    assert status.read_status(map_dir)["steps"]["02-pixel"]["state"] == "needs_review"
    assert status.prepare(map_dir)["next"] is None
    draft = map_terrain.review(map_dir)
    assert draft["terrain"][0] == ["color:#205020"] * 8
    map_terrain.confirm(map_dir, draft["revision"], [{"x": 0, "y": 0, "terrain": "color:#805030"}], side_choice="first")
    assert status.prepare(map_dir)["next"] == "05-map"
    before = (map_dir / "02-pixel/pixel.png").read_bytes()
    assert map_tool.run(map_dir, no_props=True) == 0
    result = read(map_dir / "map.json")
    assert result["size"] == [8, 8] and result["terrain"][0] == ["color:#805030"] + ["color:#205020"] * 7 and result["props"] == []
    assert Image.open(map_dir / "map-preview.png").size == (128, 128)
    assert "확인" in status.prepare(map_dir)["stop"]
    decide(map_dir, "confirm")
    assert status.prepare(map_dir)["handled"] == ["d2"]
    assert status.read_status(map_dir)["steps"]["05-map"]["state"] == "done"
    assert (map_dir / "02-pixel/pixel.png").read_bytes() == before


def test_agent_must_supply_prop_positions_or_explicitly_skip_them(map_dir, capsys):
    finished_prop(map_dir)
    settings(map_dir, {**SETTINGS, "props": ["tree"]})
    base(map_dir)
    before = (map_dir / "status.json").read_bytes()
    assert map_tool.run(map_dir) == 1
    assert "--prop" in capsys.readouterr().out
    assert (map_dir / "status.json").read_bytes() == before


def test_no_props_with_concept_needs_ideas_for_aixel(map_dir, monkeypatch):
    base(map_dir)
    concept = map_dir / "01-design/choice.png"
    concept.parent.mkdir(exist_ok=True)
    Image.new("RGB", (8, 8)).save(concept)
    args = ["map.py", str(map_dir), "--no-props"]
    ideas = map_dir / "05-map/prop-ideas.json"
    suggestion = ["--suggest-prop", "큰", "물가 갈대", "5", "2", "1", "밝은 갈대 한 무리"]
    for extra in [[], suggestion * 2, [*suggestion[:3], "33", *suggestion[4:]]]:
        monkeypatch.setattr(sys, "argv", args + extra)
        assert map_tool.main() == 1
        assert not ideas.exists()
    monkeypatch.setattr(sys, "argv", args + ["--preview"])
    assert map_tool.main() == 0 and not ideas.exists()
    monkeypatch.setattr(sys, "argv", args + suggestion)
    assert map_tool.main() == 0
    idea, = read(ideas)
    assert idea["form"] == {"cols": 5, "rows": 2, "heightAllowance": 1, "view": SETTINGS["view"], "tileSize": 16}
    assert "5×2칸" in idea["request"] and "물가 갈대" not in (map_dir / "map.json").read_text()
    assert any(o["file"] == "05-map/prop-ideas.json" for o in status.read_status(map_dir)["steps"]["05-map"]["outputs"])


def test_placed_prop_only_requests_missing_sizes(map_dir, monkeypatch, capsys):
    finished_prop(map_dir)
    settings(map_dir, {**SETTINGS, "props": ["tree"]})
    base(map_dir)
    concept = map_dir / "01-design/choice.png"
    concept.parent.mkdir(exist_ok=True)
    Image.new("RGB", (8, 8)).save(concept)
    args = ["map.py", str(map_dir), "--prop", "tree", "2", "4"]
    for extra in [[], ["--suggest-prop", "중간", "나무", "1", "1", "1", "같은 나무"]]:
        monkeypatch.setattr(sys, "argv", args + extra)
        assert map_tool.main() == 1
        assert "모자란 소품 크기: 큰." in capsys.readouterr().out
    monkeypatch.setattr(sys, "argv", args + ["--suggest-prop", "큰", "큰 바위", "4", "1", "1", "길 끝 회색 바위"])
    assert map_tool.main() == 0
    assert read(map_dir / "map.json")["props"][0]["name"] == "tree"
    assert read(map_dir / "05-map/prop-ideas.json")[0]["name"] == "큰 바위"


def test_a_redo_keeps_the_ideas_and_does_not_ask_again(map_dir, monkeypatch):
    base(map_dir)
    concept = map_dir / "01-design/choice.png"
    concept.parent.mkdir(exist_ok=True)
    Image.new("RGB", (8, 8)).save(concept)
    monkeypatch.setattr(sys, "argv", ["map.py", str(map_dir), "--no-props", "--suggest-prop", "큰", "바위", "4", "1", "1", "회색 바위"])
    assert map_tool.main() == 0
    decide(map_dir, "redo")
    status.prepare(map_dir)
    monkeypatch.setattr(sys, "argv", ["map.py", str(map_dir)])
    assert map_tool.main() == 0
    assert any(o["file"] == "05-map/prop-ideas.json" for o in status.read_status(map_dir)["steps"]["05-map"]["outputs"])


def test_a_room_left_empty_on_purpose_needs_no_ideas(map_dir, monkeypatch):
    base(map_dir)
    concept = map_dir / "01-design/choice.png"
    concept.parent.mkdir(exist_ok=True)
    Image.new("RGB", (8, 8)).save(concept)
    monkeypatch.setattr(sys, "argv", ["map.py", str(map_dir), "--no-props", "--keep-empty"])
    assert map_tool.main() == 0
    assert not (map_dir / "05-map/prop-ideas.json").exists()


@pytest.mark.parametrize("view, cols, rows, up, size", [("side", "4", "1", "1", "큰"), ("quarter", "4", "1", "1", "중간"), ("quarter", "4", "4", "1", "큰")])
def test_suggested_size_matches_the_picture_it_makes(view, cols, rows, up, size):
    s = {**SETTINGS, "view": view}
    assert map_tool.prop_suggestions(s, [(size, "바위", cols, rows, up, "회색")])[0]["size"] == size
    with pytest.raises(ValueError, match="긴 변"):
        map_tool.prop_suggestions(s, [("작은", "바위", cols, rows, up, "회색")])


def test_large_building_suggestion_keeps_height_limit():
    s = {**SETTINGS, "view": "quarter"}
    for cols, rows, up in [("11", "10", "3"), ("32", "32", "8")]:
        assert map_tool.prop_suggestions(s, [("큰", "우체국", cols, rows, up, "빨간 지붕")])
    for cols, rows, up in [("33", "10", "0"), ("1", "33", "0"), ("11", "10", "9")]:
        with pytest.raises(ValueError, match="1~32칸"):
            map_tool.prop_suggestions(s, [("큰", "우체국", cols, rows, up, "빨간 지붕")])


def test_open_sky_of_a_tall_side_room_is_not_an_empty_screen(tmp_path):
    project = tmp_path / "project.godot"
    project.write_text("window/size/viewport_width=320\nwindow/size/viewport_height=180\n")
    s = {**SETTINGS, "size": [40, 30]}
    passes = ["." * 40] * 28 + ["#" * 40] * 2
    floor = [(x, 400, x + 64, 448) for x in range(0, 640, 128)]
    assert map_tool.empty_viewport(s, floor, project, passes) is None
    assert map_tool.empty_viewport(s, floor[:2], project, passes) == (192, 284, 320, 180)
    assert map_tool.empty_viewport(s, [], project, ["." * 40] * 30) is None


def test_only_a_whole_empty_game_screen_needs_more_props(tmp_path):
    project = tmp_path / "project.godot"
    project.write_text("window/size/viewport_width=320\nwindow/size/viewport_height=180\n")
    s = {**SETTINGS, "size": [40, 12]}
    props = {"tree": {"image": Image.new("RGBA", (16, 32)), "anchor": [8, 32]}}
    placed = [{"name": "tree", "x": 2, "y": 8, "scale": 2}, {"name": "tree", "x": 19, "y": 8}]
    assert map_tool.prop_needs(s, placed, props, None, project) == ([], (320, 0, 320, 180))
    placed[-1]["x"] = 20
    assert map_tool.prop_needs(s, placed, props, None, project) == ([], None)
    # A screen fits in the bounding rectangle of the diamond but not on its floor.
    quarter = {**s, "view": "quarter", "size": [24, 24]}
    assert map_tool.empty_viewport(quarter, [], project) is None
    assert map_tool.empty_viewport({**quarter, "size": [48, 48]}, [], project) is not None


def test_try_scaled_props_before_submitting(map_dir, monkeypatch):
    finished_prop(map_dir)
    settings(map_dir, {**SETTINGS, "props": ["tree"]})
    base(map_dir)
    args = ["map.py", str(map_dir), "--prop", "tree", "1", "2", "--scaled-prop", "tree", "4", "3", "2"]
    before = status.read_status(map_dir)["steps"]["05-map"]
    monkeypatch.setattr(sys, "argv", [*args, "--preview"])
    assert map_tool.main() == 0
    assert status.read_status(map_dir)["steps"]["05-map"] == before
    assert not (map_dir / "05-map/placement.json").exists()
    assert not (map_dir / "map.json").exists()
    trial = (map_dir / "05-map/try.png").read_bytes()
    monkeypatch.setattr(sys, "argv", args)
    assert map_tool.main() == 0
    assert read(map_dir / "map.json")["props"] == [
        {"name": "tree", "x": 1, "y": 2}, {"name": "tree", "x": 4, "y": 3, "scale": 2}]
    assert (map_dir / "map-preview.png").read_bytes() == trial
    assert status.read_status(map_dir)["steps"]["05-map"]["state"] == "needs_review"


@pytest.mark.parametrize("ratio", ["nan", "0", "1.5", "20", "invalid"])
def test_invalid_scale_does_not_start_layout(map_dir, ratio):
    settings(map_dir, {**SETTINGS, "props": ["tree"]})
    base(map_dir)
    before = (map_dir / "status.json").read_bytes()
    assert map_tool.run(map_dir, [{"name": "tree", "x": 1, "y": 2, "scale": ratio}]) == 1
    assert (map_dir / "status.json").read_bytes() == before


def test_selected_registered_prop_without_maker_folder_is_placed(map_dir):
    # An aixel prop lives only in the registered folder; prop.json keeps no view (aixel contract 6-4).
    folder = map_dir.parents[2] / "assets/characters/basalt_rock"
    folder.mkdir(parents=True)
    status.write_json_atomic(folder / "prop.json", {"footprint": [2, 1], "tileSize": 16, "anchor": [16, 32],
                                                    "collision": {"x": 3, "y": 30, "width": 27, "height": 2}})
    Image.new("RGBA", (32, 32), "gray").save(folder / "basalt_rock.png")
    settings(map_dir, {**SETTINGS, "props": ["basalt_rock"]})
    base(map_dir)
    assert map_tool.run(map_dir, [{"name": "basalt_rock", "x": 1, "y": 2}]) == 0
    assert read(map_dir / "map.json")["props"] == [{"name": "basalt_rock", "x": 1, "y": 2}]
    # Its picture is an input, so the app can tell a later change of it (아래 재질 빼기).
    inputs = status.read_status(map_dir)["steps"]["05-map"]["inputs"]
    assert any(file.endswith("/basalt_rock/basalt_rock.png") for file in inputs)


def test_reason_only_redo_keeps_painted_cells_and_moved_props(map_dir):
    finished_prop(map_dir)
    settings(map_dir, {**SETTINGS, "props": ["tree"]})
    base(map_dir)
    assert map_tool.run(map_dir, [{"name": "tree", "x": 1, "y": 2}]) == 0
    before = (map_dir / "02-pixel/pixel.png").read_bytes()
    edits = {"terrain": [{"x": 0, "y": 0, "terrain": "color:#805030"}], "props": [{"index": 0, "x": 3, "y": 4}]}
    decide(map_dir, "fix", edits)
    assert status.prepare(map_dir)["handled"] == ["d1"]
    assert (map_dir / "05-map/_attempt-1/placement.json").exists()
    assert map_tool.run(map_dir) == 0
    layout = read(map_dir / "map.json")
    assert layout["terrain"][0][0] == "color:#805030" and layout["props"] == [{"name": "tree", "x": 3, "y": 4}]
    assert (map_dir / "02-pixel/pixel.png").read_bytes() == before
    st = status.read_status(map_dir)["steps"]["05-map"]
    assert "../tree/tree.png" in st["inputs"]


@pytest.mark.parametrize("legacy", [None, "same-inputs", "changed-input"])
def test_reconfirming_colour_map_merges_edits_and_keeps_the_placement(map_dir, legacy, monkeypatch):
    finished_prop(map_dir)
    settings(map_dir, {**SETTINGS, "props": ["tree"]})
    base(map_dir)
    grass, dirt = "color:#205020", "color:#805030"
    cli_cell = {"x": 1, "y": 0, "terrain": dirt}
    app_cell = {"x": 2, "y": 0, "terrain": dirt}
    assert map_tool.run(map_dir, [{"name": "tree", "x": 1, "y": 2}], cells=[(1, 0, dirt)]) == 0
    decide(map_dir, "fix", {"terrain": [app_cell], "props": [{"index": 0, "x": 3, "y": 4}]})
    assert status.prepare(map_dir)["next"] == "05-map"
    assert map_tool.run(map_dir) == 0
    decide(map_dir, "confirm")
    status.prepare(map_dir)
    working = map_dir / "05-map/placement.json"
    old = read(working)
    old["exits"] = [{"id": "hall", "cell": [0, 7]}]
    assert old["terrainEdits"] == [cli_cell, app_cell]
    if legacy:
        old.pop("terrainEdits")
    status.write_json_atomic(working, old)
    if legacy == "changed-input":
        changed = Image.open(map_dir / map_terrain.PIXEL).copy()
        changed.putpixel((3, 0), (128, 80, 48, 255))
        changed.save(map_dir / map_terrain.PIXEL)
    draft = map_terrain.review(map_dir)
    assert not (map_dir / map_terrain.TERRAIN).exists()
    assert read(working) == old
    new_cell = {"x": 0, "y": 0, "terrain": dirt}
    if legacy is None:
        # Lose the status update after the terrain file was written, as if the app closed.
        with monkeypatch.context() as interrupted:
            def lose_status(*args):
                raise OSError("interrupted before writing status")
            interrupted.setattr(make_decisions, "save", lose_status)
            with pytest.raises(OSError, match="interrupted"):
                map_terrain.confirm(map_dir, draft["revision"], [new_cell])
        reopened = map_terrain.review(map_dir)
        with pytest.raises(status.Stop, match="앞서 저장한 확정"):
            map_terrain.confirm(map_dir, reopened["revision"], [{"x": 3, "y": 0, "terrain": dirt}])
        assert map_terrain.confirm(map_dir, reopened["revision"], [])["handled"] == ["d3", "d4"]
        assert read(map_dir / "05-map/_attempt-2/placement.json") == old
    else:
        map_terrain.confirm(map_dir, draft["revision"], [new_cell])
    prep = status.prepare(map_dir)
    assert prep["stop"] is None and prep["next"] == "05-map"
    assert prep["reasons"] == ["칸 색상표에서 1칸 고침"]
    assert map_terrain.review(map_dir)["terrain"][0][0] == dirt
    assert map_terrain.confirm(map_dir, draft["revision"], [new_cell])["next"] == "05-map"
    assert status.read_status(map_dir)["steps"]["05-map"]["attempt"] == 3
    assert map_tool.run(map_dir) == 0
    final = read(working)
    for key in ("props", "walls", "exits"):
        assert final[key] == old[key]
    if legacy == "changed-input":
        assert prep["notes"] == ["옛 배치에서 지킨 지형 4칸"]
        assert final["terrain"] == old["terrain"]
        assert "옛 배치에서 지킨 지형 4칸" in status.read_status(map_dir)["steps"]["05-map"]["message"]
    else:
        assert "notes" not in prep
        assert final["terrain"][0] == [dirt] * 3 + [grass] * 5
        assert final["terrainEdits"] == [cli_cell, app_cell]
    assert map_terrain.TERRAIN in status.read_status(map_dir)["steps"]["05-map"]["inputs"]


@pytest.mark.parametrize("edits", [{"terrain": [], "props": []}, {"terrain": [{"x": 8, "y": 0, "terrain": "color:#205020"}], "props": []}, {"terrain": [{"x": 0, "y": 0, "terrain": "missing"}], "props": []}, {"terrain": [], "props": [{"index": 0, "x": 0, "y": 0}]}])
def test_invalid_edits_do_not_archive_the_layout(map_dir, edits):
    base(map_dir)
    assert map_tool.run(map_dir, no_props=True) == 0
    assert not valid_fix(SETTINGS, edits, read(map_dir / "map.json"))
    decide(map_dir, "fix", edits)
    assert status.prepare(map_dir)["handled"] == []
    assert not (map_dir / "05-map/_attempt-1").exists()


def test_apply_fix_does_not_mutate_the_previous_layout():
    layout = {"terrain": [["grass"]], "props": [{"name": "tree", "x": 0, "y": 0}]}
    result = apply_fix(layout, {"terrain": [{"x": 0, "y": 0, "terrain": "dirt"}], "props": [{"index": 0, "x": 1, "y": 2}]})
    assert result["terrain"] == [["dirt"]] and result["props"][0]["x"] == 1
    assert layout["terrain"] == [["grass"]] and layout["props"][0]["x"] == 0


def test_failed_layout_cannot_be_confirmed_and_bad_colour_maps_are_rejected(map_dir):
    base(map_dir)
    Image.new("RGBA", (16, 16), "#205020").save(map_dir / "02-pixel/pixel.png")
    assert map_tool.run(map_dir, no_props=True) == 1
    decide(map_dir, "confirm")
    assert status.prepare(map_dir)["handled"] == []
    assert status.read_status(map_dir)["steps"]["05-map"]["state"] == "failed"


def test_rectangular_quarter_colour_map_keeps_each_logical_cell():
    s = {**SETTINGS, "size": [8, 10], "view": "quarter"}
    image = Image.new("RGBA", canvas(s))
    expected = [[TERRAINS[(x + y) % 2]["id"] for x in range(8)] for y in range(10)]
    for y, row in enumerate(expected):
        for x, id in enumerate(row):
            tile = np.zeros((*tile_mask(s).shape, 4), np.uint8)
            color = next(t["color"] for t in TERRAINS if t["id"] == id)
            tile[tile_mask(s)] = (*tuple(int(color[i:i + 2], 16) for i in (1, 3, 5)), 255)
            image.alpha_composite(Image.fromarray(tile), position(s, x, y))
    result, _ = colour_map(np.array(image), s, [t["color"] for t in TERRAINS])
    assert result.size == (8, 10) and classify(result, TERRAINS) == expected


@pytest.mark.parametrize("layout", [16, 47])
def test_thin_strip_between_two_materials_uses_corner_pairs_or_reports_blob_limit(layout):
    terrain = [["dirt"] * 3 + ["grass"] + ["water"] * 4 for _ in range(8)]
    terrains = [*TERRAINS, {"id": "water", "name": "물", "color": "#2040a0"}]
    sets = [synthetic_set(layout), synthetic_set(layout, lower="water")]
    preview, _, missing, junctions = render(SETTINGS, terrain, terrains, sets, [], {})
    assert not missing
    if layout == 47:
        assert junctions == 8 and preview.getpixel((56, 72)) == (32, 80, 32, 255)
        return
    assert junctions == 0
    for x, ts in ((3, sets[0]), (4, sets[1])):
        px, py = corner_position(SETTINGS, x, 4)
        bits = corner_mask(terrain, x, 4, "grass")
        assert preview.getpixel((px + 8, py + 8)) == ts["tiles"][bits].getpixel((8, 8))


def test_selected_props_can_be_explicitly_left_out_of_the_draft(map_dir):
    finished_prop(map_dir)
    settings(map_dir, {**SETTINGS, "props": ["tree"]})
    base(map_dir)
    assert map_tool.run(map_dir, no_props=True) == 0
    assert read(map_dir / "map.json")["props"] == []


@pytest.mark.parametrize("kind,file", [("tileset", "spec.json"), ("tileset", "status.json"), ("tileset", "tileset.json"), ("prop", "spec.json"), ("prop", "status.json"), ("prop", "prop.json")])
def test_malformed_selected_resources_fail_with_a_check_instead_of_crashing(map_dir, kind, file):
    if kind == "tileset":
        finished_tileset(map_dir, "ground")
    else:
        finished_prop(map_dir)
    name = "ground" if kind == "tileset" else "tree"
    status.write_json_atomic(map_dir.parent / name / file, [])
    settings(map_dir, {**SETTINGS, "tilesets": [name] if kind == "tileset" else [], "props": [name] if kind == "prop" else []})
    base(map_dir)
    assert map_tool.run(map_dir, no_props=True) == 1
    step = status.read_status(map_dir)["steps"]["05-map"]
    assert step["state"] == "failed" and not step["checks"][0]["ok"] and name in step["message"]


def test_cli_replaces_props_keeps_terrain_and_counts_changes(map_dir, capsys):
    finished_prop(map_dir)
    settings(map_dir, {**SETTINGS, "props": ["tree"]})
    base(map_dir)
    kept = {"name": "tree", "x": 1, "y": 2}
    assert map_tool.run(map_dir, [kept, {"name": "tree", "x": 2, "y": 2}], cells=[(0, 0, "색 2")]) == 0
    decide(map_dir, "redo")
    assert status.prepare(map_dir)["handled"] == ["d1"]
    replacement = [kept, {"name": "tree", "x": 7, "y": 7}]
    capsys.readouterr()
    assert map_tool.run(map_dir, replacement) == 0
    layout = read(map_dir / "map.json")
    assert layout["props"] == replacement and layout["terrain"][0][0] == "color:#805030"
    summary = "프롭 추가 1개 · 제거 1개 · 유지 1개 · 바꾼 칸 0개"
    assert summary in capsys.readouterr().out
    assert summary in status.read_status(map_dir)["steps"]["05-map"]["message"]
    decide(map_dir, "redo")
    assert status.prepare(map_dir)["handled"] == ["d2"]
    assert map_tool.run(map_dir, no_props=True, cells=[("1", "0", "color:#805030"), ("2", "0", "색 2")]) == 0
    layout = read(map_dir / "map.json")
    assert layout["props"] == [] and layout["terrain"][0][:3] == ["color:#805030"] * 3
    assert "제거 2개 · 유지 0개 · 바꾼 칸 2개" in capsys.readouterr().out


@pytest.mark.parametrize("args,wrong,allowed", [
    ({"placements": [{"name": "unknown", "x": 0, "y": 0}]}, "unknown", "tree"),
    ({"placements": [{"name": "tree", "x": 8, "y": 0}]}, "tree (8, 0)", "0–7"),
    ({"placements": [{"name": "tree", "x": "bad", "y": "1"}]}, "bad", "0–7"),
    ({"no_props": True, "cells": [(0, 8, "색 1")]}, "(0, 8)", "0–7"),
    ({"no_props": True, "cells": [(2, 3, "wrong-id")]}, "(2, 3)", "color:#205020"),
    ({"no_props": True, "placements": [{"name": "tree", "x": 0, "y": 0}]}, "--prop", "--no-props"),
])
def test_argument_errors_leave_status_and_outputs_unchanged(map_dir, capsys, args, wrong, allowed):
    finished_prop(map_dir)
    settings(map_dir, {**SETTINGS, "props": ["tree"]})
    base(map_dir)
    before = (map_dir / "status.json").read_bytes()
    assert map_tool.run(map_dir, **args) == 1
    message = capsys.readouterr().out
    assert wrong in message and allowed in message
    assert (map_dir / "status.json").read_bytes() == before
    assert not (map_dir / "05-map").exists()


@pytest.mark.parametrize("bad", ["terrain", "prop", "size", "range"])
def test_bad_carried_layout_is_archived_and_rebuilt_from_colour_map(map_dir, bad):
    base(map_dir)
    dirt = "color:#805030"
    assert map_tool.run(map_dir, no_props=True, cells=[(0, 0, dirt)]) == 0
    path = map_dir / "05-map/placement.json"
    layout = read(path)
    if bad == "terrain":
        layout["terrain"][0][0] = "wrong-id"
    elif bad == "prop":
        layout["props"] = [{"name": "missing", "x": 1, "y": 1}]
    elif bad == "size":
        layout["terrain"].pop()
    else:
        layout["props"] = [{"name": "tree", "x": 99, "y": 0}]
    status.write_json_atomic(path, layout)
    bad_bytes = path.read_bytes()
    decide(map_dir, "redo")
    prep = status.prepare(map_dir)
    assert prep["handled"] == ["d1"] and prep["next"] == "05-map"
    assert (map_dir / "05-map/_attempt-1/placement.json").read_bytes() == bad_bytes
    assert map_tool.run(map_dir, no_props=True) == 0
    assert read(map_dir / "map.json")["terrain"][0][0] == dirt
    assert read(path)["terrainEdits"] == [{"x": 0, "y": 0, "terrain": dirt}]
    assert "Traceback" not in (map_dir / "status.json").read_text()


@pytest.mark.parametrize("bad, archived", [("json", False), ("edits", False), ("json", True)])
@pytest.mark.parametrize("recovery", ["repair", "discard"])
def test_unreadable_placement_retires_redo_and_leaves_a_way_forward(map_dir, bad, archived, recovery):
    base(map_dir)
    dirt = "color:#805030"
    assert map_tool.run(map_dir, no_props=True, cells=[(1, 0, dirt)]) == 0
    working = map_dir / "05-map/placement.json"
    good = working.read_bytes()
    corrupt = working
    if archived:
        corrupt = working.parent / "_attempt-1/placement.json"
        corrupt.parent.mkdir()
        st = status.read_status(map_dir)
        st["steps"]["05-map"]["attempt"] = 2
        status.save(map_dir, st)
    if bad == "json":
        corrupt.write_text("{broken json", encoding="utf-8")
    else:
        status.write_json_atomic(corrupt, {**read(working), "terrainEdits": [{"x": 0, "y": 8, "terrain": dirt}]})
    bad_bytes = corrupt.read_bytes()
    decide(map_dir, "redo")
    prep = status.prepare(map_dir)
    assert prep["handled"] == ["d1"]
    assert "처리할 수 없습니다" in prep["stop"] and str(corrupt.relative_to(map_dir)) in prep["stop"]
    rec = status.read_status(map_dir)["steps"]["05-map"]
    assert rec["handled"] == ["d1"]
    assert rec["placementRecovery"]["file"] == corrupt.relative_to(map_dir).as_posix()
    backup = map_dir / rec["placementRecovery"]["backup"]
    assert backup != corrupt and backup.read_bytes() == bad_bytes and corrupt.read_bytes() == bad_bytes
    assert status.prepare(map_dir)["stop"] == prep["stop"]
    if recovery == "repair":
        corrupt.write_bytes(good)
        decide(map_dir, "redo")
    else:
        decide(map_dir, "redo", discardPlacement=True)
    prep = status.prepare(map_dir)
    assert prep["handled"] == ["d2"] and prep["next"] == "05-map"
    assert map_tool.run(map_dir, no_props=True) == 0
    assert read(working)["terrainEdits"] == ([{"x": 1, "y": 0, "terrain": dirt}] if recovery == "repair" else [])
    assert backup.read_bytes() == bad_bytes


def test_unreadable_placement_preserves_a_prop_only_fix(map_dir):
    finished_prop(map_dir)
    settings(map_dir, {**SETTINGS, "props": ["tree"]})
    base(map_dir)
    original = {"name": "tree", "x": 1, "y": 2}
    assert map_tool.run(map_dir, [original]) == 0
    working = map_dir / "05-map/placement.json"
    working.write_text("{broken", encoding="utf-8")

    move = {"index": 0, "x": 3, "y": 4}
    edits = {"terrain": [], "props": [move]}
    decide(map_dir, "fix", edits)
    assert "다시 요청을 처리할 수 없습니다" in status.prepare(map_dir)["stop"]
    draft = {"decision": "d1", "cells": [], "props": [{**move, "source": original}]}
    assert status.read_status(map_dir)["steps"]["05-map"]["placementDraft"] == draft

    decide(map_dir, "redo", discardPlacement=True)
    assert status.prepare(map_dir)["next"] == "05-map"
    assert map_tool.run(map_dir, [original]) == 0
    assert status.read_status(map_dir)["steps"]["05-map"]["placementDraft"] == draft
    decide(map_dir, "fix", edits)
    assert status.prepare(map_dir)["next"] == "05-map"
    assert map_tool.run(map_dir) == 0
    assert read(map_dir / "map.json")["props"] == [{"name": "tree", "x": 3, "y": 4}]


@pytest.mark.parametrize("archive", [False, True])
def test_room_placement_edits_read_unversioned_legacy_layout(map_dir, archive, monkeypatch, capsys):
    base(map_dir)
    assert map_tool.run(map_dir, []) == 0
    working = map_dir / "05-map/placement.json"
    old = read(working)
    for key in ("version", "terrainEdits"):
        old.pop(key)
    old["terrain"][0][1] = "color:#805030"
    path = working.parent / "_attempt-1/placement.json" if archive else working
    path.parent.mkdir(parents=True, exist_ok=True)
    status.write_json_atomic(path, old)
    if archive:
        working.unlink()
    capsys.readouterr()
    monkeypatch.setattr("sys.argv", ["map_terrain.py", "placement-edits", str(map_dir)])
    assert map_terrain.main() == 0
    assert json.loads(capsys.readouterr().out)["terrainEdits"] == [{"x": 1, "y": 0, "terrain": "color:#805030"}]


def test_legacy_colour_redo_without_pixel_keeps_only_saved_placement_paint(map_dir):
    base(map_dir)
    dirt = "color:#805030"
    assert map_tool.run(map_dir, no_props=True, cells=[(1, 0, dirt)]) == 0
    (map_dir / map_terrain.PIXEL).unlink()
    decide(map_dir, "redo", step="02-pixel")
    prep = status.prepare(map_dir)
    assert prep["handled"] == ["d1"] and prep["next"] == "02-pixel"
    assert status.read_status(map_dir)["steps"]["02-pixel"]["state"] == "pending"
    assert not (map_dir / map_terrain.TERRAIN).exists()
    assert read(map_dir / "05-map/placement.json")["terrainEdits"] == [{"x": 1, "y": 0, "terrain": dirt}]


def test_legacy_colour_redo_without_a_comparison_keeps_the_entire_old_grid(map_dir):
    base(map_dir)
    design = map_dir / "01-design/design.png"
    design.parent.mkdir(exist_ok=True)
    Image.new("RGBA", (128, 128), "#205020").save(design)
    status.finish(map_dir, "01-design", "done", [{"file": "01-design/design.png", "label": "디자인"}])
    assert map_tool.run(map_dir, no_props=True, cells=[(1, 0, "color:#805030")]) == 0
    path = map_dir / "map.json"
    original = read(path)["terrain"]
    (map_dir / "05-map/placement.json").unlink()
    (map_dir / map_terrain.PIXEL).unlink()
    assert not (map_dir / map_terrain.TERRAIN).exists()

    decide(map_dir, "redo", step="02-pixel")
    prep = status.prepare(map_dir)
    assert prep["next"] == "02-pixel"
    assert prep.get("notes") == ["옛 배치에서 지킨 지형 64칸"]
    assert pixel.run(map_dir) == 0
    review = map_terrain.review(map_dir)
    assert review["terrain"][0][1] == "color:#205020"
    map_terrain.confirm(map_dir, review["revision"], [], side_choice="first")
    assert map_tool.run(map_dir, no_props=True) == 0
    assert read(path)["terrain"] == original
    assert len(read(map_dir / "05-map/placement.json")["terrainEdits"]) == 64
    assert "옛 배치에서 지킨 지형 64칸" in status.read_status(map_dir)["steps"]["05-map"]["message"]


@pytest.mark.parametrize("broken", ["{not JSON", '{"terrain": [], "props": []}'])
def test_saved_fix_retires_when_the_result_becomes_unreadable(map_dir, broken):
    base(map_dir)
    assert map_tool.run(map_dir, no_props=True) == 0
    cell = {"x": 2, "y": 0, "terrain": "color:#805030"}
    decide(map_dir, "fix", {"terrain": [cell], "props": []})
    path = map_dir / "map.json"
    path.write_text(broken, encoding="utf-8")

    prep = status.prepare(map_dir)
    assert prep["handled"] == ["d1"]
    assert "처리할 수 없습니다" in prep["stop"] and "map.json" in prep["stop"]
    rec = status.read_status(map_dir)["steps"]["05-map"]
    assert rec["handled"] == ["d1"]
    assert (map_dir / rec["placementRecovery"]["backup"]).read_text() == broken
    assert status.prepare(map_dir)["stop"] == prep["stop"]
    decide(map_dir, "redo", discardPlacement=True)
    assert status.prepare(map_dir)["next"] == "05-map"
    assert map_tool.run(map_dir, no_props=True) == 0


@pytest.mark.parametrize("discard", [False, True])
def test_fix_on_a_broken_placement_recovers_sent_cells_as_a_draft(map_dir, discard):
    base(map_dir)
    assert map_tool.run(map_dir, no_props=True) == 0
    working = map_dir / "05-map/placement.json"
    good = working.read_bytes()
    working.write_text("{not JSON", encoding="utf-8")
    cell = {"x": 2, "y": 0, "terrain": "color:#805030"}
    edits = {"terrain": [cell], "props": []}
    decide(map_dir, "fix", edits)

    assert status.prepare(map_dir)["handled"] == ["d1"]
    rec = status.read_status(map_dir)["steps"]["05-map"]
    assert rec.get("placementDraft") == {"decision": "d1", "cells": [cell]}
    if not discard:
        working.write_bytes(good)
    decide(map_dir, "redo", discardPlacement=discard)
    assert status.prepare(map_dir)["next"] == "05-map"
    assert map_tool.run(map_dir, no_props=True) == 0
    rebuilt = status.read_status(map_dir)["steps"]["05-map"]
    assert rebuilt["placementDraft"] == rec["placementDraft"]
    assert "placementRecovery" not in rebuilt
    assert cell not in read(working)["terrainEdits"]
    decide(map_dir, "fix", edits)
    assert status.prepare(map_dir)["handled"] == ["d3"]
    assert map_tool.run(map_dir, no_props=True) == 0
    assert "placementDraft" not in status.read_status(map_dir)["steps"]["05-map"]
    assert cell in read(working)["terrainEdits"]


def test_corrupt_working_json_has_only_a_plain_failure_message(map_dir):
    base(map_dir)
    (map_dir / "05-map").mkdir()
    (map_dir / "05-map/placement.json").write_text("{not JSON", encoding="utf-8")
    assert map_tool.run(map_dir) == 1
    step = status.read_status(map_dir)["steps"]["05-map"]
    assert step["state"] == "failed" and "05-map/placement.json에서 칠한 칸을 읽을 수 없습니다" in step["message"]
    assert "Expecting" not in step["message"] and "Traceback" not in step["message"]


def quarter_concept(size=(1024, 1024), background=None, pole=0, blur=0):
    s = {**SETTINGS, "view": "quarter"}
    expected = [[TERRAINS[(x // 2 + y // 2) % 2]["id"] for x in range(8)] for y in range(8)]
    image = Image.new("RGBA", canvas(s))
    for y, row in enumerate(expected):
        for x, id in enumerate(row):
            tile = np.zeros((*tile_mask(s).shape, 4), np.uint8)
            color = next(t["color"] for t in TERRAINS if t["id"] == id)
            tile[tile_mask(s)] = (*tuple(int(color[i:i + 2], 16) for i in (1, 3, 5)), 255)
            image.alpha_composite(Image.fromarray(tile), position(s, x, y))
    image = image.resize((1024, 512), Image.Resampling.NEAREST)
    left, top = (size[0] - 1024) // 2, (size[1] - 512) // 2
    result = Image.new("RGBA", size, background)
    result.alpha_composite(image, (left, top))
    if pole:
        ImageDraw.Draw(result).line((left + 512, top - pole, left + 512, top + 12), fill="#805030", width=7)
    if blur:
        result = result.filter(ImageFilter.GaussianBlur(blur))
    return result, s, expected, [left, top, 1024, 512]


def test_turning_the_design_background_on_again_keeps_the_edited_picture(map_dir):
    settings(map_dir, {**SETTINGS, "view": "quarter"})
    image, _, _, box = quarter_concept()
    prepare_pixel_design(map_dir, image)
    assert pixel.run(map_dir, box=box) == 0

    def choose(wanted):
        map_terrain.confirm(map_dir, map_terrain.review(map_dir)["revision"], [], design_background=wanted)
        if (map_dir / "map.json").exists():
            decide(map_dir, "redo")
        assert map_tool.run(map_dir, no_props=True) == 0
        return [p["id"] for p in read(map_dir / "map.json").get("pictures", [])]

    assert choose(True) == ["design-background"]
    assert choose(False) == []
    assert choose(True) == ["design-background"]
    path = map_dir / "05-map/pictures/design-background.png"
    with Image.open(path) as picture:
        edited = picture.convert("RGBA")
    edited.paste((255, 0, 0, 255), (0, 0, 9, 9))
    edited.save(path)
    mine = path.read_bytes()
    assert choose(False) == []
    assert choose(True) == ["design-background--2"]
    assert path.read_bytes() == mine


def test_manual_quarter_box_keeps_cells_and_extends_only_the_picture():
    image, s, expected, box = quarter_concept(size=(1024, 512))
    colors = [t["color"] for t in TERRAINS]
    image.putpixel((0, 256), (40, 80, 60, 255))
    image.putpixel((1023, 256), (40, 80, 60, 255))
    manual = [12, 6, 1000, 500]
    result, boundary = colour_map(np.array(image), s, colors, manual)
    assert boundary["box"] == manual
    assert classify(result, TERRAINS) == expected
    picture, at = map_tool.design_background(image, s, manual)
    width, height = canvas(s)
    left, top = 12 * width // 1000, 6 * height // 500
    assert at == [-left, -top]
    assert picture.size == (width + 2 * left, height + 2 * top)
    original = image.crop((12, 6, 1012, 506)).resize((width, height), Image.Resampling.NEAREST)
    assert picture.crop((left, top, left + width, top + height)).tobytes() == original.tobytes()
    faint = Image.new("RGBA", canvas(s), (50, 50, 50, 63))
    assert map_tool.design_background(faint, s, None)[0].getbbox() is None


def test_manual_quarter_box_stops_at_the_floor_above_a_cliff():
    n, left, top, width, height = 16, 100, 200, 1200, 600
    image = Image.new("RGBA", (1400, 960))
    draw = ImageDraw.Draw(image)

    def at(c, r, down=0):
        return left + (c - r + n) / (2 * n) * width, top + (c + r) / (2 * n) * height + down

    draw.polygon([at(0, n), at(0, n, -100), at(0, 0, -100), at(n, 0, -100), at(n, 0), at(0, 0)], fill="#8a7a6a")
    draw.polygon([at(0, n), at(n, n), at(n, 0), at(n, 0, 60), at(n, n, 60), at(0, n, 60)], fill="#6a5a4a")
    draw.polygon([at(0, 0), at(n, 0), at(n, n), at(0, n)], fill="#4a8f4a")
    s = {"size": [n, n], "view": "quarter", "tileSize": 32}
    for inset in (0, 30):
        manual = [left + inset, top + inset // 2, width - 2 * inset, height - inset]
        _, boundary = colour_map(np.array(image), s, ["#4a8f4a", "#3a6fb0"], manual)
        assert boundary["box"] == manual


def test_colour_map_hazard_only_for_selected_style(map_dir):
    settings(map_dir, SETTINGS)
    base(map_dir)
    draft = map_terrain.review(map_dir)
    styles = draft["settings"]["styles"]
    styles[0].update({"pass": "walk", "hazard": True})
    map_terrain.confirm(map_dir, draft["revision"], [], settings=draft["settings"])
    assert map_tool.run(map_dir, no_props=True) == 0
    room = read(map_dir / "05-map/placement.json")
    assert [t["id"] for t in room["terrains"] if t["pass"] == "hazard"] == [styles[0]["id"]]
    assert [s for s in room["terrainReviewSettings"]["styles"] if "hazard" in s] == [styles[0]]


@pytest.mark.parametrize("size", [(1024, 512), (1024, 1024), (1536, 1024)])
@pytest.mark.parametrize("background", [None, "#dddddd", "#181818"])
def test_quarter_rim_ignores_transparent_or_flat_opaque_padding(size, background):
    image, s, expected, _ = quarter_concept(size, background)
    result, _ = colour_map(np.array(image), s, [t["color"] for t in TERRAINS])
    assert classify(result, TERRAINS) == expected


@pytest.mark.parametrize("pole", [8, 24, 60])
def test_quarter_rim_ignores_a_pole_above_the_top_vertex(pole):
    image, s, expected, _ = quarter_concept(pole=pole)
    result, _ = colour_map(np.array(image), s, [t["color"] for t in TERRAINS])
    assert classify(result, TERRAINS) == expected


def test_quarter_rim_survives_three_pixel_gaussian_blur():
    image, s, expected, _ = quarter_concept(blur=3)
    assert classify(colour_map(np.array(image), s, [t["color"] for t in TERRAINS])[0], TERRAINS) == expected


def test_quarter_box_override_and_actionable_failure_causes():
    image, s, expected, box = quarter_concept()
    background = Image.new("RGBA", image.size, "#dddddd")
    ImageDraw.Draw(background).rectangle((0, 0, 511, 1023), fill="#181818")
    background.alpha_composite(image)
    colors = [t["color"] for t in TERRAINS]
    with pytest.raises(ValueError, match="불투명 배경.*--box"):
        colour_map(np.array(background), s, colors)
    assert classify(colour_map(np.array(background), s, colors, box)[0], TERRAINS) == expected
    with pytest.raises(ValueError, match="2:1.*--box"):
        colour_map(np.array(image.resize((1024, 1536))), s, colors)
    ImageDraw.Draw(image).rectangle((450, 450, 575, 575), fill=(0, 0, 0, 0))
    with pytest.raises(ValueError, match="빈 영역.*--box"):
        colour_map(np.array(image), s, colors, box)


def test_pixel_accepts_a_manual_quarter_box(map_dir):
    settings(map_dir, {**SETTINGS, "view": "quarter"})
    status.prepare(map_dir)
    (map_dir / "01-design").mkdir()
    image, _, expected, box = quarter_concept()
    image.save(map_dir / "01-design/picked.png")
    status.finish(map_dir, "01-design", "done", [{"file": "01-design/picked.png", "label": "컨셉"}])
    assert pixel.run(map_dir, box=box) == 0
    assert classify(Image.open(map_dir / "02-pixel/pixel.png"), TERRAINS) == expected


def test_adjust_quarter_boundary_preserves_previous_work_on_invalid_input(map_dir):
    settings(map_dir, {**SETTINGS, "view": "quarter"})
    status.prepare(map_dir)
    candidate = "01-design/picked.png"
    path = map_dir / candidate
    path.parent.mkdir()
    image, _, expected, box = quarter_concept()
    background = Image.new("RGBA", image.size, "#dddddd")
    ImageDraw.Draw(background).rectangle((0, 0, 511, 1023), fill="#181818")
    background.alpha_composite(image)
    background.save(path)
    _, digest = pixel.load_design(path)
    assert pixel.preview(map_dir, candidate) == 0
    report_path = path.with_suffix(".preview.json")
    failed_preview = report_path.read_bytes()
    assert not read(report_path)["ok"]
    with pytest.raises(status.Stop, match="원본"):
        pixel.preview(map_dir, candidate, box, "0" * 64)
    with pytest.raises(status.Stop, match="바닥"):
        pixel.preview(map_dir, candidate, (0, 0, 10, 10), digest)
    assert report_path.read_bytes() == failed_preview
    assert pixel.preview(map_dir, candidate, box, digest) == 0
    assert read(report_path)["mapBoundary"]["method"] == "manual"

    status.finish(map_dir, "01-design", "done", [{"file": candidate, "label": "컨셉"}])
    assert pixel.run(map_dir) == 0
    assert classify(Image.open(map_dir / "02-pixel/pixel.png"), TERRAINS) == expected

    report_path.unlink()
    status.finish(map_dir, "02-pixel", "failed", message="경계 실패")
    status_path = map_dir / "status.json"
    previous_status = status_path.read_bytes()
    with pytest.raises(status.Stop, match="바닥"):
        pixel.run(map_dir, (0, 0, 10, 10), recovery=(candidate, digest))
    assert status_path.read_bytes() == previous_status
    assert pixel.run(map_dir, box, recovery=(candidate, digest)) == 0
    assert read(status_path)["steps"]["02-pixel"]["state"] == "needs_review"
    assert classify(Image.open(map_dir / "02-pixel/pixel.png"), TERRAINS) == expected

    assert pixel.run(map_dir) == 0
    assert read(map_dir / "02-pixel/terrain.json")["designBox"] == [*box, *image.size]
    assert classify(Image.open(map_dir / "02-pixel/pixel.png"), TERRAINS) == expected


def quarter_checker_with_wall(s, wall_cells, wall_height):
    cols, rows = s["size"]
    width, height = canvas(s)
    image = Image.new("RGBA", (width + 16, height + 192))
    mask = tile_mask(s)
    tiles = []
    for color in [*(t["color"] for t in TERRAINS), "#707070"]:
        tile = Image.new("RGBA", mask.shape[::-1], color)
        tile.putalpha(Image.fromarray(mask.astype(np.uint8) * 255))
        tiles.append(tile)

    for x, y in wall_cells:
        px, py = position(s, x, y)
        for rise in range(1, wall_height + 1):
            image.alpha_composite(tiles[2], (8 + px, 96 + py - rise))
    expected = []
    for y in range(rows):
        expected.append([])
        for x in range(cols):
            px, py = position(s, x, y)
            index = (x + y) % 2
            image.alpha_composite(tiles[index], (8 + px, 96 + py))
            expected[y].append(TERRAINS[index]["id"])
    return image, expected


def test_quarter_preview_refuses_a_clipped_floor_without_a_doodle(map_dir):
    s = {**SETTINGS, "view": "quarter", "size": [32, 16], "tileSize": 32}
    settings(map_dir, s)
    status.prepare(map_dir)
    assert "roomDoodle" not in read(map_dir / "requests/manifest.json")
    image, _ = quarter_checker_with_wall(s, [(x, 1) for x in range(2, 30)], 32)
    floor_bottom = 96 + canvas(s)[1]
    image.paste((0, 0, 0, 0), (0, floor_bottom - 8, image.width, floor_bottom))
    candidate = "01-design/picked.png"
    path = map_dir / candidate
    path.parent.mkdir()
    image.save(path)

    assert pixel.preview(map_dir, candidate) == 0
    report = read(path.with_suffix(".preview.json"))
    assert not report["ok"], report
    assert "mapBoundary" not in report
    assert "--box" in report["problems"][0]


@pytest.mark.parametrize("size,wall_height", [([128, 8], 16), ([128, 8], 24), ([16, 32], 8)])
def test_quarter_rectangular_floor_survives_a_rear_wall(map_dir, size, wall_height):
    s = {**SETTINGS, "view": "quarter", "size": size}
    cols, rows = size
    wall_cells = [(x, 1) for x in range(2, cols - 2)] if cols > rows else [(0, y) for y in range(rows)]
    image, expected = quarter_checker_with_wall(s, wall_cells, wall_height)
    settings(map_dir, s)
    status.prepare(map_dir)
    candidate = "01-design/picked.png"
    path = map_dir / candidate
    path.parent.mkdir()
    image.save(path)

    assert pixel.preview(map_dir, candidate) == 0
    report = read(path.with_suffix(".preview.json"))
    assert report["ok"], report
    assert report["mapBoundary"]["method"] == "front"
    status.finish(map_dir, "01-design", "done", [{"file": candidate, "label": "컨셉"}])
    assert pixel.run(map_dir) == 0
    assert classify(Image.open(map_dir / "02-pixel/pixel.png"), TERRAINS) == expected


def test_quarter_uses_front_when_the_rim_leaves_a_cell_empty():
    image, s, expected, _ = quarter_concept()
    rim = [8, 260, 1008, 504]
    # Clear one interior cell's rim sample points without touching the outline or the front samples.
    for dy in (.2, .4, .6, .8):
        for dx in (.2, .4, .6, .8):
            x = int(rim[0] + (3 + dx - 4 - dy + 8) * rim[2] / 16)
            y = int(rim[1] + (3 + dx + 4 + dy) * rim[3] / 16)
            image.putpixel((x, y), (0, 0, 0, 0))
    colors = [t["color"] for t in TERRAINS]
    with pytest.raises(ValueError, match="빈 영역"):
        colour_map(np.array(image), s, colors, rim)
    result, boundary = colour_map(np.array(image), s, colors)
    assert boundary == {"method": "front", "box": [8, 264, 1008, 504]}
    assert classify(result, TERRAINS) == expected


@pytest.mark.parametrize("fixture,method,box", [
    ("wall-1-mask.png", "front", [4, 3.5, 1767, 883.5]),
    ("wall-2-mask.png", "front", [0, 0, 1774, 887]),
    ("control.png", "rim", [1, .5, 638, 319]),
])
def test_wave18_quarter_boundary_preview_and_conversion(map_dir, fixture, method, box):
    fixtures = Path(__file__).parent / "fixtures/w18-b0"
    settings(map_dir, {**SETTINGS, "view": "quarter", "size": [24, 16]})
    candidate = "01-design/picked.png"
    path = map_dir / candidate
    path.parent.mkdir()
    with Image.open(fixtures / fixture) as original:
        if method == "front":
            image = Image.new("RGBA", original.size, "#205020")
            image.putalpha(original.convert("L"))
        else:
            image = original
        image.save(path)
    if method == "rim":
        spec = read(map_dir / "spec.json")
        with Image.open(fixtures / "control-auto-pixel.png") as original:
            baseline = original.resize((24, 16), Image.Resampling.NEAREST)
        # The palette used for the B0 conversion, before adding the front-edge fallback.
        spec["criteria"]["palette"]["colors"] = [
            "#0d0f1a", "#1c2233", "#2e3a55", "#46597d", "#7b8fb3", "#f2e8cf", "#d9c79e", "#b39a6b",
            "#7d6544", "#5a3b24", "#8a5a34", "#b98252", "#e0b27a", "#3b2a1e", "#a8323a", "#d65a4f",
            "#f0c75e", "#fff4d6", "#3e6b5a", "#6fa38a", "#5b3f6e", "#2a1d2e", "#c7d2e8", "#ffffff",
            "#7c5132", "#191e2f",
        ]
        status.write_json_atomic(map_dir / "spec.json", spec)
        settings(map_dir, spec["map"])
    status.prepare(map_dir)
    assert pixel.preview(map_dir, candidate) == 0
    report = read(path.with_suffix(".preview.json"))
    assert report["ok"] and report["fits"], report
    assert report["mapBoundary"] == {
        "box": box, "method": method, "size": [24, 16],
        "source": {"file": candidate, "sha256": status.sha256(path)},
    }
    status.finish(map_dir, "01-design", "done", [{"file": candidate, "label": "컨셉"}])
    assert pixel.run(map_dir) == 0
    result = Image.open(map_dir / "02-pixel/pixel.png").convert("RGBA")
    assert result.size == (24, 16)
    if method == "rim":
        assert result.tobytes() == baseline.tobytes()


@pytest.mark.parametrize("case", ["matching", "new-content", "wrong-size", "broken-json", "old-report", "invalid-box", "override"])
def test_quarter_conversion_uses_only_a_matching_preview_box(map_dir, monkeypatch, case):
    import map_geometry

    settings(map_dir, {**SETTINGS, "view": "quarter"})
    status.prepare(map_dir)
    candidate = "01-design/picked.png"
    path = map_dir / candidate
    path.parent.mkdir()
    image, _, _, manual = quarter_concept()
    image.save(path)
    assert pixel.preview(map_dir, candidate, box=manual) == 0
    report_path = path.with_suffix(".preview.json")
    report = read(report_path)
    assert report["mapBoundary"]["method"] == "manual"
    if case == "new-content":
        image.putpixel((0, 0), (1, 1, 1, 1))
        image.save(path)
    elif case == "wrong-size":
        report["mapBoundary"]["size"] = [16, 8]
        status.write_json_atomic(report_path, report)
    elif case == "broken-json":
        report_path.write_text("{")
    elif case == "old-report":
        status.write_json_atomic(report_path, {**report, "version": 0})
    elif case == "invalid-box":
        report["mapBoundary"]["box"][2] = 0
        status.write_json_atomic(report_path, report)
    calls = []
    colour_map = map_geometry.colour_map

    def sample(source, settings, colors, box=None, **kwargs):
        calls.append(box)
        return colour_map(source, settings, colors, box, **kwargs)

    monkeypatch.setattr(map_geometry, "colour_map", sample)
    status.finish(map_dir, "01-design", "done", [{"file": candidate, "label": "컨셉"}])
    override = [manual[0], manual[1] + 1, *manual[2:]]
    assert pixel.run(map_dir, box=override if case == "override" else None) == 0
    if case == "override":
        assert calls == [override]
    elif case == "matching":
        assert calls == [manual]
    else:
        assert calls[-1] is None


@pytest.mark.parametrize("view", ["side", "top-down", "quarter"])
@pytest.mark.parametrize("footprint", [[1, 1], [2, 1], [2, 2], [3, 2]])
def test_prop_footprint_covers_exactly_its_whole_map_cells(view, footprint):
    from prop_geometry import canvas as prop_canvas
    s = {**SETTINGS, "view": view}
    prop = {"tileSize": 16, "view": view, "footprint": footprint, "heightAllowance": 1, "shadow": False}
    fw, fh = footprint
    local = {**s, "size": footprint}
    image = Image.new("RGBA", prop_canvas(prop))
    w, h = tile_size(s)
    red = np.zeros((h, w, 4), np.uint8)
    red[tile_mask(s)] = (255, 0, 0, 255)
    # The floor sits below the height allowance, exactly as P4's reference frame does.
    floor_h = canvas(local)[1]
    for y in range(fh):
        for x in range(fw):
            px, py = position(local, x, y)
            image.alpha_composite(Image.fromarray(red), (px, py + image.height - floor_h))
    anchor = default_placement(prop)["anchor"]
    preview, geometry, _, _ = render(s, [["grass"] * 8 for _ in range(8)], TERRAINS, [], [{"name": "crate", "x": 2, "y": 3}], {"crate": {"image": image, "anchor": anchor, "footprint": footprint}})
    actual = np.all(np.array(preview)[..., :3] == (255, 0, 0), axis=2)
    expected = np.zeros(actual.shape, bool)
    ox, oy = geometry["origin"]
    for y in range(3, 3 + fh):
        for x in range(2, 2 + fw):
            px, py = position(s, x, y)
            expected[oy + py:oy + py + h, ox + px:ox + px + w] |= tile_mask(s)
    assert np.array_equal(actual, expected)


def test_map_failure_uses_the_colour_map_stage_label(map_dir):
    base(map_dir)
    status.finish(map_dir, "02-pixel", "failed", message="빈 칸을 채우세요.")
    stop = status.prepare(map_dir)["stop"]
    assert "칸 색상표" in stop and "픽셀 그림" not in stop


def test_v2_exports_ground_without_props_and_keeps_preview_pixels(map_dir):
    finished_prop(map_dir)
    settings(map_dir, {**SETTINGS, "props": ["tree"]})
    base(map_dir)
    assert map_tool.run(map_dir, [{"name": "tree", "x": 2, "y": 2}]) == 0
    data = read(map_dir / "map.json")
    assert data["version"] == 2
    assert data["ground"] == {"file": "map-ground.png", "size": [128, 128]}
    assert data["pass"] == ["........"] * 8
    ground = Image.open(map_dir / "map-ground.png").convert("RGBA")
    tree = Image.open(map_dir.parent / "tree/tree.png").convert("RGBA")
    ground.alpha_composite(tree, (32, 16))
    assert ground.tobytes() == Image.open(map_dir / "map-preview.png").tobytes()
    assert "passCheck" not in data


def test_map_redo_keeps_picture_sources_and_composites_the_preview(map_dir):
    finished_prop(map_dir)
    settings(map_dir, {**SETTINGS, "props": ["tree"]})
    base(map_dir)
    assert map_tool.run(map_dir, [{"name": "tree", "x": 2, "y": 2}]) == 0
    step = map_dir / "05-map"
    (step / "pictures").mkdir()
    background = {"id": "back", "file": "pictures/back.png", "at": [-1, 0], "layer": "back", "order": 0,
                  "parallax": 0.5}
    foreground = {"id": "front", "file": "pictures/front.png", "at": [32, 16], "layer": "front", "order": 0,
                  "display": "smooth", "resolution": 2.5}
    Image.new("RGBA", (8, 8), "#aa0000").save(step / background["file"])
    Image.new("RGBA", (10, 10), "#0000cc").save(step / foreground["file"])
    originals = {p["file"]: (step / p["file"]).read_bytes() for p in (background, foreground)}
    path = step / "placement.json"
    layout = read(path)
    layout["pictures"] = [background, foreground]
    layout["terrains"][0]["draw"] = False
    status.write_json_atomic(path, layout)
    decide(map_dir, "redo")
    assert map_tool.run(map_dir) == 0
    assert read(map_dir / "map.json")["pictures"] == [background, foreground]
    assert read(step / "_attempt-1/placement.json")["pictures"] == [background, foreground]
    for file, data in originals.items():
        assert (step / file).read_bytes() == data
    with Image.open(map_dir / "map-preview.png") as preview, Image.open(map_dir / "map-ground.png") as ground:
        assert preview.getpixel((0, 0)) == (170, 0, 0, 255)
        assert ground.getpixel((0, 0))[3] == 0
        assert preview.getpixel((35, 19)) == (0, 0, 204, 255)
        assert preview.getpixel((36, 19)) != (0, 0, 204, 255)


def test_room_with_a_picture_and_no_terrain_order_gets_no_motion_notice(map_dir):
    base(map_dir)
    assert map_tool.run(map_dir, no_props=True) == 0
    step = map_dir / "05-map"
    (step / "pictures").mkdir()
    Image.new("RGBA", (8, 8), "#aa0000").save(step / "pictures/back.png")
    layout = read(step / "placement.json")
    layout["pictures"] = [{"id": "back", "file": "pictures/back.png", "at": [0, 0], "layer": "back", "order": 0}]
    status.write_json_atomic(step / "placement.json", layout)
    decide(map_dir, "redo")
    assert map_tool.run(map_dir) == 0
    made = read(map_dir / "map.json")
    assert made["pictures"] == layout["pictures"] and "terrainOrder" not in made
    checks = read(map_dir / "status.json")["steps"]["05-map"]["checks"]
    assert "움직임 겹침" not in next(check["detail"] for check in checks if check["id"] == "preview")


def test_v1_working_layout_upgrades_with_pass_check_only_in_working_file(map_dir):
    finished_prop(map_dir, view="quarter")
    settings(map_dir, {**SETTINGS, "view": "quarter", "props": ["tree"]})
    base(map_dir)
    working = map_dir / "05-map/placement.json"
    working.parent.mkdir()
    original = {"version": 1, "props": [{"name": "tree", "x": 2, "y": 2}],
                "terrain": [["color:#205020"] * 8 for _ in range(8)]}
    status.write_json_atomic(working, original)
    assert map_tool.run(map_dir) == 0
    data = read(map_dir / "map.json")
    assert data["version"] == 2 and data["pass"][2][2] == "#"
    assert "pass" not in data["props"][0]
    assert read(working) == {**data, "passCheck": "needed", "terrainEdits": [], "propPassageMigrated": True,
                             "terrainMigratedFrom": map_terrain.layout_fingerprint(original)}
    placement = read(working)
    placement["props"][0]["pass"] = "walk"
    status.write_json_atomic(working, placement)
    decide(map_dir, "redo")
    status.prepare(map_dir)
    assert map_tool.run(map_dir) == 0
    assert read(working)["passCheck"] == "needed"
    assert read(working)["propPassageMigrated"] is True
    assert read(working)["props"][0]["pass"] == "walk"


@pytest.mark.parametrize("layout", [16, 47])
def test_undrawn_terrain_clears_base_but_keeps_overhanging_boundary(layout):
    from map_geometry import render_ground
    terrain = [["grass"] * 4 + ["dirt"] * 4 for _ in range(8)]
    ts = synthetic_set(layout)
    boundary = ts["tiles"][9 if layout == 16 else 241]
    boundary.paste(ts["lowerImage"].crop((0, 0, 8, 16)), (0, 0))
    drawn = [{**t, "draw": t["id"] != "dirt"} for t in TERRAINS]
    ground, _, _ = render_ground(SETTINGS, terrain, drawn, [ts])
    assert ground.getpixel((112, 48)) == (0, 0, 0, 0)
    if layout == 16:
        assert ground.getpixel((57, 48)) == (0, 0, 0, 0)
        assert ground.getpixel((68, 48))[3] == 255
    else:
        assert ground.getpixel((49, 48)) == (0, 0, 0, 0)
        assert ground.getpixel((60, 48))[3] == 255


def test_empty_colour_reconfirmation_keeps_finished_layout(map_dir):
    base(map_dir)
    draft = map_terrain.review(map_dir)
    map_terrain.confirm(map_dir, draft["revision"], [])
    assert map_tool.run(map_dir, no_props=True) == 0
    decide(map_dir, "confirm")
    status.prepare(map_dir)
    before = (map_dir / map_terrain.TERRAIN).read_bytes()
    map_terrain.confirm(map_dir, map_terrain.review(map_dir)["revision"], [])
    assert (map_dir / map_terrain.TERRAIN).read_bytes() == before
    assert status.read_status(map_dir)["steps"]["05-map"]["state"] == "done"


def test_review_ready_tileset_can_be_used_for_the_colour_table_and_map_draft(map_dir):
    finished_tileset(map_dir, "ground")
    status.write_json_atomic(map_dir.parent / "ground/status.json", {"steps": {"05-tileset": {"state": "needs_review"}}})
    settings(map_dir, {**SETTINGS, "tilesets": ["ground"]})
    base(map_dir)
    draft = map_terrain.review(map_dir)
    assert {t["id"] for t in draft["terrains"]} == {"asset:grass", "asset:dirt"}
    map_terrain.confirm(map_dir, draft["revision"], [])
    assert map_tool.run(map_dir, no_props=True) == 0
    assert status.read_status(map_dir)["steps"]["05-map"]["state"] == "needs_review"


def test_new_room_layer_order_uses_links_then_area_and_stops_on_missing_pairs_or_cycles():
    layers = [{"id": k, "draw": k != "sky"} for k in ("water", "path", "grass", "sky")]
    grid = [["path", "water"], ["grass", "grass"]]
    links = [{"upper": a, "lower": b} for a, b in
             [("path", "grass"), ("water", "path"), ("water", "grass")]]
    ordered = ["sky", "grass", "path", "water"]
    assert map_tool.initial_terrain_order(grid, layers, links) == (ordered, "")
    overlay = {"upper": "water", "lower": None, "layout": 16}
    assert map_tool.initial_terrain_order(grid, layers, [*links[:-1], overlay]) == (ordered, "")
    order, notice = map_tool.initial_terrain_order(grid, layers, links[:-1])
    assert order is None and "짝" in notice
    order, notice = map_tool.initial_terrain_order(grid, layers, links + [{"upper": "grass", "lower": "water"}])
    assert order is None and "순환" in notice
    assert map_tool.initial_terrain_order(grid, layers, [
        {"upper": "path", "lower": None, "layout": 16}, {"upper": "water", "lower": "path"}
    ])[0] is None


def test_room_tileset_starts_linked_and_side_sky_left_undrawn(map_dir):
    # W60d: the tileset chosen for a new room is not chosen again in the colour table; a side room over its concept
    # stands on the linked ground and leaves the linked sky undrawn.
    finished_tileset(map_dir, "ground")
    settings(map_dir, {**SETTINGS, "tilesets": ["ground"]})
    prepare_pixel_design(map_dir)
    assert pixel.run(map_dir) == 0
    draft = map_terrain.review(map_dir)
    assert draft["settings"]["links"] == [{"name": "ground", "upper": "asset:grass", "lower": "asset:dirt"}]
    passes = {style["id"]: style["pass"] for style in draft["settings"]["styles"]}
    assert passes == {"asset:grass": "block", "asset:dirt": "walk"}
    map_terrain.confirm(map_dir, draft["revision"], [], settings=draft["settings"], side_choice="first")
    assert map_tool.run(map_dir, no_props=True) == 0
    result = read(map_dir / "map.json")
    assert result["terrainOrder"] == ["asset:dirt", "asset:grass"]
    assert read(map_dir / "05-map/placement.json")["terrainOrder"] == result["terrainOrder"]
    assert any(p["id"] == "design-background" for p in result["pictures"])
    assert {t["id"]: t.get("draw", True) for t in result["terrains"]} == {"asset:grass": True, "asset:dirt": False}


def test_existing_side_room_keeps_its_passes_and_drawn_sky_without_review_settings(map_dir):
    # W60d reviews 3 and 4: a room drawn before the colour table kept settings keeps the passes the room editor saved
    # and its sky drawn, when the colour table is confirmed again.
    finished_tileset(map_dir, "ground")
    settings(map_dir, {**SETTINGS, "tilesets": ["ground"]})
    prepare_pixel_design(map_dir)
    assert pixel.run(map_dir) == 0
    draft = map_terrain.review(map_dir)
    map_terrain.confirm(map_dir, draft["revision"], [], settings=draft["settings"], side_choice="first")
    assert map_tool.run(map_dir, no_props=True) == 0
    table_path = map_dir / map_terrain.TERRAIN
    table = read(table_path)
    table.pop("terrainReviewSettings", None)
    status.write_json_atomic(table_path, table)
    # The room editor saved its work with both terrains walkable and the sky's draw value missing, as older rooms have.
    layout = read(map_dir / "map.json")
    layout.pop("terrainReviewSettings", None)
    layout.pop("terrainOrder", None)
    layout["terrains"] = [{key: value for key, value in t.items() if key != "draw"} | {"pass": "walk"}
                          for t in layout["terrains"]]
    status.write_json_atomic(map_dir / "05-map/placement.json", layout)
    again = map_terrain.review(map_dir)
    assert {style["id"]: style["pass"] for style in again["settings"]["styles"]} == {"asset:grass": "walk", "asset:dirt": "walk"}
    map_terrain.confirm(map_dir, again["revision"], [], settings=again["settings"], side_choice="first")
    decide(map_dir, "redo")
    assert status.prepare(map_dir)["next"] == "05-map"
    assert map_tool.run(map_dir, no_props=True) == 0
    result = read(map_dir / "map.json")
    assert "terrainOrder" not in result
    assert {t["id"]: (t["pass"], t.get("draw", True)) for t in result["terrains"]} == {
        "asset:grass": ("walk", True), "asset:dirt": ("walk", True)}


def test_map_finish_cannot_bypass_app_confirmation(map_dir):
    base(map_dir)
    status.finish(map_dir, "02-pixel", "needs_review")
    with pytest.raises(status.Stop, match="앱"):
        status.finish(map_dir, "02-pixel", "done")


def test_live_colour_confirmation_merges_paint_saved_after_journaling(map_dir, monkeypatch):
    base(map_dir)
    draft = map_terrain.review(map_dir)
    path = map_dir / map_terrain.TERRAIN
    prepare = status.prepare
    grass, dirt = "color:#205020", "color:#805030"
    late_edits = [{"x": 0, "y": 0, "terrain": grass}, {"x": 1, "y": 0, "terrain": dirt}]

    def save_before_prepare(*args):
        assert read(map_dir / "decisions.json")["decisions"][0]["kind"] == "confirm"
        data = {"version": 1, "terrains": draft["terrains"], "terrain": draft["terrain"]}
        status.write_json_atomic(path, {**map_terrain.painted(data, late_edits), "edits": late_edits})
        return prepare(*args)

    monkeypatch.setattr(status, "prepare", save_before_prepare)
    cell = {"x": 0, "y": 0, "terrain": dirt}
    assert "덮어쓴 1칸" in map_terrain.confirm(map_dir, draft["revision"], [cell])["notice"]
    assert read(path)["edits"] == [cell, late_edits[1]]


@pytest.mark.parametrize("change", ["pixel", "design", "missing-pixel"])
def test_interrupted_confirmation_recovers_draft_when_review_changed(map_dir, monkeypatch, change):
    design = prepare_pixel_design(map_dir)
    assert pixel.run(map_dir) == 0
    draft = map_terrain.review(map_dir)
    cell = {"x": 1, "y": 0, "terrain": "color:#805030"}
    with monkeypatch.context() as patch:
        patch.setattr(status, "prepare", lambda *args: {"handled": [], "stop": "interrupted"})
        with pytest.raises(status.Stop, match="interrupted"):
            map_terrain.confirm(map_dir, draft["revision"], [cell], side_choice="first")
    if change == "design":
        Image.new("RGBA", (128, 128), "#805030").save(design)
    elif change == "pixel":
        Image.new("RGBA", (8, 8), "#805030").save(map_dir / map_terrain.PIXEL)
    else:
        (map_dir / map_terrain.PIXEL).unlink()
    status.prepare(map_dir)
    recovery = status.read_status(map_dir)["steps"]["02-pixel"]["terrainRecovery"]
    assert recovery["cells"] == [cell]
    assert "처리할 수 없" in recovery["message"]
    assert status.read_status(map_dir)["steps"]["02-pixel"]["handled"] == ["d1"]
    if change == "pixel":
        reopened = map_terrain.review(map_dir)
        map_terrain.confirm(map_dir, reopened["revision"], reopened["recovery"]["cells"], side_choice="first")
        assert "recovery" not in map_terrain.review(map_dir)
    else:
        decision = read(map_dir / "decisions.json")
        decision["decisions"].append({"id": "d2", "kind": "redo", "step": "02-pixel", "reason": "디자인 변경", "choice": None, "at": NOW})
        status.write_json_atomic(map_dir / "decisions.json", decision)
        assert status.prepare(map_dir)["next"] == "02-pixel"
        assert pixel.run(map_dir) == 0
        assert map_terrain.review(map_dir)["recovery"]["cells"] == [cell]


def test_colour_confirmation_rejects_changed_tile_images(map_dir):
    finished_tileset(map_dir, "path_tiles", 47)
    settings(map_dir, {**SETTINGS, "tilesets": ["path_tiles"]})
    prepare_pixel_design(map_dir)
    assert pixel.run(map_dir) == 0
    draft = map_terrain.review(map_dir)
    rec = status.read_status(map_dir)["steps"]["02-pixel"]
    for name in ("tiles.png", "lower.png"):
        rel = f"../path_tiles/{name}"
        assert rec["inputs"][rel] == status.sha256(map_dir / rel)
    path = map_dir.parent / "path_tiles/lower.png"
    Image.new("RGBA", (16, 16), "#FFFFFF").save(path)
    with pytest.raises(status.Stop, match="입력"):
        map_terrain.confirm(map_dir, draft["revision"], [])


def test_pixel_rerun_keeps_current_and_recent_attempt_paint(map_dir):
    finished_tileset(map_dir, "path_tiles", 47)
    settings(map_dir, {**SETTINGS, "tilesets": ["path_tiles"]})
    prepare_pixel_design(map_dir)
    assert pixel.run(map_dir) == 0
    path = map_dir / map_terrain.TERRAIN
    data = read(path)
    current = {"x": 1, "y": 0, "terrain": "asset:dirt"}
    earlier = {"x": 2, "y": 0, "terrain": "asset:dirt"}
    archive = path.parent / "_attempt-1"
    archive.mkdir()
    status.write_json_atomic(archive / path.name, {**map_terrain.painted(data, [earlier]), "edits": [earlier]})
    status.write_json_atomic(path, {**map_terrain.painted(data, [current]), "edits": [current]})
    assert pixel.run(map_dir) == 0
    assert read(path)["edits"] == [earlier, current]
    (archive / path.name).write_text("{", encoding="utf-8")
    before = path.read_bytes()
    assert pixel.run(map_dir) == 1
    assert path.read_bytes() == before
    assert "_attempt-1/terrain.json" in status.read_status(map_dir)["steps"]["02-pixel"]["message"]


@pytest.mark.parametrize("archived", [False, True])
def test_map_rereads_placement_before_write(map_dir, monkeypatch, archived):
    base(map_dir)
    grass, dirt = "color:#205020", "color:#805030"
    assert map_tool.run(map_dir, no_props=True) == 0
    status.start(map_dir, "05-map")
    path = map_dir / "05-map/placement.json"
    if archived:
        target = path.parent / "_attempt-1" / path.name
        target.parent.mkdir()
        old_edits = [{"x": 0, "y": 0, "terrain": dirt}]
        status.write_json_atomic(target, {**map_terrain.painted(read(path), old_edits), "terrainEdits": old_edits})
    draw = map_tool.render_preview
    late_edits = [{"x": 0, "y": 0, "terrain": grass}, {"x": 1, "y": 0, "terrain": dirt}]

    def render_with_late_paint(*args):
        monkeypatch.setattr(map_tool, "render_preview", draw)
        data = read(path)
        status.write_json_atomic(path, {**map_terrain.painted(data, late_edits), "terrainEdits": late_edits})
        return draw(*args)

    monkeypatch.setattr(map_tool, "render_preview", render_with_late_paint)
    assert map_tool.run(map_dir, cells=[(0, 0, dirt)]) == 0
    assert read(map_dir / "map.json")["terrain"][0][:2] == [dirt, dirt]
    assert read(path)["terrainEdits"] == [{**late_edits[0], "terrain": dirt}, late_edits[1]]
    assert "덮어쓴 1칸" in status.read_status(map_dir)["steps"]["05-map"]["message"]


@pytest.mark.parametrize("existing_table", [False, True])
def test_map_rereads_colour_table_before_write(map_dir, monkeypatch, existing_table):
    base(map_dir)
    dirt = "color:#805030"
    assert map_tool.run(map_dir, no_props=True) == 0
    status.start(map_dir, "05-map")
    path = map_dir / map_terrain.TERRAIN
    data = map_terrain.table(map_dir, read(map_dir / "spec.json"))
    if existing_table:
        status.write_json_atomic(path, data)
    draw = map_tool.render_preview
    cell = {"x": 2, "y": 0, "terrain": dirt}

    def render_with_late_colour(*args):
        monkeypatch.setattr(map_tool, "render_preview", draw)
        status.write_json_atomic(path, {**data, "edits": [cell]})
        return draw(*args)

    monkeypatch.setattr(map_tool, "render_preview", render_with_late_colour)
    assert map_tool.run(map_dir, cells=[(0, 0, dirt)]) == 0
    assert read(map_dir / "map.json")["terrain"][0][:3] == [dirt, "color:#205020", dirt]
    assert Image.open(map_dir / "map-ground.png").convert("RGBA").getpixel((40, 8)) == (128, 80, 48, 255)
    assert read(map_dir / "05-map/placement.json")["terrainEdits"] == [{"x": 0, "y": 0, "terrain": dirt}]


def test_map_retries_after_result_write_is_interrupted(map_dir, monkeypatch):
    base(map_dir)
    result = map_dir / "map.json"
    write = map_tool.write_png_atomic

    def interrupt_after_result(path, data):
        output = write(path, data)
        if path == map_dir / "map-ground.png":
            raise KeyboardInterrupt("interrupted after map.json")
        return output

    with monkeypatch.context() as patch:
        patch.setattr(map_tool, "write_png_atomic", interrupt_after_result)
        with pytest.raises(KeyboardInterrupt, match="interrupted after map.json"):
            map_tool.run(map_dir, no_props=True)
    assert result.exists()
    assert map_tool.run(map_dir, no_props=True) == 0


def test_map_preserves_an_output_edited_during_drawing(map_dir, monkeypatch):
    base(map_dir)
    dirt = "color:#805030"
    assert map_tool.run(map_dir, no_props=True) == 0
    status.start(map_dir, "05-map")
    path = map_dir / "map.json"
    working = map_dir / "05-map/placement.json"
    previews = [map_dir / name for name in ("map-ground.png", "map-preview.png")]
    before = [file.read_bytes() for file in [working, *previews]]
    draw = map_tool.render_preview
    external = read(path)
    external["terrain"][0][1] = dirt
    edited = json.dumps(external).encode()

    def render_with_external_edit(*args):
        path.write_bytes(edited)
        return draw(*args)

    monkeypatch.setattr(map_tool, "render_preview", render_with_external_edit)
    assert map_tool.run(map_dir, cells=[(0, 0, dirt)]) == 1
    assert path.read_bytes() == edited
    assert [file.read_bytes() for file in [working, *previews]] == before
    backup, = (map_dir / "05-map/_attempt-1").glob("*/map.json")
    assert backup.read_bytes() == edited
    message = status.read_status(map_dir)["steps"]["05-map"]["message"]
    assert "만드는 동안 map.json이 바뀌어 덮지 않았습니다" in message and "05 화면에서 칠해 주세요" in message
    assert str(backup.relative_to(map_dir)) in message


def test_retry_after_first_draw_conflict_does_not_import_the_edited_result(map_dir, monkeypatch):
    base(map_dir)
    dirt = "color:#805030"
    path = map_dir / "map.json"
    draw = map_tool.render_preview
    original = map_terrain.table(map_dir, read(map_dir / "spec.json"))["terrain"]
    edited = {"version": 2, "terrain": [row.copy() for row in original], "props": []}
    edited["terrain"][0][1] = dirt

    def render_with_new_result(*args):
        status.write_json_atomic(path, edited)
        return draw(*args)

    with monkeypatch.context() as patch:
        patch.setattr(map_tool, "render_preview", render_with_new_result)
        assert map_tool.run(map_dir, no_props=True) == 1
    assert read(path) == edited
    path.unlink()
    decide(map_dir, "redo")
    assert status.prepare(map_dir)["next"] == "05-map"
    assert map_tool.run(map_dir, no_props=True) == 0
    assert read(path)["terrain"] == original
    backup, = (map_dir / "05-map/_attempt-1").glob("output-changed-*/map.json")
    assert read(backup) == edited


@pytest.mark.parametrize("previous_output", [False, True])
def test_map_backs_up_each_new_output_edit_on_retry(map_dir, monkeypatch, previous_output):
    base(map_dir)
    path = map_dir / "map.json"
    draw = map_tool.render_preview
    original = map_terrain.table(map_dir, read(map_dir / "spec.json"))["terrain"]
    if previous_output:
        assert map_tool.run(map_dir, no_props=True) == 0
        status.start(map_dir, "05-map")
    tool_output = path.read_bytes() if previous_output else None
    edited = {"version": 2, "terrain": [row.copy() for row in original], "props": []}
    edited["terrain"][0][1] = "color:#805030"

    def render_with_external_result(*args):
        status.write_json_atomic(path, edited)
        return draw(*args)

    with monkeypatch.context() as patch:
        patch.setattr(map_tool, "render_preview", render_with_external_result)
        assert map_tool.run(map_dir, no_props=True) == 1
    first = path.read_bytes()
    edited["terrain"][0][2] = "color:#805030"
    status.write_json_atomic(path, edited)
    second = path.read_bytes()
    decide(map_dir, "redo")
    assert status.prepare(map_dir)["next"] == "05-map"
    assert map_tool.run(map_dir, no_props=True) == 1
    assert path.read_bytes() == second
    backups = (map_dir / "05-map").glob("_attempt-*/output-changed-*/map.json")
    assert {backup.read_bytes() for backup in backups} == {first, second}

    if tool_output is None:
        path.unlink()
    else:
        path.write_bytes(tool_output)
    decide(map_dir, "redo")
    assert map_tool.run(map_dir, no_props=True) == 0
    assert read(path)["terrain"] == original


@pytest.mark.parametrize("step, name, key", [
    ("02-pixel", "terrain.json", "edits"), ("05-map", "placement.json", "terrainEdits")])
def test_redo_keeps_paint_from_current_and_previous_attempt(map_dir, step, name, key):
    path = map_dir / step / name
    dirt = "color:#805030"
    if step == "02-pixel":
        prepare_pixel_design(map_dir)
        assert pixel.run(map_dir) == 0
    else:
        base(map_dir)
        assert map_tool.run(map_dir, no_props=True) == 0
    data = read(path)
    st = status.read_status(map_dir)
    st["steps"][step]["attempt"] = 2
    status.save(map_dir, st)
    cells = [{"x": n, "y": 0, "terrain": dirt} for n in range(2)]
    archive = path.parent / "_attempt-1"
    archive.mkdir()
    for target, cell in zip((archive / name, path), cells):
        status.write_json_atomic(target, {**map_terrain.painted(data, [cell]), key: [cell]})
    path_decisions = map_dir / "decisions.json"
    decision = {"id": "d1", "step": step, "kind": "redo", "reason": "다시 만들기", "choice": None, "at": NOW}
    status.write_json_atomic(path_decisions, {**read(path_decisions), "decisions": [decision]})
    assert status.prepare(map_dir)["next"] == step
    assert (pixel.run(map_dir) if step == "02-pixel" else map_tool.run(map_dir)) == 0
    assert read(path)[key] == cells


def test_colour_reconfirmation_keeps_map_paint_when_prop_is_unfinished(map_dir):
    finished_prop(map_dir)
    settings(map_dir, {**SETTINGS, "props": ["tree"]})
    base(map_dir)
    dirt = "color:#805030"
    assert map_tool.run(map_dir, [{"name": "tree", "x": 2, "y": 2}], cells=[(1, 0, dirt)]) == 0
    path = map_dir.parent / "tree/status.json"
    ready = read(path)
    status.write_json_atomic(path, {"version": 1, "steps": {"05-prop": {"state": "pending"}}})
    draft = map_terrain.review(map_dir)
    map_terrain.confirm(map_dir, draft["revision"], [{"x": 0, "y": 0, "terrain": dirt}])
    working = map_dir / "05-map/placement.json"
    assert read(working)["terrainEdits"] == [{"x": 1, "y": 0, "terrain": dirt}]
    status.write_json_atomic(path, ready)
    assert map_tool.run(map_dir) == 0
    assert read(map_dir / "map.json")["terrain"][0][:2] == [dirt, dirt]


@pytest.mark.parametrize(("layout", "indices", "fallbacks"), [
    (6, [3, 5, 0, 3, 1, 1, 2, 3, 4, 3, 0, 3, 3, 3, 3, 3], [0, 5, 21, 69, 80, 81, 84, 85]),
    (10, [3, 5, 8, 6, 9, 1, 2, 3, 4, 3, 0, 3, 7, 3, 3, 3], [0, 21, 69, 81, 84, 85]),
])
def test_wall_piece_table(layout, indices, fallbacks):
    masks = dict(zip([68, 17, 20, 65, 64, 1, 5, 80, 4, 16][:layout], range(layout)))
    neighbors = [0, 1, 4, 5, 16, 17, 20, 21, 64, 65, 68, 69, 80, 81, 84, 85]
    pieces = [piece_for(mask, masks, 3) for mask in neighbors]
    assert [index for index, _ in pieces] == indices
    assert [mask for mask, (_, fallback) in zip(neighbors, pieces) if fallback] == fallbacks


def test_cli_wall_strokes_and_door_keep_the_layout_and_preview(map_dir, tmp_path):
    fixture = Path(__file__).with_name("map_wall") / "wall_fixture.py"
    subprocess.run([sys.executable, str(fixture), str(tmp_path)], check=True)
    s = {**SETTINGS, "view": "quarter", "tileSize": 32}
    settings(map_dir, s)
    base(map_dir)

    def run(*args):
        return subprocess.run([sys.executable, map_tool.__file__, str(map_dir), *args],
                              capture_output=True, text=True, check=True).stdout

    summary = run("--wall", "gray_wall", "2", "1", "2", "4",
                  "--wall", "gray_wall:low", "1", "1", "1", "1",
                  "--exit", "gate", "2", "2", "gray_door", "gray_door_open")
    assert "대신 그린 벽 조각 1칸" in summary
    output = read(map_dir / "map.json")
    assert output["walls"][1][1:3] == ["gray_wall:low", "gray_wall"]
    assert [row[2] for row in output["wallPieces"][1:5]] == [1, -1, 1, 5]
    assert output["exits"] == [{"id": "gate", "cell": [2, 2], "frame": "gray_door", "openFrame": "gray_door_open"}]
    assert output["pass"][1][1:3] == "##"
    assert output["pass"][2][2] == "."
    preview_file = map_dir / "map-preview.png"
    before = preview_file.read_bytes()
    x, y = position(s, 2, 2)
    ox, oy = output["preview"]["origin"]
    with Image.open(preview_file) as preview:
        assert preview.getpixel((x + 20 + ox, y - 25 + oy)) == (114, 84, 43, 255)
    decide(map_dir, "redo")
    run()
    assert read(map_dir / "map.json") == output
    assert preview_file.read_bytes() == before

    draft_file = map_dir / "05-map/placement.json"
    draft = read(draft_file)
    draft["wallPieces"][4][2] = 0
    # W60f review 6: changing an exit from the command line keeps how it opens and where it leads.
    kept = {"opens": "switch", "switch": 0, "link": {"room": "hall", "exit": "south"}}
    draft["exits"] = [{**draft["exits"][0], **kept}]
    status.write_json_atomic(draft_file, draft)
    decide(map_dir, "redo")
    run("--exit", "gate", "2", "2", "--wall", "none", "1", "1", "1", "1")
    updated = read(map_dir / "map.json")
    assert updated["walls"][1][1] is None
    assert [row[2] for row in updated["wallPieces"][1:5]] == [3, -1, 1, 0]
    assert updated["exits"] == [{"id": "gate", "cell": [2, 2], **kept}]
    assert updated["pass"][2][2] == "."


def test_cli_moving_key_door_keeps_its_locked_picture_and_key_items(wall_map):
    map_dir, draft_file = wall_map

    def run(*args):
        result = subprocess.run([sys.executable, map_tool.__file__, str(map_dir), *args], capture_output=True, text=True)
        assert result.returncode == 0, result.stdout + result.stderr
        return read(map_dir / "map.json")

    decide(map_dir, "redo")
    run("--exit", "gate", "2", "2", "gray_door_open", "gray_door_open")
    draft = read(draft_file)
    draft["exits"][0].update(opens="key", lockedFrame="gray_door", framePosition="cell")
    draft["items"] = [{"asset": "brass_key", "at": [64, 32], "order": 0, "role": "key"}]
    status.write_json_atomic(draft_file, draft)
    decide(map_dir, "redo")
    output = run("--exit", "gate", "2", "3", "gray_door_open", "gray_door_open")
    assert output["exits"] == [{**draft["exits"][0], "cell": [2, 3]}]
    assert output["items"] == draft["items"]
    x, y = position({**SETTINGS, "view": "quarter", "tileSize": 32}, 2, 3)
    ox, oy = output["preview"]["origin"]
    with Image.open(map_dir / "map-preview.png") as preview:
        assert preview.getpixel((x + 20 + ox, y - 25 + oy)) == (114, 84, 43, 255)


@pytest.mark.parametrize(("view", "tile", "raised", "legacy_at", "cell_at"), [
    ("top-down", 32, False, (64, 0), (64, 16)),
    ("top-down", 31, False, (62, -1), (61, 14)),
    ("side", 32, False, (64, 16), (64, 16)),
    ("quarter", 32, False, (128, -16), (128, -16)),
    ("quarter", 32, True, (128, -16), (128, -16)),
])
def test_exit_frame_positions(view, tile, raised, legacy_at, cell_at):
    s = {**SETTINGS, "view": view, "tileSize": tile}
    props = {"door": {"anchor": [16, 48], "image": Image.new("RGBA", (32, 56))}}
    exit = {"id": "gate", "cell": [2, 1], "frame": "door"}
    [legacy] = exit_sprites(s, [exit], props, raised)
    [fitted] = exit_sprites(s, [{**exit, "framePosition": "cell"}], props, raised)
    assert legacy[1:3] == legacy_at
    assert fitted[1:3] == cell_at
    if view == "top-down":
        assert legacy[0][1] == fitted[0][1] == (48 if tile == 32 else 47)
    else:
        assert fitted[0] == legacy[0]


@pytest.mark.parametrize("frame_position", [{}, {"framePosition": "cell"}])
def test_exit_frame_draws_over_same_row_front_wall_at_odd_tile_size(frame_position):
    s = {**SETTINGS, "view": "top-down", "tileSize": 15}
    props = {"door": {"anchor": [16, 8], "image": Image.new("RGBA", (32, 30), "red")}}
    exits = [{"id": "gate", "cell": [2, 1], "frame": "door", **frame_position}]
    front = {"regions": {0: (0, False)}, "height": 15, "variants": 1, "atlas": Image.new("RGBA", (15, 15), "blue")}
    walls = list(wall_sprites(s, [[None] * 3, [None, "front", None]], [[-1] * 3, [-1, 0, -1]], {"front": front}))
    extra = walls + list(exit_sprites(s, exits, props))
    preview, _ = render_preview(s, Image.new("RGBA", (120, 120)), [], props, extra)
    assert preview.getpixel((24, 24)) == (255, 0, 0, 255)


@pytest.mark.parametrize("view", ["top-down", "side", "quarter"])
def test_rebase_new_exit_uses_the_same_frame_position_as_the_command(view):
    door = {"id": "gate", "cell": [0, 0]}
    original = {"terrain": [[0]], "exits": []}
    fitted = {**door, "framePosition": "cell"}
    same = fitted if view == "top-down" else door
    different = door if view == "top-down" else fitted
    for saved, conflicts in [(same, []), (different, [(0, 0)])]:
        latest = {**original, "exits": [saved]}
        _, accepted, actual = map_tool.rebase_structure(original, latest, [], {"gate": door}, view)
        assert actual == conflicts
        assert accepted == ({} if conflicts else {"gate": door})


def test_cli_exit_frame_position_defaults_only_for_new_top_down_exits(map_dir, tmp_path):
    fixture = Path(__file__).with_name("map_wall") / "wall_fixture.py"
    subprocess.run([sys.executable, str(fixture), str(tmp_path)], check=True)
    settings(map_dir, {**SETTINGS, "view": "top-down", "tileSize": 32})
    base(map_dir)

    def run(*args):
        result = subprocess.run([sys.executable, map_tool.__file__, str(map_dir), *args], capture_output=True, text=True)
        assert result.returncode == 0, result.stdout + result.stderr
        return read(map_dir / "map.json")

    first = run("--exit", "legacy", "2", "2", "gray_door", "--exit", "fitted", "4", "2", "gray_door")
    assert all(exit["framePosition"] == "cell" for exit in first["exits"])
    draft_file = map_dir / "05-map/placement.json"
    draft = read(draft_file)
    del next(exit for exit in draft["exits"] if exit["id"] == "legacy")["framePosition"]
    status.write_json_atomic(draft_file, draft)
    decide(map_dir, "redo")
    output = run("--exit", "legacy", "2", "3", "gray_door", "--exit", "fitted", "4", "3", "gray_door")
    assert output["exits"] == [
        {"id": "legacy", "cell": [2, 3], "frame": "gray_door"},
        {"id": "fitted", "cell": [4, 3], "frame": "gray_door", "framePosition": "cell"},
    ]
    ox, oy = output["preview"]["origin"]
    with Image.open(map_dir / "map-preview.png") as preview:
        assert preview.getpixel((74 + ox, 110 + oy)) == (114, 84, 43, 255)
        assert preview.getpixel((138 + ox, 126 + oy)) == (114, 84, 43, 255)
        assert preview.getpixel((74 + ox, 126 + oy)) != (114, 84, 43, 255)


@pytest.fixture
def wall_map(map_dir, tmp_path):
    fixture = Path(__file__).with_name("map_wall") / "wall_fixture.py"
    subprocess.run([sys.executable, str(fixture), str(tmp_path)], check=True)
    settings(map_dir, {**SETTINGS, "view": "quarter", "tileSize": 32})
    base(map_dir)
    assert map_tool.run(map_dir, no_props=True) == 0
    return map_dir, map_dir / "05-map/placement.json"


@pytest.mark.parametrize("linked", ["room", "05-map", "05-map/placement.json"])
def test_cli_refuses_link_to_another_rooms_work_before_preparing(wall_map, linked):
    d, path = wall_map
    decide(d, "redo")
    other = d.with_name("other_room")
    other.mkdir()
    status_file = d / "status.json"
    before_status = status_file.read_bytes()
    before = path.read_bytes()
    if linked == "room":
        d.rename(other / "room")
        d.symlink_to(other / "room", target_is_directory=True)
    else:
        target = d / linked
        moved = other / target.name
        target.rename(moved)
        target.symlink_to(moved, target_is_directory=linked == "05-map")

    result = subprocess.run([sys.executable, str(Path(map_tool.__file__)), str(d),
                             "--wall", "gray_wall", "2", "2", "2", "2"], capture_output=True, text=True)
    assert result.returncode == 1, result.stdout + result.stderr
    assert "심볼릭 링크" in result.stdout
    assert path.read_bytes() == before
    assert status_file.read_bytes() == before_status


@pytest.mark.parametrize(("kind", "cli"), [("wall", "wall"), ("exit", "exit"), ("exit-id", "exit"),
                                            ("wall", "exit"), ("exit", "wall")])
def test_cli_keeps_wall_or_exit_saved_while_drawing(wall_map, monkeypatch, capsys, kind, cli):
    d, path = wall_map
    decide(d, "redo")
    draw = map_tool.render_preview

    def render_with_late_edit(*args):
        monkeypatch.setattr(map_tool, "render_preview", draw)
        latest = read(path)
        if kind == "exit-id":
            latest["exits"] = [{"id": "mine", "cell": [5, 5]}]
        elif kind == "exit":
            latest["exits"] = [{"id": "saved", "cell": [2, 2]}]
        else:
            latest["walls"][2][2] = "gray_wall:low"
            latest["wallPieces"][2][2] = 3
            latest["wallSets"] = [{"name": "gray_wall", "height": 65, "lowHeight": 8}]
        status.write_json_atomic(path, latest)
        return draw(*args)

    monkeypatch.setattr(map_tool, "render_preview", render_with_late_edit)
    if cli == "exit":
        assert map_tool.run(d, exits=[["mine", 2, 2], ["other", 3, 2]]) == 0
    else:
        assert map_tool.run(d, walls=[["gray_wall", 2, 2, 3, 2]]) == 0
    output = read(d / "map.json")
    if kind == "exit-id":
        assert output["exits"] == [{"id": "mine", "cell": [5, 5]}, {"id": "other", "cell": [3, 2]}]
    elif kind == "exit":
        assert output["exits"][0] == {"id": "saved", "cell": [2, 2]}
        assert len(output["exits"]) == (2 if cli == "exit" else 1)
        assert output["walls"][2][2] is None
    else:
        assert output["walls"][2][2] == "gray_wall:low"
    if cli == "exit":
        assert output["exits"][-1] == {"id": "other", "cell": [3, 2]}
    else:
        assert output["walls"][2][3] == "gray_wall"
    assert "(2, 2)" in capsys.readouterr().out


def test_v2_accepts_baked_quarter_sides_only_with_matching_size_and_style(wall_map):
    d, path = wall_map
    layout = read(path)
    s = read(d / "spec.json")["map"]
    ids = {t["id"] for t in layout["terrains"]}
    style = {"left": 70, "right": 45, "drop": 1}
    layout["ground"]["floor"] = {"thickness": 3, "styles": {layout["terrain"][0][0]: style}}
    assert not valid_layout(s, layout, ids)
    layout["ground"]["size"][1] += 3
    assert valid_layout(s, layout, ids)
    style["right"] = 101
    assert not valid_layout(s, layout, ids)


def test_v2_accepts_the_smooth_floor_flag_only_in_quarter_view(wall_map):
    d, path = wall_map
    layout = read(path)
    s = read(d / "spec.json")["map"]
    ids = {t["id"] for t in layout["terrains"]}
    layout["ground"]["display"] = "smooth"
    assert s["view"] == "quarter" and valid_layout(s, layout, ids)
    assert not valid_layout({**s, "view": "top-down"}, layout, ids)
    layout["ground"]["smoothOutside"] = True
    assert valid_layout(s, layout, ids)
    layout["ground"]["smoothCliff"] = {"left": 86, "right": 66, "drop": 3, "color": "#e2bf85"}
    assert valid_layout(s, layout, ids)
    layout["ground"]["smoothCliff"]["left"] = 101
    assert not valid_layout(s, layout, ids)
    layout["ground"]["smoothCliff"]["left"] = 86
    assert not valid_layout(s, {**layout, "ground": {k: v for k, v in layout["ground"].items() if k != "display"}}, ids)
    layout["ground"]["display"] = "pixel"
    assert not valid_layout(s, layout, ids)


def test_v2_rejects_duplicate_exit_cells(wall_map):
    d, path = wall_map
    layout = read(path)
    layout["exits"] = [{"id": "north", "cell": [2, 2]}, {"id": "east", "cell": [2, 2]}]
    s = read(d / "spec.json")["map"]
    assert not valid_layout(s, layout, {t["id"] for t in layout["terrains"]})


def test_cli_refreshes_a_neighbor_after_painting_and_erasing_the_same_cell(wall_map):
    d, path = wall_map
    decide(d, "redo")
    assert map_tool.run(d, walls=[["gray_wall", 2, 2, 2, 2], ["gray_wall", 5, 5, 5, 5]]) == 0
    current = read(path)
    current["wallPieces"][2][2] = current["wallPieces"][5][5] = 0
    status.write_json_atomic(path, current)
    decide(d, "redo")
    assert map_tool.run(d, walls=[["gray_wall", 3, 2, 3, 2], ["none", 3, 2, 3, 2]]) == 0
    pieces = read(path)["wallPieces"]
    assert (pieces[2][2], pieces[2][3], pieces[5][5]) == (3, -1, 0)


def test_cli_preview_draws_actor_behind_and_in_front_of_wall(wall_map):
    d, path = wall_map
    assets = d.parents[2] / "assets/characters/guard"
    assets.mkdir()
    status.write_json_atomic(assets / "asset.json", {"version": 1, "kind": "character",
                             "motions": {"idle": {"frameWidth": 32, "frameHeight": 32,
                                                   "frameCount": 2, "anchor": [16, 28]}}})
    color = (213, 76, 150, 255)
    idle = Image.new("RGBA", (64, 32), (20, 13, 9, 255))
    idle.paste(color, (0, 0, 32, 32))
    idle.save(assets / "idle.png")
    decide(d, "redo")
    assert map_tool.run(d, walls=[["gray_wall", 2, 2, 2, 2]]) == 0

    def probe():
        x, y = read(d / "map.json")["preview"]["origin"]
        with Image.open(d / "map-preview.png") as preview:
            return preview.getpixel((123 + x, 33 + y))

    wall = probe()
    assert wall[3] == 255
    for y, expected in [(39, wall), (41, color)]:
        latest = read(path)
        latest["actors"] = [{"asset": "guard", "at": [128, y], "scale": 0.5, "tag": "", "order": 1}]
        latest["feet"] = {"guard": [17, 20]}
        status.write_json_atomic(path, latest)
        decide(d, "redo")
        assert map_tool.run(d, walls=[["gray_wall", 2, 2, 2, 2]]) == 0
        assert probe() == expected


def test_first_redo_of_legacy_room_carries_props_without_working_placement(map_dir):
    finished_prop(map_dir)
    settings(map_dir, {**SETTINGS, "props": ["tree"]})
    base(map_dir)
    assert map_tool.run(map_dir, [{"name": "tree", "x": 2, "y": 2}]) == 0
    decide(map_dir, "confirm")
    status.prepare(map_dir)
    before = read(map_dir / "map.json")["props"]
    assert before
    (map_dir / "05-map/placement.json").unlink()

    decide(map_dir, "redo")
    assert status.prepare(map_dir)["next"] == "05-map"
    assert map_tool.run(map_dir) == 0
    assert read(map_dir / "map.json")["props"] == before


def test_redo_preserves_user_files_named_like_legacy_archive_internals(map_dir):
    base(map_dir)
    assert map_tool.run(map_dir, no_props=True) == 0
    decide(map_dir, "confirm")
    status.prepare(map_dir)
    stage = map_dir / "05-map"
    (stage / "map-archive.json").write_text("my notes")
    (stage / "outputs").mkdir()
    (stage / "outputs/map.json").write_text("my draft")
    before = (map_dir / "map.json").read_bytes()

    decide(map_dir, "redo")
    assert status.prepare(map_dir)["next"] == "05-map"
    archive = stage / "_attempt-1"
    assert (archive / "map-archive.json").read_text() == "my notes"
    assert (archive / "outputs/map.json").read_text() == "my draft"
    assert (archive / "_attempt-outputs/map.json").read_bytes() == before
    assert read(archive / "_attempt-map-archive.json")["outputs"]


def test_redo_checks_all_archive_destinations_before_moving(map_dir):
    base(map_dir)
    assert map_tool.run(map_dir, no_props=True) == 0
    decide(map_dir, "confirm")
    status.prepare(map_dir)
    stage = map_dir / "05-map"
    existing = stage / "_attempt-1/_attempt-outputs/map.json"
    existing.parent.mkdir(parents=True)
    existing.symlink_to("missing")
    (stage / "my-notes.txt").write_text("my draft")
    paths = [stage / "placement.json", stage / "my-notes.txt", map_dir / "map.json", map_dir / "map-preview.png"]
    before = [path.read_bytes() for path in paths]

    decide(map_dir, "redo")
    assert "보관" in (status.prepare(map_dir)["stop"] or "")
    assert [path.read_bytes() for path in paths] == before
    assert existing.is_symlink()


@pytest.mark.parametrize("legacy", [None, ["#e7cf9a", "invalid", "#203040"]])
def test_height_room_keeps_layout_across_terrain_changes(map_dir, tmp_path, monkeypatch, legacy):
    fixture = Path(__file__).with_name("map_wall") / "wall_fixture.py"
    subprocess.run([sys.executable, str(fixture), str(tmp_path), "--b8"], check=True)
    s = {**SETTINGS, "view": "quarter", "tileSize": 32}
    settings(map_dir, s)
    base(map_dir)
    assert map_tool.run(map_dir, no_props=True, walls=[["gray_wall", 6, 1, 6, 1]],
                        exits=[["gate", 0, 0, "gray_door", "gray_door_open"]]) == 0
    result = map_dir / "map.json"
    layout = map_dir / "05-map/placement.json"
    images = [result, map_dir / "map-ground.png", map_dir / "map-preview.png"]
    original = [file.read_bytes() for file in images]
    decide(map_dir, "redo")
    assert map_tool.run(map_dir) == 0
    assert [file.read_bytes() for file in images] == original

    if legacy:
        status.write_json_atomic(result, {**read(result), "shadowPalette": legacy})
        receipt = map_dir / ".map-output.json"
        status.write_json_atomic(receipt, {**read(receipt), "sha256": status.sha256(result)})
    chosen = []
    height_grid = map_tool.HeightGrid

    def record_height_grid(output):
        chosen.append(output.get("heightFaceColors"))
        return height_grid(output)

    monkeypatch.setattr(map_tool, "HeightGrid", record_height_grid)
    raised = read(layout)
    raised.update(version=3, heightStep=16, heightFaces="gray_wall", brightness=70,
                  heights=["00000000", "00000000", "00100000", *["00000000"] * 5],
                  stairs=[{"cell": [2, 3], "up": "N"}],
                  passEdits=[{"x": 4, "y": 4, "pass": "block"}],
                  actors=[{"asset": "sample_actor", "at": [128, 40], "scale": 1, "tag": "player", "order": 0}],
                  feet={"sample_actor": [16, 32]}, passCheck="needed")
    status.write_json_atomic(layout, raised)
    decide(map_dir, "redo")
    dirt = "color:#805030"
    assert map_tool.run(map_dir, cells=[(1, 0, dirt)]) == 0
    assert chosen == [["#203040", "#e7cf9a"] if legacy else ["#101820", "#5a646e"]]
    assert read(result).get("shadowPalette") == legacy
    for file in (layout, result):
        after = read(file)
        assert after["terrain"][0][1] == dirt
        assert "heightFaceColors" not in after
        for key in ("version", "heightStep", "heights", "stairs", "heightFaces", "walls",
                    "wallPieces", "exits", "passEdits", "actors", "feet", "brightness"):
            assert after[key] == raised[key]
    assert read(layout)["passCheck"] == "needed"

    cleared = read(layout)
    cleared.update(heights=["00000000"] * 8, stairs=[])
    status.write_json_atomic(layout, cleared)
    decide(map_dir, "redo")
    assert map_tool.run(map_dir) == 0
    assert read(result)["version"] == 2
    assert read(result)["brightness"] == 70
    assert read(result).keys().isdisjoint({"heights", "stairs", "heightStep", "heightFaces"})

@pytest.mark.parametrize("view", ["side", "quarter"])
@pytest.mark.parametrize("no_props", [False, True])
def test_rejects_invalid_brightness_with_or_without_props(map_dir, view, no_props):
    settings(map_dir, {**SETTINGS, "view": view})
    base(map_dir)
    assert map_tool.run(map_dir, no_props=True) == 0
    path = map_dir / "05-map/placement.json"
    status.write_json_atomic(path, {**read(path), "brightness": "50"})
    decide(map_dir, "redo")
    status.prepare(map_dir)

    assert map_tool.run(map_dir, no_props=no_props) == 1
    assert "방 밝기는 10~100%의 정수" in status.read_status(map_dir)["steps"]["05-map"]["message"]


@pytest.mark.parametrize("brightness", [10, 55, 70, 100])
def test_no_light_brightness_matches_unoptimized_channel_values(brightness):
    import math
    from map_geometry import light_image

    image = Image.new("RGBA", (256, 1))
    image.putdata([(value, 255 - value, value, 255) for value in range(256)])
    channel = lambda value: math.floor(255 * (value / 255 * (brightness / 100)) + 0.5)
    expected = bytes(c for value in range(256) for c in (channel(value), channel(255 - value), channel(value), 255))
    assert light_image(image, 0, 0, [], brightness).tobytes() == expected


@pytest.mark.parametrize("lights", [[], [((512, 256), (1.1, 1.1, 1.1), 64)]])
def test_large_preview_has_bounded_lighting_buffers(lights):
    from map_geometry import light_image

    image = Image.new("RGBA", (1024, 512), (100, 100, 100, 255))
    tracemalloc.start()
    try:
        result = light_image(image, -3, -3, lights, 70)
        _, peak = tracemalloc.get_traced_memory()
    finally:
        tracemalloc.stop()
    assert peak < (16 if lights else 4) * 1024 * 1024
    assert result.getpixel((0, 0)) == (70, 70, 70, 255)
    assert result.getpixel((515, 259)) == ((178, 178, 178, 255) if lights else (70, 70, 70, 255))


def test_layered_map_stacks_cumulative_corner_tiles_and_reports_missing_overlays():
    from map_geometry import render_ground

    terrains = [*TERRAINS, {"id": "rock", "name": "바위", "color": "#cc3300"}]
    order = ["dirt", "grass", "rock"]
    terrain = [["dirt"] * 4 + ["grass"] * 4 for _ in range(4)] + [["dirt"] * 4 + ["rock"] * 4 for _ in range(4)]
    blank = Image.new("RGBA", (16, 16))
    grass = {"layout": 16, "upper": "grass", "lower": None, "lowerEmpty": True, "lowerImage": blank,
             "tiles": {i: Image.new("RGBA", (16, 16), (16, i, 96, 255)) for i in range(16)}}
    rock = {"layout": 16, "upper": "rock", "lower": None, "lowerEmpty": True, "lowerImage": blank,
            "tiles": {i: blank.copy() for i in range(16)}}
    rock["tiles"][4].paste((254, 50, 32, 255), (8, 8, 16, 16))
    rock["tiles"][15].paste((254, 50, 32, 255), (0, 0, 16, 16))
    diagnostics = {}
    ground, missing, junctions = render_ground(SETTINGS, terrain, terrains, [grass, rock],
                                               terrain_order=order, diagnostics=diagnostics)
    assert (missing, junctions) == ([], 0)
    assert diagnostics["missingOverlays"] == []
    assert diagnostics["blockedCorners"] == 0
    assert ground.getchannel("A").getextrema() == (255, 255)
    assert ground.getpixel((60, 60)) == (16, 6, 96, 255)
    assert ground.getpixel((68, 68)) == (254, 50, 32, 255)

    ground, _, junctions = render_ground(SETTINGS, terrain, terrains, [grass],
                                        terrain_order=order, diagnostics=diagnostics)
    assert junctions == 1
    assert diagnostics["blockedCorners"] > 0
    assert diagnostics["missingOverlays"] == [{"terrain": "rock", "under": "dirt"}, {"terrain": "rock", "under": "grass"}]
    assert diagnostics["missingJunctionOverlays"] == [{"terrain": "rock", "corners": 1}]
    assert ground.getpixel((68, 68)) == (204, 51, 0, 255)


def test_layered_map_replaces_blob_boundaries_when_overlays_are_available():
    terrains = [*TERRAINS, {"id": "rock", "name": "바위", "color": "#cc3300"}]
    order = ["dirt", "grass", "rock"]
    terrain = [["dirt"] * 4 + ["grass" if y < 4 else "rock"] * 4 for y in range(8)]
    grass_path = {**synthetic_set(47), "name": "grass_path"}
    overlays = [{**synthetic_set(upper=upper), "lower": None} for upper in ("grass", "rock")]
    diagnostics = {}
    ground, _, _ = render_ground(SETTINGS, terrain, terrains, [grass_path, *overlays],
                                 terrain_order=order, diagnostics=diagnostics)
    expected, _, _ = render_ground(SETTINGS, terrain, terrains, overlays, terrain_order=order)
    assert ground.tobytes() == expected.tobytes()
    assert (diagnostics["blockedCorners"], diagnostics["blockedCells"], diagnostics["blockedTilesets"]) == (0, 0, [])

    render_ground(SETTINGS, terrain, terrains, [grass_path, overlays[1]], terrain_order=order, diagnostics=diagnostics)
    assert diagnostics["blockedCorners"] > 0
    assert diagnostics["blockedTilesets"] == [{"reason": "layout47", "name": "grass_path"}]


@pytest.mark.parametrize("view", ["top-down", "quarter"])
@pytest.mark.parametrize("reversed_pair", [False, True])
def test_layered_map_uses_retained_blob_material_inside_the_lower_layer(view, reversed_pair):
    s = {**SETTINGS, "view": view}
    terrain = [["dirt"] * 4 + ["grass"] * 4 for _ in range(8)]
    w, h = tile_size(s)
    mask = tile_mask(s)

    def tile(color):
        pixels = np.zeros((h, w, 4), np.uint8)
        pixels[mask] = color
        return Image.fromarray(pixels)

    pure_dirt, pure_grass, edge = (128, 80, 48, 255), (32, 80, 32, 255), (196, 96, 40, 255)
    boundary = tile(pure_dirt)
    boundary.putpixel((w // 2, h // 2), edge)
    upper, lower = ("dirt", "grass") if reversed_pair else ("grass", "dirt")
    blob = {**synthetic_set(47, view, upper, lower), "name": "grass_path", "tiles": {
        bits: tile(pure_dirt if reversed_pair else pure_grass) if bits == 255 else boundary for bits in RULES["layouts"]["47"]
    }, "lowerImage": tile(pure_grass if reversed_pair else pure_dirt)}
    dirt = {**synthetic_set(view=view, upper="dirt", lower=None)}
    dirt["tiles"][15] = tile((152, 118, 84, 255))
    ground, _, _ = render_ground(s, terrain, TERRAINS, [blob, dirt], terrain_order=["dirt", "grass"])

    def sample(x, dx=0):
        left, top = position(s, x, 3)
        return ground.getpixel((left + w // 2 + dx, top + h // 2))

    boundary_x = 3 if reversed_pair else 4
    assert sample(boundary_x) == edge
    assert sample(boundary_x, -1) == pure_dirt
    assert sample(1) == pure_dirt


@pytest.mark.parametrize("name,stops", [
    ("off-47", []),
    ("view-quarter", [("way", ["translucent", "view"])]),
    ("view-side", [("way", ["view"])]),
    ("reversed", [("way", ["reversed"])]),
    ("several", [("way", ["several"]), ("ws", ["several"])]),
    ("several-shared-upper", [("way", ["several"]), ("gw", ["pure", "reversed", "several"])]),
    ("several-cycle", [("way", ["several"]), ("sw", ["pure", "reversed", "several"]), ("wg", ["pure", "several"])]),
    ("hidden", [("way", ["hidden"])]),
    ("material", [("way", ["material", "pure"])]),
    ("empty-lower", [("way", ["emptyLower", "pure", "translucent"])]),
    ("motion-47", [("way", ["motion"])]),
    ("translucent-tile", [("way", ["translucent"])]),
    ("translucent-lower", [("way", ["translucent"])]),
    ("translucent-upper-variant", [("way", ["translucent"])]),
    ("translucent-lower-variant", [("way", ["translucent"])]),
    ("pure", [("way", ["pure"])]),
    ("covered-47", []),
    ("covers-only", []),
    ("paired-16", []),
])
def test_layer47_stop_reasons(name, stops):
    _, diagnostics = draw(*inputs(baseline_cases()[name]))
    assert diagnostics["layer47"] is None
    assert diagnostics["stops47"] == [{"name": name, "reasons": reasons} for name, reasons in stops]


def test_layer47_two_terrains_keep_legacy_pixels_with_variants():
    scene = {**baseline_cases()["off-47"], "tileSize": 15,
             "terrain": ["G G G S", "G G S S", "S S S G"],
             "tilesets": [pair("", variants=True)]}
    s, room, sets, materials = inputs(scene)
    sets[0]["variants"]["upper"]["weights"] = [0, 1]
    off, _ = draw(s, room, sets, materials)
    on, diagnostics = draw(s, {**room, "terrainOrder": ["sand", "grass"]}, sets, materials)
    assert on.tobytes() == off.tobytes()
    assert on.crop((0, 0, 15, 15)).tobytes() == sets[0]["variants"]["upper"]["images"][0].tobytes()
    assert (diagnostics["layer47"], diagnostics["stops47"]) == ("", [])
    assert diagnostics["blockedCorners"] == 0
    assert diagnostics["blockedReasons"] == []


@pytest.mark.parametrize("size", [9, 15])
def test_layer47_fragments_keep_cell_alignment_without_cover(size):
    scene = {**expected_cases()["g-odd-variants"], "tileSize": size}
    s, room, sets, materials = inputs(scene)
    way, water = sets
    water["tiles"] = {mask: Image.new("RGBA", (size, size)) for mask in range(16)}
    image, diagnostics = draw(s, room, sets, materials)
    assert diagnostics["blockedCorners"] == 0
    assert image.getchannel("A").getextrema() == (255, 255)
    lower, variant = way["lowerImage"], way["variants"]["lower"]["images"][0]
    for (x, y), tile in {
        (0, 0): way["tiles"][255], (1, 0): way["tiles"][241], (2, 0): lower,
        (0, 1): way["tiles"][199], (2, 1): variant,
        (0, 2): lower, (1, 2): variant, (2, 2): variant,
    }.items():
        assert image.crop((x * size, y * size, (x + 1) * size, (y + 1) * size)).tobytes() == tile.tobytes()


def test_layer47_four_terrains_match_lower_base_without_holes():
    scene = expected_cases()["i-four-terrain-edge"]
    s, room, sets, materials = inputs(scene)
    image, diagnostics = draw(s, room, sets, materials)
    assert diagnostics["blockedCorners"] == 0
    assert image.getchannel("A").getextrema() == (255, 255)
    assert image.crop((12, 12, 16, 16)).tobytes() == sets[0]["lowerImage"].crop((4, 4, 8, 8)).tobytes()


def test_layer47_edge_does_not_report_an_unpainted_terrain_as_missing_tileset():
    scene = {**expected_cases()["i-four-terrain-edge"], "terrain": ["G W"],
             "terrainOrder": ["rock", "water", "sand", "grass"], "tilesets": [pair("way")]}
    s, room, sets, materials = inputs(scene)
    _, diagnostics = draw(s, room, sets, materials)
    assert diagnostics["blockedCorners"] == 2
    assert diagnostics["missingOverlays"] == [{"terrain": "sand", "under": "water"}]
    assert diagnostics["missingTilesets"] == []


def test_layer47_rejects_translucent_base_from_an_unpainted_pair():
    scene = {**expected_cases()["a-three-sand-grass-water"],
             "legend": {"G": "grass", "W": "water", "S": "sand", "V": "void"},
             "terrain": ["G G W", "G W W", "W W W"],
             "terrainOrder": ["void", "sand", "water", "grass"],
             "tilesets": [pair("foundation", "sand", "void"), pair("way"), cover()]}
    s, room, sets, materials = inputs(scene)
    assert draw(s, room, sets, materials)[1]["layer47"] == "way"

    sets[0]["tiles"][255].putalpha(192)
    image, diagnostics = draw(s, room, sets, materials)
    assert diagnostics["layer47"] is None
    assert diagnostics["stops47"] == [{"name": "way", "reasons": ["translucent"]}]
    assert image.getchannel("A").getextrema() == (255, 255)


@pytest.mark.parametrize("size", [9, 15])
def test_layer47_motion_crops_and_bake_match_full_cuts(size):
    from map_geometry import render_ground_motion

    s, room, sets, materials = inputs(motion_cases()[f"motion-{size}px"])
    used, collisions, cache = {}, {}, {}
    base, diagnostics = draw(s, room, sets, materials, used=used, motion_overlap_blocks=collisions, hidden_pixels=cache)
    assert diagnostics["layer47"] == "way"
    assert diagnostics["motionOverlaps"] > 0
    notice = map_tool.motion_notice(diagnostics)
    for x, y in collisions:
        assert f"칸 ({x // size}, {y // size}) · rcov / wcov" in notice

    atlas, motion = render_ground_motion(s, room, sets, materials=materials, base=base, used=used,
                                        motion_overlap_blocks=collisions, hidden_pixels=cache)
    assert motion["block"] == [size, size]
    assert [group["tileset"] for group in motion["groups"]] == ["rcov", "wcov"]
    animated = {ts["name"]: ts for ts in sets if "motion" in ts}
    for group in motion["groups"]:
        ts = animated[group["tileset"]]
        assert group["durations"] == [90, 110]
        assert group["places"]
        decoded = base.copy()
        for frame in ts["motion"]["cuts"]:
            full, _ = draw(s, room, sets, materials, cut=(ts, frame))
            for bounds in (used[ts["name"]], (2, 3, size + 2, size + 4), (size + 1, size + 1, 2 * size, 2 * size)):
                cropped, _ = draw(s, room, sets, materials, cut=(ts, frame), bounds=bounds)
                assert cropped.tobytes() == full.crop(bounds).tobytes()
        for x, y, row in group["places"]:
            top = (group["rows"][0] + row) * size
            tile = atlas.crop((size, top, 2 * size, top + size))
            decoded.alpha_composite(tile, (x, y))
        for (x, y), collision in collisions.items():
            box = (x, y, x + size, y + size)
            assert np.array_equal(np.asarray(decoded.crop(box))[collision], np.asarray(base.crop(box))[collision])
            full.paste(base.crop(box), (x, y), Image.fromarray(collision))
        assert decoded.tobytes() == full.tobytes()


def test_preview_mirrors_a_prop_facing_left_about_its_foot():
    """W60e review 6: the preview draws a left-facing prop and its light as the editor and Godot do."""
    settings = {"view": "side", "tileSize": 32, "size": [8, 8]}
    ground = Image.new("RGBA", geom.canvas(settings), (100, 100, 100, 255))
    sprite = Image.new("RGBA", (8, 8), "#ff0000")
    sprite.paste(Image.new("RGBA", (4, 8), "#0000ff"), (4, 0))
    props = {"door": {"image": sprite, "anchor": [2, 8], "footprint": [1, 1],
                      "light": {"at": [1, 3], "color": "#ffcc66", "radius": 40}}}
    right = [{"name": "door", "x": 3, "y": 3}]
    left = [{**right[0], "facing": "left"}]
    px, py = geom.prop_position(settings, right[0], props["door"])
    foot_x, y = px + 2, py + 4
    facing_right, _ = geom.render_preview(settings, ground, right, props)
    facing_left, _ = geom.render_preview(settings, ground, left, props)
    assert facing_right.getpixel((foot_x - 2, y))[:3] == (255, 0, 0)
    assert facing_right.getpixel((foot_x + 5, y))[:3] == (0, 0, 255)
    # The foot stays put: the picture now reaches 6 pixels left of it, blue side first.
    assert facing_left.getpixel((foot_x - 6, y))[:3] == (0, 0, 255)
    assert facing_left.getpixel((foot_x + 1, y))[:3] == (255, 0, 0)
    assert facing_left.getpixel((foot_x + 2, y))[:3] == (100, 100, 100)
    assert geom.facing_prop(props["door"], left[0])["light"]["at"] == [7, 3]


def test_quarter_preview_mirrors_a_left_facing_prop_and_its_light_about_its_foot(monkeypatch):
    """R1e: the same lamp as room-versions.test.ts and tests/godot/room-hazards.test.ts, its anchor and light off centre,
    placed at 「배치 배율」 2 facing left in a quarter room: foot (128, 64), picture from x 100 to 140 and y 40, light at (108, 48)."""
    settings = {"view": "quarter", "tileSize": 32, "size": [8, 8]}
    ground = Image.new("RGBA", geom.canvas(settings), (100, 100, 100, 255))
    sprite = Image.new("RGBA", (20, 12), "#ff0000")
    sprite.paste(Image.new("RGBA", (10, 12), "#0000ff"), (10, 0))
    props = {"lamp": {"image": sprite, "anchor": [6, 12], "footprint": [1, 1],
                      "light": {"at": [16, 4], "color": "#ffcc66", "radius": 40}}}
    placement = {"name": "lamp", "x": 3, "y": 3, "scale": 2}
    lights = []
    light_image = geom.light_image
    monkeypatch.setattr(geom, "light_image", lambda image, left, top, room_lights, brightness: (
        lights.append([at for at, _, _ in room_lights]), light_image(image, left, top, room_lights, brightness))[1])

    px, py = geom.prop_position(settings, placement, props["lamp"])
    assert (px + 6, py + 12) == (128, 64)
    preview, _ = geom.render_preview(settings, ground, [{**placement, "facing": "left"}], props)
    assert lights[-1] == [(108, 48)]
    # Blue side first from x 100, red up to x 139, from y 40 down to the foot.
    assert preview.getpixel((100, 40))[:3] == (0, 0, 255)
    assert preview.getpixel((139, 63))[:3] == (255, 0, 0)
    assert preview.getpixel((100, 39))[:3] != (0, 0, 255)
    assert preview.getpixel((140, 50))[:3] != (255, 0, 0)
    geom.render_preview(settings, ground, [placement], props)
    assert lights[-1] == [(148, 48)]


def test_side_choice_required_once_and_not_stored_as_hand_paint(map_dir):
    registered_empty_tileset(map_dir, "floor_a", "side", 16, "돌", {"source": "empty"})
    settings(map_dir, {**SETTINGS, "tilesets": ["floor_a"]})
    image = Image.new("RGBA", (128, 128), "black")
    image.paste("white", (64, 0, 128, 128))
    prepare_pixel_design(map_dir, image)
    assert pixel.run(map_dir) == 0
    draft = map_terrain.review(map_dir)
    assert draft["sideAmbiguous"]
    with pytest.raises(status.Stop, match="땅으로"):
        map_terrain.confirm(map_dir, draft["revision"], [])
    paint = [{"x": 1, "y": 1, "terrain": "words:돌"}]
    map_terrain.confirm(map_dir, draft["revision"], paint, side_choice="reverse")
    saved = read(map_dir / map_terrain.TERRAIN)
    assert saved["edits"] == paint
    assert saved["terrain"][1][1] == "words:돌"
    assert saved["terrain"][0][0] != draft["terrain"][0][0]
    assert saved["terrain"][0][6] != draft["terrain"][0][6]
    assert "sideAmbiguous" not in map_terrain.review(map_dir)


def test_side_uses_the_chosen_design_geometry_and_keeps_confirmed_grid(map_dir):
    registered_empty_tileset(map_dir, "floor_a", "side", 16, "돌", {"source": "empty"})
    settings(map_dir, {**SETTINGS, "tilesets": ["floor_a"]})
    design = prepare_pixel_design(map_dir)
    record = design.with_suffix(".json")
    record.write_text(json.dumps({"version": 2, "sideLayout": {"solid": [[0, 6, 7, 7], [3, 4, 4, 4]]}}))
    assert pixel.run(map_dir) == 0
    draft = map_terrain.review(map_dir)
    assert "sideAmbiguous" not in draft
    assert draft["terrain"][6] == ["words:돌"] * 8
    assert draft["terrain"][4][2:5] == ["empty:lower", "words:돌", "words:돌"]
    map_terrain.confirm(map_dir, draft["revision"], [])
    record.write_text("{}")
    assert map_terrain.review(map_dir)["terrain"] == draft["terrain"]


@pytest.mark.parametrize("names", [[], ["floor_a", "floor_b"]])
def test_side_layout_without_a_single_tileset(map_dir, names):
    for name in names:
        registered_empty_tileset(map_dir, name, "side", 16, name, {"source": "empty"})
    settings(map_dir, {**SETTINGS, "tilesets": names})
    design = prepare_pixel_design(map_dir)
    design.with_suffix(".json").write_text(json.dumps({"sideLayout": {"solid": [[0, 6, 8, 7], [3, 4, 4, 4]]}}))
    assert pixel.run(map_dir) == 0
    draft = map_terrain.review(map_dir)
    assert "sideAmbiguous" not in draft and draft["sideWarning"]
    blocked = {t["id"] for t in draft["settings"]["styles"] if t["pass"] == "block"}
    assert [sum(cell in blocked for cell in row) for row in draft["terrain"]] == [0, 0, 0, 0, 2, 0, 8, 8]


def test_side_choice_kept_across_tileset_comparison_and_confirm(map_dir):
    for name in ("floor_a", "floor_b"):
        registered_empty_tileset(map_dir, name, "side", 16, name, {"source": "empty"})
    settings(map_dir, {**SETTINGS, "tilesets": ["floor_a"]})
    image = Image.new("RGBA", (128, 128), "black")
    image.paste("white", (64, 0, 128, 128))
    prepare_pixel_design(map_dir, image)
    assert pixel.run(map_dir) == 0
    draft = map_terrain.review(map_dir)
    assert "땅" in status.prepare(map_dir)["stop"]
    preview = map_terrain.preview_classification(map_dir, draft["revision"], [], "floor_b", side_choice="reverse")
    expected = [["empty:lower" if cell == "empty:lower" else "words:floor_b" for cell in row]
                for row in draft["sideAlternative"]]
    assert preview["terrain"] == expected
    map_terrain.confirm(map_dir, draft["revision"], [], side_choice="reverse", reclassification={
        "tileset": "floor_b", "cells": [], "token": preview["token"]})
    assert map_terrain.review(map_dir)["terrain"] == expected


def test_side_defaults_keep_a_saved_hazard(tmp_path):
    (tmp_path / "map.json").write_text(json.dumps({"terrains": [{"id": "water", "pass": "hazard"}]}))
    data = {"terrain": [["water", "water"]], "terrains": [{"id": "water", "name": "water", "color": "#3a6fb0"}]}
    spec = {"map": {"view": "side", "tilesets": [], "size": [2, 1]}}
    styles = map_terrain.default_review_settings(tmp_path, spec, data)["styles"]
    assert (styles[0]["pass"], styles[0].get("hazard")) == ("walk", True)
    assert map_terrain.review_settings(spec["map"], data, {"styles": styles, "links": []})["styles"] == styles
