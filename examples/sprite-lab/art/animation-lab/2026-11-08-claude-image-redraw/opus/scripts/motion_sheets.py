"""Review sheets of the ACTUAL Aseprite exports for one motion.

usage: python -I scripts/motion_sheets.py <out_dir> <motion>
writes review/<motion>-source-vs-export.png : per frame, the source figure region at 1:1 (no resampling) next
          to the exported frame at 8x nearest (8 / 7.5 = 1.067x the source size), on light grey
       review/<motion>-native-4x.png       : the 4 exported frames at 1x and 4x on light and dark grounds,
          with a fixed ground line and an onion row (each frame over the previous one, 4x)
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

LIGHT, DARK = (236, 236, 236, 255), (34, 34, 38, 255)


def on(img, bg):
    b = Image.new("RGBA", img.size, bg)
    b.alpha_composite(img)
    return b


def main(out, motion):
    out = Path(out)
    f = ImageFont.load_default(size=16)
    place = json.loads((out / "work" / "frames" / motion / "place.json").read_text())
    frames = [Image.open(out / motion / "frames" / f"{k:02d}.png").convert("RGBA") for k in range(4)]
    # union bbox of the 4 frames (+1 px)
    boxes = [fr["bboxCanvas"] for fr in place["frames"]]
    x0 = max(min(b[0] for b in boxes) - 1, 0)
    y0 = max(min(b[1] for b in boxes) - 1, 0)
    x1 = min(max(b[2] for b in boxes) + 1, 96)
    y1 = min(max(b[3] for b in boxes) + 1, 84)
    tiles = []
    s = place["scale"]
    for k, fr in enumerate(place["frames"]):
        px, py = fr["gridPhaseSourcePx"]
        tx, ty = fr["translationLogicalPx"]
        sb = [int(round(px + (x0 - tx) * s)), int(round(py + (y0 - ty) * s)),
              int(round(px + (x1 - tx) * s)), int(round(py + (y1 - ty) * s))]
        src = Image.open(out / "sources" / motion / f"cell-{fr['sourceCell']}.png").convert("RGBA")
        sc = on(src.crop(sb), LIGHT)
        rc = on(frames[k].crop((x0, y0, x1, y1)), LIGHT).resize(((x1 - x0) * 8, (y1 - y0) * 8), Image.NEAREST)
        tiles.append((f"frame {k:02d} = source {fr['sourceKey']}  | source crop {tuple(sb)} @1:1  |  export @8x", sc, rc))
    W = max(t[1].width + t[2].width for t in tiles) + 40
    H = sum(max(t[1].height, t[2].height) + 30 for t in tiles) + 40
    sheet = Image.new("RGBA", (W, H), (255, 255, 255, 255))
    d = ImageDraw.Draw(sheet)
    d.text((10, 8), f"{motion}: source (left, 1:1 source pixels) vs actual Aseprite export (right, 8x nearest; 1 logical px = {s} source px)",
           font=f, fill=(20, 20, 20, 255))
    y = 36
    for name, sc, rc in tiles:
        d.text((10, y), name, font=f, fill=(20, 20, 20, 255))
        sheet.paste(sc, (10, y + 22))
        sheet.paste(rc, (20 + sc.width, y + 22))
        y += max(sc.height, rc.height) + 30
    sheet.save(out / "review" / f"{motion}-source-vs-export.png")

    # native + 4x light/dark + onion
    pad = 12
    row1 = [on(fr, LIGHT) for fr in frames] + [on(fr, DARK) for fr in frames]
    big_l = [on(fr, LIGHT).resize((384, 336), Image.NEAREST) for fr in frames]
    big_d = [on(fr, DARK).resize((384, 336), Image.NEAREST) for fr in frames]
    onion = []
    for k in range(4):
        prev = np.array(frames[k - 1]).astype(np.float64)
        cur = np.array(frames[k]).astype(np.float64)
        base = np.array(on(Image.new("RGBA", (96, 84)), LIGHT)).astype(np.float64)
        pa = prev[..., 3:4] / 255 * 0.35
        img = base * (1 - pa) + np.concatenate([prev[..., :3] * 0 + [40, 120, 255], np.full(prev.shape[:2] + (1,), 255)], -1) * pa
        ca = cur[..., 3:4] / 255 * 0.75
        img = img * (1 - ca) + cur * ca
        img[..., 3] = 255
        onion.append(Image.fromarray(img.astype(np.uint8), "RGBA").resize((384, 336), Image.NEAREST))
    Wn = max(len(row1) * (96 + pad), 4 * (384 + pad)) + pad
    Hn = 30 + 84 + 3 * (336 + 40) + 60
    sh = Image.new("RGBA", (Wn, Hn), (255, 255, 255, 255))
    d = ImageDraw.Draw(sh)
    d.text((pad, 6), f"{motion} export: 1x light x4 | 1x dark x4", font=f, fill=(20, 20, 20, 255))
    for n, im in enumerate(row1):
        sh.paste(im, (pad + n * (96 + pad), 28))
    y = 28 + 84 + 16
    for title, row in (("4x light (nearest); red line = ground row y=81", big_l), ("4x dark (nearest)", big_d),
                       ("onion 4x: frame k (solid) over frame k-1 (blue ghost); frame 00 over frame 03 = loop seam", onion)):
        d.text((pad, y), title, font=f, fill=(20, 20, 20, 255))
        for n, im in enumerate(row):
            im = im.copy()
            if "light" in title:
                ImageDraw.Draw(im).line([(0, 82 * 4), (383, 82 * 4)], fill=(230, 0, 0, 255), width=1)
            sh.paste(im, (pad + n * (384 + pad), y + 20))
            d.text((pad + n * (384 + pad), y + 20 + 338), f"frame {n:02d}", font=f, fill=(20, 20, 20, 255))
        y += 336 + 40 + 18
    sh.save(out / "review" / f"{motion}-native-4x.png")
    print("wrote review sheets for", motion)


if __name__ == "__main__":
    main(*sys.argv[1:3])
