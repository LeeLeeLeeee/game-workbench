"""Exploratory/QA: paint logical pixels back into their snapped source rectangles and compare with the source.

usage: python -I scripts/fidelity.py <out_dir> <motion-cell> [logical.png]
Default logical image: work/recover/<key>/logical-raw.png (grid from grid.json).
Writes work/recover/<key>/{reconstruct.png, diff.png, side.png} and prints error statistics:
 - alpha mismatch: source binary alpha (>=128) vs logical alpha, in source pixels
 - colour error: mean |dRGB| over pixels opaque in both, measured on flat source pixels only
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image


def paint(logical, meta, shape):
    H, W = shape
    out = np.zeros((H, W, 4), np.uint8)
    xl, yl = meta["xLines"], meta["yLines"]
    for j in range(meta["rows"]):
        for i in range(meta["cols"]):
            x0, x1 = xl[j][i], xl[j][i + 1]
            y0, y1 = yl[i][j], yl[i][j + 1]
            out[y0:y1, x0:x1] = logical[j, i]
    return out


def flat_mask(a):
    rgb = a[..., :3].astype(np.int32)
    g = np.zeros(a.shape[:2], np.int32)
    g[:, 1:] = np.maximum(g[:, 1:], np.abs(np.diff(rgb, axis=1)).sum(-1))
    g[:, :-1] = np.maximum(g[:, :-1], np.abs(np.diff(rgb, axis=1)).sum(-1))
    g[1:] = np.maximum(g[1:], np.abs(np.diff(rgb, axis=0)).sum(-1))
    g[:-1] = np.maximum(g[:-1], np.abs(np.diff(rgb, axis=0)).sum(-1))
    return (g < 30) & (a[..., 3] >= 250)


def main(out, key, logical_path=None):
    out = Path(out)
    motion, n = key.rsplit("-", 1)
    src = np.array(Image.open(out / "sources" / motion / f"cell-{n}.png").convert("RGBA"))
    d = out / "work" / "recover" / key
    meta = json.loads((d / "grid.json").read_text())
    logical = np.array(Image.open(logical_path or d / "logical-raw.png").convert("RGBA"))
    rec = paint(logical, meta, src.shape[:2])
    sa, ra = src[..., 3] >= 128, rec[..., 3] > 0
    mism = int((sa != ra).sum())
    both = sa & ra & flat_mask(src)
    err = np.abs(src[..., :3].astype(int) - rec[..., :3].astype(int)).sum(-1)
    print(key, "alpha mismatch px", mism, "(%.2f%% of source opaque)" % (100 * mism / sa.sum()),
          "| flat colour err mean %.1f  p95 %.1f  >60: %.2f%%" % (err[both].mean(), np.percentile(err[both], 95),
                                                                  100 * (err[both] > 60).mean()))
    Image.fromarray(rec, "RGBA").save(d / "reconstruct.png")
    heat = np.zeros(src.shape[:2] + (4,), np.uint8)
    heat[..., 3] = 255
    heat[..., 0] = np.clip(err * 2, 0, 255) * (sa & ra)
    heat[..., 1] = (sa & ~ra) * 255
    heat[..., 2] = (~sa & ra) * 255
    Image.fromarray(heat, "RGBA").save(d / "diff.png")
    bgc = (236, 236, 236, 255)
    pane = []
    for img in (src, rec):
        bg = Image.new("RGBA", (src.shape[1], src.shape[0]), bgc)
        bg.alpha_composite(Image.fromarray(img, "RGBA"))
        pane.append(bg)
    side = Image.new("RGBA", (src.shape[1] * 2 + 10, src.shape[0]), (255, 255, 255, 255))
    side.paste(pane[0], (0, 0))
    side.paste(pane[1], (src.shape[1] + 10, 0))
    side.save(d / "side.png")


if __name__ == "__main__":
    main(*sys.argv[1:4])
