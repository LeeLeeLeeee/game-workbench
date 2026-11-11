"""Review sheet for pixel edits: source crop (4x) | before (30x) | after (30x), same scale, per edit site.

usage: python -I scripts/edit_sheet.py <out_dir> <frames_dir> <before_pattern> <after_pattern> <edits.json>
          <out_png> [title]
before/after patterns are file names inside <frames_dir> with {k} for the 2-digit frame (e.g. "{k}.png",
"norm-{k}.png") or absolute paths with {k}. edits.json: {"edits": [{frame, x, y, ...}]} (normalize.json)
or a build-job.json ({"corrections": [...]}) or a flat list. Neighbouring edits of one frame (within 3 px) share one 9x7 window; changed pixels are
outlined red on the "after" panel.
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
    out, fdir, bpat, apat, epath, out_png = Path(argv[0]), Path(argv[1]), argv[2], argv[3], argv[4], argv[5]
    title = argv[6] if len(argv) > 6 else ""
    data = json.loads(Path(epath).read_text())
    edits = (data.get("edits") or data.get("corrections")) if isinstance(data, dict) else data
    place = json.loads((fdir / "place.json").read_text())
    motion = fdir.name
    sites = []
    for e in edits:
        for s_ in sites:
            if s_["frame"] == e["frame"] and abs(s_["x"] - e["x"]) <= 3 and abs(s_["y"] - e["y"]) <= 2:
                s_["px"].append((e["x"], e["y"]))
                break
        else:
            sites.append({"frame": e["frame"], "x": e["x"], "y": e["y"], "px": [(e["x"], e["y"])],
                          "reason": e.get("reason", "")})
    f = ImageFont.load_default(size=13)
    tiles = []
    for st in sites:
        k = st["frame"]
        fr = place["frames"][k]
        s = place["scale"]
        px, py = fr["gridPhaseSourcePx"]
        tx, ty = fr["translationLogicalPx"]
        cx = int(round(np.mean([p[0] for p in st["px"]])))
        cy = int(round(np.mean([p[1] for p in st["px"]])))
        box = (cx - 4, cy - 3, cx + 5, cy + 4)
        sb = tuple(int(round(v)) for v in (px + (box[0] - tx) * s, py + (box[1] - ty) * s,
                                            px + (box[2] - tx) * s, py + (box[3] - ty) * s))
        src = Image.open(out / "sources" / motion / f"cell-{fr['sourceCell']}.png").convert("RGBA")
        sc = on(src.crop(sb)).resize(((sb[2] - sb[0]) * 4, (sb[3] - sb[1]) * 4), Image.NEAREST)

        def load(pat):
            p = Path(pat.format(k=f"{k:02d}"))
            return Image.open(p if p.is_absolute() else fdir / p).convert("RGBA")
        bc = on(load(bpat).crop(box)).resize((270, 210), Image.NEAREST)
        ac = on(load(apat).crop(box)).resize((270, 210), Image.NEAREST)
        d = ImageDraw.Draw(ac)
        for (x, y) in st["px"]:
            d.rectangle([(x - box[0]) * 30, (y - box[1]) * 30, (x - box[0]) * 30 + 29, (y - box[1]) * 30 + 29],
                        outline=(230, 0, 0, 255), width=3)
        tiles.append((f"{motion}-{k} ({fr['sourceKey']}) px {st['px']}", sc, bc, ac))
    tw = max(t[1].width + t[2].width + t[3].width for t in tiles) + 30
    th = max(max(t[1].height, t[2].height) for t in tiles) + 22
    cols = 2
    sheet = Image.new("RGBA", (cols * tw + 10, (len(tiles) + cols - 1) // cols * th + 30), (255, 255, 255, 255))
    d = ImageDraw.Draw(sheet)
    d.text((10, 4), f"{title}  source 4x | before 30x | after 30x (same scale; red = edited)", font=f, fill=(20, 20, 20, 255))
    for n, (name, sc, bc, ac) in enumerate(tiles):
        x0, y0 = 10 + (n % cols) * tw, 24 + (n // cols) * th
        d.text((x0, y0), name, font=f, fill=(20, 20, 20, 255))
        sheet.paste(sc, (x0, y0 + 16))
        sheet.paste(bc, (x0 + sc.width + 6, y0 + 16))
        sheet.paste(ac, (x0 + sc.width + bc.width + 12, y0 + 16))
    sheet.save(out_png)
    print("wrote", out_png, sheet.size, "sites", len(tiles))


if __name__ == "__main__":
    main(sys.argv[1:])
