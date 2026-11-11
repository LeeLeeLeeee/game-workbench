"""Colour / shape statistics of the actual exports against their source cells (supporting numbers only;
the visual judgement is in visual-review.md).

usage: python -I scripts/stats.py <out_dir>
Per frame:
 - mean OKLab L and chroma: ALL source pixels with alpha >= 128 (area weighted) vs export opaque pixels
   (an earlier flat-pixel-only source mean was biased: it leaves out most of the antialiased outline)
 - colour-family shares (% of opaque area): distinct pink/violet (a > 0.045 and b < 0.025, L 0.40-0.80;
   warm brown fur with a ~0.035 is NOT counted), pale chest/claw cream (L >= 0.85), outline (L < 0.30)
 - palette quantization error: OKLab distance between each block's sampled colour (logical-raw) and the
   exported colour (mean, p95)
 - silhouette: export alpha painted back through the snapped grid vs source alpha >= 128 (mismatch %),
   flat-colour error (mean |dRGB| over flat source pixels) of the painted-back export
Writes stats.json.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fidelity import flat_mask, paint  # noqa: E402
from palette import oklab  # noqa: E402

FAMILIES = {
    "pinkViolet": lambda L, a, b: (a > 0.045) & (b < 0.025) & (L > 0.40) & (L < 0.80),
    "paleCream": lambda L, a, b: L >= 0.85,
    "outlineDark": lambda L, a, b: L < 0.30,
}


def describe(rgb):
    lab = oklab(rgb)
    L, a, b = lab[:, 0], lab[:, 1], lab[:, 2]
    out = {"meanL": round(float(L.mean()), 4), "meanChroma": round(float(np.hypot(a, b).mean()), 4)}
    for k, fn in FAMILIES.items():
        out[k] = round(100 * float(fn(L, a, b).mean()), 2)
    return out


def main(out):
    out = Path(out)
    res = {}
    for motion in ("idle", "walk", "attack"):
        place = json.loads((out / "work" / "frames" / motion / "place.json").read_text())
        for fr in place["frames"]:
            k = fr["frame"]
            src = np.array(Image.open(out / "sources" / motion / f"cell-{fr['sourceCell']}.png").convert("RGBA"))
            exp = np.array(Image.open(out / motion / "frames" / f"{k:02d}.png").convert("RGBA"))
            flat = flat_mask(src)
            ds = describe(src[src[..., 3] >= 128][:, :3])
            de = describe(exp[exp[..., 3] > 0][:, :3])
            fam = {k2: {"sourcePct": ds[k2], "exportPct": de[k2]} for k2 in FAMILIES}
            raw = np.array(Image.open(out / "work" / "frames" / motion / f"logical-raw-{k:02d}.png").convert("RGBA"))
            # paint export back into the source grid
            meta = json.loads((out / "work" / "frames" / motion / f"grid-{k:02d}.json").read_text())
            tx, ty = fr["translationLogicalPx"]
            logical = np.zeros((meta["rows"], meta["cols"], 4), np.uint8)
            ys, xs = np.nonzero(exp[..., 3] > 0)
            for y, x in zip(ys, xs):
                j, i = y - ty, x - tx
                if 0 <= j < meta["rows"] and 0 <= i < meta["cols"]:
                    logical[j, i] = exp[y, x]
            rec = paint(logical, meta, src.shape[:2])
            lop = (logical[..., 3] > 0) & (raw[..., 3] > 0)
            dq = np.sqrt(((oklab(raw[lop][:, :3]) - oklab(logical[lop][:, :3])) ** 2).sum(1))
            sa, ra = src[..., 3] >= 128, rec[..., 3] > 0
            both = sa & ra & flat
            err = np.abs(src[..., :3].astype(int) - rec[..., :3].astype(int)).sum(-1)
            res[f"{motion}-{k:02d}"] = {
                "sourceKey": fr["sourceKey"],
                "meanL": {"source": ds["meanL"], "export": de["meanL"]},
                "meanChroma": {"source": ds["meanChroma"], "export": de["meanChroma"]},
                "families": fam,
                "paletteQuantizationOklab": {"mean": round(float(dq.mean()), 4), "p95": round(float(np.percentile(dq, 95)), 4)},
                "silhouetteMismatchPctOfSourceOpaque": round(100 * float((sa != ra).sum()) / float(sa.sum()), 2),
                "flatColourErrorMeanRGBsum": round(float(err[both].mean()), 2),
                "bodyHeightPx": fr["bodyHeightPx"], "opaquePx": int((exp[..., 3] > 0).sum()),
            }
            r = res[f"{motion}-{k:02d}"]
            print(f"{motion}-{k:02d} L {r['meanL']['source']:.3f}->{r['meanL']['export']:.3f} "
                  f"C {r['meanChroma']['source']:.4f}->{r['meanChroma']['export']:.4f} "
                  + " ".join(f"{n} {v['sourcePct']}%/{v['exportPct']}%" for n, v in fam.items())
                  + f" | quantDE {r['paletteQuantizationOklab']['mean']:.4f}"
                  + f" | sil {r['silhouetteMismatchPctOfSourceOpaque']}% colErr {r['flatColourErrorMeanRGBsum']}")
    (out / "stats.json").write_text(json.dumps(res, indent=1) + "\n")


if __name__ == "__main__":
    main(sys.argv[1])
