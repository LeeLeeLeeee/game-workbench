"""attack: corrections on the imported frames, then Aseprite builds the draft.
Input  : frame-0..7.png (clip.py import of raw-v1-crop1880.png, preserved) + the registered Base (reference.png).
Output : fixed/frame-0..7.png, fix-log.json, draft.aseprite (built by Aseprite through aseprite_io.build_animation).
Only integer, anchored edits: row-aware baseline offset, small noise cleanup, F3 rear-tip margin, F7/F8 return to the Base.
"""
import json
import shutil
import sys
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[6]
sys.path.insert(0, str(REPO / "tools" / "make"))
import aseprite_io  # noqa: E402

spec = json.loads((HERE / "request.json").read_text())
PALETTE = spec["source"]["palette"]
BASE = np.array(Image.open(HERE / "reference.png").convert("RGBA"))  # immutable registered Base frame
FLOOR = 62  # Base ground row
OUTLINE, PALE = (0x1e, 0x17, 0x1e), (0xff, 0xf0, 0xa8)
GREY = {(0x35, 0x32, 0x3e), (0x51, 0x51, 0x5e), (0x77, 0x77, 0x84)}
EYE_FIXES = [(1, 40, 35, (0x5a, 0x1b, 0x1f)), (4, 63, 50, PALE)]  # lone yellow cells at the eye edge: socket / eye white
DURATIONS = [100, 180, 60, 50, 150, 90, 120, 200]  # windup/impact hold, fast accel+slam, settle, ready hold
log = []


def load(i):
    return np.array(Image.open(HERE / f"frame-{i}.png").convert("RGBA"))


def opaque(a):
    return a[..., 3] > 0


def lowest(a):
    return int(np.nonzero(opaque(a).any(axis=1))[0].max())


def shift_down(a, dy):
    out = np.zeros_like(a)
    if dy > 0:
        out[dy:] = a[:-dy]
    elif dy < 0:
        out[:dy] = a[-dy:]
    else:
        out = a.copy()
    return out


def comps(mask):
    h, w = mask.shape
    seen = np.zeros_like(mask)
    out = []
    for y in range(h):
        for x in range(w):
            if mask[y, x] and not seen[y, x]:
                stack, cells = [(y, x)], []
                seen[y, x] = True
                while stack:
                    cy, cx = stack.pop()
                    cells.append((cx, cy))
                    for dy in (-1, 0, 1):
                        for dx in (-1, 0, 1):
                            ny, nx = cy + dy, cx + dx
                            if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not seen[ny, nx]:
                                seen[ny, nx] = True
                                stack.append((ny, nx))
                out.append(cells)
    return out


def is_grey(a):
    return opaque(a) & np.isin(a[..., 0].astype(np.int64) * 65536 + a[..., 1].astype(np.int64) * 256 + a[..., 2],
                               [r * 65536 + g * 256 + b for r, g, b in GREY])


PRIORITY = [OUTLINE, (0x5a, 0x1b, 0x1f), PALE]


def clean_face(a, frame):
    """Reduction noise around the eyes: small grey bits (pupil/eye edges sampled between blocks) and lone cells."""
    a = a.copy()
    grey = is_grey(a)
    big = [set(c) for c in comps(grey) if len(c) > 14]
    fixes = []
    pale = opaque(a) & (a[..., :3] == PALE).all(axis=2)
    ys, xs = np.nonzero(pale)
    x0, x1, y0, y1 = xs.min() - 3, xs.max() + 3, ys.min() - 3, ys.max() + 3
    todo = []
    for cells in comps(grey):
        if len(cells) > 14:
            continue
        if not all(x0 <= x <= x1 and y0 <= y <= y1 for x, y in cells):
            continue
        todo += cells
    for x, y in todo:
        votes = {}
        for dx, dy, w in ((1, 0, 2), (-1, 0, 2), (0, 1, 2), (0, -1, 2), (1, 1, 1), (-1, -1, 1), (1, -1, 1), (-1, 1, 1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < 72 and 0 <= ny < 64 and a[ny, nx, 3] and not is_grey(a[ny:ny + 1, nx:nx + 1])[0, 0]:
                c = tuple(int(v) for v in a[ny, nx, :3])
                votes[c] = votes.get(c, 0) + w
        if not votes:
            continue
        best = max(votes.items(), key=lambda kv: (kv[1], -PRIORITY.index(kv[0]) if kv[0] in PRIORITY else -9))[0]
        a[y, x, :3] = best
        fixes.append([x, y, "#%02x%02x%02x" % best])
    # tiny grey bits (<= 6 px, not part of a plate) anywhere: sampled between blocks, give them the surrounding colour
    for cells in comps(is_grey(a)):
        if len(cells) <= 6 and not all(x0 <= x <= x1 and y0 <= y <= y1 for x, y in cells):
            for x, y in cells:
                votes = {}
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1), (1, -1), (-1, 1)):
                    nx, ny = x + dx, y + dy
                    if 0 <= nx < 72 and 0 <= ny < 64 and a[ny, nx, 3] and not is_grey(a[ny:ny + 1, nx:nx + 1])[0, 0]:
                        c = tuple(int(v) for v in a[ny, nx, :3])
                        votes[c] = votes.get(c, 0) + 1
                if votes:
                    a[y, x, :3] = max(votes.items(), key=lambda kv: kv[1])[0]
                    fixes.append([x, y, "tiny grey bit"])
    # conservative lone-cell pass: a body cell with no equal 4-neighbour is recoloured only when 3 of 4 neighbours agree;
    # never emissive yellow, never the pale eyes or outline/pupil, never next to them, never inside the eye box
    ep = opaque(a) & (a[..., :3] == PALE).all(axis=2)
    eys, exs = np.nonzero(ep)
    ex0, ex1, ey0, ey1 = exs.min() - 2, exs.max() + 2, eys.min() - 2, eys.max() + 2
    keep = {OUTLINE, PALE, (0xff, 0xd0, 0x4d)}
    changed = []
    src = a.copy()
    for y in range(1, 63):
        for x in range(1, 71):
            if not src[y, x, 3] or ex0 <= x <= ex1 and ey0 <= y <= ey1:
                continue
            here = tuple(int(v) for v in src[y, x, :3])
            nb = [(x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)]
            if here in keep or any(not src[ny, nx, 3] for nx, ny in nb):
                continue
            cols = [tuple(int(v) for v in src[ny, nx, :3]) for nx, ny in nb]
            if here in cols or any(c in keep for c in cols):
                continue
            top, n = max(((c, cols.count(c)) for c in set(cols)), key=lambda t: t[1])
            if n >= 3:
                a[y, x, :3] = top
                changed.append([x, y])
    log.append({"frame": frame, "faceNoiseCells": len(fixes), "loneCellsMerged": len(changed)})
    return a


def repair_left_margin(a, frame):
    """Rear tip touching column 0: drop that column and let column 1 carry the outline (no rescale)."""
    a = a.copy()
    rows = np.nonzero(a[:, 0, 3] > 0)[0]
    if not len(rows):
        return a
    a[rows, 0] = 0
    for y in rows:
        if a[y, 1, 3] and tuple(a[y, 1, :3]) != OUTLINE:
            a[y, 1, :3] = OUTLINE
    log.append({"frame": frame, "leftMarginRows": [int(r) for r in rows], "note": "col 0 cleared, col 1 re-outlined"})
    return a


def squash_base(drop_rows):
    """Recovery pose from the registered Base: delete whole rows (silhouette-neutral ones), keep the floor row."""
    keep = [y for y in range(64) if y not in drop_rows]
    out = np.zeros_like(BASE)
    # rows above a deleted row move down by one; the floor stays at row 62
    out[64 - len(keep):] = BASE[keep]
    return out


fixed = []
# frames 1-6: imported poses, kept; row-aware integer baseline offset to the Base floor
for i in range(6):
    a = load(i)
    if i == 2:
        a = repair_left_margin(a, i + 1)
    a = clean_face(a, i + 1)
    dy = FLOOR - lowest(a)
    a = shift_down(a, dy)
    for fr, fx, fy, col in EYE_FIXES:
        if fr == i + 1:
            a[fy, fx, :3] = col
            log.append({"frame": fr, "eyeCell": [fx, fy], "to": "#%02x%02x%02x" % col})
    log.append({"frame": i + 1, "baselineOffsetDy": dy, "bboxAfter": [int(v) for v in (np.nonzero(opaque(a).any(axis=0))[0][[0, -1]].tolist() + np.nonzero(opaque(a).any(axis=1))[0][[0, -1]].tolist())]})
    fixed.append(a)
# frame 7: squashed Base (recovery toward the ready pose); frame 8: the exact Base
DROP = {18, 34, 50, 55}
f7 = squash_base(DROP)
log.append({"frame": 7, "from": "registered Base", "deletedBaseRows": sorted(DROP), "size": [int(opaque(f7).any(axis=0).sum()), int(opaque(f7).any(axis=1).sum())]})
fixed.append(f7)
fixed.append(BASE.copy())
log.append({"frame": 8, "from": "registered Base, exact (terminal ready pose)"})

(HERE / "fixed").mkdir(exist_ok=True)
paths = []
for i, a in enumerate(fixed):
    p = HERE / "fixed" / f"frame-{i}.png"
    Image.fromarray(a).save(p)
    paths.append(p)
# palette / alpha sanity for the build
for i, a in enumerate(fixed):
    assert set(np.unique(a[..., 3])) <= {0, 255}, i
    used = {"#%02x%02x%02x" % tuple(c) for c in a[..., :3][a[..., 3] > 0]}
    assert used <= set(PALETTE), (i, used - set(PALETTE))
json.dump({"durationsMs": DURATIONS, "steps": log}, open(HERE / "fix-log.json", "w"), indent=1)

# keep the clip.py import draft, then let Aseprite build the corrected animation with per-frame timing
if not (HERE / "draft-import.aseprite").exists():
    shutil.copyfile(HERE / "draft.aseprite", HERE / "draft-import.aseprite")
aseprite_io.build_animation(HERE / "draft.aseprite", paths, PALETTE, DURATIONS)
print("built draft.aseprite from fixed frames; durations", DURATIONS)
for e in log:
    print(e)
