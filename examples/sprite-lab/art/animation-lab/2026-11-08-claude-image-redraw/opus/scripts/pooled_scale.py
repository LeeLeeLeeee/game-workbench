"""Exploratory: one common source-px-per-logical-px scale for all 12 cells.

usage: python -I scripts/pooled_scale.py <out_dir>
For each candidate s, every cell/axis contributes its best-phase lattice score (edge strength on the
lattice lines relative to the mean). The pooled curve is printed and written to work/pooled_scale.json.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from local_lattice import edge, lattice_score  # noqa: E402


def main(out):
    out = Path(out)
    profiles = []
    for motion in ("idle", "walk", "attack"):
        for n in range(1, 5):
            a = np.array(Image.open(out / "sources" / motion / f"cell-{n}.png").convert("RGBA"))
            profiles.append((f"{motion}-{n}", edge(a, 1).sum(0), edge(a, 0).sum(1)))
    curve = []
    for s in np.arange(6.8, 8.4001, 0.02):
        tot = 0.0
        for _, px, py in profiles:
            for E in (px, py):
                tot += max(lattice_score(E, s, o) for o in np.arange(0, s, 0.1))
        curve.append((round(float(s), 2), round(tot / (2 * len(profiles)), 4)))
    curve.sort(key=lambda t: -t[1])
    print("best", curve[:10])
    (out / "work" / "pooled_scale.json").write_text(json.dumps(sorted(curve)) + "\n")


if __name__ == "__main__":
    main(sys.argv[1])
