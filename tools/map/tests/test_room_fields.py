"""A field added to the app's roomFields.json fails here until drawing the room again (05) keeps it."""
import pytest
import map as map_tool
import status
from test_map import SETTINGS, base, decide, map_dir, read, settings

GROUND = {"tileset": "ground", "terrain": "ground", "at": [1, 1]}
KEPT = {
    "terrainDetailEdits": {"hidden": [{**GROUND, "place": "inside"}], "pinned": [{**GROUND, "piece": "stone"}]},
    "actors": [{"asset": "hero", "at": [20, 40], "scale": 1, "tag": "player", "order": 1}], "feet": {"hero": [8, 30]},
    "items": [{"asset": "key", "at": [40, 40], "order": 2}], "exits": [{"id": "west", "cell": [0, 5]}],
    "rest": [30, 40], "passEdits": [{"x": 2, "y": 2, "pass": "block"}], "seed": 7, "music": {"sound": "song", "volume": 40}, "brightness": 40, "backdrop": "#102030",
    "lowFrontWalls": True, "terrainEdits": [{"x": 3, "y": 3, "terrain": "ground"}], "terrainMigratedFrom": "0" * 64,
    "unusedTilesets": ["old_ground"], "unusedWallSets": ["old_wall"], "nextOrder": 9, "propPassageMigrated": True, "passCheck": "needed",
    "resizeChanges": [{"added": [2, 0], "anchor": [0, 0]}],
    "doodleApplied": {"ref": {"revision": 1}, "manifestSha256": "0" * 64, "pass": [], "exits": []},
}
ELSEWHERE = {
    **dict.fromkeys(("version", "heightStep", "heights", "stairs", "heightFaces", "heightFaceColors"),
                    "test_map.py test_height_room_keeps_layout_across_terrain_changes"),
    **dict.fromkeys(("size", "tileSize", "view"), "from the settings"),
    **dict.fromkeys(("missingTilesets", "junctions", "preview", "ground", "pass", "terrains", "wallPieces"), "worked out again"),
    **dict.fromkeys(("terrain", "terrainOrder", "tilesets", "props", "walls", "wallSets", "wallPieceOverrides", "pictures"),
                    "need pictures of their own: test_map.py"),
    **dict.fromkeys(("terrainReviewSettings", "designBackground"), "from the terrain confirmation (02-pixel/terrain.json)"),
    "terrainMigrationCount": "told once, when an old room is taken over",
}


def test_every_room_field_is_kept_or_accounted_for():
    assert not KEPT.keys() & ELSEWHERE.keys()
    assert KEPT.keys() | ELSEWHERE.keys() == map_tool.ROOM_FIELDS.keys()


def test_drawing_a_room_again_keeps_its_fields(map_dir):
    settings(map_dir, {**SETTINGS, "view": "quarter"})
    base(map_dir)
    assert map_tool.run(map_dir, no_props=True) == 0
    path = map_dir / "05-map/placement.json"
    placement = read(path)
    terrain = placement["terrains"][0]["id"]
    kept = {**KEPT, "terrainEdits": [{"x": 3, "y": 3, "terrain": terrain}],
            "terrainDetailEdits": {key: [{**entry, "terrain": terrain} for entry in entries] for key, entries in KEPT["terrainDetailEdits"].items()}}
    status.write_json_atomic(path, {**placement, **kept})
    decide(map_dir, "redo")
    status.prepare(map_dir)

    assert map_tool.run(map_dir, no_props=True) == 0
    work, output = read(path), read(map_dir / "map.json")
    assert {key: work.get(key) for key in kept} == kept
    fields = map_tool.ROOM_FIELDS
    assert {key: output.get(key) for key in kept if fields[key] == "game"} == {key: kept[key] for key in kept if fields[key] == "game"}
    assert not [key for key in output if fields.get(key) == "editor"]
