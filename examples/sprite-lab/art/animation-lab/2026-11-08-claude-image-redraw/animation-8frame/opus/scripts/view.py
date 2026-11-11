"""Tile RGBA frames at an integer scale for inspection.

usage: view.py OUT SCALE [--bg light|dark] [--grid] [--crop x0 y0 x1 y1] [--label] PNG...
--grid draws 1px lines between logical pixels and darker lines every 8 px with coordinate ticks.
"""
import sys
import argparse
from PIL import Image, ImageDraw

ap = argparse.ArgumentParser()
ap.add_argument('out')
ap.add_argument('scale', type=int)
ap.add_argument('--bg', default='light')
ap.add_argument('--grid', action='store_true')
ap.add_argument('--crop', type=int, nargs=4)
ap.add_argument('--cols', type=int, default=0)
ap.add_argument('pngs', nargs='+')
a = ap.parse_args()

bg = (200, 200, 205, 255) if a.bg == 'light' else (38, 40, 48, 255)
ims = [Image.open(p).convert('RGBA') for p in a.pngs]
if a.crop:
    x0, y0, x1, y1 = a.crop
    ims = [im.crop((x0, y0, x1, y1)) for im in ims]
else:
    x0 = y0 = 0
w, h = ims[0].size
s = a.scale
cols = a.cols or len(ims)
rows = (len(ims) + cols - 1) // cols
gap = 6
pad = 14 if a.grid else 0
W = cols * (w * s + gap + pad) + gap
H = rows * (h * s + gap + pad + 12) + gap
out = Image.new('RGBA', (W, H), (90, 90, 96, 255))
d = ImageDraw.Draw(out)
for i, im in enumerate(ims):
    c, r = i % cols, i // cols
    ox = gap + c * (w * s + gap + pad) + pad
    oy = gap + r * (h * s + gap + pad + 12) + pad + 12
    tile = Image.new('RGBA', (w * s, h * s), bg)
    big = im.resize((w * s, h * s), Image.NEAREST)
    tile.alpha_composite(big)
    out.paste(tile, (ox, oy))
    d.text((ox, oy - 12 - pad), f'{i}', fill=(255, 255, 255, 255))
    if a.grid:
        for gx in range(w + 1):
            X = ox + gx * s
            ax = gx + x0
            col = (0, 0, 0, 255) if ax % 8 == 0 else (120, 120, 130, 255)
            if s >= 6 or ax % 8 == 0:
                d.line([(X, oy), (X, oy + h * s - 1)], fill=col, width=1)
            if ax % 8 == 0 and gx < w:
                d.text((X + 1, oy - pad), str(ax), fill=(255, 255, 0, 255))
        for gy in range(h + 1):
            Y = oy + gy * s
            ay = gy + y0
            col = (0, 0, 0, 255) if ay % 8 == 0 else (120, 120, 130, 255)
            if s >= 6 or ay % 8 == 0:
                d.line([(ox, Y), (ox + w * s - 1, Y)], fill=col, width=1)
            if ay % 8 == 0 and gy < h:
                d.text((ox - pad, Y + 1), str(ay), fill=(255, 255, 0, 255))
out.save(a.out)
print(a.out, out.size)
