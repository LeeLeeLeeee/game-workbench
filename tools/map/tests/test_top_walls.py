"""Stage 05 uses the app's top-down wall and door contract."""
import json
import random
import shutil
import subprocess

import pytest
from PIL import Image

import map as map_tool
from conftest import REPO, read, write
from map_geometry import render_preview
from map_walls import exit_sprites, reframe_top_exits
from test_map import SETTINGS, base, decide, map_dir, settings
from top_walls import FRONT, TopWallRoom, top_wall_pieces


def app_contract(tmp_path, script, payload=None, args=()):
    app = REPO / "app"
    if not shutil.which("node") or not (app / "node_modules/vite").is_dir():
        pytest.skip("The app contract test requires Node and the app dependencies")
    setup = """
import { createServer } from 'vite'
import { readFileSync } from 'node:fs'
const server = await createServer({ configFile: false, cacheDir: process.argv[1], server: { middlewareMode: true, watch: null } })
try {
"""
    result = subprocess.run(["node", "--input-type=module", "-e", setup + script + "\n} finally { await server.close() }",
                             str(tmp_path / "vite"), *args], cwd=app, input=json.dumps(payload), text=True, capture_output=True)
    assert result.returncode == 0, result.stderr
    return result.stdout


def test_wall_pieces_shades_and_exit_sides_match_app(tmp_path):
    rng = random.Random(95)
    grids = [
        [".........", ".##D##F#.", ".#.....F.", ".D.fff.D.", ".#.....F.", ".###d#F#.", "........."],
        ["###F###", "#.#F##.", "D.....D", "#BBdBB#", "###D###"],
        ["#######", "#######", "#.....#", "#.fff.#", "#..F..#", "#######"],
    ]
    grids.extend(["".join(rng.choices(".#BFfDd", weights=(15, 4, 2, 3, 2, 1, 1), k=9)) for _ in range(6)]
                 for _ in range(60))
    front = {"regions": list(range(FRONT["required"])), "fallback": 1}
    sets = {"F": front, "f": {**front, "regions": list(range(len(FRONT["pieces"])))},
            "#": {"shape": "box", "shade": True}, "B": {"shape": "box", "shade": None}}
    reference = app_contract(tmp_path, """
const { topWallPieces, topWallRoom, exitWallSides } = await server.ssrLoadModule('/src/shared/maker/topWalls.ts')
const { grids, sets } = JSON.parse(readFileSync(0, 'utf8'))
for (const [name, set] of Object.entries(sets)) {
  sets[name] = set.shape ? { shape: set.shape, shade: !!set.shade } : { present: new Set(set.regions), fallback: set.fallback }
}
const result = grids.map(rows => {
  const grid = {
    size: [rows[0].length, rows.length],
    wall: (x, y) => '#BFf'.includes(rows[y]?.[x] ?? '.') ? rows[y][x] : null,
    exit: (x, y) => rows[y]?.[x] === 'D' ? 'framed' : rows[y]?.[x] === 'd' ? 'open' : null
  }
  const room = topWallRoom(grid)
  const sides = rows.flatMap((row, y) => [...row].flatMap((cell, x) => 'Dd'.includes(cell)
    ? [exitWallSides('top-down', room.exitCell(x, y)).map(({ side, flip }) => [side, flip])] : []))
  return { ...topWallPieces(grid, sets), sides }
})
console.log(JSON.stringify(result))
""", {"grids": grids, "sets": sets})
    actual = []
    for rows in grids:
        walls = [[cell if cell in sets else None for cell in row] for row in rows]
        exits = {(x, y): cell for y, row in enumerate(rows) for x, cell in enumerate(row) if cell in "Dd"}
        room = TopWallRoom(walls, set(exits), {at for at, cell in exits.items() if cell == "D"})
        result = top_wall_pieces(walls, room, sets)
        result["sides"] = [[list(side) for side in room.exit_sides(cell)] for cell in exits]
        actual.append(result)
    assert actual == json.loads(reference)


def test_stage_05_top_walls_and_door_frames(map_dir, tmp_path, capsys):
    fixture = tmp_path / "fixture"
    app_contract(tmp_path, """
const { writeBoxWallFixture } = await server.ssrLoadModule('/tests/fixtures/box-wall.ts')
writeBoxWallFixture(process.argv[2])
""", args=(str(fixture),))
    assets = tmp_path / "assets/characters"
    shutil.copytree(fixture / "assets", assets)
    front = assets / "front_wall"
    front.mkdir()
    size, count = 32, FRONT["required"]
    write(front / "wall.json", {"version": 2, "view": "top-down", "tileSize": size, "frontHeight": 2, "file": "walls.png",
                                 "columns": count, "fallback": 1, "pieces": [
                                     {"index": n, "role": role, "atlas": [2 if n == 3 else n, 0], "flipX": n == 3}
                                     for n, role in enumerate(FRONT["pieces"][:count])]})
    atlas = Image.new("RGBA", (size * count, size * 2))
    atlas.paste("orange", (size * 2, size, size * 2 + 4, size * 2))
    atlas.save(front / "walls.png")
    settings(map_dir, {**SETTINGS, "view": "top-down", "tileSize": size})
    base(map_dir)
    walls = [("box_stone", 1, 1, 6, 1), ("box_stone", 1, 1, 1, 6), ("box_stone", 1, 6, 6, 6),
             ("front_wall", 6, 1, 6, 6), ("box_stone", 3, 4, 4, 4)]
    exits = [("north", 3, 1), ("east", 6, 3), ("south", 3, 6, "none"), ("west", 1, 3)]
    assert map_tool.run(map_dir, no_props=True, walls=walls, exits=exits) == 0
    assert "그릴 수 없는 벽 칸 2칸" in capsys.readouterr().out
    output = read(map_dir / "map.json")
    assert output["terrain"][1][2] == output["terrain"][2][2]
    assert output["wallPieces"][2][6] == FRONT["pieces"].index("right")
    assert {"at": [2, 2], "set": "box_stone", "piece": 2} in output["wallShades"]
    assert all(output["walls"][y][x] is None for _, x, y, *_ in exits)
    assert output["pass"][1][2:4] == "#."
    assert output["exits"] == [
        {"id": name, "cell": [x, y], "framePosition": "cell", **({
            "frame": f"box_door_{side}_closed", "openFrame": f"box_door_{side}_open", "lockedFrame": f"box_door_{side}_locked"
        } if side else {})}
        for (name, x, y, *_), side in zip(exits, ("up", "side_right", None, "side"))
    ]
    preview = (map_dir / "map-preview.png").read_bytes()
    with Image.open(map_dir / "map-preview.png") as image, Image.open(assets / "box_stone/walls.png") as box_atlas:
        assert image.getpixel((size * 7 - 1, size * 2)) == (255, 165, 0, 255)
        piece = output["wallPieces"][1][2]
        assert image.crop((size * 2, size, size * 3, size * 2)).tobytes() == box_atlas.crop(
            (piece * size, size * 3, (piece + 1) * size, size * 4)).tobytes()
        assert image.getpixel((2 * size, 2 * size)) != image.getpixel((2 * size + 12, 2 * size + 12))
    inputs = read(map_dir / "status.json")["steps"]["05-map"]["inputs"]
    assert any(file.endswith("/box_stone/shade.png") for file in inputs)
    assert any(file.endswith("/box_door_side_right_closed/prop.json") for file in inputs)
    decide(map_dir, "redo")
    assert map_tool.run(map_dir) == 0
    assert read(map_dir / "map.json") == output
    assert (map_dir / "map-preview.png").read_bytes() == preview


def test_right_door_falls_back_to_a_mirrored_floor_frame():
    walls = [["box", "box", "box"], ["box", None, None], ["box", "box", "box"]]
    exits = [{"id": "right", "cell": [2, 1], "framePosition": "cell"}]
    names = {"door": ("doors", "side", "closed")}
    framed = reframe_top_exits(walls, exits, walls, [], names, set())
    assert framed == [{**exits[0], "frame": "door", "lockedFrame": "door", "frameFlip": True}]
    assert reframe_top_exits(walls, exits, walls, [], names, {"right"}) == exits
    names["right_door"] = ("doors", "side-right", "closed")
    assert reframe_top_exits(walls, framed, walls, framed, names, set()) == framed

    frame = Image.new("RGBA", (12, 12), "red")
    frame.putpixel((0, 0), (0, 255, 0, 255))
    props = {"door": {"image": frame, "anchor": [5, 12], "exitLayer": "floor"},
             "tall": {"image": Image.new("RGBA", (8, 32), "blue"), "anchor": [4, 32], "footprint": [1, 1]}}
    s = {"view": "top-down", "size": [3, 3], "tileSize": 16}
    sprite, = exit_sprites(s, framed, props)
    assert sprite[1:3] == (33, 20)
    assert sprite[3].getpixel((11, 0)) == (0, 255, 0, 255)
    # The prop is nearer the rear of the room than the exit, but its picture still covers the floor frame.
    ground = Image.new("RGBA", (48, 48), "white")
    marker = ((0, 18, 0), 36, 16, props["tall"]["image"])
    preview, _ = render_preview(s, ground, [], props, [sprite], [marker])
    assert preview.getpixel((38, 22)) == (0, 0, 255, 255)
