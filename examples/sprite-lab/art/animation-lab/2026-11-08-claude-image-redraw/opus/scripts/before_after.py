"""Evidence for a pixel correction: source crop | Aseprite export before | Aseprite export after, same scale.

usage: python -I scripts/before_after.py <out_dir> <source_key> <place.json> <frame_index> <before.png> <after.png>
          <out_png> <x0> <y0> <x1> <y1>
The canvas box [x0,x1) x [y0,y1) is mapped back to the source through the recovery transform. Source is shown
at 4x nearest and the exports at 30x nearest (7.5 source px per logical px -> identical scale). Changed
pixels are listed under the panels and outlined in red on the "after" panel.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

LIGHT = (236, 236, 236, 255)


def on(img):
    b = Image.new("RGBA", img.size, LIGHT)
    b.alpha_composite(img)
    return b


def main(argv):
    out, key, place_path, fi, before, after, out_png = Path(argv[0]), argv[1], argv[2], int(argv[3]), argv[4], argv[5], argv[6]
    x0, y0, x1, y1 = (int(v) for v in argv[7:11])
    motion, n = key.rsplit("-", 1)
    src = Image.open(out / "sources" / motion / f"cell-{n}.png").convert("RGBA")
    fr = json.loads(Path(place_path).read_text())["frames"][fi]
    s = json.loads(Path(place_path).read_text())["scale"]
    px, py = fr["gridPhaseSourcePx"]
    tx, ty = fr["translationLogicalPx"]
    sb = [int(round(px + (x0 - tx) * s)), int(round(py + (y0 - ty) * s)),
          int(round(px + (x1 - tx) * s)), int(round(py + (y1 - ty) * s))]
    sc = on(src.crop(sb)).resize(((sb[2] - sb[0]) * 4, (sb[3] - sb[1]) * 4), Image.NEAREST)
    b = Image.open(before).convert("RGBA")
    a = Image.open(after).convert("RGBA")
    ba, aa = np.array(b), np.array(a)
    ba[ba[..., 3] == 0] = 0
    aa[aa[..., 3] == 0] = 0
    diff = np.argwhere((ba != aa).any(-1))
    bc = on(b.crop((x0, y0, x1, y1))).resize(((x1 - x0) * 30, (y1 - y0) * 30), Image.NEAREST)
    ac = on(a.crop((x0, y0, x1, y1))).resize(((x1 - x0) * 30, (y1 - y0) * 30), Image.NEAREST)
    d = ImageDraw.Draw(ac)
    for yy, xx in diff:
        if x0 <= xx < x1 and y0 <= yy < y1:
            d.rectangle([(xx - x0) * 30, (yy - y0) * 30, (xx - x0) * 30 + 29, (yy - y0) * 30 + 29], outline=(230, 0, 0, 255), width=3)
    f = ImageFont.load_default(size=15)
    pad, head = 14, 24
    W = sc.width + bc.width + ac.width + 4 * pad
    H = max(sc.height, bc.height) + 2 * head + 30 + 20 * max(1, len(diff))
    sheet = Image.new("RGBA", (W, H), (255, 255, 255, 255))
    dd = ImageDraw.Draw(sheet)
    x = pad
    for im, text in ((sc, f"source {key} {tuple(sb)} @4x"), (bc, f"before: Aseprite export {(x0, y0, x1, y1)} @30x"),
                     (ac, "after: Aseprite export @30x (changed px outlined)")):
        dd.text((x, 4), text, font=f, fill=(20, 20, 20, 255))
        sheet.paste(im, (x, head))
        x += im.width + pad
    yy = head + max(sc.height, bc.height) + 8
    dd.text((pad, yy), f"changed pixels in whole frame: {len(diff)}", font=f, fill=(20, 20, 20, 255))
    for k, (py_, px_) in enumerate(diff):
        dd.text((pad, yy + 20 * (k + 1)), f"({px_},{py_}) rgba{tuple(int(v) for v in ba[py_, px_])} -> rgba{tuple(int(v) for v in aa[py_, px_])}", font=f,
                fill=(20, 20, 20, 255))
    sheet.save(out_png)
    print("changed pixels:", [(int(p[1]), int(p[0])) for p in diff])


if __name__ == "__main__":
    main(sys.argv[1:])
