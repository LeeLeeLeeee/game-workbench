#!/usr/bin/env python3
"""Zoomed viewer with coordinate grid.  usage: gridview.py out.png scale x0 y0 x1 y1 [files...]
Draws each file side by side (crop x0..x1,y0..y1), grid line every 5px (strong every 10), labels every 10."""
import sys
from PIL import Image, ImageDraw, ImageFont

def render(paths, scale, box, bg=(226, 222, 214), labels=None):
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    font = ImageFont.load_default()
    panels = []
    for k, p in enumerate(paths):
        im = Image.open(p).convert("RGBA").crop(box)
        big = im.resize((w * scale, h * scale), Image.NEAREST)
        canvas = Image.new("RGBA", (w * scale + 22, h * scale + 22), bg + (255,))
        canvas.alpha_composite(big, (22, 22))
        d = ImageDraw.Draw(canvas)
        for gx in range(x0, x1 + 1):
            if gx % 5 == 0:
                X = 22 + (gx - x0) * scale
                col = (90, 90, 200, 255) if gx % 10 == 0 else (170, 170, 220, 255)
                d.line([(X, 22), (X, 22 + h * scale)], fill=col, width=1)
                if gx % 10 == 0:
                    d.text((X + 1, 8), str(gx), fill=(0, 0, 0, 255), font=font)
        for gy in range(y0, y1 + 1):
            if gy % 5 == 0:
                Y = 22 + (gy - y0) * scale
                col = (90, 90, 200, 255) if gy % 10 == 0 else (170, 170, 220, 255)
                d.line([(22, Y), (22 + w * scale, Y)], fill=col, width=1)
                if gy % 10 == 0:
                    d.text((1, Y + 1), str(gy), fill=(0, 0, 0, 255), font=font)
        if labels:
            d.text((26, 24), labels[k], fill=(200, 0, 0, 255), font=font)
        panels.append(canvas)
    W = sum(p.width for p in panels)
    H = max(p.height for p in panels)
    out = Image.new("RGBA", (W, H), bg + (255,))
    x = 0
    for p in panels:
        out.alpha_composite(p, (x, 0))
        x += p.width
    return out

if __name__ == "__main__":
    out = sys.argv[1]
    scale = int(sys.argv[2])
    box = tuple(int(v) for v in sys.argv[3:7])
    paths = sys.argv[7:]
    render(paths, scale, box, labels=[p.split('/')[-1] for p in paths]).convert("RGB").save(out)
    print(out)
