"""Logical cell -> palette-mapped frame on the common canvas (conversion + translation only).

usage: python -I scripts/frames.py <out_dir> <motion> <cells e.g. 1,2,3,4> [--dx a,b,c,d] [--stage NAME]
Steps per cell (all deterministic):
 1. recover.recover(cell, SCALE) -> logical RGBA (binary alpha, dominant block colour), see recover.py.
 2. Palette mapping: every opaque logical pixel -> nearest palette.json colour in OKLab.
 3. Speck report: opaque 8-connected pieces of <= 2 px are listed (NOT removed here). Removal, if any,
    is a recorded Aseprite correction after looking at the source.
 4. Translation onto CANVAS: the lowest opaque row goes to GROUND_Y; x = common motion offset + optional
    per-frame --dx (integer logical px, chosen by align.py). No scaling, no per-frame stretching.
 5. Small light feature normalization (features.py) is COMPUTED here, not applied: its pixel edits go to
    normalize.json and are applied inside Aseprite by build_sprite.lua (checked against "before").
    norm-NN.png is the predicted result of those edits, used only to verify the Aseprite output.
Writes work/<stage>/<motion>/{NN.png (input to Aseprite), norm-NN.png, logical-raw-NN.png, grid-NN.json,
normalize.json, place.json}.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
import recover  # noqa: E402
from features import normalize  # noqa: E402
from palette import oklab  # noqa: E402

SCALE = 7.5
CANVAS = (96, 84)
GROUND_Y = 81          # lowest opaque row (sole) on the canvas; rows 82-83 stay transparent


def palette_map(rgba, pal_rgb):
    out = rgba.copy()
    op = rgba[..., 3] > 0
    lab = oklab(rgba[op][:, :3])
    plab = oklab(np.array(pal_rgb))
    idx = ((lab[:, None] - plab[None]) ** 2).sum(-1).argmin(1)
    out[op, :3] = np.array(pal_rgb, np.uint8)[idx]
    return out


def specks(rgba, limit=2):
    op = rgba[..., 3] > 0
    H, W = op.shape
    seen = np.zeros_like(op)
    found = []
    for y in range(H):
        for x in range(W):
            if not op[y, x] or seen[y, x]:
                continue
            stack, pts = [(y, x)], []
            seen[y, x] = True
            while stack:
                cy, cx = stack.pop()
                pts.append((cx, cy))
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        ny, nx = cy + dy, cx + dx
                        if 0 <= ny < H and 0 <= nx < W and op[ny, nx] and not seen[ny, nx]:
                            seen[ny, nx] = True
                            stack.append((ny, nx))
            if len(pts) <= limit:
                found.append(pts)
    return found


def main(argv):
    out, motion, cells = Path(argv[0]), argv[1], [int(c) for c in argv[2].split(",")]
    opts = dict(zip(argv[3::2], argv[4::2]))
    dxs = [int(v) for v in opts.get("--dx", ",".join("0" * len(cells))).split(",")]
    base_x = int(opts.get("--x", "0"))
    stage = opts.get("--stage", "frames")
    pal = json.loads((out / "palette.json").read_text())
    pal_rgb = [c["rgb"] for c in pal["colours"]]
    d = out / "work" / stage / motion
    d.mkdir(parents=True, exist_ok=True)
    place = {"scale": SCALE, "canvas": list(CANVAS), "groundY": GROUND_Y, "baseX": base_x, "frames": []}
    norm_edits = []
    for k, (cell, dx) in enumerate(zip(cells, dxs)):
        a = recover.load(out, f"{motion}-{cell}")
        raw, cover, meta = recover.recover(a, SCALE)
        Image.fromarray(raw, "RGBA").save(d / f"logical-raw-{k:02d}.png")
        (d / f"grid-{k:02d}.json").write_text(json.dumps(meta) + "\n")
        mapped = palette_map(raw, pal_rgb)
        normed, nedits, _ = normalize(a, meta, mapped, pal_rgb, SCALE)
        ys, xs = np.nonzero(mapped[..., 3])
        bottom = int(ys.max())
        ty = GROUND_Y - bottom
        tx = base_x + dx
        frame = np.zeros((CANVAS[1], CANVAS[0], 4), np.uint8)
        H, W = mapped.shape[:2]
        for y in range(H):
            for x in range(W):
                if mapped[y, x, 3]:
                    cx, cy = x + tx, y + ty
                    if not (0 <= cx < CANVAS[0] and 0 <= cy < CANVAS[1]):
                        raise SystemExit(f"{motion}-{cell}: pixel ({x},{y}) leaves the canvas at ({cx},{cy})")
                    frame[cy, cx] = mapped[y, x]
        Image.fromarray(frame, "RGBA").save(d / f"{k:02d}.png")
        pred = frame.copy()
        for e in nedits:
            x, y = e["logical"][0] + tx, e["logical"][1] + ty
            pred[y, x] = e["after"]
            norm_edits.append({"frame": k, "sourceKey": f"{motion}-{cell}", "x": x, "y": y,
                               "logical": e["logical"], "before": e["before"], "after": e["after"],
                               "reason": "SLFN " + e["reason"]})
        assert np.array_equal(pred[..., 3] > 0, frame[..., 3] > 0), "normalization must not change the silhouette"
        Image.fromarray(pred, "RGBA").save(d / f"norm-{k:02d}.png")
        sp = specks(frame)
        fy, fx = np.nonzero(frame[..., 3])
        place["frames"].append({
            "frame": k, "sourceCell": cell, "sourceKey": f"{motion}-{cell}",
            "gridPhaseSourcePx": [round(v, 2) for v in meta["phase"]],
            "logicalGrid": [meta["cols"], meta["rows"]],
            "meanAbsSnapSourcePx": round(meta["meanAbsSnap"], 3),
            "translationLogicalPx": [tx, ty],
            "sourceToCanvas": "canvas = (source - phase) / %.1f + translation, lines locally snapped <= %d src px"
                              % (SCALE, recover.R),
            "bboxCanvas": [int(fx.min()), int(fy.min()), int(fx.max()) + 1, int(fy.max()) + 1],
            "bodyHeightPx": int(fy.max() - fy.min() + 1),
            "opaquePx": int(len(fx)),
            "coloursUsed": int(len(np.unique(frame[frame[..., 3] > 0][:, :3], axis=0))),
            "specksUpTo2px": [[list(p) for p in s] for s in sp]})
        print(f"{motion}-{cell} -> frame {k:02d}: translation ({tx},{ty}) bbox {place['frames'][-1]['bboxCanvas']}"
              f" height {place['frames'][-1]['bodyHeightPx']} colours {place['frames'][-1]['coloursUsed']}"
              f" specks {len(sp)}")
    (d / "place.json").write_text(json.dumps(place, indent=1) + "\n")
    (d / "normalize.json").write_text(json.dumps({"rule": "scripts/features.py (small light feature normalization)",
                                                  "edits": norm_edits}, indent=1) + "\n")
    print(f"{motion}: {len(norm_edits)} normalization edits computed (applied later inside Aseprite)")


if __name__ == "__main__":
    main(sys.argv[1:])
