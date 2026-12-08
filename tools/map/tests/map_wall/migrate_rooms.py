"""Build the two stage-2 examples in disposable Godot projects."""
import json
import shutil
import sys
from pathlib import Path

from PIL import Image

from ground import ground, read
from map_geometry import pass_rows, render_preview


def write(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def migrate(game, reference):
    mine = game.name == "ember-miner"
    data = read(game / "data/rooms/room_1.json")
    assets = game / "assets/characters"
    folder = assets / data["map"]
    legacy = game / "d2-legacy"
    legacy.mkdir(exist_ok=True)
    shutil.copyfile(folder / "map.json", legacy / "map.json")
    room = read(legacy / "map.json")
    cols, rows = room["size"]
    room.update(version=2, wallSets=[], walls=[[None] * cols for _ in range(rows)],
                wallPieces=[[-1] * cols for _ in range(rows)], passEdits=[], feet={}, seed=1)
    room["tilesets"] = [{"name": name, **pair} for name, pair in read(game / "data/tilesets.json").items()]
    for terrain in room["terrains"]:
        solid = terrain["id"] in data["solid"]
        terrain["pass"] = "block" if solid else "walk"
        if mine and not solid:
            terrain["draw"] = False
    if mine:
        room["passEdits"] = [
            {"x": x, "y": y, "pass": "platform"}
            for y, row in enumerate(room["terrain"][1:-1], 1)
            for x, material in enumerate(row)
            if material in data["solid"]
        ]

    exit_data = {"id": "door", "cell": data["doors"][0]["cell"]}
    if mine:
        for key, state in (("frame", "closed"), ("openFrame", "open")):
            name = f"d2_door_{state}"
            door = assets / name
            door.mkdir(exist_ok=True)
            shutil.copyfile(reference / f"mine-door-{state}.png", door / f"{name}.png")
            write(door / "prop.json", {"version": 1, "anchor": [17, 53], "footprint": [1, 1]})
            exit_data[key] = name
    room["exits"] = [exit_data]

    tile = room["tileSize"]
    def at(cell):
        x, y = cell
        if mine:
            return [(2 * x + 1) * tile // 2, (y + 1) * tile]
        return [(x - y + rows) * tile // 2, (x + y + 1) * tile // 4]

    hero = "wick_hero" if mine else "archive_hero"
    enemy = data["waves"][0]["enemies"][0]["kind"]
    placements = [(hero, data["playerStart"], "player")]
    placements.extend((enemy, cell, "spawn") for cell in data["spawnPoints"])
    room["actors"] = [
        {"asset": asset, "at": at(cell), "scale": 1, "tag": tag, "order": i}
        for i, (asset, cell, tag) in enumerate(placements, len(room["props"]))
    ]

    props = {}
    for i, prop in enumerate(room["props"]):
        prop.update(order=i, scale=1, offset=[0, 0])
        name = prop["name"]
        props[name] = read(assets / name / "prop.json")
        props[name]["image"] = Image.open(assets / name / f"{name}.png").convert("RGBA")
    room["pass"] = pass_rows(room, {name: p["footprint"] for name, p in props.items()})
    image = ground(game, room)
    room["ground"] = {"file": "map-ground.png", "size": list(image.size)}
    image.save(folder / "map-ground.png")
    preview, room["preview"] = render_preview(room, image, room["props"], props)
    preview.save(folder / "map-preview.png")
    write(folder / "map.json", room)


if __name__ == "__main__":
    reference = Path(sys.argv[1])
    for name in ("ink-archive", "ember-miner"):
        migrate(reference / name, reference)
