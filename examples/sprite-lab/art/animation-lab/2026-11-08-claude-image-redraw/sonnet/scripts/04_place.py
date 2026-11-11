"""04: place the 12 recovered logical sprites on the common 96x84 canvas (translation only, whole logical pixels).

Scale: every pose is 1 source cluster -> 1 logical pixel and the recovery pitch is the same for all 12 cells
(PITCH source px per logical px), so nothing is resized and the scale is common by construction.

Translation rules (also written to process.json):
  vertical   : the lowest opaque logical row of every pose goes to GROUND_ROW (common ground).
  horizontal : integer logical-pixel shift dx_k relative to pose 0 of the same motion
               idle / attack : planted-foot registration - the toe tip (rightmost ivory claw pixel in the lowest rows,
                               i.e. the front foot) of pose k is moved onto the toe tip of pose 0.
                               The idle sheet shows that the right-hand sheet column was laid out ~3.7 logical px left of
                               the left-hand column (its planted feet are otherwise identical), so idle dx is also the
                               measurement of that layout offset.
               walk          : no planted foot to register (the feet travel), so only the measured layout offset is removed:
                               right column + round(mean idle dx of poses 2 and 4), left column 0.
  Finally one common integer x offset centres the union of all 12 placed boxes on the canvas.
Outputs: analysis/placed/<m>-<n>.png (96x84 RGBA), analysis/placement.json
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import numpy as np
from PIL import Image

import palettelib as P
from common import MOTIONS, OUT, log_command, read_json, write_json

CANVAS_W, CANVAS_H = 96, 84
GROUND_ROW = 77          # canvas row index of the lowest opaque row (6 empty rows below)
IVORY_L = 82.0           # Lab L above which a palette colour counts as claw/tooth ivory
TOE_ROWS = 3             # lowest logical rows searched for claws


def hex_rgb(h):
    return [int(h[i:i + 2], 16) for i in (1, 3, 5)]


def cell_info(key, bright):
    idx = np.load(OUT / "analysis" / f"logical-{key}.npz")["index"]
    z = np.load(OUT / "analysis" / f"grid-{key}.npz")
    op = idx >= 0
    rows = np.nonzero(op.any(axis=1))[0]
    cols = np.nonzero(op.any(axis=0))[0]
    jhi = int(rows.max()) + 1
    # front-foot toe tip: rightmost ivory pixel in the lowest TOE_ROWS rows
    low = np.zeros_like(op)
    low[jhi - TOE_ROWS:jhi] = op[jhi - TOE_ROWS:jhi]
    ivory = low & np.isin(idx, np.nonzero(bright)[0])
    ys, xs = np.nonzero(ivory)
    toe = int(xs.max()) if len(xs) else None
    rear = int(xs.min()) if len(xs) else None
    return {"index": idx, "xs": z["xs"], "ys": z["ys"], "toe": toe, "rearClaw": rear,
            "jlo": int(rows.min()), "jhi": jhi, "ilo": int(cols.min()), "ihi": int(cols.max()) + 1}


def main():
    log_command(["python", "scripts/04_place.py"], "translation-only placement on 96x84")
    palette = read_json(OUT / "analysis" / "palette.json")["palette"]
    pal = [hex_rgb(h) for h in palette]
    bright = P.rgb_to_lab(np.array(pal, np.uint8))[:, 0] > IVORY_L
    cells = {f"{m}-{n}": cell_info(f"{m}-{n}", bright) for m in MOTIONS for n in range(4)}

    dx = {}
    for m in ("idle", "attack"):
        ref = cells[f"{m}-0"]["toe"]
        for n in range(4):
            dx[f"{m}-{n}"] = ref - cells[f"{m}-{n}"]["toe"]
    layout = int(round(np.mean([dx["idle-1"], dx["idle-3"]])))
    for n in range(4):
        dx[f"walk-{n}"] = layout if n % 2 == 1 else 0

    left = min(cells[k]["ilo"] + dx[k] for k in cells)
    right = max(cells[k]["ihi"] + dx[k] for k in cells)
    x_org = int(round((CANVAS_W - (right - left)) / 2.0)) - left
    placement = {"version": 1, "canvas": [CANVAS_W, CANVAS_H], "groundRow": GROUND_ROW,
                 "pitchSrcPxPerLogicalPx": float(read_json(OUT / "analysis" / "grid.json")["method"]["lattice"].split("pitch ")[1].split(" ")[0]),
                 "layoutOffsetLogicalPx": layout,
                 "unionBoxBeforeCentring": [left, right], "commonXOffsetAdded": x_org, "cells": {}}
    (OUT / "analysis" / "placed").mkdir(exist_ok=True)
    for key, c in cells.items():
        u = dx[key] + x_org
        v = GROUND_ROW - (c["jhi"] - 1)
        img = np.zeros((CANVAS_H, CANVAS_W, 4), np.uint8)
        idx = c["index"]
        for j, i in zip(*np.nonzero(idx >= 0)):
            x, y = i + u, j + v
            if not (0 <= x < CANVAS_W and 0 <= y < CANVAS_H):
                raise SystemExit(f"{key}: logical pixel ({i},{j}) falls outside the canvas at ({x},{y})")
            img[y, x, :3] = pal[idx[j, i]]
            img[y, x, 3] = 255
        Image.fromarray(img).save(OUT / "analysis" / "placed" / f"{key}.png")
        placement["cells"][key] = {
            "sourceLatticeOriginSrcPx": [int(c["xs"][0]), int(c["ys"][0])],
            "registrationShiftLogicalPx": int(dx[key]),
            "translationLogicalPx": [int(u), int(v)],
            "toeTipLogicalInCell": c["toe"], "toeTipOnCanvas": None if c["toe"] is None else c["toe"] + u,
            "rearClawLogicalInCell": c["rearClaw"], "rearClawOnCanvas": None if c["rearClaw"] is None else c["rearClaw"] + u,
            "contentBoxInCellLattice": {"x": [c["ilo"], c["ihi"]], "y": [c["jlo"], c["jhi"]]},
            "placedBox": {"x": [c["ilo"] + int(u), c["ihi"] + int(u)], "y": [c["jlo"] + int(v), c["jhi"] + int(v)]},
            "bodySizeLogicalPx": [c["ihi"] - c["ilo"], c["jhi"] - c["jlo"]],
        }
        print(key, "translate (%d,%d)" % (u, v), "placed x[%d,%d) y[%d,%d)" % (c["ilo"] + u, c["ihi"] + u, c["jlo"] + v, c["jhi"] + v),
              "reg dx", dx[key], "toe", placement["cells"][key]["toeTipOnCanvas"], "rear claw", placement["cells"][key]["rearClawOnCanvas"])
    write_json(OUT / "analysis" / "placement.json", placement)


if __name__ == "__main__":
    main()
