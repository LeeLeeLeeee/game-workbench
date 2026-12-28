"""A field added to the app's roomFields.json fails here until drawing the room again (05) keeps it."""
import pytest
import map as map_tool
import map_geometry
import status
from test_map import SETTINGS, base, decide, map_dir, read, settings

GROUND = {"tileset": "ground", "terrain": "ground", "at": [1, 1]}
KEPT = {
    "terrainDetailEdits": {"hidden": [{**GROUND, "place": "inside"}], "pinned": [{**GROUND, "piece": "stone"}]},
    "actors": [{"asset": "hero", "at": [20, 40], "scale": 1, "tag": "player", "order": 1}], "feet": {"hero": [8, 30]},
    "effects": [{"asset": "rain", "at": [40, 40], "order": 3, "front": False, "when": "near", "radius": 32, "repeat": True}],
    "items": [{"asset": "key", "at": [40, 40], "order": 2, "pickup": False, "still": True}],
    "task": {"seconds": 45, "fell": 40, "end": "win"},
    "waveWaitMs": [500, 300],
    "goal": {"item": "key", "count": 3, "area": [1, 1, 2, 2], "prop": 4, "sound": "tick", "collectedSound": {"sound": "all-in", "volume": 70}}, "exits": [{"id": "west", "cell": [0, 5]}],
    "rest": [30, 40], "passEdits": [{"x": 2, "y": 2, "pass": "block"}], "seed": 7, "music": {"sound": "song", "volume": 40},
    "ambience": {"sound": "rain", "volume": 30}, "pickupSound": {"sound": "coin", "volume": 80}, "brightness": 40, "backdrop": "#102030",
    "lowFrontWalls": True, "brightOutside": True, "footShadows": True, "shadowLift": True, "touchPickup": True, "flatShadows": True, "hazard": {"hero": 1, "enemy": "fall"}, "terrainEdits": [{"x": 3, "y": 3, "terrain": "ground"}], "terrainMigratedFrom": "0" * 64,
    "unusedTilesets": ["old_ground"], "unusedWallSets": ["old_wall"], "nextOrder": 9, "propPassageMigrated": True, "passCheck": "needed",
    "resizeChanges": [{"added": [2, 0], "anchor": [0, 0]}],
    "doodleApplied": {"ref": {"revision": 1}, "manifestSha256": "0" * 64, "pass": [], "exits": []},
}
ELSEWHERE = {
    **dict.fromkeys(("version", "heightStep", "heights", "stairs", "heightFaces", "heightFaceColors", "autoHeightColors"),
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


@pytest.mark.parametrize("view", ["top-down", "quarter"])
def test_only_a_new_top_down_room_starts_with_flat_shadows(map_dir, view):
    settings(map_dir, {**SETTINGS, "view": view})
    base(map_dir)
    assert map_tool.run(map_dir, no_props=True) == 0
    path = map_dir / "05-map/placement.json"
    assert read(map_dir / "map.json").get("flatShadows") is (True if view == "top-down" else None)
    # Drawing again leaves an older room without it, and one where it was turned off, as they are.
    for value in (None, False):
        placement = {key: entry for key, entry in read(path).items() if key != "flatShadows"}
        status.write_json_atomic(path, placement if value is None else {**placement, "flatShadows": value})
        decide(map_dir, "redo")
        status.prepare(map_dir)
        assert map_tool.run(map_dir, no_props=True) == 0
        assert read(path).get("flatShadows") is value and read(map_dir / "map.json").get("flatShadows") is value


@pytest.mark.parametrize("value, ok", [
    ({"sound": "rain", "volume": 0}, True), ({"sound": "rain", "volume": 100}, True), ("rain", False), (None, False), ({"sound": "rain"}, False),
    ({"sound": "../x", "volume": 30}, False), ({"sound": "rain", "volume": 101}, False), ({"sound": "rain", "volume": True}, False)])
def test_room_sounds_are_read_as_the_app_does(map_dir, value, ok):
    settings(map_dir, SETTINGS)
    base(map_dir)
    assert map_tool.run(map_dir, no_props=True) == 0
    output = read(map_dir / "map.json")
    ids = {terrain["id"] for terrain in output["terrains"]}
    goal = {"item": "key", "count": 3, "area": [1, 1, 2, 2]}
    reach = {"item": None, "count": 0, "area": [1, 1, 2, 2], "prop": 4, "state": "flipped", "effect": "burst", "hide": True}
    assert map_geometry.valid_layout(SETTINGS, {**output, "goal": reach}, ids)
    for wrong in ({"count": 1}, {"collectedSound": value}, {"state": "gone"}, {"effect": "../x"}, {"hide": False}):
        assert not map_geometry.valid_layout(SETTINGS, {**output, "goal": {**reach, **wrong}}, ids)
    assert map_geometry.valid_goal({**reach, "showMs": 2000}, 20, 12)
    for invalid in (0, 10001, True, 1.5):
        assert not map_geometry.valid_goal({**reach, "showMs": invalid}, 20, 12)
    timed = {"prop": 4, "hide": True, "hideMs": 200}
    assert map_geometry.valid_arrival(timed)
    for invalid in ({"hideMs": 0}, {"hideMs": 2.5}, {"hideMs": True}, {"state": "open"}):
        assert not map_geometry.valid_arrival({**timed, **invalid})
    door = {"id": "west", "cell": [0, 5], "end": True, "markerEffect": "burst", "arrival": {"prop": 4, "state": "open", "sound": "tick"}}
    assert map_geometry.valid_layout(SETTINGS, {**output, "exits": [door]}, ids)
    assert not map_geometry.valid_layout(SETTINGS, {**output, "exits": [{**door, "arrival": {"state": "open"}}]}, ids)
    assert map_geometry.valid_layout(SETTINGS, {**output, "goal": goal}, ids)
    for extra in ({"ambience": value}, {"pickupSound": value}, {"goal": {**goal, "collectedSound": value}}):
        assert map_geometry.valid_layout(SETTINGS, {**output, **extra}, ids) is ok
