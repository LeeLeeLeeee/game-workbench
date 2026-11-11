"""Source-vs-result comparison sheets with scale-matched detail crops (no distortion: integer nearest-neighbour only).

Scale bookkeeping:  1 logical px = PITCH (7.5) source px.  A detail panel shows the source region at integer scale S and
the result region at S * 7.5 (integer when S is even), so both panels have the same on-screen size.
"""
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

PITCH = 7.45
BG = (74, 74, 84)


def comp(im, bg=BG):
    base = Image.new("RGBA", im.size, bg + (255,))
    base.alpha_composite(im.convert("RGBA"))
    return base.convert("RGB")


def font(size=14):
    for p in ("/System/Library/Fonts/Menlo.ttc", "/System/Library/Fonts/Supplemental/Arial.ttf",
              "/Library/Fonts/Arial.ttf"):
        try:
            return ImageFont.truetype(p, size)
        except OSError:
            continue
    return ImageFont.load_default()


def source_box_for_logical(box, placement_cell):
    """Source-pixel box (in the cell crop) that corresponds to a canvas logical box (x0,y0,x1,y1)."""
    x0, y0 = placement_cell["sourceLatticeOriginSrcPx"]
    u, v = placement_cell["translationLogicalPx"]
    return (int(round((box[0] - u) * PITCH + x0)), int(round((box[1] - v) * PITCH + y0)),
            int(round((box[2] - u) * PITCH + x0)), int(round((box[3] - v) * PITCH + y0)))


def detail_pair(src_img, res_img, box, placement_cell, s):
    """Return (source_panel, result_panel) for a canvas logical box, both (w*7.5*s) x (h*7.5*s) px."""
    lw, lh = box[2] - box[0], box[3] - box[1]
    sb = source_box_for_logical(box, placement_cell)
    src = src_img.crop(sb)
    # the source crop is (lw*7.5) px wide; make both panels exactly the same size
    scale_res = int(round(PITCH * s))
    res = res_img.crop(box).resize((lw * scale_res, lh * scale_res), Image.NEAREST)
    src_p = comp(src.resize((src.width * s, src.height * s), Image.NEAREST))
    res_p = comp(res)
    # trim/pad source panel to the result panel size (differences are <= 1 source px per side)
    canvas = Image.new("RGB", res_p.size, BG)
    canvas.paste(src_p.crop((0, 0, res_p.width, res_p.height)), (0, 0))
    return canvas, res_p, sb


def label(draw, xy, text, fill=(255, 235, 120), size=14):
    f = font(size)
    x, y = xy
    w = draw.textlength(text, font=f)
    draw.rectangle([x - 3, y - 2, x + w + 3, y + size + 4], fill=(0, 0, 0))
    draw.text((x, y), text, font=f, fill=fill)
