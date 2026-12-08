"""Draw plain isometric blocks for the stage-3 Godot experiment."""
import sys
from pathlib import Path

from PIL import Image, ImageDraw

from migrate_rooms import write


def center(x, y):
    return ((x - y + 8) * 16, (x + y + 1) * 8)


def diamond(x, y):
    return [(x, y - 8), (x + 15, y), (x, y + 7), (x - 16, y)]


def block(height, shade):
    image = Image.new("RGBA", (32, height + 16))
    draw = ImageDraw.Draw(image)
    top = diamond(16, 8)
    draw.polygon([top[3], top[2], (16, 15 + height), (0, 8 + height)], fill=(shade - 40,) * 3)
    draw.polygon([top[2], top[1], (31, 8 + height), (16, 15 + height)], fill=(shade - 62,) * 3)
    draw.polygon(top, fill=(shade,) * 3)
    return image


def prop(assets, name, image, anchor, *, exit_frame=False):
    folder = assets / name
    folder.mkdir(parents=True, exist_ok=True)
    image.save(folder / f"{name}.png")
    meta = {"version": 1, "anchor": anchor, "footprint": [1, 1]}
    if exit_frame:
        meta["exitFrame"] = True
    write(folder / "prop.json", meta)


def write_b8_wall(folder):
    import numpy as np

    from wall_geometry import RULES, block, low_piece

    settings = {"view": "quarter", "tileSize": 32, "height": 2, "layout": 6}
    size, count, high_height = 32, settings["layout"], settings["height"] * 32
    high = [np.array(block(size, 64)) for _ in range(count)]
    low = [low_piece(piece, size, size // 2) for piece in high]
    metadata = {
        "version": 1, "tileSize": size, "view": "quarter", "tileWidth": size, "tileHeight": size // 2,
        "columns": count, "high": {"file": "walls.png", "height": high_height},
        "low": {"file": "walls-low.png", "height": size // 2},
        "pieces": [{"index": i, "role": role, "mask": mask, "atlas": [i, 0]}
                   for i, (role, mask) in enumerate(RULES["pieces"][:count])],
        "fallback": RULES["fallback"],
    }
    for key, pieces in [("high", high), ("low", low)]:
        Image.fromarray(np.concatenate(pieces, axis=1)).save(folder / metadata[key]["file"])
    write(folder / "wall.json", metadata)
    return metadata["high"]["height"], metadata["low"]["height"]


def make(project, b8=False):
    palettes = project / "palettes"
    palettes.mkdir()
    (palettes / "game.gpl").write_text("GIMP Palette\n0 0 0 transparent\n16  24\t32 ink\n43 50 58 shade\n90 100 110 stone\n")
    assets = project / "assets/characters"
    folder = assets / "test_room"
    folder.mkdir(parents=True, exist_ok=True)
    wall = assets / "gray_wall"
    wall.mkdir(exist_ok=True)
    if b8:
        high, low = write_b8_wall(wall)
    else:
        high, low = 65, 8
        roles = ["straight-x", "straight-y", "back-corner", "front-corner", "end-x", "end-y"]
        pieces = [
            {"index": i, "role": role, "mask": mask, "atlas": [i, 0]}
            for i, (role, mask) in enumerate(zip(roles, [68, 17, 20, 65, 64, 1]))
        ]
        for height, file in [(high, "walls.png"), (low, "walls-low.png")]:
            atlas = Image.new("RGBA", (32 * len(pieces), height + 16))
            for i in range(len(pieces)):
                atlas.paste(block(height, 160 + i * 8), (32 * i, 0))
            atlas.save(wall / file)
        write(wall / "wall.json", {
            "version": 1, "tileSize": 32, "view": "quarter", "tileWidth": 32, "tileHeight": 16, "columns": 6,
            "high": {"file": "walls.png", "height": high}, "low": {"file": "walls-low.png", "height": low},
            "pieces": pieces, "fallback": 3,
        })
    for name, opened in [("gray_door", False), ("gray_door_open", True)]:
        door = Image.new("RGBA", (32, 56))
        draw = ImageDraw.Draw(door)
        ink = (238, 183, 77)
        draw.rectangle((1, 10, 5, 48), fill=ink)
        draw.rectangle((26, 10, 30, 48), fill=ink)
        draw.rectangle((1, 7, 30, 12), fill=ink)
        if not opened:
            for x in (10, 15, 20):
                draw.rectangle((x, 13, x + 1, 46), fill=(114, 84, 43))
        prop(assets, name, door, [16, 48], exit_frame=True)
    prop(assets, "test_prop", Image.new("RGBA", (24, 40), (212, 77, 150)), [12, 40])

    ground = Image.new("RGBA", (256, 128))
    draw = ImageDraw.Draw(ground)
    walls = [[None] * 8 for _ in range(8)]
    wall_pieces = [[-1] * 8 for _ in range(8)]
    mask = [["."] * 8 for _ in range(8)]
    for y in range(8):
        for x in range(8):
            shade = 52 + ((x + y) % 2) * 8
            draw.polygon(diamond(*center(x, y)), fill=(shade, shade + 7, shade + 11), outline=(40, 47, 51))

    def place(x, y, piece, low=False):
        walls[y][x] = "gray_wall:low" if low else "gray_wall"
        wall_pieces[y][x] = piece
        mask[y][x] = "#"

    place(1, 1, 2)
    for x in range(2, 7):
        place(x, 1, 4 if x == 6 else 0)
    for y in range(2, 7):
        place(1, y, 5 if y == 6 else 1)
    for y in range(2, 6):
        place(6, y, 1, True)
    for x in [2, 3, 5]:
        place(x, 6, 0, True)
    place(6, 6, 3, True)
    place(3, 3, 3)
    mask[3][5] = "#"
    ground.save(folder / "map-ground.png")
    write(folder / "map.json", {
        "version": 2, "size": [8, 8], "tileSize": 32, "view": "quarter",
        "terrains": [{"id": "gray", "name": "gray", "color": "#343b3f", "pass": "walk"}],
        "terrain": [["gray"] * 8 for _ in range(8)],
        "props": [{"name": "test_prop", "x": 5, "y": 3, "order": 2}],
        "missingTilesets": [], "junctions": 0, "preview": {"size": [256, 128], "origin": [0, 0]},
        "tilesets": [], "wallSets": [{"name": "gray_wall", "height": high, "lowHeight": low}],
        "walls": walls, "wallPieces": wall_pieces, "exits": [
            {"id": "door", "cell": [4, 6], "frame": "gray_door", "openFrame": "gray_door_open"},
        ],
        "actors": [], "feet": {}, "passEdits": [{"x": 5, "y": 3, "pass": "block"}],
        "pass": ["".join(row) for row in mask], "seed": 1,
        "ground": {"file": "map-ground.png", "size": [256, 128]},
    })
    (project / "project.godot").write_text(
        '[application]\nconfig/name="벽 가림 시험 방"\n'
        '[display]\nwindow/size/viewport_width=480\nwindow/size/viewport_height=270\n'
        '[rendering]\nrenderer/rendering_method="gl_compatibility"\n'
        'textures/default_filters/use_nearest_mipmap_filter=false\n'
    )


if __name__ == "__main__":
    make(Path(sys.argv[1]), "--b8" in sys.argv[2:])
