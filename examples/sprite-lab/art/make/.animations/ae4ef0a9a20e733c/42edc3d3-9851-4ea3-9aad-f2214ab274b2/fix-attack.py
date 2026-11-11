"""bat attack: eye clean-up of reduction noise on the imported frames, then Aseprite builds the draft with per-frame timing.
Input frame-0..7.png (clip.py import of raw-v1-crop2000x784.png, preserved). No move, scale or per-pose fitting."""
import json, shutil, sys
from pathlib import Path
import numpy as np
from PIL import Image
HERE = Path(sys.argv[1]).resolve()
sys.path.insert(0, str(HERE.parents[6] / "tools" / "make"))
import aseprite_io
spec = json.loads((HERE / "request.json").read_text())
PALETTE = spec["source"]["palette"]
EYE, PUPIL = (244, 225, 163), (30, 23, 30)
STRAY = {(201, 138, 160), (178, 95, 134), (141, 58, 102), (101, 32, 74), (58, 18, 48)}   # ear/membrane colours: never valid inside an eye
DARK = {PUPIL, (42, 34, 51), (63, 53, 80)}
DURATIONS = [110, 150, 70, 55, 130, 100, 110, 200]   # ready, pull-back hold, fast dive 3-4, held bite 5, brake, recover, ready hold
log = []

def comps(mask):
    h, w = mask.shape; seen = np.zeros_like(mask); out = []
    for y in range(h):
        for x in range(w):
            if mask[y, x] and not seen[y, x]:
                st, cells = [(y, x)], []; seen[y, x] = True
                while st:
                    cy, cx = st.pop(); cells.append((cx, cy))
                    for dy in (-1, 0, 1):
                        for dx in (-1, 0, 1):
                            ny, nx = cy + dy, cx + dx
                            if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not seen[ny, nx]:
                                seen[ny, nx] = True; st.append((ny, nx))
                out.append(cells)
    return out

def fix_eyes(a, n):
    a = a.copy(); op = a[..., 3] > 0
    eye = op & (a[..., :3] == EYE).all(axis=2)
    changed = []
    for cells in comps(eye):
        if len(cells) < 1: continue
        xs = [c[0] for c in cells]; ys = [c[1] for c in cells]
        for y in range(max(min(ys) - 1, 0), min(max(ys) + 2, 72)):
            for x in range(max(min(xs) - 1, 0), min(max(xs) + 2, 92)):
                if not op[y, x] or tuple(int(v) for v in a[y, x, :3]) not in STRAY: continue
                pale = dark = 0
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        if (dx or dy) and 0 <= y + dy < 72 and 0 <= x + dx < 92 and op[y + dy, x + dx]:
                            c = tuple(int(v) for v in a[y + dy, x + dx, :3])
                            pale += c == EYE; dark += c in DARK
                a[y, x, :3] = EYE if pale >= dark else PUPIL
                changed.append([x, y])
    log.append({"frame": n, "eyeCellsFixed": len(changed)})
    return a

(HERE / "fixed").mkdir(exist_ok=True)
paths, frames = [], []
for i in range(8):
    a = fix_eyes(np.array(Image.open(HERE / f"frame-{i}.png").convert("RGBA")), i + 1)
    assert set(np.unique(a[..., 3])) <= {0, 255}
    used = {"#%02x%02x%02x" % tuple(c) for c in a[..., :3][a[..., 3] > 0]}
    assert used <= set(PALETTE), used - set(PALETTE)
    p = HERE / "fixed" / f"frame-{i}.png"; Image.fromarray(a).save(p); paths.append(p)
json.dump({"durationsMs": DURATIONS, "steps": log}, open(HERE / "fix-log.json", "w"), indent=1)
if not (HERE / "draft-import.aseprite").exists():
    shutil.copyfile(HERE / "draft.aseprite", HERE / "draft-import.aseprite")
aseprite_io.build_animation(HERE / "draft.aseprite", paths, PALETTE, DURATIONS)
print("built draft.aseprite", DURATIONS, [e["eyeCellsFixed"] for e in log])
