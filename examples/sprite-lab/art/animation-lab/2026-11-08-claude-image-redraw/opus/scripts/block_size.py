"""Analysis only: physical size of single enlarged pixels, measured on isolated cream claw/tooth squares.

usage: python -I scripts/block_size.py <out_dir>
Light cream pixels (R>200, G>185, B>140, alpha>=200) are grouped into 4-connected components; components
of 20..140 px (one or two blocks, not the chest) report their bounding-box width/height. The half-intensity
extent along the centre row/column is also measured (antialiasing makes bbox +-1).
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image


def components(mask):
    H, W = mask.shape
    seen = np.zeros_like(mask)
    out = []
    for y in range(H):
        for x in range(W):
            if mask[y, x] and not seen[y, x]:
                stack, pts = [(y, x)], []
                seen[y, x] = True
                while stack:
                    cy, cx = stack.pop()
                    pts.append((cy, cx))
                    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                        ny, nx = cy + dy, cx + dx
                        if 0 <= ny < H and 0 <= nx < W and mask[ny, nx] and not seen[ny, nx]:
                            seen[ny, nx] = True
                            stack.append((ny, nx))
                out.append(np.array(pts))
    return out


def main(out):
    out = Path(out)
    ws, hs = [], []
    for motion in ("idle", "walk", "attack"):
        for n in range(1, 5):
            a = np.array(Image.open(out / "sources" / motion / f"cell-{n}.png").convert("RGBA")).astype(int)
            m = (a[..., 0] > 200) & (a[..., 1] > 185) & (a[..., 2] > 140) & (a[..., 3] >= 200)
            for pts in components(m):
                if not 20 <= len(pts) <= 140:
                    continue
                h = pts[:, 0].max() - pts[:, 0].min() + 1
                w = pts[:, 1].max() - pts[:, 1].min() + 1
                if w <= 11 and h <= 11:
                    ws.append(w); hs.append(h)
    ws, hs = np.array(ws), np.array(hs)
    print("single-block squares:", len(ws))
    print("width hist 3..12 ", np.bincount(ws, minlength=13)[3:13].tolist(), "mean %.2f" % ws.mean())
    print("height hist 3..12", np.bincount(hs, minlength=13)[3:13].tolist(), "mean %.2f" % hs.mean())


if __name__ == "__main__":
    main(sys.argv[1])
