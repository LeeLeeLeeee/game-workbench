"""Review sheet: each listed feature as source crop (4x nearest) next to the frame crop (30x nearest).

usage: python -I scripts/feature_sheet.py <out_dir> <frames_root> <out_png> <motion>:<frame>:<x>:<y> ...
Each crop is a 9x7 logical px window centred on canvas (x, y); the source window is the same area mapped
back through the recovery transform. The centre pixel is outlined in red on the frame crop.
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


def main(argv):
    out, root, out_png = Path(argv[0]), Path(argv[1]), argv[2]
    items = [a.split(":") for a in argv[3:]]
    f = ImageFont.load_default(size=13)
    tiles = []
    for motion, k, x, y in items:
        k, x, y = int(k), int(x), int(y)
        place = json.loads((root / motion / "place.json").read_text())
        fr = place["frames"][k]
        s = place["scale"]
        px, py = fr["gridPhaseSourcePx"]
        tx, ty = fr["translationLogicalPx"]
        box = (x - 4, y - 3, x + 5, y + 4)
        sb = tuple(int(round(v)) for v in (px + (box[0] - tx) * s, py + (box[1] - ty) * s,
                                            px + (box[2] - tx) * s, py + (box[3] - ty) * s))
        src = Image.open(out / "sources" / motion / f"cell-{fr['sourceCell']}.png").convert("RGBA")
        sc = on(src.crop(sb)).resize(((sb[2] - sb[0]) * 4, (sb[3] - sb[1]) * 4), Image.NEAREST)
        img = Image.open(root / motion / f"{k:02d}.png").convert("RGBA")
        rc = on(img.crop(box)).resize((9 * 30, 7 * 30), Image.NEAREST)
        ImageDraw.Draw(rc).rectangle([4 * 30, 3 * 30, 5 * 30 - 1, 4 * 30 - 1], outline=(230, 0, 0, 255), width=2)
        tiles.append((f"{motion}-{k} ({fr['sourceKey']}) canvas ({x},{y})", sc, rc))
    tw = max(t[1].width + t[2].width for t in tiles) + 24
    th = max(max(t[1].height, t[2].height) for t in tiles) + 22
    cols = 3
    sheet = Image.new("RGBA", (cols * tw + 10, (len(tiles) + cols - 1) // cols * th + 30), (255, 255, 255, 255))
    d = ImageDraw.Draw(sheet)
    d.text((10, 4), "source 4x nearest | frame 30x nearest (same scale); red = listed pixel", font=f, fill=(20, 20, 20, 255))
    for n, (name, sc, rc) in enumerate(tiles):
        x0, y0 = 10 + (n % cols) * tw, 24 + (n // cols) * th
        d.text((x0, y0), name, font=f, fill=(20, 20, 20, 255))
        sheet.paste(sc, (x0, y0 + 16))
        sheet.paste(rc, (x0 + sc.width + 6, y0 + 16))
    sheet.save(out_png)
    print("wrote", out_png, sheet.size)


if __name__ == "__main__":
    main(sys.argv[1:])
