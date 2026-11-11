"""Side-by-side review images: undistorted source crop vs the ACTUAL Aseprite export, plus detail crops.

usage: python -I scripts/compare.py <out_dir> <source_key e.g. attack-2> <export_png> <place.json> <frame_index>
          <out_png> [name x0 y0 x1 y1 ...]
Detail boxes are canvas (logical) coordinates [x0, x1) x [y0, y1). The source box for each is the same area
mapped back through the recovery transform (source = phase + (canvas - translation) * scale), so source and
result crops show the same body part. Scales are printed on the image:
  overview: source 1:1 (no resampling) | result 8x nearest  (8 / 7.5 = 1.067x the source's size)
  details : source 4x nearest           | result 30x nearest (identical scale: 7.5 src px * 4 = 30)
Also renders the result at 1x on light and dark backgrounds.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

LIGHT, DARK, PAPER = (236, 236, 236, 255), (34, 34, 38, 255), (255, 255, 255, 255)


def font(size):
    try:
        return ImageFont.load_default(size=size)
    except TypeError:
        return ImageFont.load_default()


def on(img, bg):
    base = Image.new("RGBA", img.size, bg)
    base.alpha_composite(img)
    return base


def label(draw, xy, text, size=15, fill=(20, 20, 20, 255)):
    draw.text(xy, text, font=font(size), fill=fill)


def main(argv):
    out, key, export_png, place_path, fi, out_png = Path(argv[0]), argv[1], argv[2], argv[3], int(argv[4]), argv[5]
    rest = argv[6:]
    boxes = [(rest[i], *[int(v) for v in rest[i + 1:i + 5]]) for i in range(0, len(rest), 5)]
    motion, n = key.rsplit("-", 1)
    src = Image.open(out / "sources" / motion / f"cell-{n}.png").convert("RGBA")
    res = Image.open(export_png).convert("RGBA")
    place = json.loads(Path(place_path).read_text())
    fr = place["frames"][fi]
    s = place["scale"]
    px, py = fr["gridPhaseSourcePx"]
    tx, ty = fr["translationLogicalPx"]

    def to_src(cx, cy):
        return px + (cx - tx) * s, py + (cy - ty) * s

    # overview region: union bbox of the figure on the canvas, padded by 2 logical px
    bx0, by0, bx1, by1 = fr["bboxCanvas"]
    bx0, by0, bx1, by1 = max(bx0 - 2, 0), max(by0 - 2, 0), min(bx1 + 2, 96), min(by1 + 2, 84)
    sx0, sy0 = to_src(bx0, by0)
    sx1, sy1 = to_src(bx1, by1)
    sbox = tuple(int(round(v)) for v in (max(sx0, 0), max(sy0, 0), min(sx1, src.width), min(sy1, src.height)))
    s_over = on(src.crop(sbox), LIGHT)                                    # 1:1, no resampling
    r_over = on(res.crop((bx0, by0, bx1, by1)), LIGHT)
    r_over = r_over.resize((r_over.width * 8, r_over.height * 8), Image.NEAREST)

    det = []
    for name, x0, y0, x1, y1 in boxes:
        a0, b0 = to_src(x0, y0)
        a1, b1 = to_src(x1, y1)
        sc = on(src.crop((int(round(a0)), int(round(b0)), int(round(a1)), int(round(b1)))), LIGHT)
        sc = sc.resize((sc.width * 4, sc.height * 4), Image.NEAREST)
        rc = on(res.crop((x0, y0, x1, y1)), LIGHT)
        rc = rc.resize((rc.width * 30, rc.height * 30), Image.NEAREST)
        det.append((name, (x0, y0, x1, y1), (int(round(a0)), int(round(b0)), int(round(a1)), int(round(b1))), sc, rc))

    pad, head = 16, 26
    top_h = max(s_over.height, r_over.height) + head
    det_w = sum(max(sc.width, rc.width) + pad for _, _, _, sc, rc in det) + pad if det else 0
    det_h = (max(sc.height for _, _, _, sc, _ in det) + max(rc.height for _, _, _, _, rc in det) + 3 * head) if det else 0
    small = [on(res, LIGHT), on(res, DARK), on(res, LIGHT).resize((96 * 4, 84 * 4), Image.NEAREST),
             on(res, DARK).resize((96 * 4, 84 * 4), Image.NEAREST)]
    small_w = sum(im.width for im in small) + pad * (len(small) + 1)
    W = max(s_over.width + r_over.width + 3 * pad, det_w, small_w)
    H = head + top_h + pad + det_h + pad + 84 * 4 + head + pad + 40
    sheet = Image.new("RGBA", (W, H), PAPER)
    d = ImageDraw.Draw(sheet)
    label(d, (pad, 6), f"{key}: SOURCE (left, 1:1 source pixels, no resampling) vs RESULT (right, actual Aseprite export, "
                       f"8x nearest). 1 logical px = {s} source px, so the right panel is 8/{s} = {8 / s:.3f}x the source size.", 15)
    y = head + 4
    sheet.paste(s_over, (pad, y + head))
    label(d, (pad, y + 4), f"source cell crop {sbox} @1:1")
    sheet.paste(r_over, (2 * pad + s_over.width, y + head))
    label(d, (2 * pad + s_over.width, y + 4), f"result canvas crop {(bx0, by0, bx1, by1)} @8x nearest")
    y += top_h + pad
    x = pad
    label(d, (pad, y), "DETAILS at identical scale: source 4x nearest (top) | result 30x nearest (bottom); same body area", 15)
    y += head
    for name, cbox, sbx, sc, rc in det:
        label(d, (x, y), f"{name}: source {sbx} @4x")
        sheet.paste(sc, (x, y + head))
        yy = y + head + max(q.height for _, _, _, q, _ in det) + 6
        label(d, (x, yy), f"{name}: result {cbox} @30x")
        sheet.paste(rc, (x, yy + head))
        x += max(sc.width, rc.width) + pad
    y += det_h + pad
    label(d, (pad, y), "RESULT whole canvas 96x84: 1x light | 1x dark | 4x light | 4x dark (nearest)", 15)
    y += head
    x = pad
    for im in small:
        sheet.paste(im, (x, y))
        x += im.width + pad
    sheet.save(out_png)
    print("wrote", out_png, sheet.size)


if __name__ == "__main__":
    main(sys.argv[1:])
