"""Compare the 05-map command and its preview with the shared rotation-zero table."""
import subprocess
import sys
from pathlib import Path

import pytest
from PIL import Image

import map as map_tool
from conftest import REPO, read, write
from map_geometry import position, valid_layout
from map_walls import reframe_quarter_exits
from test_map import SETTINGS, base, decide, map_dir, settings

FIXTURE = read(REPO / "app/tests/fixtures/quarter-box-wall.json")
TILE = FIXTURE["wall"]["tileSize"]
NAME = "stone_box"


ROOMS = [case for case in FIXTURE["cases"] if case["name"] in ("rect", "L", "cross")]


def register_walls(tmp_path):
    assets = tmp_path / "assets/characters"
    folder = assets / NAME
    folder.mkdir(parents=True)
    write(folder / "wall.json", FIXTURE["wall"])
    walls = Image.new("RGBA", (12 * TILE, 16 * TILE))
    for bank_row in range(8):
        for piece in range(12):
            walls.putpixel((piece * TILE + TILE // 2, bank_row * 2 * TILE + 1), (piece + 1, bank_row + 1, 200, 255))
    walls.save(folder / "walls.png")
    shade = Image.new("RGBA", (4 * TILE, TILE // 2))
    for piece in range(4):
        shade.putpixel((piece * TILE + TILE // 2, TILE // 4), (100, piece + 1, 200, 255))
    shade.save(folder / "shade.png")
    return assets


def register_doors(assets, *, group="gate", sides=("up", "down", "side", "side-right"), heights=("high", "low")):
    for side in sides:
        for height in heights:
            for state in ("closed", "open", "locked"):
                name = f"{group}_{side.replace('-', '_')}_{height or 'legacy'}_{state}"
                folder = assets / name
                folder.mkdir()
                fields = {"exitFrame": True, "exitSet": group, "exitSide": side, "exitState": state,
                          "anchor": [16, 56], "tileSize": TILE, "footprint": [1, 1]}
                if height:
                    fields["exitWallHeight"] = height
                write(folder / "prop.json", fields)
                image = Image.new("RGBA", (TILE, 2 * TILE))
                image.putpixel((TILE // 2, 1), (200, 0, 50 if height == "high" else 125, 255))
                image.save(folder / f"{name}.png")


@pytest.mark.parametrize("case", ROOMS, ids=lambda case: case["name"])
def test_stage_05_matches_quarter_box_table(map_dir, tmp_path, case):
    assets = register_walls(tmp_path)
    if case["name"] == "rect":
        register_doors(assets)
    rows = case["rows"]
    s = {**SETTINGS, "view": "quarter", "tileSize": TILE,
         "size": [max(8, len(rows[0])), max(8, len(rows))]}
    settings(map_dir, s)
    base(map_dir)
    Image.new("RGBA", s["size"], "#205020").save(map_dir / "02-pixel/pixel.png")
    walls, exits = [], []
    for y, row in enumerate(rows):
        for x, cell in enumerate(row):
            if cell == "#":
                walls.append((NAME, x, y, x, y))
            if cell == "D":
                exits.append((f"d_{x}_{y}", x, y))
    assert map_tool.run(map_dir, no_props=True, walls=walls, exits=exits) == 0

    # New box walls start low. A saved high room (flag absent) must stay high on redo.
    draft_file = map_dir / "05-map/placement.json"
    draft = read(draft_file)
    assert draft.pop("lowFrontWalls", None) is True
    assert read(map_dir / "map.json")["lowFrontWalls"] is True
    if case["name"] == "rect":
        assert next(d for d in draft["exits"] if d["id"] == "d_14_4")["frame"] == "gate_side_right_low_closed"
    write(draft_file, draft)
    decide(map_dir, "redo")
    assert map_tool.run(map_dir) == 0
    for expected in (pick for pick in case["picks"] if pick["r"] == 0):
        low = expected["lowFrontWalls"]
        if low:
            decide(map_dir, "redo")
            draft = read(draft_file)
            draft["lowFrontWalls"] = True
            if case["name"] == "rect":
                exit = next(door for door in draft["exits"] if door["id"] == "d_14_4")
                exit.update(opens="key", link={"room": "hall", "exit": "west"})
            write(draft_file, draft)
            assert map_tool.run(map_dir) == 0

        output = read(map_dir / "map.json")
        assert valid_layout(s, output, {terrain["id"] for terrain in output["terrains"]})
        assert output.get("lowFrontWalls", False) is low
        assert output["wallSets"] == [{"name": NAME, "shape": "box", "height": 48, "lowHeight": 4}]
        assert "wallShades" not in output
        markers = []
        for y, row in enumerate(rows):
            for x, cell in enumerate(row):
                mark = expected["table"][y][2*x:2*x+2]
                piece = output["wallPieces"][y][x]
                assert output["walls"][y][x] == (NAME if cell == "#" else None)
                assert output["pass"][y][x] == ("#" if cell == "#" else ".")
                assert piece == (-1 if mark in ("--", "DD") or mark[0] == "s" else int(mark[0], 16))
                px, py = position(s, x, y)
                if piece != -1:
                    markers.append(((px + 16, py - 47), (piece + 1, int(mark[1]) + 1, 200, 255)))
        assert [tuple(door["cell"]) for door in output["exits"]] == [(x, y) for _, x, y in exits]
        if case["name"] == "rect":
            for door, side in zip(output["exits"], ("up", "side", "side_right", "down"), strict=True):
                level = "low" if low and side in ("side_right", "down") else "high"
                name = f"gate_{side}_{level}_"
                assert [door[key] for key in ("frame", "openFrame", "lockedFrame")] == [
                    name + state for state in ("closed", "open", "locked")]
                assert "frameFlip" not in door
                px, py = position(s, *door["cell"])
                markers.append(((px + 16, py - 47), (200, 0, 125 if level == "low" else 50, 255)))
                if low and side == "side_right":
                    assert door["opens"] == "key" and door["link"] == {"room": "hall", "exit": "west"}
        dx, dy = output["preview"]["origin"]
        with Image.open(map_dir / "map-preview.png") as preview:
            for (x, y), rgba in markers:
                assert preview.getpixel((x + dx, y + dy)) == rgba

    if case["name"] == "rect":
        inputs = read(map_dir / "status.json")["steps"]["05-map"]["inputs"]
        assert not any(path.endswith("stone_box/shade.png") for path in inputs)
        assert any(path.endswith("gate_side_right_low_locked/prop.json") for path in inputs)
        decide(map_dir, "redo")
        assert map_tool.run(map_dir) == 0
        assert read(map_dir / "map.json") == output


def test_05_continues_straight_quarter_box_partitions_at_both_ends(map_dir, tmp_path):
    register_walls(tmp_path)
    rectangle(map_dir)
    walls = [(NAME, 2, 1, 2, 5), (NAME, 4, 5, 6, 5)]
    assert map_tool.run(map_dir, no_props=True, walls=walls) == 0
    for file in ("05-map/placement.json", "map.json"):
        pieces = read(map_dir / file)["wallPieces"]
        assert [row[2] for row in pieces[1:6]] == [2] * 5
        assert pieces[5][4:7] == [0] * 3


def test_door_at_front_wall_join_uses_high_and_falls_back_within_its_set():
    rows = next(case["rows"] for case in FIXTURE["cases"] if case["name"] == "diagonal")
    walls = [[NAME if cell == "#" else None for cell in row] for row in rows]
    walls[1][2] = None
    exit = {"id": "join", "cell": [2, 1], "frame": "old_gate", "opens": "key"}
    frames = {
        "old_gate": ("gate", "down", "closed", None),
        "open_gate": ("gate", "down", "open", None),
        "low_gate": ("gate", "side-right", "closed", "low"),
        "other_high_gate": ("other", "side-right", "closed", "high"),
    }
    actual, notes = reframe_quarter_exits(walls, [exit], walls, [], frames, set(), {}, {NAME}, True, False)
    assert actual == [{**exit, "openFrame": "open_gate", "lockedFrame": "old_gate", "frameFlip": True}]
    assert notes == ["join 높이 이음 없는 문", "join 잠김 그림 없음"]

    frames["high_gate"] = ("gate", "side-right", "closed", "high")
    actual, notes = reframe_quarter_exits(walls, [exit], walls, [], frames, set(), {}, {NAME}, True, False)
    assert actual == [{**exit, "frame": "high_gate", "lockedFrame": "high_gate"}]
    assert notes == ["join 높이 이음 없는 문", "join 잠김 그림 없음"]


def rectangle(map_dir):
    s = {**SETTINGS, "view": "quarter", "tileSize": TILE}
    settings(map_dir, s)
    base(map_dir)
    wall_lines = [(NAME, 1, 1, 6, 1), (NAME, 1, 6, 6, 6), (NAME, 1, 1, 1, 6), (NAME, 6, 1, 6, 6)]
    return s, wall_lines


def test_manual_corner_and_legacy_replacement_use_the_selected_frame_family(map_dir, tmp_path):
    assets = register_walls(tmp_path)
    register_doors(assets)
    register_doors(assets, group="older", sides=("down",), heights=(None,))
    _, walls = rectangle(map_dir)
    assert map_tool.run(map_dir, no_props=True, walls=walls,
                        exits=[("gate", 1, 1, "gate_side_low_closed")]) == 0
    path = map_dir / "05-map/placement.json"
    draft = read(path)
    door = draft["exits"][0]
    assert door == {"id": "gate", "cell": [1, 1], "frame": "gate_side_low_closed",
                    "openFrame": "gate_side_low_open", "lockedFrame": "gate_side_low_locked"}
    door.update(opens="key", frameFlip=True, link={"room": "hall", "exit": "west"})
    write(path, draft)
    decide(map_dir, "redo")
    assert map_tool.run(map_dir, exits=[("gate", 1, 1, "older_down_legacy_closed")]) == 0
    legacy = read(map_dir / "map.json")["exits"][0]
    assert legacy == {"id": "gate", "cell": [1, 1], "frame": "older_down_legacy_closed",
                      "openFrame": "older_down_legacy_open", "lockedFrame": "older_down_legacy_locked",
                      "opens": "key", "link": {"room": "hall", "exit": "west"}}
    decide(map_dir, "redo")
    assert map_tool.run(map_dir, exits=[("gate", 1, 1, "older_down_legacy_closed", "none")]) == 0
    assert read(map_dir / "map.json")["exits"] == [{key: value for key, value in legacy.items() if key != "openFrame"}]


def test_missing_low_door_warning_survives_an_unchanged_05_run(map_dir, tmp_path, capsys):
    assets = register_walls(tmp_path)
    register_doors(assets, sides=("down",), heights=("high",))
    _, walls = rectangle(map_dir)
    assert map_tool.run(map_dir, no_props=True, walls=walls, exits=[("gate", 3, 6)]) == 0
    path = map_dir / "05-map/placement.json"
    draft = read(path)
    assert draft["lowFrontWalls"] is True
    # Existing explicit high door in a room missing its low variant.
    draft["exits"][0]["frame"] = "gate_down_high_closed"
    write(path, draft)
    for _ in range(2):
        capsys.readouterr()
        decide(map_dir, "redo")
        assert map_tool.run(map_dir) == 0
        assert "gate 맞는 닫힘 그림 없음" in capsys.readouterr().out
        assert read(map_dir / "map.json")["exits"][0]["frame"] == "gate_down_high_closed"


def test_05_accepts_platform_next_to_low_front_and_ignores_legacy_shades(map_dir, tmp_path):
    fixture = Path(__file__).with_name("map_wall") / "wall_fixture.py"
    subprocess.run([sys.executable, str(fixture), str(tmp_path), "--b8"], check=True)
    shade_atlas = register_walls(tmp_path) / NAME / "shade.png"
    _, walls = rectangle(map_dir)
    assert map_tool.run(map_dir, no_props=True, walls=walls) == 0
    path = map_dir / "05-map/placement.json"
    draft = read(path)
    heights = ["00000000"] * 8
    heights[2] = "00100000"
    heights[5] = "00000100"
    draft.update(lowFrontWalls=True, version=3, heights=heights, heightStep=16, heightFaces="gray_wall",
                 stairs=[{"cell": [2, 3], "up": "N"}])
    write(path, draft)
    decide(map_dir, "redo")
    assert map_tool.run(map_dir) == 0
    assert "wallShades" not in read(map_dir / "map.json")
    first = (map_dir / "map-preview.png").read_bytes()
    assert shade_atlas.exists()
    shade_atlas.unlink()
    draft["wallShades"] = [{"at": [2, 2], "set": NAME, "piece": 0}]
    write(path, draft)
    decide(map_dir, "redo")
    assert map_tool.run(map_dir) == 0
    assert (map_dir / "map-preview.png").read_bytes() == first

    for faces in (NAME, ""):
        write(path, draft | {"heightFaces": faces})
        decide(map_dir, "redo")
        assert map_tool.run(map_dir) == 0
        assert read(map_dir / "map.json")["heightFaces"] == faces

    for changes, coordinate in [
        ({"lowFrontWalls": False}, "(6, 5)"),
        ({"heights": ["00000000"] * 3 + ["10000000"] + ["00000000"] * 4, "stairs": []}, "(1, 3)"),
        ({"heights": ["00000010"] + ["00000000"] * 7, "stairs": []}, "(6, 1)"),
    ]:
        write(path, draft | changes)
        decide(map_dir, "redo")
        assert map_tool.run(map_dir) != 0
        message = read(map_dir / "status.json")["steps"]["05-map"]["message"]
        assert coordinate + "의 벽이" in message


def test_new_prop_behind_wall_checks_visible_pixels(map_dir, tmp_path, capsys):
    assets = register_walls(tmp_path)
    settings(map_dir, {**SETTINGS, "view": "quarter", "tileSize": TILE, "props": ["lamp"]})
    base(map_dir)
    folder = assets / "lamp"
    folder.mkdir()
    write(folder / "prop.json", {"footprint": [1, 1], "tileSize": TILE, "anchor": [8, 16]})
    Image.new("RGBA", (16, 16), "gold").save(folder / "lamp.png")
    walls = [(NAME, 1, 6, 6, 6)]
    # An opaque high wall sits in front of the lamp. The wall art in the low bank is clear.
    atlas = assets / NAME / "walls.png"
    image = Image.open(atlas).convert("RGBA")
    image.paste("purple", (0, 0, image.width, image.height // 2))
    image.save(atlas)
    lamp = {"name": "lamp", "x": 4, "y": 5}
    assert map_tool.run(map_dir, [lamp], walls=walls) == 0
    path = map_dir / "05-map/placement.json"
    draft = read(path)
    draft.update(lowFrontWalls=False)
    write(path, draft)
    decide(map_dir, "redo")
    assert map_tool.run(map_dir) == 0
    assert read(path)["props"] == [lamp]
    decide(map_dir, "redo")
    capsys.readouterr()
    assert map_tool.run(map_dir, [{**lamp, "x": 3}, {**lamp, "x": 5}]) != 0
    message = capsys.readouterr().out
    assert "(3, 5)" in message and "(5, 5)" in message
    assert read(path)["props"] == [lamp]
    # The same run can move the lamps without another request from the app.
    assert map_tool.run(map_dir, [{**lamp, "y": 2}]) == 0
