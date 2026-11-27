"""Rebuild the E3 comparison images from the saved image_gen originals."""
import json
import sys
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[4] / "tools/make/tests/map_wall"))
from wall_fixture import block, center, make

PIECE_SIZE = (32, 80)
NEAREST = Image.Resampling.NEAREST
ROOM_CROPS = [(4, 1), (1, 4), (1, 1), (3, 3), (6, 1), (1, 6)]
PANELS = [((4, 2), (7, 0)), ((5, 4), (7, 1)), ((7, 4), (-10, -1))]


def sheet_pieces(raw):
    rgb = raw.convert("RGB")
    width, height = rgb.size
    # Remove the chroma background, including the off-magenta edge pixels.
    pixels = rgb.tobytes()
    alpha = bytes(0 if min(r, b) - g > 64 else 255
                  for r, g, b in zip(pixels[::3], pixels[1::3], pixels[2::3]))
    rgb.putalpha(Image.frombytes("L", rgb.size, alpha))
    for i in range(6):
        x, y = i % 3, i // 3
        piece = rgb.crop((x * width // 3, y * height // 2,
                          (x + 1) * width // 3, (y + 1) * height // 2))
        bounds = piece.getbbox()
        if bounds:
            piece = piece.crop(bounds)
        source_size = list(piece.size) if bounds else None
        scale = min(32 / piece.width, 80 / piece.height)
        piece = piece.resize((round(piece.width * scale), round(piece.height * scale)), NEAREST)
        output = Image.new("RGBA", PIECE_SIZE)
        output.alpha_composite(piece, ((32 - piece.width) // 2, 80 - piece.height))
        yield output, source_size


def room_pieces(raw, walls):
    room = raw.convert("RGBA").resize((256, 200), NEAREST)
    owner = Image.new("L", room.size)
    silhouette = block(64, 160).getchannel("A")
    ordered = sorted(
        [(x, y) for y, row in enumerate(walls) for x, wall in enumerate(row) if wall == "gray_wall"],
        key=lambda cell: sum(cell),
    )
    for label, (x, y) in enumerate(ordered, 1):
        cx, cy = center(x, y)
        owner.paste(label, (cx - 16, cy - 8), silhouette)
    for x, y in ROOM_CROPS:
        cx, cy = center(x, y)
        bounds = (cx - 16, cy - 8, cx + 16, cy + 72)
        piece = room.crop(bounds)
        label = ordered.index((x, y)) + 1
        mask = owner.crop(bounds).point([255 if i == label else 0 for i in range(256)])
        piece.putalpha(mask)
        yield piece, list(bounds)


def low_wall(piece):
    low = piece.crop((0, 0, 32, 24))
    low.paste(piece.crop((0, 72, 32, 80)), (0, 16))
    return low


def pack(pieces):
    atlas = Image.new("RGBA", (32 * len(pieces), pieces[0].height))
    for i, piece in enumerate(pieces):
        atlas.paste(piece, (32 * i, 0))
    return atlas


def draw_room(layout, assets, tall, low, hero, floor, cell, offset):
    scene = Image.new("RGBA", (256, 192), "#20272b")
    layers = []
    for y, row in enumerate(layout["walls"]):
        for x, wall in enumerate(row):
            cx, cy = center(x, y)
            floor_tile = floor[1] if 1 <= x <= 6 and 1 <= y <= 6 else floor[0]
            scene.alpha_composite(floor_tile, (cx - 16, cy + 56))
            if wall:
                pieces = low if wall.endswith(":low") else tall
                piece = pieces[layout["wallPieces"][y][x]]
                layers.append((cy, 0, piece, cx - 16, cy + 72 - piece.height))
    door = Image.open(assets / "gray_door_open/gray_door_open.png").convert("RGBA")
    cx, cy = center(*layout["exits"][0]["cell"])
    layers.append((cy, 1, door, cx - 16, cy + 64 - 48))

    cx, cy = center(*cell)
    dx, dy = offset
    layers.append((cy + dy, 2, hero, cx + dx - hero.width // 2, cy + dy + 64 - hero.height))
    for _, _, item, x, y in sorted(layers, key=lambda layer: layer[:2]):
        scene.alpha_composite(item, (x, y))
    return scene.resize((512, 384), NEAREST)


def main(project):
    make(project)
    assets = project / "assets/characters"
    layout = json.loads((assets / "test_room/map.json").read_text())
    floor_atlas = Image.open(HERE / "refs/floor.png").convert("RGBA")
    floor = [floor_atlas.crop((0, 0, 32, 16)), floor_atlas.crop((224, 16, 256, 32))]
    hero = Image.open(HERE / "refs/hero.png").convert("RGBA")
    hero = hero.crop(hero.getbbox())
    (HERE / "blind").mkdir(exist_ok=True)
    measurements = {}
    for i in range(1, 9):
        raw = Image.open(HERE / f"wall-v{i}.png")
        pieces = room_pieces(raw, layout["walls"]) if i in (3, 8) else sheet_pieces(raw)
        tall, crops = map(list, zip(*pieces))
        low = [low_wall(piece) for piece in tall]
        assert len(tall) == len(low) == 6
        assert all(piece.size == (32, 80) and piece.getbbox() for piece in tall)
        assert all(piece.size == (32, 24) and piece.getbbox() for piece in low)
        assert all(layout["pass"][y][x] == "." for (x, y), _ in PANELS)
        pack(tall).save(HERE / f"v{i}-pieces.png")
        pack(low).save(HERE / f"v{i}-pieces-low.png")
        strip = Image.new("RGB", (1536, 384), "#20272b")
        for panel, (cell, offset) in enumerate(PANELS):
            strip.paste(draw_room(layout, assets, tall, low, hero, floor, cell, offset), (panel * 512, 0))
        strip.save(HERE / f"blind/v{i}.png")
        measurements[f"v{i}"] = {
            "rawSize": list(raw.size),
            "roomCropBoxes" if i in (3, 8) else "sheetForegroundSizes": crops,
        }
    (HERE / "crops.json").write_text(json.dumps(measurements, indent=2) + "\n")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
