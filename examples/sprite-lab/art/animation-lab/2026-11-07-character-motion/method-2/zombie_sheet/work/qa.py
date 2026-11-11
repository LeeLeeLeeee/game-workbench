"""Frame QA for a clip draft (exported via Aseprite): palette, alpha, components, holes, ground rows, bbox, eye/claw pixels."""
import sys
from pathlib import Path
from collections import deque
import numpy as np
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE / 'lib'))
import lib, tool

def comps(mask, conn=8):
    h, w = mask.shape; lab = np.zeros((h, w), int); n = 0; out = []
    for y in range(h):
        for x in range(w):
            if mask[y, x] and not lab[y, x]:
                n += 1; q = deque([(y, x)]); lab[y, x] = n; pts = []
                while q:
                    cy, cx = q.popleft(); pts.append((cy, cx))
                    for dy in (-1, 0, 1):
                        for dx in (-1, 0, 1):
                            if (dy or dx) and (conn == 8 or not (dy and dx)):
                                ny, nx = cy+dy, cx+dx
                                if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not lab[ny, nx]:
                                    lab[ny, nx] = n; q.append((ny, nx))
                out.append(pts)
    return out

def holes(op):
    """transparent pixels not connected (4-neigh) to the border = enclosed holes"""
    h, w = op.shape; seen = np.zeros_like(op, bool); q = deque()
    for y in range(h):
        for x in range(w):
            if (y in (0, h-1) or x in (0, w-1)) and not op[y, x]:
                seen[y, x] = True; q.append((y, x))
    while q:
        y, x = q.popleft()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ny, nx = y+dy, x+dx
            if 0 <= ny < h and 0 <= nx < w and not op[ny, nx] and not seen[ny, nx]:
                seen[ny, nx] = True; q.append((ny, nx))
    ys, xs = np.where(~op & ~seen)
    return list(zip(xs.tolist(), ys.tolist()))

def report(asset, clip, export=True):
    if export: tool.export(asset, clip)
    fr = tool.frames(asset, clip)
    pal = {tuple(lib.rgb(h)) for h in lib.palette(asset)}
    _, rgb2c = lib.char_maps(asset)
    eye = {'zombie_sheet': 'W', 'werewolf_sheet': 'Y'}[asset]
    claw = 'W'
    print(f'QA {asset} {clip}')
    for i, a in enumerate(fr):
        al = a[..., 3]; op = al == 255
        semi = int(((al > 0) & (al < 255)).sum())
        cols = {tuple(int(v) for v in c) for c in a[..., :3][op]}
        off = len(cols - pal)
        ys, xs = np.where(op)
        cs = comps(op); cs.sort(key=len, reverse=True)
        small = [(len(c), min(p[1] for p in c), min(p[0] for p in c)) for c in cs[1:]]
        hl = holes(op)
        # grounded rows
        ground = [x for x in range(lib.W) if op[81, x]] if op[81].any() else []
        low = int(ys.max())
        chars = np.array([[rgb2c.get(tuple(int(v) for v in a[y, x, :3]), '?') if op[y, x] else '.' for x in range(lib.W)] for y in range(lib.H)])
        eyes = int((chars == eye).sum());
        print(f' F{i}: opaque={int(op.sum())} bbox x{xs.min()}..{xs.max()} y{ys.min()}..{ys.max()} semi={semi} offPal={off} comps={len(cs)} {small[:4]} holes={len(hl)} {hl[:5]} lowestY={low} y81cols={len(ground)} eyeChar({eye})={eyes}')

if __name__ == '__main__':
    report(sys.argv[1], sys.argv[2])
