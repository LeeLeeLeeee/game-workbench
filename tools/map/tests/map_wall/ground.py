"""Render and compare registered first-room tiles in a temporary game copy."""
import json
import sys
from pathlib import Path

from PIL import Image, ImageChops

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from map_geometry import render_ground


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def ground(game, room):
    sets = []
    for name, pairs in read(game / "data/tilesets.json").items():
        folder = game / "assets/characters" / name
        meta = read(folder / "tileset.json")
        width, height = meta["tileWidth"], meta["tileHeight"]
        atlas = Image.open(folder / "tiles.png").convert("RGBA")
        tiles = {}
        for tile in meta["tiles"]:
            x, y = tile["atlas"]
            tiles[tile["bitmask"]] = atlas.crop((x * width, y * height, (x + 1) * width, (y + 1) * height))
        lower = tiles[0] if meta["layout"] == 16 else Image.open(folder / "lower.png").convert("RGBA")
        sets.append({"name": name, **pairs, "layout": meta["layout"], "tiles": tiles, "lowerImage": lower})
    return render_ground(room, room["terrain"], room["terrains"], sets)[0]


if __name__ == "__main__":
    game, old_path, new_path = map(Path, sys.argv[1:])
    room = read(game / "assets/characters/cliff_room/map.json")
    for terrain in room["terrains"]:
        terrain["draw"] = terrain["id"] == "asset:cliff_rock"
    actual = ground(game, room)
    actual.save(new_path)
    old = Image.open(old_path).convert("RGBA")
    assert actual.size == old.size
    difference = ImageChops.difference(old, actual)
    assert actual.tobytes() == old.tobytes(), difference.getbbox(alpha_only=False)
    print(f"RGBA identical: {actual.width}×{actual.height}")
