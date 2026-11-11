#!/usr/bin/env python3
"""Small viewer helper: tile PNG frames on a flat background at an integer scale (nearest)."""
import sys
from PIL import Image

def tile(paths, scale, bg, cols=None, pad=4, crop=None):
    ims = []
    for p in paths:
        im = Image.open(p).convert("RGBA")
        if crop:
            im = im.crop(crop)
        ims.append(im)
    w, h = ims[0].size
    cols = cols or len(ims)
    rows = (len(ims) + cols - 1) // cols
    W = cols * (w * scale + pad) + pad
    H = rows * (h * scale + pad) + pad
    canvas = Image.new("RGBA", (W, H), bg)
    for i, im in enumerate(ims):
        big = im.resize((w * scale, h * scale), Image.NEAREST)
        x = pad + (i % cols) * (w * scale + pad)
        y = pad + (i // cols) * (h * scale + pad)
        canvas.alpha_composite(big, (x, y))
    return canvas

if __name__ == "__main__":
    out = sys.argv[1]
    scale = int(sys.argv[2])
    bgname = sys.argv[3]
    cols = int(sys.argv[4])
    paths = sys.argv[5:]
    bg = {"light": (232, 228, 220, 255), "dark": (24, 26, 32, 255), "mid": (120, 120, 128, 255)}[bgname]
    tile(paths, scale, bg, cols).convert("RGB").save(out)
    print(out)
