"""Exploratory: measure the enlarged pixel-step period of every source cell.

usage: python -I scripts/grid_probe.py <out_dir>
Prints, per cell: opaque bbox, spectral period candidates of the x / y colour-edge profiles,
and run-length statistics of constant-colour runs along rows/columns inside the body.
Writes work/grid_probe.json.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ALPHA = 128


def edge_profile(a, axis):
    op = a[..., 3] >= ALPHA
    c = np.concatenate([a[..., :3].astype(np.int32) * op[..., None], (op * 255)[..., None]], -1)
    d = np.abs(np.diff(c, axis=axis)).sum(-1)
    return d.sum(0 if axis == 1 else 1).astype(np.float64)


def spectrum(E, lo=3.0, hi=24.0):
    e = (E - E.mean()) * np.hanning(len(E))
    n = 1 << 16
    p = np.abs(np.fft.rfft(e, n)) ** 2
    f = np.fft.rfftfreq(n)
    idx = np.nonzero((f >= 1 / hi) & (f <= 1 / lo))[0]
    peaks = [i for i in idx if p[i] >= p[i - 1] and p[i] >= p[i + 1]]
    peaks.sort(key=lambda i: -p[i])
    top = p[peaks[0]]
    return [(round(float(1 / f[i]), 3), round(float(p[i] / top), 3)) for i in peaks[:6]]


def runs(a, axis):
    """Lengths of maximal runs of (nearly) identical colour along axis, opaque pixels only."""
    op = a[..., 3] >= 250
    rgb = a[..., :3].astype(np.int32)
    if axis == 0:
        rgb, op = rgb.transpose(1, 0, 2), op.T
    out = []
    for r in range(rgb.shape[0]):
        row, m = rgb[r], op[r]
        start = None
        for x in range(row.shape[0]):
            if not m[x]:
                if start is not None:
                    out.append(x - start)
                start = None
                continue
            if start is None:
                start = x
                continue
            if np.abs(row[x] - row[x - 1]).sum() > 24:
                out.append(x - start)
                start = x
        if start is not None:
            out.append(row.shape[0] - start)
    return np.array(out)


def main(out):
    out = Path(out)
    crops = json.loads((out / "sources" / "crops.json").read_text())
    result = {}
    for motion, rec in crops["motions"].items():
        for cell in rec["cells"]:
            a = np.array(Image.open(out / cell["file"]).convert("RGBA"))
            op = a[..., 3] >= ALPHA
            ys, xs = np.nonzero(op)
            bbox = [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1]
            sx = spectrum(edge_profile(a, 1))
            sy = spectrum(edge_profile(a, 0))
            rx, ry = runs(a, 1), runs(a, 0)
            hx = np.bincount(rx, minlength=40)[:30]
            hy = np.bincount(ry, minlength=40)[:30]
            key = f"{motion}-{cell['cell']}"
            result[key] = {"bbox": bbox, "bboxSize": [bbox[2] - bbox[0], bbox[3] - bbox[1]],
                           "periodX": sx, "periodY": sy,
                           "runHistX": hx.tolist(), "runHistY": hy.tolist()}
            print(key, "bbox", bbox, "size", result[key]["bboxSize"])
            print("   periodX", sx[:4])
            print("   periodY", sy[:4])
            print("   runX 1..20", hx[1:21].tolist())
            print("   runY 1..20", hy[1:21].tolist())
    (out / "work").mkdir(exist_ok=True)
    (out / "work" / "grid_probe.json").write_text(json.dumps(result, indent=1) + "\n")


if __name__ == "__main__":
    main(sys.argv[1])
