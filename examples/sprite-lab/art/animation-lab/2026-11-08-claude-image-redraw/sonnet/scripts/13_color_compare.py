"""13: global colour comparison source vs export (no global darkening / desaturation?).
Per frame: mean CIE Lab and chroma of all opaque source pixels (alpha >= 128) vs exported logical pixels, and the share of
pixels per lightness class.  Output: analysis/color-compare.json"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import numpy as np
from PIL import Image

import palettelib as P
from common import MOTIONS, OUT, log_command, write_json

CLASSES = [("outline (L<19)", 0, 19), ("dark fur (19-38)", 19, 38), ("mid fur (38-55)", 38, 55),
           ("light fur / muzzle tan (55-80)", 55, 80), ("cream / ivory (>=80)", 80, 101)]


def stats(rgb):
    lab = P.rgb_to_lab(rgb)
    L, a, b = lab[:, 0], lab[:, 1], lab[:, 2]
    chroma = np.hypot(a, b)
    out = {"meanL": round(float(L.mean()), 2), "meanChroma": round(float(chroma.mean()), 2),
           "meanA": round(float(a.mean()), 2), "meanB": round(float(b.mean()), 2)}
    for name, lo, hi in CLASSES:
        out[name] = round(float(((L >= lo) & (L < hi)).mean()), 4)
    return out


def main():
    log_command(["python", "scripts/13_color_compare.py"], "global colour comparison")
    res = {}
    for m in MOTIONS:
        for n in range(4):
            key = f"{m}-{n}"
            s = np.array(Image.open(OUT / "crops" / f"{key}.png"))
            e = np.array(Image.open(OUT / m / "frames" / f"{n:02d}.png"))
            ss = stats(s[..., :3][s[..., 3] >= 128])
            ee = stats(e[..., :3][e[..., 3] > 0])
            res[key] = {"source": ss, "export": ee,
                        "delta": {k: round(ee[k] - ss[k], 4) for k in ss}}
            print(key, "dL %.2f dChroma %.2f" % (res[key]["delta"]["meanL"], res[key]["delta"]["meanChroma"]))
    allsrc = {k: round(float(np.mean([res[c]["source"][k] for c in res])), 3) for k in res["idle-0"]["source"]}
    allexp = {k: round(float(np.mean([res[c]["export"][k] for c in res])), 3) for k in res["idle-0"]["export"]}
    write_json(OUT / "analysis" / "color-compare.json", {"version": 1, "perFrame": res, "meanOverFrames": {"source": allsrc, "export": allexp}})
    print("mean source", allsrc)
    print("mean export", allexp)


if __name__ == "__main__":
    main()
