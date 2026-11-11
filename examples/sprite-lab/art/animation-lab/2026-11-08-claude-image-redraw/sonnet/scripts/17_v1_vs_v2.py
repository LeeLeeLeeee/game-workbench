"""17: before/after evidence for the grid method (why the first attempt was replaced).

v1 = adaptive per-cell partition (gridlib.partition: block widths free 5..10 px, prior lambda 2e6 around 7.5) + elastic T=3.
v2 = regular lattice, one common pitch (7.45) per cell phase only + elastic T=4   (what is delivered).

For the two idle cells whose planted feet are identical in the source (cells 1 and 2 of the sheet differ only by the
sheet-layout offset) it reports how many logical px apart the rear and front foot claws come out, and the idle
block counts.  Output: analysis/v1-vs-v2.json
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import numpy as np
from PIL import Image

import elastic
import gridlib as G
from common import OUT, log_command, read_json, write_json

LAM_V1, ELASTIC_V1 = 2e6, dict(T=3, lam_s=2500.0, lam_w=2000.0, iterations=2)


def claws_src(key):
    """Source px x-range of the two feet's claw rows (ivory pixels in the lowest 40 source rows)."""
    a = np.array(Image.open(OUT / "crops" / f"{key}.png"))
    R, G_, B, A = [a[..., k].astype(int) for k in range(4)]
    iv = (R > 200) & (G_ > 190) & (B > 150) & (A >= 200)
    ys = np.nonzero((A >= 128).any(axis=1))[0]
    iv[: ys.max() - 40] = False
    xs = np.nonzero(iv.any(axis=0))[0]
    return int(xs.min()), int(xs.max())


def v1_blocks(key):
    rgba = np.array(Image.open(OUT / "crops" / f"{key}.png"))
    F = G.feature(rgba)
    xs = G.partition(F, 1, lam=LAM_V1, p0=7.5)
    ys = G.partition(F, 0, lam=LAM_V1, p0=7.5)
    for _ in range(2):
        ys = G.partition(F, 0, lam=LAM_V1, p0=7.5, band_edges=xs)
        xs = G.partition(F, 1, lam=LAM_V1, p0=7.5, band_edges=ys)
    return xs, ys


def block_index(xs, x):
    return int(np.searchsorted(np.asarray(xs), x, side="right") - 1)


def main():
    log_command(["python", "scripts/17_v1_vs_v2.py"], "v1 (adaptive DP lattice) vs v2 (regular lattice) planted-foot consistency")
    res = {}
    for key in ("idle-0", "idle-1", "idle-2", "idle-3"):
        lo, hi = claws_src(key)
        xs1, ys1 = v1_blocks(key)
        z = np.load(OUT / "analysis" / f"grid-{key}.npz")
        xs2 = z["xs"]
        res[key] = {"clawRowSourceXRangePx": [lo, hi], "sourceDistanceRearToFrontClawPx": hi - lo,
                    "v1": {"blocksBetweenRearAndFrontClaw": block_index(xs1, hi) - block_index(xs1, lo), "logicalGrid": [len(xs1) - 1, len(ys1) - 1],
                           "meanPitchPx": round(float(np.diff(xs1).mean()), 3)},
                    "v2": {"blocksBetweenRearAndFrontClaw": block_index(xs2, hi) - block_index(xs2, lo), "logicalGrid": [len(xs2) - 1, int(len(z["ys"]) - 1)],
                           "pitchPx": 7.45}}
        print(key, res[key])
    write_json(OUT / "analysis" / "v1-vs-v2.json", {"version": 1, "cells": res,
        "reading": "identical planted feet (same source distance rear->front claw) came out as a different number of logical px in v1 depending on the cell; v2 gives the same count everywhere"})


if __name__ == "__main__":
    main()
