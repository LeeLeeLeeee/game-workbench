"""Analysis only: does the common scale drift against the source's own block lines?

usage: python -I scripts/drift.py <out_dir> <scale> <motion-cell> [...]
Runs recover.recover in memory (nothing written per cell) and fits signed snap offset = a + b * index
for x lines (over all logical rows) and y lines (over all logical columns), counting only lines that sit
on a real edge. Implied local scale = s + b. Prints per cell and the median; writes work/drift-<s>.json.
"""
import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import recover  # noqa: E402


def main(out, s, keys):
    out, s = Path(out), float(s)
    res = {}
    for key in keys:
        a = recover.load(out, key)
        _, _, meta = recover.recover(a, s)
        ox, oy = meta["phase"]
        op = a[..., 3] >= 128
        xs, xo, ys, yo = [], [], [], []
        for j, line in enumerate(meta["xLines"]):
            yc = int(round(oy + (j + 0.5) * s))
            for i, p in enumerate(line):
                if 1 <= p < a.shape[1] and (op[yc, p - 1] or op[yc, min(p, a.shape[1] - 1)]):
                    xs.append(i); xo.append(p - (ox + i * s))
        for i, line in enumerate(meta["yLines"]):
            xc = int(round(ox + (i + 0.5) * s))
            for j, p in enumerate(line):
                if 1 <= p < a.shape[0] and (op[p - 1, xc] or op[min(p, a.shape[0] - 1), xc]):
                    ys.append(j); yo.append(p - (oy + j * s))
        bx = np.polyfit(xs, xo, 1)[0]
        by = np.polyfit(ys, yo, 1)[0]
        res[key] = {"impliedX": round(s + bx, 3), "impliedY": round(s + by, 3),
                    "meanAbsSnap": round(meta["meanAbsSnap"], 2), "atLimit": round(meta["atLimit"], 3)}
        print(key, res[key], flush=True)
    vals = [v["impliedX"] for v in res.values()] + [v["impliedY"] for v in res.values()]
    print("median implied scale", round(float(np.median(vals)), 3), "mean", round(float(np.mean(vals)), 3))
    (out / "work" / f"drift-{s}.json").write_text(json.dumps(res, indent=1) + "\n")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], sys.argv[3:])
