"""Exploratory: best whole-cell lattice period per axis for all 12 cells (uses local_lattice.best).

usage: python -I scripts/whole_lattice.py <out_dir>   -> prints and writes work/whole_lattice.json
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from local_lattice import best, edge  # noqa: E402


def main(out):
    out = Path(out)
    res = {}
    for motion in ("idle", "walk", "attack"):
        for n in range(1, 5):
            a = np.array(Image.open(out / "sources" / motion / f"cell-{n}.png").convert("RGBA"))
            ex, ey = edge(a, 1), edge(a, 0)
            vx, sx, ox = best(ex.sum(0), 6.4, 8.6)
            vy, sy, oy = best(ey.sum(1), 6.4, 8.6)
            res[f"{motion}-{n}"] = {"sx": round(sx, 2), "ox": round(ox, 1), "scoreX": round(vx, 3),
                                    "sy": round(sy, 2), "oy": round(oy, 1), "scoreY": round(vy, 3)}
            print(f"{motion}-{n}", res[f"{motion}-{n}"], flush=True)
    (out / "work" / "whole_lattice.json").write_text(json.dumps(res, indent=1) + "\n")


if __name__ == "__main__":
    main(sys.argv[1])
