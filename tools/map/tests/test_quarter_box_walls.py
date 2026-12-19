"""Compare the 05-map command and its preview with the shared rotation-zero table."""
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


def register_doors(assets):
    for side in ("up", "down", "side", "side-right"):
        for height in ("high", "low"):
            for state in ("closed", "open", "locked"):
                name = f"gate_{side.replace('-', '_')}_{height}_{state}"
                folder = assets / name
                folder.mkdir()
                write(folder / "prop.json", {"exitFrame": True, "exitSet": "gate", "exitSide": side,
                                             "exitState": state, "exitWallHeight": height, "anchor": [16, 56],
                                             "tileSize": TILE, "footprint": [1, 1]})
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

    for expected in (pick for pick in case["picks"] if pick["r"] == 0):
        low = expected["lowFrontWalls"]
        draft_file = map_dir / "05-map/placement.json"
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
        shades = {tuple(shade["at"]): shade["piece"] for shade in output.get("wallShades", [])}
        markers = []
        for y, row in enumerate(rows):
            for x, cell in enumerate(row):
                mark = expected["table"][y][2*x:2*x+2]
                piece = output["wallPieces"][y][x]
                assert output["walls"][y][x] == (NAME if cell == "#" else None)
                assert output["pass"][y][x] == ("#" if cell == "#" else ".")
                assert piece == (-1 if mark in ("--", "DD") or mark[0] == "s" else int(mark[0], 16))
                assert shades.get((x, y)) == (int(mark[1]) if mark[0] == "s" else None)
                px, py = position(s, x, y)
                if piece != -1:
                    markers.append(((px + 16, py - 47), (piece + 1, int(mark[1]) + 1, 200, 255)))
                if mark[0] == "s":
                    markers.append(((px + 16, py + 8), (100, int(mark[1]) + 1, 200, 255)))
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
        assert any(path.endswith("stone_box/shade.png") for path in inputs)
        assert any(path.endswith("gate_side_right_low_locked/prop.json") for path in inputs)
        decide(map_dir, "redo")
        assert map_tool.run(map_dir) == 0
        assert read(map_dir / "map.json") == output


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
