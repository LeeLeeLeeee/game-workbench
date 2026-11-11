"""12: transparent holes / stray opaque components in the exported frames.
Reports connected components of opaque px (4- and 8-connectivity), enclosed transparent regions and alpha values.
Also review/enclosed-regions-vs-source.png: every enclosed transparent region of <= 16 px next to the same area of the source
(source x5 | export x37) so each one can be compared with the source by eye.
Output: analysis/holes.json"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import numpy as np
from PIL import Image

import cclib
import compare as C
from common import MOTIONS, OUT, log_command, read_json, write_json


def main():
    log_command(["python", "scripts/12_holes.py"], "holes / stray component check")
    res = {}
    for m in MOTIONS:
        for n in range(4):
            e = np.array(Image.open(OUT / m / "frames" / f"{n:02d}.png"))
            op = e[..., 3] > 0
            _, n4 = cclib.label(op, 4)
            _, n8 = cclib.label(op, 8)
            lab, nl = cclib.label(~op, 4)
            border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]])).tolist())
            holes = []
            for k in range(1, nl + 1):
                if k in border:
                    continue
                yy, xx = np.nonzero(lab == k)
                holes.append({"x": int(xx.min()), "y": int(yy.min()), "px": int(len(xx))})
            res[f"{m}-{n}"] = {"components4": n4, "components8": n8, "alphaValues": np.unique(e[..., 3]).tolist(),
                               "enclosedTransparentRegions": holes}
    write_json(OUT / "analysis" / "holes.json", res)
    print({k: (v["components4"], len(v["enclosedTransparentRegions"])) for k, v in res.items()})
    montage()


def montage():
    from PIL import ImageDraw
    pl = read_json(OUT / "analysis" / "placement.json")["cells"]
    tiles = []
    for m in MOTIONS:
        for n in range(4):
            key = f"{m}-{n}"
            src = Image.open(OUT / "crops" / f"{key}.png").convert("RGBA")
            exp = Image.open(OUT / m / "frames" / f"{n:02d}.png").convert("RGBA")
            op = np.array(exp)[..., 3] > 0
            lab, nl = cclib.label(~op, 4)
            border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]])).tolist())
            for k in range(1, nl + 1):
                if k in border:
                    continue
                yy, xx = np.nonzero(lab == k)
                if len(xx) > 16:
                    continue
                box = (int(xx.min()) - 5, int(yy.min()) - 5, int(xx.max()) + 6, int(yy.max()) + 6)
                sp, rp, _ = C.detail_pair(src, exp, box, pl[key], 5)
                C.label(ImageDraw.Draw(sp), (2, 2), f"{key} enclosed {len(xx)}px  x{int(xx.min())}-{int(xx.max())} y{int(yy.min())}-{int(yy.max())}", size=11)
                t = Image.new("RGB", (sp.width + rp.width + 6, sp.height), (0, 0, 0))
                t.paste(sp, (0, 0)); t.paste(rp, (sp.width + 6, 0))
                tiles.append(t)
    W = max(t.width for t in tiles)
    H = sum(t.height + 6 for t in tiles)
    sheet = Image.new("RGB", (W, H), (18, 18, 22))
    y = 0
    for t in tiles:
        sheet.paste(t, (0, y)); y += t.height + 6
    (OUT / "review").mkdir(exist_ok=True)
    sheet.save(OUT / "review" / "enclosed-regions-vs-source.png")


if __name__ == "__main__":
    main()
