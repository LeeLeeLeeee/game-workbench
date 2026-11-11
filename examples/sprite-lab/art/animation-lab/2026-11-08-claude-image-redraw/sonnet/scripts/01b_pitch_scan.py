"""01b: how many source pixels is one logical pixel?  Data-only evidence for the common pitch.

For every candidate pitch P a regular lattice (best phase per cell and axis) is fitted to each of the 12 cells and the
summed per-line block SSE is reported (lower = the source is better explained by blocks of that pitch).
Output: analysis/pitch-scan.json
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import numpy as np
from PIL import Image

import gridlib as G
from common import MOTIONS, OUT, log_command, write_json

PITCHES = [7.30, 7.40, 7.45, 7.50, 7.55, 7.60, 7.70]


def main():
    log_command(["python", "scripts/01b_pitch_scan.py"], f"pitch scan {PITCHES}")
    cells = {}
    for m in MOTIONS:
        for n in range(4):
            key = f"{m}-{n}"
            rgba = np.array(Image.open(OUT / "crops" / f"{key}.png"))
            F = G.feature(rgba)
            cells[key] = {0: G._line_prefix(F, 0), 1: G._line_prefix(F, 1)}
    res = {}
    for P in PITCHES:
        tot = {0: 0.0, 1: 0.0}
        for key, pre in cells.items():
            for axis in (0, 1):
                tot[axis] += G.fit_phase(None, axis, P, 0.5, prefix=pre[axis])[1]
        res[f"{P:.2f}"] = {"rowsY": tot[0], "colsX": tot[1]}
        print("P=%.2f  y=%.4e  x=%.4e" % (P, tot[0], tot[1]), flush=True)
    best = {a: min(res, key=lambda k: res[k][a]) for a in ("rowsY", "colsX")}
    write_json(OUT / "analysis" / "pitch-scan.json", {"version": 1, "metric": "sum over 12 cells of per-line block SSE, regular lattice, best phase per cell (step 0.5)",
                                                       "results": res, "bestPitch": best})
    print("best", best)


if __name__ == "__main__":
    main()
