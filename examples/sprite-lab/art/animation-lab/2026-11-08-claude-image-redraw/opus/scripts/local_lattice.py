"""Exploratory: local lattice period/phase in windows, to see whether the source grid is uniform.

usage: python -I scripts/local_lattice.py <out_dir> <motion-cell> [window] [stride]
For each window the x-edge profile (summed over the window rows) and y-edge profile are scored against
lattices o + k*s for s in [6.0, 9.0] and all phases. Prints best s and phase per window (phase reported
mod s in source pixels, in cell coordinates).
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image


def edge(a, axis):
    op = a[..., 3] >= 200
    rgb = a[..., :3].astype(np.float64)
    d = np.abs(np.diff(rgb, axis=axis)).sum(-1)
    n = op.shape[axis]
    both = np.logical_and(np.take(op, range(n - 1), axis=axis), np.take(op, range(1, n), axis=axis))
    return d * both


def lattice_score(E, s, o):
    # boundary between pixel i and i+1 sits at i+1 (in "line" coordinates); E index i <-> line i+1
    k = np.arange(-2, int(len(E) / s) + 3)
    pos = o + k * s - 1.0
    pos = pos[(pos >= 0) & (pos <= len(E) - 1)]
    lo = np.floor(pos).astype(int)
    fr = pos - lo
    hi = np.minimum(lo + 1, len(E) - 1)
    v = E[lo] * (1 - fr) + E[hi] * fr
    return v.mean() / (E.mean() + 1e-9)


def best(E, smin=6.0, smax=9.0):
    bestv = (-1, 0, 0)
    for s in np.arange(smin, smax + 1e-9, 0.02):
        for o in np.arange(0, s, 0.1):
            v = lattice_score(E, s, o)
            if v > bestv[0]:
                bestv = (v, s, o)
    return bestv


def main(out, key, win=160, stride=80):
    out = Path(out)
    motion, n = key.rsplit("-", 1)
    a = np.array(Image.open(out / "sources" / motion / f"cell-{n}.png").convert("RGBA"))
    ex, ey = edge(a, 1), edge(a, 0)
    op = a[..., 3] >= 200
    H, W = op.shape
    v, s, o = best(ex.sum(0))
    print(key, "whole x: s=%.2f o=%.1f score=%.2f" % (s, o, v))
    v, s, o = best(ey.sum(1))
    print(key, "whole y: s=%.2f o=%.1f score=%.2f" % (s, o, v))
    for y0 in range(0, H - win + 1, stride):
        line = []
        for x0 in range(0, W - win + 1, stride):
            if op[y0:y0 + win, x0:x0 + win].mean() < 0.35:
                line.append("      .      ")
                continue
            px = ex[y0:y0 + win, x0:x0 + win - 1].sum(0)
            py = ey[y0:y0 + win - 1, x0:x0 + win].sum(1)
            vx, sx, oxx = best(px)
            vy, sy, oyy = best(py)
            # phase in cell coordinates mod s
            line.append("%4.2f/%4.2f    " % (sx, sy))
        print("y%3d " % y0 + "".join(line))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], *(int(v) for v in sys.argv[3:5]))
