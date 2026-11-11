"""Analysis: compare line-snapping settings on all 12 cells (nothing delivered is written).

usage: python -I scripts/param_sweep.py <out_dir> <name=json> ...   e.g. v1='{"SIGMA": null}'
Each setting is PARAMS_V1 updated with the given JSON. Per setting, summed over the 12 cells:
 srcFeat   small light source features (claw / tooth / eye): 4-connected pixels with OKLab L >= 0.80 and
           alpha >= 250, 15..200 px
 lost      source features with no light logical pixel in the 3x3 around the cell holding their centroid
 multi     light logical components (<= 6 px) made of 2+ px, i.e. a ~1-block feature drawn 2-3 px
 heightGap feet: cells where claws of one foot sit on different rows (claws in the bottom 3 rows whose
           rows differ inside a 7 px wide window)
 alphaMis  % source-opaque pixels whose binary alpha differs after painting the logical image back
 colErr    mean |dRGB| on flat source pixels after painting back
Writes work/param_sweep.json.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
import recover  # noqa: E402
from palette import oklab  # noqa: E402
from frames import palette_map, SCALE  # noqa: E402
from fidelity import paint, flat_mask  # noqa: E402
from loss_check import cell_of  # noqa: E402


def components(mask, conn4=True):
    H, W = mask.shape
    seen = np.zeros_like(mask)
    out = []
    for y, x in zip(*np.nonzero(mask)):
        if seen[y, x]:
            continue
        stack, pts = [(y, x)], []
        seen[y, x] = True
        while stack:
            cy, cx = stack.pop()
            pts.append((cy, cx))
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                ny, nx = cy + dy, cx + dx
                if 0 <= ny < H and 0 <= nx < W and mask[ny, nx] and not seen[ny, nx]:
                    seen[ny, nx] = True
                    stack.append((ny, nx))
        out.append(np.array(pts))
    return out


def light_mask(rgba, alpha_min):
    op = rgba[..., 3] >= alpha_min
    L = np.zeros(op.shape)
    L[op] = oklab(rgba[op][:, :3])[:, 0]
    return op & (L >= 0.80)


def evaluate(out, P, pal_rgb, cache):
    tot = {"srcFeat": 0, "lost": 0, "multi": 0, "heightGap": 0, "alphaMis": 0.0, "colErr": 0.0}
    per = {}
    for motion in ("idle", "walk", "attack"):
        for n in range(1, 5):
            key = f"{motion}-{n}"
            a = recover.load(out, key)
            raw, _, meta = recover.recover(a, SCALE, P=P)
            lg = palette_map(raw, pal_rgb)
            if key not in cache:
                cache[key] = [c for c in components(light_mask(a, 250)) if 15 <= len(c) <= 200]
            feats = cache[key]
            llight = light_mask(lg, 1)
            lost = 0
            for c in feats:
                sy, sx = c.mean(0)
                i, j = cell_of(meta, sx, sy)
                win = llight[max(j - 1, 0):j + 2, max(i - 1, 0):i + 2]
                lost += int(not win.any())
            lcomps = [c for c in components(llight) if len(c) <= 6]
            multi = sum(1 for c in lcomps if len(c) >= 2)
            # feet: claws within the bottom 3 rows of the figure
            ys = np.nonzero(lg[..., 3].any(1))[0]
            bottom = ys.max()
            claws = [c for c in lcomps if c[:, 0].min() >= bottom - 3]
            gap = 0
            for p in claws:
                for q in claws:
                    if p is q:
                        continue
                    if abs(p[:, 1].mean() - q[:, 1].mean()) <= 7 and p[:, 0].max() != q[:, 0].max():
                        gap += 1
            rec = paint(lg, meta, a.shape[:2])
            sa, ra = a[..., 3] >= 128, rec[..., 3] > 0
            both = sa & ra & flat_mask(a)
            err = np.abs(a[..., :3].astype(int) - rec[..., :3].astype(int)).sum(-1)
            per[key] = {"srcFeat": len(feats), "lost": lost, "multi": multi, "heightGap": gap // 2,
                        "alphaMis": round(100 * float((sa != ra).sum()) / float(sa.sum()), 2),
                        "colErr": round(float(err[both].mean()), 2)}
            for k in ("srcFeat", "lost", "multi", "heightGap"):
                tot[k] += per[key][k]
            tot["alphaMis"] += per[key]["alphaMis"] / 12
            tot["colErr"] += per[key]["colErr"] / 12
    tot["alphaMis"] = round(tot["alphaMis"], 2)
    tot["colErr"] = round(tot["colErr"], 2)
    return tot, per


def main(out, settings):
    out = Path(out)
    pal_rgb = [c["rgb"] for c in json.loads((out / "palette.json").read_text())["colours"]]
    res, cache = {}, {}
    for spec in settings:
        name, js = spec.split("=", 1)
        P = dict(recover.PARAMS_V1)
        upd = json.loads(js)
        if "SPACE" in upd:
            upd["SPACE"] = tuple(upd["SPACE"])
        P.update(upd)
        tot, per = evaluate(out, P, pal_rgb, cache)
        res[name] = {"params": {k: (list(v) if isinstance(v, tuple) else v) for k, v in P.items()}, "total": tot, "cells": per}
        print(name, P, "->", tot, flush=True)
    path = out / "work" / "param_sweep.json"
    old = json.loads(path.read_text()) if path.exists() else {}
    old.update(res)
    path.write_text(json.dumps(old, indent=1) + "\n")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2:])
