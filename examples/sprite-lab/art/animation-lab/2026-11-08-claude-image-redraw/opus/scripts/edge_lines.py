"""Exploratory: locate the source's actual block boundary lines per cell.

usage: python -I scripts/edge_lines.py <out_dir> [motion-cell ...]
For each axis the colour step |dRGB| between neighbouring opaque pixels is summed along the other axis.
Local maxima of that profile are the boundary lines the generator drew; their spacings show whether the
pixel grid is uniform (one period) or drifts. Prints peaks and spacing statistics; writes work/edge_lines.json.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image


def profile(a, axis):
    op = a[..., 3] >= 200
    rgb = a[..., :3].astype(np.float64)
    d = np.abs(np.diff(rgb, axis=axis)).sum(-1)
    both = np.logical_and(np.take(op, range(op.shape[axis] - 1), axis=axis),
                          np.take(op, range(1, op.shape[axis]), axis=axis))
    d = d * both
    return d.sum(0 if axis == 1 else 1)


def peaks(E, min_gap=4, rel=0.12):
    """Greedy non-maximum suppression: strongest first, no two within min_gap."""
    order = np.argsort(-E)
    taken = []
    floor = E.max() * rel
    for i in order:
        if E[i] < floor:
            break
        if all(abs(i - j) >= min_gap for j in taken):
            taken.append(int(i))
    return sorted(taken)


def main(out, keys):
    out = Path(out)
    crops = json.loads((out / "sources" / "crops.json").read_text())
    res = {}
    for motion, rec in crops["motions"].items():
        for cell in rec["cells"]:
            key = f"{motion}-{cell['cell']}"
            if keys and key not in keys:
                continue
            a = np.array(Image.open(out / cell["file"]).convert("RGBA"))
            res[key] = {}
            for axis, name in ((1, "x"), (0, "y")):
                E = profile(a, axis)
                # boundary index i is between pixel i and i+1 -> line at i+1
                p = [q + 1 for q in peaks(E)]
                sp = np.diff(p)
                res[key][name] = {"lines": p, "spacing": sp.tolist()}
                hist = np.bincount(sp, minlength=20)[:20]
                print(key, name, "n", len(p), "spacing hist 4..19", hist[4:20].tolist(),
                      "mean(5..10)", round(float(sp[(sp >= 5) & (sp <= 10)].mean()), 3))
    (out / "work" / "edge_lines.json").write_text(json.dumps(res) + "\n")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2:])
