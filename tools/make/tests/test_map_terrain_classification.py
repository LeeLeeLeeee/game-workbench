"""Classification against the original A5 designs and their finished tilesets."""
import json
import shutil
from collections import Counter
from pathlib import Path

import pytest
from PIL import Image

import map as map_tool
import map_terrain
import pixel
import status
from decisions import decision_number
from map import resources
from map_geometry import classify
from map_terrain import PIXEL, TERRAIN

FIXTURES = Path(__file__).with_name("fixtures") / "map-terrain"


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


@pytest.mark.parametrize("game,room,tileset,design,box", [
    ("glass-cellar", "cellar_room", "cellar_tiles", "design-v2.png", [34, 350, 1300, 720]),
    ("lantern-yard", "yard", "yard_tiles_16", "design-v2.png", None),
    ("ember-miner", "mine_room", "mine_tiles16", "design-v1.png", None),
])
def test_pixel_classifies_original_design(tmp_path, game, room, tileset, design, box):
    shutil.copytree(FIXTURES / game, tmp_path / game)
    draft = tmp_path / game / "art/make" / room
    expected_saved = read(draft / TERRAIN)["terrain"]
    shutil.rmtree(draft / "02-pixel")
    (draft / "status.json").unlink(missing_ok=True)
    (draft / "decisions.json").unlink(missing_ok=True)
    spec = read(draft / "spec.json")
    spec["map"]["tilesets"] = [tileset]
    spec["map"]["props"] = []
    status.write_json_atomic(draft / "spec.json", spec)
    manifest_path = draft / "requests/manifest.json"
    manifest = read(manifest_path)
    manifest["specSha256"] = status.sha256(draft / "spec.json")
    status.write_json_atomic(manifest_path, manifest)
    _, _, _, state, _ = status.load(draft)
    status.save(draft, state)
    status.finish(draft, "01-design", "done", [{"file": f"01-design/{design}", "label": "디자인"}])

    assert pixel.run(draft, box=box) == 0
    terrains, (kit,), _, _ = resources(draft, spec["map"])
    grid = read(draft / TERRAIN)["terrain"]
    if game == "lantern-yard":
        assert grid == expected_saved
        assert Counter(cell for row in grid for cell in row) == {"asset:basalt_floor": 264, "asset:brick_wall": 72}
    elif game == "ember-miner":
        # Snapshot from the first confirmed layout (05-map/_attempt-1/map.json).
        assert grid == expected_saved
        assert sum(row.count("asset:mine_rock") for row in grid) == 36
    else:
        cols, rows = spec["map"]["size"]
        expected = [[kit["lower"] if x in (0, cols - 1) or y in (0, rows - 1) else kit["upper"]
                     for x in range(cols)] for y in range(rows)]
        with Image.open(draft / PIXEL) as image:
            old = classify(image, terrains)

        def wrong(actual):
            return sum(a != b for row, target in zip(actual, expected) for a, b in zip(row, target))

        assert wrong(old) == 44
        assert wrong(grid) <= 18


def test_late_tileset_keeps_cellar_layout_paint_and_survives_retry(tmp_path):
    shutil.copytree(FIXTURES / "glass-cellar", tmp_path / "glass-cellar")
    draft = tmp_path / "glass-cellar/art/make/cellar_room"
    placement = draft / "05-map/placement.json"
    old_edits = read(placement)["terrainEdits"]
    assert len(old_edits) == 120

    review = map_terrain.review(draft)
    comparison = map_terrain.preview_classification(draft, review["revision"], [], "cellar_tiles")
    before = {file: (draft / file).read_bytes() for file in (TERRAIN, "decisions.json", "status.json")}
    with pytest.raises(status.Stop, match="다시 비교"):
        map_terrain.preview_classification(draft, review["revision"], [], "cellar_tiles", applied_token="stale")
    applied = map_terrain.preview_classification(draft, review["revision"], [], "cellar_tiles",
                                                 applied_token=comparison["token"], settings=review["settings"])
    assert all((draft / file).read_bytes() == content for file, content in before.items())
    confirmed = map_terrain.confirm(draft, review["revision"], [], settings=applied["settings"], reclassification={
        "tileset": "cellar_tiles", "token": applied["token"], "cells": [],
    })
    assert confirmed["next"] == "05-map"
    assert map_tool.run(draft) == 0
    layout = read(placement)
    assert layout["terrainEdits"] == old_edits
    assert all(layout["terrain"][c["y"]][c["x"]] == c["terrain"] for c in old_edits)
    link, = layout["tilesets"]
    assert link == {"name": "cellar_tiles", "upper": "asset:cellar_floor", "lower": "asset:cellar_wall"}

    review = map_terrain.review(draft)
    edited = {"x": 0, "y": 0, "terrain": "asset:cellar_floor"}
    map_terrain.confirm(draft, review["revision"], [edited])
    path = draft / "decisions.json"
    journal = read(path)
    first = max(map(decision_number, journal["decisions"])) + 1
    journal["decisions"].append({"id": f"d{first}", "step": "02-pixel", "kind": "redo",
                                 "reason": "칸 색상표 다시 시험", "choice": None, "at": status.now_iso()})
    status.write_json_atomic(path, journal)
    assert status.prepare(draft)["next"] == "02-pixel"
    assert pixel.run(draft, box=[34, 350, 1300, 720]) == 0
    regenerated = read(draft / TERRAIN)
    assert regenerated["edits"] == [edited]
    assert regenerated["terrain"][0][0] == edited["terrain"]
    assert regenerated["terrainReviewSettings"]["links"] == [link]
