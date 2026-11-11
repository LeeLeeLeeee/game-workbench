"""A prop on the game's tile grid, with canvas-edge anchor and collision coordinates."""
from math import ceil

import numpy as np
from PIL import Image, ImageDraw

from prop_geometry import default_placement, diamond

PAD = 32


def suggested_collision(img, prop):
    """Opaque bounding box of the lowest three rows inside the ground area; a hint, never an automatic choice."""
    ground = default_placement(prop)["collision"]
    opaque = img[..., 3] == 255
    ys, xs = np.nonzero(opaque[ground["y"]:ground["y"] + ground["height"], :ground["width"]])
    if not len(ys):
        return None
    bottom = int(ys.max()) + ground["y"] + 1
    top = max(ground["y"], bottom - 3)
    ys, xs = np.nonzero(opaque[top:bottom, :ground["width"]])
    return {"x": int(xs.min()), "y": top + int(ys.min()),
            "width": int(xs.max() - xs.min() + 1), "height": int(ys.max() - ys.min() + 1)}


def collision_hint(img, prop):
    box = suggested_collision(img, prop)
    if box is None:
        return "바닥에 불투명한 그림이 없어 부딪히는 영역을 제안하지 못했습니다."
    return "바닥의 마지막 3줄에서 제안한 영역 (그림을 보고 조정): --collision " + " ".join(str(box[key]) for key in ("x", "y", "width", "height"))


def tile_sheet(img, prop, anchor=None, collision=None, scale=4, bg=(52, 56, 64, 255)):
    pad = PAD
    h, w = img.shape[:2]
    out = Image.new("RGBA", (w * scale + pad * 2, h * scale + pad * 2), bg)
    out.alpha_composite(Image.fromarray(img).resize((w * scale, h * scale), Image.Resampling.NEAREST), (pad, pad))
    grid = Image.new("RGBA", out.size)
    draw = ImageDraw.Draw(grid)
    tile = prop["tileSize"] * scale
    for x in range(pad, pad + w * scale + 1, tile):
        draw.line((x, pad, x, pad + h * scale), fill=(132, 149, 167, 90))
    for y in range(pad, pad + h * scale + 1, tile):
        draw.line((pad, y, pad + w * scale, y), fill=(132, 149, 167, 90))
    out.alpha_composite(grid)
    draw = ImageDraw.Draw(out)
    ink = "#e8edf4" if sum(bg[:3]) < 500 else "#243040"
    stride = max(1, ceil(24 / scale))
    for x in sorted({*range(0, w + 1, stride), w}):
        xx = pad + x * scale
        draw.line((xx, pad - 5, xx, pad), fill=ink)
        draw.text((xx - 3, pad - 20), str(x), fill=ink)
    for y in sorted({*range(0, h + 1, stride), h}):
        yy = pad + y * scale
        draw.line((pad - 5, yy, pad, yy), fill=ink)
        draw.text((2, yy - 4), str(y), fill=ink)
    footprint = default_placement(prop)["collision"]
    if prop.get("view") == "quarter":
        draw.polygon([(pad + x * scale, pad + y * scale) for x, y in diamond(prop)], outline="#4b9bff")
    for box, color in ((None if prop.get("view") == "quarter" else footprint, "#4b9bff"), (collision, "#27c98e")):
        if box is None:
            continue
        x, y = pad + box["x"] * scale, pad + box["y"] * scale
        draw.rectangle((x, y, x + box["width"] * scale, y + box["height"] * scale), outline=color, width=1)
    if anchor is not None:
        x, y = (pad + v * scale for v in anchor)
        draw.ellipse((x - 3, y - 3, x + 3, y + 3), outline="#ff3b70", width=1)
        draw.line((x - 5, y, x + 5, y), fill="#ff3b70")
        draw.line((x, y - 5, x, y + 5), fill="#ff3b70")
    return out
