"""Test tiles encode set, mask and pixel coordinates in RGB.

R = set number × 40 + kind (tile, lower, upper variant, lower variant).
G = tile mask. B = y × 16 + x for tiles up to 16 × 16.
For wider tiles, B holds the low byte of the pixel index and R also holds its high bits.
"""
from PIL import Image

from tileset_geometry import RULES, tile_mask, tile_size

QUADRANT = {(0, 0): 1, (1, 0): 2, (1, 1): 4, (0, 1): 8}


def marker(number, kind, mask, x, y, width, height, alpha=255):
    if width <= 16 and height <= 16:
        return number * 40 + kind, mask, y * 16 + x, alpha
    index = y * width + x
    return number * 40 + kind + 4 * (index >> 8), mask, index & 255, alpha


def solid(number, kind, mask, width, height):
    image = Image.new("RGBA", (width, height))
    image.putdata([marker(number, kind, mask, x, y, width, height) for y in range(height) for x in range(width)])
    return image


def cover16(number, mask, width, height):
    """A soft edge reveals the tile below and the order of the stamps."""
    on = [[bool(mask & QUADRANT[x >= width // 2, y >= height // 2])
           for x in range(width)] for y in range(height)]
    pixels = []
    for y in range(height):
        for x in range(width):
            around = [on[j][i] for j in range(max(y - 1, 0), min(y + 2, height))
                      for i in range(max(x - 1, 0), min(x + 2, width))]
            alpha = (255 if all(around) else 128) if on[y][x] else (64 if any(around) else 0)
            pixels.append(marker(number, 0, mask, x, y, width, height, alpha) if alpha else (0, 0, 0, 0))
    image = Image.new("RGBA", (width, height))
    image.putdata(pixels)
    return image


def build(scene):
    width, height = tile_size(scene)
    mask = tile_mask(scene)
    sets = []
    for number, entry in enumerate(scene["tilesets"], 1):
        layout, lower = entry["layout"], entry["lower"]
        tiles = {bits: cover16(number, bits, width, height) if lower is None else solid(number, 0, bits, width, height)
                 for bits in RULES["layouts"][str(layout)]}
        lower_image = solid(number, 1, 0, width, height) if layout == 47 else tiles[0]
        ts = {"name": entry["name"], "layout": layout, "upper": entry["upper"], "lower": lower,
              "lowerEmpty": entry.get("lowerEmpty", lower is None), "tiles": tiles, "lowerImage": lower_image}
        if entry.get("lowerEmpty"):
            lower_image.paste((0, 0, 0, 0), (0, 0, width, height))
        images = [*tiles.values(), lower_image]
        if entry.get("variants"):
            ts["variants"] = {}
            for side, kind in (("upper", 2), ("lower", 3)):
                image = solid(number, kind, 0, width, height)
                ts["variants"][side] = {"weights": [1, 1], "images": [image]}
                images.append(image)
        if entry.get("translucent"):
            target = {"tile": tiles.get(193), "lower": lower_image}.get(entry["translucent"])
            if target is None:
                side = entry["translucent"].removesuffix("Variant")
                target = ts["variants"][side]["images"][0]
            target.putpixel((width - 1, height - 1), (0, 0, 0, 254))
        if scene["view"] == "quarter":
            for image in images:
                image.paste((0, 0, 0, 0), mask=Image.fromarray(~mask))
        if entry.get("motion"):
            def shifted(image):
                result = image.copy()
                red = image.getchannel("R").point(lambda value: (value + 23) % 256)
                result.paste(Image.merge("RGBA", (red, image.getchannel("G"), image.getchannel("B"), image.getchannel("A"))),
                             mask=image.getchannel("A").point(lambda alpha: 255 if alpha else 0))
                return result
            first = {"tiles": tiles, "lowerImage": lower_image}
            second = {"tiles": {key: shifted(tile) for key, tile in tiles.items()}, "lowerImage": shifted(lower_image)}
            ts["motion"] = {"durations": [90, 110], "cuts": [first, second]}
        sets.append(ts)
    return sets
