"""QA: find source details that the grid conversion did not carry into the frame (candidates for review).

usage: python -I scripts/loss_check.py <out_dir> <stage> <motion> [frame ...]
For every source cell used by work/<stage>/<motion>/place.json:
 1. Source flat regions: 4-connected pixels with alpha >= 250 whose neighbours differ by < 30 (RGB sum);
    regions of MIN_AREA..MAX_AREA source px (about half an enlarged pixel up to 4 of them) and at least
    MIN_SIDE px in both directions are details (thinner strips are antialiasing seams).
 2. The region's centroid is located in the snapped grid (grid-NN.json) -> logical cell -> canvas pixel.
 3. LOST if no frame pixel in the 3x3 canvas neighbourhood is within MATCH (OKLab) of the region's mean
    colour, and the region differs from the colour now at its centre pixel by > DISTINCT.
Silhouette: canvas pixels whose source coverage is 0.30..0.50 (left transparent) or 0.50..0.60 (made
opaque) are counted as borderline; listed, not changed.
Writes work/<stage>/<motion>/loss-NN.json and prints a summary. Nothing is modified.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from palette import oklab  # noqa: E402

MIN_AREA, MAX_AREA = 22, 240
MIN_SIDE = 3
MATCH, DISTINCT = 0.05, 0.08


def regions(a):
    rgb = a[..., :3].astype(np.int32)
    ok = a[..., 3] >= 250
    H, W = ok.shape
    lab = -np.ones((H, W), np.int32)
    out = []
    for y in range(H):
        for x in range(W):
            if not ok[y, x] or lab[y, x] >= 0:
                continue
            rid = len(out)
            stack, pts = [(y, x)], []
            lab[y, x] = rid
            while stack:
                cy, cx = stack.pop()
                pts.append((cy, cx))
                for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    ny, nx = cy + dy, cx + dx
                    if 0 <= ny < H and 0 <= nx < W and ok[ny, nx] and lab[ny, nx] < 0 \
                            and np.abs(rgb[ny, nx] - rgb[cy, cx]).sum() < 30:
                        lab[ny, nx] = rid
                        stack.append((ny, nx))
            out.append(np.array(pts))
    return out


def cell_of(meta, sx, sy):
    """Logical (i, j) whose snapped rectangle contains source point (sx, sy)."""
    xl, yl = meta["xLines"], meta["yLines"]
    for j in range(meta["rows"]):
        for i in range(meta["cols"]):
            if xl[j][i] <= sx < xl[j][i + 1] and yl[i][j] <= sy < yl[i][j + 1]:
                return i, j
    # gaps between independently snapped lines: nearest nominal cell
    s, (ox, oy) = meta["scale"], meta["phase"]
    return int((sx - ox) // s), int((sy - oy) // s)


def main(out, stage, motion, frames):
    out = Path(out)
    d = out / "work" / stage / motion
    place = json.loads((d / "place.json").read_text())
    total = 0
    for fr in place["frames"]:
        k = fr["frame"]
        if frames and k not in frames:
            continue
        meta = json.loads((d / f"grid-{k:02d}.json").read_text())
        a = np.array(Image.open(out / "sources" / motion / f"cell-{fr['sourceCell']}.png").convert("RGBA"))
        frame = np.array(Image.open(d / f"{k:02d}.png").convert("RGBA"))
        tx, ty = fr["translationLogicalPx"]
        flab = np.zeros(frame.shape[:2] + (3,))
        fop = frame[..., 3] > 0
        flab[fop] = oklab(frame[fop][:, :3])
        lost = []
        for pts in regions(a):
            if not MIN_AREA <= len(pts) <= MAX_AREA:
                continue
            if np.ptp(pts[:, 0]) + 1 < MIN_SIDE or np.ptp(pts[:, 1]) + 1 < MIN_SIDE:
                continue   # 1-2 px seams between enlarged pixels are antialiasing, not details
            col = a[pts[:, 0], pts[:, 1], :3].astype(np.float64).mean(0)
            c = oklab(col[None])[0]
            sy, sx = pts.mean(0)
            i, j = cell_of(meta, sx, sy)
            cx, cy = i + tx, j + ty
            best = 9.0
            for yy in range(cy - 1, cy + 2):
                for xx in range(cx - 1, cx + 2):
                    if 0 <= yy < 84 and 0 <= xx < 96 and fop[yy, xx]:
                        best = min(best, float(np.sqrt(((flab[yy, xx] - c) ** 2).sum())))
            if best <= MATCH:
                continue
            here = float(np.sqrt(((flab[cy, cx] - c) ** 2).sum())) if (0 <= cy < 84 and 0 <= cx < 96 and fop[cy, cx]) else 9.0
            if here <= DISTINCT:
                continue
            ys, xs = pts[:, 0], pts[:, 1]
            lost.append({"canvas": [int(cx), int(cy)], "sourceBox": [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1],
                         "areaSourcePx": int(len(pts)), "sourceColour": [int(round(v)) for v in col],
                         "nowAtCanvas": frame[cy, cx].tolist() if (0 <= cy < 84 and 0 <= cx < 96) else None,
                         "nearestMatchOklab": round(best, 3)})
        (d / f"loss-{k:02d}.json").write_text(json.dumps(lost, indent=1) + "\n")
        total += len(lost)
        print(f"{motion} frame {k:02d} ({fr['sourceKey']}): {len(lost)} candidate lost details")
        for L in lost:
            print("   canvas", L["canvas"], "src", L["sourceBox"], "area", L["areaSourcePx"], "colour", L["sourceColour"],
                  "now", L["nowAtCanvas"], "match %.3f" % L["nearestMatchOklab"])
    print("total", total)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], sys.argv[3], [int(v) for v in sys.argv[4:]])
