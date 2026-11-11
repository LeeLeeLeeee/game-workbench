"""Analysis: horizontal extent of each foot (opaque runs in the bottom rows) per frame.

usage: python -I scripts/feet.py <frames_dir> [rows=4]
Prints, per frame, the opaque x-runs of the bottom `rows` rows merged into feet (left = rear, right = front).
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image


def main(d, rows=4):
    d, rows = Path(d), int(rows)
    for k in range(4):
        a = np.array(Image.open(d / f"{k:02d}.png").convert("RGBA"))[..., 3] > 0
        ys = np.nonzero(a.any(1))[0]
        band = a[ys.max() - rows + 1:ys.max() + 1].any(0)
        xs = np.nonzero(band)[0]
        runs, start = [], xs[0]
        for p, q in zip(xs[:-1], xs[1:]):
            if q != p + 1:
                runs.append((int(start), int(p)))
                start = q
        runs.append((int(start), int(xs[-1])))
        print(f"frame {k:02d}: bottom {rows} rows opaque runs {runs}")


if __name__ == "__main__":
    main(*sys.argv[1:3])
