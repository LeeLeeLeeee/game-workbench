"""Limb review: source crop (4x nearest) next to the actual export (30x nearest) = identical scale.

usage: python -I scripts/limb_sheet.py <out_dir> <motion> <boxes.json> <out_png>
boxes.json[motion][frame] = [[name, x0, y0, x1, y1], ...] in canvas pixels; the source crop is the same
area mapped back through the recovery transform (source = phase + (canvas - translation) * 7.5).
"""
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

LIGHT = (236, 236, 236, 255)


def on(img):
    b = Image.new("RGBA", img.size, LIGHT)
    b.alpha_composite(img)
    return b


def main(out, motion, boxes_path, out_png):
    out = Path(out)
    boxes = json.loads(Path(boxes_path).read_text())[motion]
    place = json.loads((out / "work" / "frames" / motion / "place.json").read_text())
    s = place["scale"]
    f = ImageFont.load_default(size=14)
    rows = []
    for k, fr in enumerate(place["frames"]):
        px, py = fr["gridPhaseSourcePx"]
        tx, ty = fr["translationLogicalPx"]
        src = Image.open(out / "sources" / motion / f"cell-{fr['sourceCell']}.png").convert("RGBA")
        img = Image.open(out / motion / "frames" / f"{k:02d}.png").convert("RGBA")
        pairs = []
        for name, x0, y0, x1, y1 in boxes[k]:
            sb = tuple(int(round(v)) for v in (px + (x0 - tx) * s, py + (y0 - ty) * s, px + (x1 - tx) * s, py + (y1 - ty) * s))
            sc = on(src.crop(sb)).resize(((sb[2] - sb[0]) * 4, (sb[3] - sb[1]) * 4), Image.NEAREST)
            rc = on(img.crop((x0, y0, x1, y1))).resize(((x1 - x0) * 30, (y1 - y0) * 30), Image.NEAREST)
            pairs.append((f"frame {k:02d} ({fr['sourceKey']}) {name}: source {sb} @4x | export {(x0, y0, x1, y1)} @30x", sc, rc))
        rows.append(pairs)
    pw = max(p[1].width + p[2].width for r in rows for p in r) + 30
    ph = max(max(p[1].height, p[2].height) for r in rows for p in r) + 24
    ncol = max(len(r) for r in rows)
    sheet = Image.new("RGBA", (ncol * pw + 10, len(rows) * ph + 34), (255, 255, 255, 255))
    d = ImageDraw.Draw(sheet)
    d.text((10, 6), f"{motion}: limbs, source (4x nearest) | actual Aseprite export (30x nearest), same scale", font=f, fill=(20, 20, 20, 255))
    for r, pairs in enumerate(rows):
        for c, (name, sc, rc) in enumerate(pairs):
            x, y = 10 + c * pw, 30 + r * ph
            d.text((x, y), name, font=f, fill=(20, 20, 20, 255))
            sheet.paste(sc, (x, y + 18))
            sheet.paste(rc, (x + sc.width + 8, y + 18))
    sheet.save(out_png)
    print("wrote", out_png, sheet.size)


if __name__ == "__main__":
    main(*sys.argv[1:5])
