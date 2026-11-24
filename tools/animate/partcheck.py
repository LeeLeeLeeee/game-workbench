"""Part check: does every rig part sit in each made frame where its pose puts it, in its own colours?

For one frame and its rig pose: each slot's visible pixels in the posed picture (later slots cover earlier ones),
the offset within +-R that best lines them up with the frame, and at that offset how many pixels have the exact
colour (match) or any colour (cover). Used by motion_check.py.
"""
import sys
from pathlib import Path

import numpy as np

REPO = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(REPO / 'tools/make'), str(REPO / 'tools/animate')]
import rig2d  # noqa: E402

def posed(rig, parts, key):
    """(posed RGBA, owner map of slot index or -1, slot names, slot angles, slot colours) for one pose key. Slot
    colours are every colour of the attached part (24-bit keys), hidden pixels included."""
    p = rig2d.sample({"keys": [{"t": 0, **key}]}, 0)
    Wd, Hd = rig["canvas"]
    W = rig2d.solve(rig, p)
    bones = {b["name"]: b for b in rig["bones"]}
    img, owner = np.zeros((Hd, Wd, 4), np.uint8), np.full((Hd, Wd), -1)
    order = sorted(enumerate(rig["slots"]), key=lambda e: (p["order"].get(e[1]["name"], 0), e[0]))
    names, angles, colours = [s["name"] for s in rig["slots"]], {}, {}
    for i, s in order:
        name = p["attach"].get(s["name"], s["part"])
        if name is None or s.get("fx"):
            continue
        layer = np.zeros_like(img)
        deg, pw = W[s["bone"]]
        rig2d.draw(layer, name, parts[name], np.array(bones[s["bone"]]["pivot"], float), pw, deg)
        on = layer[..., 3] > 0
        img[on], owner[on] = layer[on], i
        angles[s["name"]] = round(((deg + 180) % 360) - 180, 1)
        colours[s["name"]] = np.unique(rgbkey(parts[name]["img"][parts[name]["img"][..., 3] > 0]))
    body, fx, _ = rig2d.compose(rig, parts, p)
    assert np.array_equal(rig2d.flat(body, fx), img), "slot-by-slot drawing differs from rig2d.compose"
    return img, owner, names, angles, colours


def rgbkey(a):
    return (a[..., 0].astype(np.int64) << 16) | (a[..., 1].astype(np.int64) << 8) | a[..., 2]


def shifted(a, dx, dy, fill=0):
    """a moved by (dx, dy): out[y + dy, x + dx] = a[y, x]."""
    out = np.full_like(a, fill)
    h, w = a.shape[:2]
    ys, yd = (slice(0, h - dy), slice(dy, h)) if dy >= 0 else (slice(-dy, h), slice(0, h + dy))
    xs, xd = (slice(0, w - dx), slice(dx, w)) if dx >= 0 else (slice(-dx, w), slice(0, w + dx))
    out[yd, xd] = a[ys, xs]
    return out


def measure(frame, img, owner, names, angles, R=8, line=None, *,
            landmarks: dict[str, tuple[int, int, int]] | None = None):
    """Per part: n, best offset, match and cover there, match at no offset, and cells of any requested landmark. With the
    outline colour, a planned outline cell left out counts as covered: the 외곽선 기준 trims a doubled step there
    (2026-11-24); an opening it leaves is the outline check's to find."""
    rgb, on = frame[..., :3], frame[..., 3] > 0
    rows = {}
    for i, name in enumerate(names):
        vis = owner == i
        n = int(vis.sum())
        if not n:
            continue
        ys, xs = np.nonzero(vis)
        want = img[ys, xs, :3]
        lined = (want == line).all(1) if line is not None else np.zeros(n, bool)
        best = None
        for dy in range(-R, R + 1):
            for dx in range(-R, R + 1):
                Y, X = ys + dy, xs + dx
                ok = (Y >= 0) & (Y < frame.shape[0]) & (X >= 0) & (X < frame.shape[1])
                hit = np.zeros(n, bool)
                hit[ok] = (rgb[Y[ok], X[ok]] == want[ok]).all(1) & on[Y[ok], X[ok]]
                score = (int(hit.sum()), -(abs(dx) + abs(dy)))
                if best is None or score > best[0]:
                    cov = lined.copy()
                    cov[ok] |= on[Y[ok], X[ok]]
                    best = (score, dx, dy, int(cov.sum()))
        (m, _), dx, dy, cov = best
        zero = int(((rgb[ys, xs] == want).all(1) & on[ys, xs]).sum())
        rows[name] = {"n": n, "dx": dx, "dy": dy, "match": round(m / n, 3), "cover": round(cov / n, 3),
                      "match0": round(zero / n, 3), "deg": angles.get(name, 0.0)}
        for label, color in (landmarks or {}).items():
            count = int((want == color).all(1).sum())
            if count:
                rows[name][f"want_{label}"] = count
    return rows
