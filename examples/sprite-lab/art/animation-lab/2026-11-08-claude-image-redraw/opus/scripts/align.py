"""Per-frame horizontal translation only (integer logical px). No scaling, no reshaping.

usage: python -I scripts/align.py <out_dir> <motion> <feet|torso>
Reads work/unaligned/<motion>/NN.png (frames.py output with dx = 0, soles already on GROUND_Y) and finds,
for frames 2-4, the x shift that best overlaps frame 1 inside a reference band:
  feet  : the bottom FEET_ROWS rows (planted feet: idle, attack)
  torso : rows from the top of the head down to TORSO_FRAC of the body height (in-place walk: head/chest)
Score = IoU of the opaque masks inside the band. Then one common offset centres the union of all four
aligned frames on the canvas. Prints the curves' best values and writes work/unaligned/<motion>/align.json.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

FEET_ROWS = 8
TORSO_FRAC = 0.45
CANVAS_W = 96


def shift(m, dx):
    out = np.zeros_like(m)
    if dx >= 0:
        out[:, dx:] = m[:, :m.shape[1] - dx]
    else:
        out[:, :dx] = m[:, -dx:]
    return out


def main(out, motion, mode):
    out = Path(out)
    d = out / "work" / "unaligned" / motion
    ms = [np.array(Image.open(d / f"{k:02d}.png").convert("RGBA"))[..., 3] > 0 for k in range(4)]
    ys = np.nonzero(ms[0].any(1))[0]
    top, bottom = int(ys.min()), int(ys.max())
    if mode == "feet":
        band = (bottom - FEET_ROWS + 1, bottom + 1)
    else:
        band = (top, top + int(round((bottom - top + 1) * TORSO_FRAC)))
    ref = ms[0][band[0]:band[1]]
    dxs, report = [0], {}
    for k in (1, 2, 3):
        cur = ms[k][band[0]:band[1]]
        curve = []
        for dx in range(-16, 17):
            sm = shift(cur, dx)
            inter, union = (sm & ref).sum(), (sm | ref).sum()
            curve.append((inter / union if union else 0.0, dx))
        curve.sort(reverse=True)
        dxs.append(curve[0][1])
        report[k] = {"bestDx": curve[0][1], "iou": round(float(curve[0][0]), 3),
                     "runnerUp": [curve[1][1], round(float(curve[1][0]), 3)]}
        print(f"{motion} frame {k:02d}: dx {curve[0][1]:+d} IoU {curve[0][0]:.3f} (next {curve[1][1]:+d} {curve[1][0]:.3f})")
    union = np.zeros_like(ms[0])
    for m, dx in zip(ms, dxs):
        union |= shift(m, dx)
    xs = np.nonzero(union.any(0))[0]
    left, right = int(xs.min()), int(xs.max())
    centre = (CANVAS_W - (right - left + 1)) // 2 - left
    final = [dx + centre for dx in dxs]
    print(f"{motion}: union width {right - left + 1}, common offset {centre:+d}, per-frame x translation add {final}")
    (d / "align.json").write_text(json.dumps({"mode": mode, "band": list(band), "frames": report,
                                              "dx": final, "unionWidth": right - left + 1}, indent=1) + "\n")


if __name__ == "__main__":
    main(*sys.argv[1:4])
