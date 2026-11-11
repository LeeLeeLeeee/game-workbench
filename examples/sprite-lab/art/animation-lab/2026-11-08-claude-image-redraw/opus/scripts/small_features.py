"""QA: size of every small light feature (eye, teeth, claws) per frame, to spot 1-block features that the
grid turned into 2-3 px.

usage: python -I scripts/small_features.py <frames_root>
Light = palette colours with OKLab L >= 0.80 (creams, eye yellows). 4-connected components of <= 6 px are
listed with their pixels; components of 2+ px are flagged for a side-by-side check with the source.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from palette import oklab  # noqa: E402


def main(root):
    root = Path(root)
    for motion in ("idle", "walk", "attack"):
        for k in range(4):
            f = np.array(Image.open(root / motion / f"{k:02d}.png").convert("RGBA"))
            op = f[..., 3] > 0
            L = np.zeros(op.shape)
            L[op] = oklab(f[op][:, :3])[:, 0]
            light = op & (L >= 0.80)
            seen = np.zeros_like(light)
            comps = []
            for y, x in zip(*np.nonzero(light)):
                if seen[y, x]:
                    continue
                stack, pts = [(y, x)], []
                seen[y, x] = True
                while stack:
                    cy, cx = stack.pop()
                    pts.append((int(cx), int(cy)))
                    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                        ny, nx = cy + dy, cx + dx
                        if 0 <= ny < 84 and 0 <= nx < 96 and light[ny, nx] and not seen[ny, nx]:
                            seen[ny, nx] = True
                            stack.append((ny, nx))
                if len(pts) <= 6:
                    comps.append(sorted(pts))
            flagged = [c for c in comps if len(c) >= 2]
            print(f"{motion}-{k}: {len(comps)} small light features; multi-px: {flagged}")


if __name__ == "__main__":
    main(sys.argv[1])
