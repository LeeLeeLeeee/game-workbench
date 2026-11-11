"""Grid recovery: one source cell -> logical pixels at ONE common scale, lines snapped to the source's own
block boundaries.

usage: python -I scripts/recover.py <out_dir> <scale> <motion-cell> [...]
   writes work/recover/<motion-cell>/{logical-raw.png, grid.json, overlay-2x.png}

Method (conversion, not drawing):
1. Nominal lattice x_i = ox + i*s, y_j = oy + j*s. s is common to all cells; the phase (ox, oy) is the
   per-cell translation that puts lattice lines on the strongest colour/alpha edges.
2. image_gen's enlarged pixels are not on one exact lattice (local periods 7.1-8.0 px). For every logical
   row band the vertical boundary lines are snapped by dynamic programming: each line i may move at most
   R px from its nominal position, consecutive lines stay 5..10 px apart, and the score is the edge
   strength at the chosen column minus spacing / anchor penalties. Rows are done the same way per
   logical column. The anchor keeps the global scale; the snap follows local block boundaries.
3. Each logical pixel is the source rectangle between its snapped lines. Alpha: opaque iff >= half of the
   rectangle has source alpha >= 128 (binary). Colour: the dominant flat colour of the rectangle with a
   1 px antialiasing rim removed (median, then mean of pixels close to the median).
No palette, no smoothing, no erosion/dilation here; palette mapping is a separate step.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ALPHA = 128
ALPHA_W = 2.0         # weight of an alpha step relative to a colour step
# Line-snapping parameters (see PARAMS_V1 for the first representative pass).
PARAMS_V1 = {"R": 3, "SPACE": (5, 10), "LAMBDA": 0.06, "MU": 0.04, "SIGMA": None, "NEIGH": 0.5}
PARAMS = dict(PARAMS_V1)
R = PARAMS["R"]       # max snap distance (source px) from the nominal lattice line


def load(out, key):
    motion, n = key.rsplit("-", 1)
    return np.array(Image.open(Path(out) / "sources" / motion / f"cell-{n}.png").convert("RGBA"))


def step_maps(a):
    """D_x[y, p] = step between (y, p-1) and (y, p) for p = 1..W-1 (index p-1); D_y likewise."""
    rgb = a[..., :3].astype(np.float64)
    al = a[..., 3].astype(np.float64)
    op = al >= ALPHA
    dx = np.abs(np.diff(rgb, axis=1)).sum(-1) * (op[:, 1:] & op[:, :-1]) + ALPHA_W * np.abs(np.diff(al, axis=1))
    dy = np.abs(np.diff(rgb, axis=0)).sum(-1) * (op[1:, :] & op[:-1, :]) + ALPHA_W * np.abs(np.diff(al, axis=0))
    return dx, dy


def lattice_phase(profile, s):
    """Best phase o in [0, s) for lines at o + k*s (line p <-> profile index p-1)."""
    best = (-1.0, 0.0)
    n = len(profile)
    for o in np.arange(0, s, 0.05):
        pos = o + np.arange(-1, int(n / s) + 2) * s - 1.0
        pos = pos[(pos >= 0) & (pos <= n - 1)]
        lo = np.floor(pos).astype(int)
        fr = pos - lo
        hi = np.minimum(lo + 1, n - 1)
        v = (profile[lo] * (1 - fr) + profile[hi] * fr).mean()
        if v > best[0]:
            best = (v, float(o))
    return best[1]


def snap_lines(E, nominal, length, P=None):
    """DP over lines. E: edge strength per line position p (array index p, p in 0..length).
    nominal: float positions. Returns integer positions (monotone)."""
    P = P or PARAMS
    R, SPACE, LAMBDA, MU = P["R"], P["SPACE"], P["LAMBDA"], P["MU"]
    cands = []
    for x in nominal:
        c = np.arange(int(round(x)) - R, int(round(x)) + R + 1)
        c = c[(c >= 0) & (c <= length)]
        cands.append(c)
    m = E.mean() + 1e-9
    n = len(nominal)
    score = [None] * n
    back = [None] * n
    score[0] = E[cands[0]] / m - MU * (cands[0] - nominal[0]) ** 2
    for i in range(1, n):
        c, pc = cands[i], cands[i - 1]
        gap = c[:, None] - pc[None, :]
        trans = -LAMBDA * (gap - (nominal[i] - nominal[i - 1])) ** 2
        trans = np.where((gap >= SPACE[0]) & (gap <= SPACE[1]), trans, -1e9)
        tot = score[i - 1][None, :] + trans
        back[i] = np.argmax(tot, axis=1)
        score[i] = tot[np.arange(len(c)), back[i]] + E[c] / m - MU * (c - nominal[i]) ** 2
    k = int(np.argmax(score[-1]))
    out = [0] * n
    for i in range(n - 1, -1, -1):
        out[i] = int(cands[i][k])
        if i:
            k = int(back[i][k])
    return out


def recover(a, s, phase=None, P=None):
    P = P or PARAMS
    R = P["R"]
    H, W = a.shape[:2]
    dx, dy = step_maps(a)
    # E arrays indexed by line position p (0..W): line p sits between pixel p-1 and p.
    if phase is None:
        ox = lattice_phase(dx.sum(0), s)
        oy = lattice_phase(dy.sum(1), s)
    else:
        ox, oy = phase
    nx = [ox + i * s for i in range(int(np.floor((W - ox) / s)) + 1)]
    ny = [oy + j * s for j in range(int(np.floor((H - oy) / s)) + 1)]
    cols, rows = len(nx) - 1, len(ny) - 1   # logical pixels fully inside the lattice

    def band_profiles(D, nominal_other, length, axis):
        """Per band (logical row for x-lines) edge profile over line positions 0..length."""
        cs = np.concatenate([np.zeros((1, D.shape[1 - axis])) if axis == 0 else np.zeros((D.shape[0], 1)),
                             np.cumsum(D, axis=axis)], axis=axis)
        prof = []
        for b in range(len(nominal_other) - 1):
            lo, hi = int(round(nominal_other[b])), int(round(nominal_other[b + 1]))
            seg = (cs[hi] - cs[lo]) if axis == 0 else (cs[:, hi] - cs[:, lo])
            e = np.zeros(length + 1)
            e[1:length] = seg       # seg index q <-> line q+1
            prof.append(e)
        prof = np.array(prof)
        blended = prof.copy()
        if P["SIGMA"] is None:                       # v1: +-1 neighbour band at weight NEIGH
            blended[1:] += P["NEIGH"] * prof[:-1]
            blended[:-1] += P["NEIGH"] * prof[1:]
            return blended
        reach = int(np.ceil(2.5 * P["SIGMA"]))       # Gaussian blend over +-reach bands
        for dd in range(1, reach + 1):
            w = float(np.exp(-dd * dd / (2 * P["SIGMA"] ** 2)))
            blended[dd:] += w * prof[:-dd]
            blended[:-dd] += w * prof[dd:]
        return blended

    ex = band_profiles(dx, ny, W, 0)     # per logical row: x-line profile
    ey = band_profiles(dy, nx, H, 1)     # per logical column: y-line profile
    xl = [snap_lines(ex[j], nx, W, P) for j in range(rows)]
    yl = [snap_lines(ey[i], ny, H, P) for i in range(cols)]

    rgba = np.zeros((rows, cols, 4), np.uint8)
    cover = np.zeros((rows, cols))
    for j in range(rows):
        for i in range(cols):
            x0, x1 = xl[j][i], xl[j][i + 1]
            y0, y1 = yl[i][j], yl[i][j + 1]
            block = a[y0:y1, x0:x1]
            if block.size == 0:
                continue
            op = block[..., 3] >= ALPHA
            cover[j, i] = op.mean()
            if cover[j, i] < 0.5:
                continue
            inner = block[1:-1, 1:-1] if min(block.shape[:2]) >= 5 else block
            iop = inner[..., 3] >= ALPHA
            px = inner[iop][:, :3].astype(np.float64) if iop.any() else block[op][:, :3].astype(np.float64)
            med = np.median(px, axis=0)
            d = np.abs(px - med).sum(1)
            near = px[d <= max(24.0, np.percentile(d, 50))]
            rgba[j, i, :3] = np.clip(np.round(near.mean(0)), 0, 255).astype(np.uint8)
            rgba[j, i, 3] = 255
    shift = {"x": [float(np.mean([abs(xl[j][i] - nx[i]) for j in range(rows)])) for i in range(len(nx))],
             "y": [float(np.mean([abs(yl[i][j] - ny[j]) for i in range(cols)])) for j in range(len(ny))]}
    meta = {"scale": s, "phase": [ox, oy], "cols": cols, "rows": rows,
            "params": {k: (list(v) if isinstance(v, tuple) else v) for k, v in P.items()},
            "xLines": xl, "yLines": yl,
            "meanAbsSnap": float(np.mean([abs(xl[j][i] - nx[i]) for j in range(rows) for i in range(len(nx))] +
                                         [abs(yl[i][j] - ny[j]) for i in range(cols) for j in range(len(ny))])),
            "atLimit": float(np.mean([abs(xl[j][i] - round(nx[i])) == R for j in range(rows) for i in range(len(nx))] +
                                     [abs(yl[i][j] - round(ny[j])) == R for i in range(cols) for j in range(len(ny))])),
            "shift": shift}
    return rgba, cover, meta


def overlay(a, meta, zoom=2):
    """Source on light grey with the snapped logical-pixel rectangles drawn (review only)."""
    H, W = a.shape[:2]
    bg = Image.new("RGBA", (W, H), (236, 236, 236, 255))
    bg.alpha_composite(Image.fromarray(a, "RGBA"))
    big = bg.resize((W * zoom, H * zoom), Image.NEAREST)
    d = ImageDraw.Draw(big)
    xl, yl = meta["xLines"], meta["yLines"]
    rows, cols = meta["rows"], meta["cols"]
    for j in range(rows):
        for i in range(cols + 1):
            x = xl[j][i] * zoom
            y0, y1 = yl[min(i, cols - 1)][j] * zoom, yl[min(i, cols - 1)][j + 1] * zoom
            d.line([(x, y0), (x, y1)], fill=(0, 200, 255, 255))
    for i in range(cols):
        for j in range(rows + 1):
            y = yl[i][j] * zoom
            x0, x1 = xl[min(j, rows - 1)][i] * zoom, xl[min(j, rows - 1)][i + 1] * zoom
            d.line([(x0, y), (x1, y)], fill=(0, 200, 255, 255))
    return big


def main(out, s, keys):
    out, s = Path(out), float(s)
    for key in keys:
        a = load(out, key)
        rgba, cover, meta = recover(a, s)
        d = out / "work" / "recover" / key
        d.mkdir(parents=True, exist_ok=True)
        Image.fromarray(rgba, "RGBA").save(d / "logical-raw.png")
        (d / "grid.json").write_text(json.dumps(meta) + "\n")
        overlay(a, meta).save(d / "overlay-2x.png")
        print(key, "phase", [round(v, 2) for v in meta["phase"]], "logical", meta["cols"], "x", meta["rows"],
              "meanAbsSnap %.2f atLimit %.3f" % (meta["meanAbsSnap"], meta["atLimit"]),
              "opaque", int((rgba[..., 3] > 0).sum()))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], sys.argv[3:])
