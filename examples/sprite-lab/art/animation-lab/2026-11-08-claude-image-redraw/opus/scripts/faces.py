"""Review sheet: every frame's head, source (undistorted, 2x nearest) next to the frame (15x nearest).

usage: python -I scripts/faces.py <out_dir> <frames_root> <out_png> [image_pattern]
place.json comes from frames_root/<motion>/; images from image_pattern (default "{root}/{motion}/{k}.png"),
e.g. "{out}/{motion}/frames/{k}.png" for the actual Aseprite exports.
Head box (canvas): the 18x16 px box ending at the muzzle tip = rightmost opaque pixel of the top 15 rows
within 16 px right of the ear tip (so an arm reaching forward is not taken for the muzzle).
2x on the source and 15x on the frame are the same scale (7.5 source px per logical px).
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


def main(out, root, out_png, pattern="{root}/{motion}/{k}.png"):
    out, root = Path(out), Path(root)
    f = ImageFont.load_default(size=14)
    tiles = []
    for motion in ("idle", "walk", "attack"):
        place = json.loads((root / motion / "place.json").read_text())
        for fr in place["frames"]:
            k = fr["frame"]
            img = Image.open(pattern.format(root=root, out=out, motion=motion, k=f"{k:02d}")).convert("RGBA")
            a = np.array(img)[..., 3] > 0
            ys = np.nonzero(a.any(1))[0]
            top = int(ys.min())
            ear = int(np.nonzero(a[top])[0].mean())          # ear tip column
            near = a[top:top + 15, :ear + 17]                 # head only, not an arm reaching forward
            xs = np.nonzero(near.any(0))[0]
            x1 = int(xs.max()) + 2
            box = (x1 - 18, top - 1, x1, top + 15)
            s = place["scale"]
            px, py = fr["gridPhaseSourcePx"]
            tx, ty = fr["translationLogicalPx"]
            sb = tuple(int(round(v)) for v in (px + (box[0] - tx) * s, py + (box[1] - ty) * s,
                                                px + (box[2] - tx) * s, py + (box[3] - ty) * s))
            src = Image.open(out / "sources" / motion / f"cell-{fr['sourceCell']}.png").convert("RGBA")
            sc = on(src.crop(sb)).resize(((sb[2] - sb[0]) * 2, (sb[3] - sb[1]) * 2), Image.NEAREST)
            rc = on(img.crop(box)).resize((18 * 15, 16 * 15), Image.NEAREST)
            tiles.append((f"{motion} frame {k:02d} ({fr['sourceKey']})", sc, rc))
    tw = max(t[1].width + t[2].width for t in tiles) + 30
    th = max(max(t[1].height, t[2].height) for t in tiles) + 24
    cols = 4
    sheet = Image.new("RGBA", (cols * tw + 10, (len(tiles) + cols - 1) // cols * th + 40), (255, 255, 255, 255))
    d = ImageDraw.Draw(sheet)
    d.text((10, 6), "Faces: source 2x nearest (left) | frame 15x nearest (right) = same scale; 7.5 source px per logical px",
           font=f, fill=(20, 20, 20, 255))
    for n, (name, sc, rc) in enumerate(tiles):
        x, y = 10 + (n % cols) * tw, 30 + (n // cols) * th
        d.text((x, y), name, font=f, fill=(20, 20, 20, 255))
        sheet.paste(sc, (x, y + 20))
        sheet.paste(rc, (x + sc.width + 6, y + 20))
    sheet.save(out_png)
    print("wrote", out_png, sheet.size)


if __name__ == "__main__":
    main(*sys.argv[1:5])
