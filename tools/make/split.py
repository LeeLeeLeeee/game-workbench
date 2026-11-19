"""05 관절 맞춤, 06 부위 나누기·저장: confirmed 04-touch/base.png -> one part per skeleton slot.

  python3 tools/make/split.py <char_dir> [--propose | --joints | --recut]

--propose/--joints use 05-joints, cutting uses 06-parts (OUT below) and its <char>.aseprite. Only characters requested
with parts have these steps in their manifest. The stages never change 04-touch/base.* and require the preceding
confirmation. The old single 05-split step is retired: status.py refuses its manifests.

Joints: skeleton.json is the app's and never changes. image_gen follows the stick figure only loosely, so the agent
puts the joints on the confirmed drawing in 05-joints/fit.json: {"pivots": {bone: [x, y]}, "ends": {ik chain: [x, y]},
"tips": {bone: [x, y]}}, only the joints it moves. A tip is where an open bone (no child, no IK end: weapon, head,
foot) ends; without one the bone runs on in its parent's direction (a foot: forward, +x). A joint fit.json leaves out
whose only child sat on it in skeleton.json (a shoulder or hip girdle, 0 px long from the side) follows that child.
--propose writes a first fit.json when there is none: the stick figure's joints snapped to the drawing's limbs.
--joints draws the drawing at 8x with a cell grid and the fitted joints (05-joints/review/joints-8x.png) and does nothing
else. A fit.json or edits.json changed after the cut needs --recut. A 04-touch/base.aseprite edited after touch.py
exported it (04-touch/touch.json) stops every run: request the pixel stage again.

The cut (first run, or --recut):
1. every opaque pixel goes to the nearest bone among the bones whose joints it lies between (else the nearest bone),
   ties to the part drawn later; bones join into parts by the slot's "bones";
2. the front part wins where parts overlap: a part takes from parts drawn before it the pixels its capsule covers
   (its bone lines + the limb's half thickness measured on the drawing);
3. a piece of one material inside another part's region of that material goes to that part when it is a sliver
   (SLIVER_PX or less), or when it is small (VOTE_PX, VOTE_SHARE of the region and of its part), the two parts do
   not meet at a joint and the piece holds none of its part's bone line;
4. OUT/edits.json, in order: [{"part": p, "cells": [[x, y], ...]} | {"part": p, "box": [x0, y0, x1, y1],
   "from": q}] (box corners included: q's pixels in it go to p); the later passes leave these pixels alone;
5. an outline pixel goes to the part whose fill it borders (4 sides first, then corners; the front-most of several);
   pieces of a part of ISLAND_PX or less, off its bone lines, join the part around them;
6. under-fill: each part grows UNDERFILL_PX around its joints under parts drawn later, never under a held part (all
   its bones without flesh, radius 0: the weapon), in the colour of its nearest own fill pixel. The setup pose stays.
Writes OUT/rig.json (skeleton.json with the fitted joints + tips, edits, symbols, base) and
OUT/parts/<part>.json ({at, rows} in rig.json's symbols, the rig2d.py format).

Every run then keeps the parts as they are (rows the agent painted) and checks and saves: recompose (rig2d.py setup
pose) == base, every joint on the drawing and connected at +/-15 degrees, foreign material clusters, hidden pixels,
crumbs (cells that become fragments when one part is
hidden), tiny parts, each part's bone lines over its own pixels, the stand preview (one piece, none clipped);
OUT/layers/<part>.png, OUT/review/<part>-4x.png, OUT/recompose.png, OUT/review/joints-4x.png,
OUT/review/parts-sheet.png (each part alone, and the figure with each part hidden, crumbs in magenta),
OUT/review/stand-4x.png (the setup pose and every bone turned to its skeleton.json "rest" angle, feet on the
ground), OUT/review/motion-<joint>.png (rest, -15, +15 at 4x), OUT/review/misassigned-4x.png,
OUT/review/order.png (parts back to front), <char>.aseprite (RGB, one `<part>.base` layer per part, back to front)
and Aseprite's flattened image == base.
Checks -> OUT/checks.json.
The status is the agent's: 05 and 06 are separate gates.
"""
import argparse
import json
import string
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

import material
import part_checks
import rig2d
import status
from pixel import N4, N8, darkest, load_rgba

SYMBOLS = string.digits[1:] + string.ascii_lowercase + string.ascii_uppercase + "0+*"   # 64; '.' = transparent
DIAG = tuple(o for o in N8 if o not in N4)
SLAB_TOL = 0.5        # px a pixel may lie before a bone's joint and still count as between its joints
DEPTH_Q = 30          # percentile of the background distance along a part's bones = its capsule radius
SLIVER_PX = 6
VOTE_PX, VOTE_SHARE = 40, 0.25
ISLAND_PX = 6
UNDERFILL_PX = 2
UNDERFILL_R = 4
CRUMB_PX = 4          # a piece this small is a crumb
TINY_PX, TINY_ROWS = 20, 5
BONE_ON = 0.5         # share of a part's bone lines that must lie on its own pixels
PROPOSE_R, PROPOSE_SIGMA = 0.15, 0.1   # candidate radius and prior spread of --propose, shares of the height
LIGHT = (232, 232, 232, 255)
BONE, JOINT, CRUMB = (0, 170, 200, 255), (220, 0, 160, 255), (255, 0, 255, 255)


def read(path, default):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


def fitted(d, skeleton, fit_step="05-joints"):
    """skeleton with the joints from fit_step/fit.json put on the drawing, and its tips."""
    fit = read(d / fit_step / "fit.json", {})
    pivots, ends, tips = (dict(fit.get(k, {})) for k in ("pivots", "ends", "tips"))
    kids = {b["name"]: [c for c in skeleton["bones"] if c["parent"] == b["name"]] for b in skeleton["bones"]}
    lower = {c["bones"][1] for c in skeleton["ik"].values()}
    unknown = (set(pivots) - set(kids)) | (set(ends) - set(skeleton["ik"])) | (set(tips) - set(kids))
    if unknown:
        sys.exit(f"{fit_step}/fit.json names unknown joints: {sorted(unknown)}")
    closed = sorted(n for n in tips if kids[n] or n in lower)
    if closed:
        sys.exit(f"{fit_step}/fit.json: tips are for bones with no child and no IK end, not {closed}")
    for b in reversed(skeleton["bones"]):
        only = kids[b["name"]]
        if b["name"] not in pivots and len(only) == 1 and only[0]["pivot"] == b["pivot"] and only[0]["name"] in pivots:
            pivots[b["name"]] = pivots[only[0]["name"]]
    bones = [{**b, "pivot": [int(v) for v in pivots.get(b["name"], b["pivot"])]} for b in skeleton["bones"]]
    ik = {k: {**c, "end": [int(v) for v in ends.get(k, c["end"])]} for k, c in skeleton["ik"].items()}
    return {**skeleton, "bones": bones, "ik": ik, "tips": {k: [int(v) for v in p] for k, p in tips.items()}}


def joint_points(skeleton):
    return {**{b["name"]: b["pivot"] for b in skeleton["bones"]}, **{k: c["end"] for k, c in skeleton["ik"].items()},
            **{f"{k}.tip": p for k, p in skeleton.get("tips", {}).items()}}


def segments(skeleton):
    """{bone: (start, end, open_end)}. end = the IK end of a lower bone, else the first child's joint, else the tip;
    else open, in the parent's direction (a foot: forward, +x) for the parent's length or twice its flesh."""
    bones = {b["name"]: b for b in skeleton["bones"]}
    ik_end = {c["bones"][1]: c["end"] for c in skeleton["ik"].values()}
    tips = skeleton.get("tips", {})
    out = {}
    for b in skeleton["bones"]:
        n, a = b["name"], np.array(b["pivot"], float)
        kids = [c["pivot"] for c in skeleton["bones"] if c["parent"] == n]
        end = ik_end.get(n) or (kids[0] if kids else None) or tips.get(n)
        if end is not None:
            out[n] = (a, np.array(end, float), False)
            continue
        back = a - np.array(bones[b["parent"]]["pivot"], float) if b["parent"] else np.zeros(2)
        length = max(1.0, float(np.hypot(*back)), 2.0 * b.get("radius", 0))
        direction = np.array([1.0, 0.0]) if "foot" in n else back / np.hypot(*back) if back.any() else np.array([0.0, -1.0])
        out[n] = (a, a + direction * length, True)
    return out


def along(p, a, b, open_end):
    """(distance to the bone line, between its joints) for points p [[x, y], ...]."""
    d = b - a
    length = float(np.hypot(*d))
    t = (p - a) @ d / max(length * length, 1e-9)
    inside = (t * length >= -SLAB_TOL) & (open_end | (t * length <= length + SLAB_TOL))
    return np.hypot(*(p - (a + np.clip(t, 0, 1)[:, None] * d)).T), inside


def grow(mask, conn=N8):
    out = mask.copy()
    h, w = mask.shape
    for dy, dx in conn:
        out[max(0, dy):h + min(0, dy), max(0, dx):w + min(0, dx)] |= mask[max(0, -dy):h - max(0, dy), max(0, -dx):w - max(0, dx)]
    return out


def label(mask, conn):
    """(labels, -1 outside the mask; count) of the connected pieces of a boolean mask."""
    h, w = mask.shape
    lab = np.full((h, w), -1)
    n = 0
    for y0, x0 in zip(*np.nonzero(mask)):
        if lab[y0, x0] >= 0:
            continue
        lab[y0, x0] = n
        stack = [(y0, x0)]
        while stack:
            y, x = stack.pop()
            for dy, dx in conn:
                yy, xx = y + dy, x + dx
                if 0 <= yy < h and 0 <= xx < w and mask[yy, xx] and lab[yy, xx] < 0:
                    lab[yy, xx] = n
                    stack.append((yy, xx))
        n += 1
    return lab, n


def small_pieces(mask, size, conn=N8):
    lab, n = label(mask, conn)
    if n == 0:
        return mask.copy()
    return (lab >= 0) & (np.bincount(lab[lab >= 0])[lab] <= size)


def line_mask(img, line):
    """Opaque pixels in the outline colour (none without the darkest-outline rule)."""
    if line is None:
        return np.zeros(img.shape[:2], bool)
    return (img[..., 3] > 0) & (img[..., :3] == line).all(-1)


def materials(img, mats):
    """Material number per pixel (-1 = transparent)."""
    names = {m: i for i, m in enumerate(sorted(set(mats.values())))}
    out = np.full(img.shape[:2], -1)
    for y, x in zip(*np.nonzero(img[..., 3])):
        out[y, x] = names.get(mats.get(tuple(int(v) for v in img[y, x, :3])), len(names))
    return out


def part_bones(slots):
    return [s.get("bones", [s["bone"]]) for s in slots]


def held(skeleton, slots):
    """Indices of parts whose bones all have no flesh (the weapon)."""
    radius = {b["name"]: b.get("radius", 1) for b in skeleton["bones"]}
    return [i for i, bs in enumerate(part_bones(slots)) if all(radius[n] == 0 for n in bs)]


def nearest_bone(base, skeleton, slots):
    """Step 1: part index per pixel (-1 = transparent)."""
    seg = segments(skeleton)
    ys, xs = np.nonzero(base[..., 3])
    p = np.stack([xs, ys], 1).astype(float)
    cost = np.full((len(slots), len(p)), np.inf)
    dist = np.full((len(slots), len(p)), np.inf)
    for k, bones in enumerate(part_bones(slots)):
        for n in bones:
            d, inside = along(p, *seg[n])
            dist[k] = np.minimum(dist[k], d)
            cost[k] = np.minimum(cost[k], np.where(inside, d, np.inf))
    none = ~np.isfinite(cost).any(0)
    cost[:, none] = dist[:, none]
    owner = np.full(base.shape[:2], -1)
    owner[ys, xs] = len(slots) - 1 - np.argmin(cost[::-1], 0)
    return owner


def front_wins(base, owner, skeleton, slots):
    """Step 2."""
    seg = segments(skeleton)
    radius = {b["name"]: b.get("radius", 0) for b in skeleton["bones"]}
    opaque = base[..., 3] > 0
    h, w = opaque.shape
    ty, tx = np.nonzero(~np.pad(opaque, 1))
    ys, xs = np.nonzero(opaque)
    p = np.stack([xs, ys], 1).astype(float)
    cur = owner[ys, xs]
    for k, bones in enumerate(part_bones(slots)):
        lines = [(seg[n][0], seg[n][1], False) for n in bones]
        on = [(x, y) for a, b, _ in lines for x, y in np.rint([a + t * (b - a) for t in np.linspace(0, 1, 9)]).astype(int)
              if 0 <= x < w and 0 <= y < h and opaque[y, x]]
        thick = [np.hypot(tx - 1 - x, ty - 1 - y).min() for x, y in on]
        r = float(np.percentile(thick, DEPTH_Q)) if thick else max(radius[n] for n in bones)
        cover = np.zeros(len(p), bool)
        for line in lines:
            d, inside = along(p, *line)
            cover |= inside & (d <= r)
        cur = np.where(cover & (k > cur), k, cur)
    owner[ys, xs] = cur


def joined(skeleton, slots):
    """Pairs of part indices that meet at a joint (a bone in one, its parent bone in the other)."""
    of = {n: i for i, bones in enumerate(part_bones(slots)) for n in bones}
    return {frozenset((of[b["name"]], of[b["parent"]])) for b in skeleton["bones"]
            if b["parent"] and b["name"] in of and b["parent"] in of and of[b["name"]] != of[b["parent"]]}


def core(skeleton, slots, shape):
    """Per part, the pixels its bone lines run over: no small piece holding them is voted away or merged."""
    seg = segments(skeleton)
    h, w = shape
    out = np.zeros((len(slots), h, w), bool)
    for i, bones in enumerate(part_bones(slots)):
        for a, b, _ in (seg[n] for n in bones):
            for x, y in np.rint([a + t * (b - a) for t in np.linspace(0, 1, 2 * int(np.hypot(*(b - a))) + 2)]).astype(int):
                out[i, min(max(y, 0), h - 1), min(max(x, 0), w - 1)] = True
    return out


def vote(owner, mat, is_line, pairs, keep):
    """Step 3. keep: core(). A small piece is also at most VOTE_SHARE of its own part."""
    total = np.bincount(owner[owner >= 0], minlength=len(keep))
    for m in sorted(set(mat[(owner >= 0) & ~is_line].tolist())):
        regions, n = label((mat == m) & ~is_line & (owner >= 0), N4)
        for k in range(n):
            reg = regions == k
            ids = np.unique(owner[reg])
            if len(ids) < 2:
                continue
            for i in ids:
                pieces, pn = label(reg & (owner == i), N4)
                for q in range(pn):
                    piece = pieces == q
                    ring = grow(piece, N4) & ~piece & reg & (owner != i)
                    if not ring.any():
                        continue
                    around, count = np.unique(owner[ring], return_counts=True)
                    to, size = int(around[np.argmax(count)]), int(piece.sum())
                    small = size <= min(VOTE_PX, VOTE_SHARE * reg.sum(), VOTE_SHARE * total[i])
                    if size <= SLIVER_PX or (small and frozenset((int(i), to)) not in pairs and not (piece & keep[i]).any()):
                        owner[piece] = to


def claim(owner, edits, slots, step="06-parts"):
    """Step 4: the claimed pixels."""
    index = {s["part"]: i for i, s in enumerate(slots)}
    h, w = owner.shape
    locked = np.zeros((h, w), bool)
    for e in edits:
        if e.get("part") not in index or ("box" in e and e.get("from") not in index):
            sys.exit(f"{step}/edits.json: unknown part in {e}")
        cells = np.zeros((h, w), bool)
        if "box" in e:
            x0, y0, x1, y1 = e["box"]
            cells[max(0, y0):y1 + 1, max(0, x0):x1 + 1] = True
            cells &= owner == index[e["from"]]
        for x, y in e.get("cells", []):
            if not (0 <= x < w and 0 <= y < h) or owner[y, x] < 0:
                sys.exit(f"{step}/edits.json: ({x}, {y}) is not on the drawing")
            cells[y, x] = True
        owner[cells] = index[e["part"]]
        locked |= cells
    return locked


def outline_follows(owner, is_line, locked):
    """Step 5, outline."""
    fill = (owner >= 0) & ~is_line
    h, w = owner.shape
    new = owner.copy()
    for y, x in zip(*np.nonzero(is_line & ~locked)):
        for conn in (N4, DIAG):
            parts = [owner[y + dy, x + dx] for dy, dx in conn if 0 <= y + dy < h and 0 <= x + dx < w and fill[y + dy, x + dx]]
            if parts:
                new[y, x] = max(parts)
                break
    owner[:] = new


def islands(owner, n, locked, keep):
    """Step 5, islands. keep: core()."""
    for i in range(n):
        lab, k = label(owner == i, N8)
        if k < 2:
            continue
        sizes = np.bincount(lab[lab >= 0])
        for j in range(k):
            piece = (lab == j) & ~locked
            ring = grow(piece) & ~piece & (owner >= 0) & (owner != i)
            if j == np.argmax(sizes) or sizes[j] > ISLAND_PX or not ring.any() or (piece & keep[i]).any():
                continue
            ids, count = np.unique(owner[ring], return_counts=True)
            owner[piece] = ids[np.argmax(count)]


def joints_of(skeleton, bone):
    pts = [b["pivot"] for b in skeleton["bones"] if b["name"] == bone or b["parent"] == bone]
    pts += [c["end"] for c in skeleton["ik"].values() if c["bones"][1] == bone]
    return pts


def underfill(base, owner, skeleton, slots, is_line):
    """Step 6: {part index: [(y, x, rgb)]}."""
    h, w = owner.shape
    yy, xx = np.mgrid[0:h, 0:w]
    free = ~np.isin(owner, held(skeleton, slots))
    extra = {}
    for i, bones in enumerate(part_bones(slots)):
        mask = owner == i
        if not mask.any():
            continue
        zone = np.zeros((h, w), bool)
        for jx, jy in (p for n in bones for p in joints_of(skeleton, n)):
            zone |= np.hypot(xx - jx, yy - jy) <= UNDERFILL_R
        grown = mask.copy()
        for _ in range(UNDERFILL_PX):
            grown |= grow(grown) & (owner > i) & free & zone
        oy, ox = np.nonzero(mask & ~is_line if (mask & ~is_line).any() else mask)
        extra[i] = []
        for y, x in zip(*np.nonzero(grown & ~mask)):
            j = int(np.argmin(np.abs(oy - y) + np.abs(ox - x)))
            extra[i].append((y, x, base[oy[j], ox[j], :3]))
    return extra


def cut(d, out, skeleton, colors, line, mats, edits):
    base = load_rgba(d / "04-touch" / "base.png")
    sym = dict(zip(colors, SYMBOLS))
    used = {f"#{r:02x}{g:02x}{b:02x}" for r, g, b in base[base[..., 3] > 0][:, :3]}
    if used - set(colors):
        sys.exit(f"04-touch/base.png has colours outside the palette: {sorted(used - set(colors))}")
    slots = [s for s in skeleton["slots"] if s["part"]]
    is_line = line_mask(base, line)
    owner = nearest_bone(base, skeleton, slots)
    front_wins(base, owner, skeleton, slots)
    keep = core(skeleton, slots, owner.shape)
    vote(owner, materials(base, mats), is_line, joined(skeleton, slots), keep)
    locked = claim(owner, edits, slots, out.name)
    outline_follows(owner, is_line, locked)
    islands(owner, len(slots), locked, keep)
    extra = underfill(base, owner, skeleton, slots, is_line)
    for sub, pattern in (("parts", "*.json"), ("layers", "*.png"), ("review", "*-4x.png")):
        (out / sub).mkdir(parents=True, exist_ok=True)
        for f in (out / sub).glob(pattern):
            f.unlink()
    for i, s in enumerate(slots):
        img = np.where((owner == i)[..., None], base, 0).astype(np.uint8)
        for y, x, c in extra.get(i, []):
            img[y, x] = (*c, 255)
        ys, xs = np.nonzero(img[..., 3])
        part = {"at": [0, 0], "rows": ["."]}
        if len(ys):
            box = img[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
            rows = ["".join(sym[f"#{px[0]:02x}{px[1]:02x}{px[2]:02x}"] if px[3] else "." for px in r) for r in box]
            part = {"at": [int(xs.min()), int(ys.min())], "rows": rows}
        (out / "parts" / f"{s['part']}.json").write_text(json.dumps(part, indent=1) + "\n", encoding="utf-8")
    rig = {**skeleton, "edits": edits, "base": "../04-touch/base.png",
           "symbols": {".": None, **{v: k for k, v in sym.items()}}}
    status.write_json_atomic(out / "rig.json", rig)


def depth(mask, cap):
    """4-neighbour erosion steps each pixel survives, up to cap (0 outside the mask)."""
    out, m = np.zeros(mask.shape), mask.copy()
    for _ in range(cap):
        out += m
        p = np.pad(m, 1)
        m = m & p[:-2, 1:-1] & p[2:, 1:-1] & p[1:-1, :-2] & p[1:-1, 2:]
    return out


def propose(base, sk, line, mats):
    """{pivots, ends, tips}: the stick figure's joints snapped to the drawing. Tree DP over candidate pixels near each
    joint: a bone line should run inside the fill, keep about its length and direction and stay on the drawing; the
    head's joint sits under the region that reaches the top, a weapon's joint at the grip of the biggest piece of one
    material beyond the hand. Near and centre bones first, then far bones on the pixels near limbs did not take."""
    h, w = base.shape[:2]
    opaque = base[..., 3] > 0
    is_line = line_mask(base, line)
    field, field_bin = depth(opaque & ~is_line, 3), (opaque & ~is_line) * 3.0
    reach, sigma = max(4, round(PROPOSE_R * sk["height"])), PROPOSE_SIGMA * sk["height"]
    seg = segments(sk)
    bones = {b["name"]: b for b in sk["bones"]}
    kids = {n: [c["name"] for c in sk["bones"] if c["parent"] == n] for n in bones}
    lower = {c["bones"][1] for c in sk["ik"].values()}
    slots = [s for s in sk["slots"] if s["part"]]
    held_bones = {n for i in held(sk, slots) for n in part_bones(slots)[i]}
    # one node per pixel joint: a girdle is its only child's joint, an IK end its lower bone's child's joint
    alias = {n: kids[n][0] for n, b in bones.items() if len(kids[n]) == 1 and bones[kids[n][0]]["pivot"] == b["pivot"]}
    alias.update({f"{k}.end": x for k, c in sk["ik"].items() for x in kids[c["bones"][1]][:1] if bones[x]["pivot"] == c["end"]})

    def node(n):
        return node(alias[n]) if n in alias else n
    leaves = [n for n in bones if not kids[n] and n not in lower]
    prior = {n: b["pivot"] for n, b in bones.items() if node(n) == n}
    prior.update({f"{k}.end": c["end"] for k, c in sk["ik"].items() if node(f"{k}.end") == f"{k}.end"})
    prior.update({f"{n}.tip": np.rint(seg[n][1]).astype(int).tolist() for n in leaves})
    bone_of = {j: j.split(".")[0] if j.split(".")[0] in bones else sk["ik"][j.split(".")[0]]["bones"][1] for j in prior}
    side = {}
    for n, b in bones.items():
        side[n] = "far" if "_far" in n else "near" if "_near" in n else side.get(b["parent"], "centre")
    edges = [(node(b["parent"]), node(n), "seg" if kids[b["parent"]][0] == n else "spring")
             for n, b in bones.items() if b["parent"] and node(b["parent"]) != node(n)]
    edges += [(node(c["bones"][1]), f"{k}.end", "seg") for k, c in sk["ik"].items() if f"{k}.end" in prior]
    edges += [(n, f"{n}.tip", "seg") for n in leaves]
    ys, xs = np.nonzero(opaque)
    pix = np.stack([xs, ys], 1)
    cand = {}
    for j, q in prior.items():
        near = pix[np.hypot(*(pix - q).T) <= reach]
        cand[j] = near if len(near) else np.array([q])
    unary = {j: (np.hypot(*(cand[j] - prior[j]).T) / sigma) ** 2 for j in prior}
    mat = materials(base, mats)
    pieces = [label((mat == m) & ~is_line, N4) for m in set(mat[opaque & ~is_line].tolist())]
    if "head" in prior:   # the head's joint under the pieces that reach the top fifth of the figure
        top, bottom = ys.min(), ys.max()
        region = np.zeros((h, w), bool)
        for lab, _ in pieces:
            region |= np.isin(lab, [v for v in np.unique(lab[top:top + int(0.2 * (bottom - top)) + 1]) if v >= 0])
        under = np.array([np.nonzero(region[:, x])[0].max() if region[:, x].any() else 0 for x in range(w)])
        c = cand["head"]
        unary["head"] = unary["head"] + 2.0 * np.abs(c[:, 1] - under[c[:, 0]])
    for n in (n for n in held_bones if n in prior and bones[n]["parent"] not in held_bones):
        hand, (a, b, _) = np.array(prior[n], float), seg[n]
        way = (b - a) / max(1e-9, float(np.hypot(*(b - a))))
        best = None
        for lab, k in pieces:
            for v in range(k):
                py, px = np.nonzero(lab == v)
                beyond = len(py) >= 12 and ((np.stack([px, py], 1) - hand) @ way > 0).mean() > 0.8
                if beyond and (best is None or len(py) > len(best[0])):
                    best = (py, px)
        if best:
            i = int(np.argmin(np.hypot(best[1] - hand[0], best[0] - hand[1])))
            unary[n] = unary[n] + np.hypot(cand[n][:, 0] - best[1][i], cand[n][:, 1] - best[0][i])

    def pair(pn, cn, kind, C, used):
        a, b = C[pn].astype(float), C[cn].astype(float)
        v0 = np.subtract(prior[cn], prior[pn], dtype=float)
        L0 = float(np.hypot(*v0))
        dx, dy = b[None, :, 0] - a[:, None, 0], b[None, :, 1] - a[:, None, 1]
        if kind == "spring":
            return 0.5 * ((dx - v0[0]) ** 2 + (dy - v0[1]) ** 2) / sigma ** 2
        f = field_bin if bone_of[pn] in held_bones or bone_of[cn] in held_bones else field
        inside, bad = np.zeros(dx.shape), np.zeros(dx.shape)
        for s in np.linspace(0, 1, 9):
            X = np.rint(a[:, None, 0] + s * dx).astype(int).clip(0, w - 1)
            Y = np.rint(a[:, None, 1] + s * dy).astype(int).clip(0, h - 1)
            inside += f[Y, X]
            bad += ~opaque[Y, X] * 10.0 + used[Y, X] * 3.0
        L = np.hypot(dx, dy)
        cost = (-3.0 * inside + bad) / 9 + 2.0 * ((L - L0) / max(L0, 3.0)) ** 2
        if L0 >= 2:
            cost += 4.0 * (1 - (dx * v0[0] + dy * v0[1]) / np.maximum(L, 1e-6) / L0)
        return cost

    def solve(fixed, used, only):
        C = {j: np.array([fixed[j]]) if j in fixed else cand[j] for j in only}
        U = {j: np.zeros(1) if j in fixed else unary[j] for j in only}
        tree = {}
        for pn, cn, kind in edges:
            if pn in only and cn in only:
                tree.setdefault(pn, []).append((cn, kind))
        msg, best = {}, {}

        def up(j):
            total = U[j].copy()
            for c, kind in tree.get(j, []):
                up(c)
                M = pair(j, c, kind, C, used) + msg[c][None, :]
                best[c] = M.argmin(1)
                total += M.min(1)
            msg[j] = total
        root = next(j for j in only if not any(cn == j for pn, cn, _ in edges if pn in only))
        up(root)
        pick, stack = {root: int(msg[root].argmin())}, [root]
        while stack:
            j = stack.pop()
            for c, _ in tree.get(j, []):
                pick[c] = int(best[c][pick[j]])
                stack.append(c)
        return {j: [int(v) for v in C[j][pick[j]]] for j in pick}

    first = solve({}, np.zeros((h, w)), {j for j in prior if side[bone_of[j]] != "far"})
    yy, xx = np.mgrid[0:h, 0:w]
    used = np.zeros((h, w))
    for pn, cn, kind in edges:
        if kind == "seg" and side[bone_of[cn]] == "near" and pn in first and cn in first:
            a, b = np.array(first[pn], float), np.array(first[cn], float)
            d = b - a
            t = np.clip(((xx - a[0]) * d[0] + (yy - a[1]) * d[1]) / max(d @ d, 1e-9), 0, 1)
            used = np.maximum(used, np.hypot(xx - a[0] - t * d[0], yy - a[1] - t * d[1]) <= 2.0)
    centre = {j: p for j, p in first.items() if side[bone_of[j]] == "centre"}
    got = {**first, **solve(centre, used, {j for j in prior if side[bone_of[j]] != "near"})}
    return {"pivots": {n: got[node(n)] for n in bones}, "ends": {k: got[node(f"{k}.end")] for k in sk["ik"]},
            "tips": {n: got[f"{n}.tip"] for n in leaves}}


def joints_image(base, skeleton, k, grid=False):
    """The drawing at k x on LIGHT with the bones as lines and the joints as dots; with grid, a line every 5 cells."""
    h, w = base.shape[:2]
    tile = Image.new("RGBA", (w, h), LIGHT)
    tile.alpha_composite(Image.fromarray(base))
    big = tile.resize((w * k, h * k), Image.NEAREST)
    draw = ImageDraw.Draw(big)
    c = lambda p: (p[0] * k + k / 2, p[1] * k + k / 2)  # noqa: E731
    if grid:
        for i in range(0, max(w, h), 5):
            draw.line([(i * k, 0), (i * k, h * k)], fill=(120, 120, 120, 255))
            draw.line([(0, i * k), (w * k, i * k)], fill=(120, 120, 120, 255))
            draw.text((i * k + 2, 2), str(i), fill=(0, 0, 0, 255))
            draw.text((2, i * k + 2), str(i), fill=(0, 0, 0, 255))
    piv = {b["name"]: b["pivot"] for b in skeleton["bones"]}
    lines = [(piv[b["parent"]], b["pivot"]) for b in skeleton["bones"] if b["parent"]]
    lines += [(piv[ch["bones"][1]], ch["end"]) for ch in skeleton["ik"].values()]
    lines += [(piv[n], p) for n, p in skeleton.get("tips", {}).items()]
    for a, b in lines:
        draw.line([c(a), c(b)], fill=BONE, width=max(1, k // 4))
    for name, p in joint_points(skeleton).items():
        x, y = c(p)
        draw.ellipse([x - k / 3, y - k / 3, x + k / 3, y + k / 3], fill=JOINT)
        if grid:
            draw.text((x + k / 2, y - k / 2), name, fill=JOINT)
    return big


def on_canvas(part, canvas):
    w, h = canvas
    out = np.zeros((h, w, 4), np.uint8)
    ys, xs = np.nonzero(part["img"][..., 3])
    X, Y = xs + part["at"][0], ys + part["at"][1]
    ok = (X >= 0) & (X < w) & (Y >= 0) & (Y < h)
    out[Y[ok], X[ok]] = part["img"][ys[ok], xs[ok]]
    return out


def differ(a, b):
    """Pixels whose alpha or (where both are opaque) colour differ."""
    oa, ob = a[..., 3] > 0, b[..., 3] > 0
    return int(((oa != ob) | (oa & ob & (a[..., :3] != b[..., :3]).any(-1))).sum())


def stack(images, hide=None):
    """The parts drawn back to front, part hide left out."""
    out = np.zeros_like(images[0])
    for i, img in enumerate(images):
        if i != hide:
            out[img[..., 3] > 0] = img[img[..., 3] > 0]
    return out


def fragments(img, line):
    """Pixels that look like crumbs: pieces of CRUMB_PX or less, fill cut into pieces that small, outline with no fill
    within 2 px (a line left around nothing; the middle of a 3 px dark band is not one)."""
    opaque = img[..., 3] > 0
    is_line = line_mask(img, line)
    fill = opaque & ~is_line
    return small_pieces(opaque, CRUMB_PX) | small_pieces(fill, CRUMB_PX) | (is_line & ~grow(grow(fill)))


def crumbs(images, line):
    """[pixels that become crumbs when part i is hidden]."""
    whole = fragments(stack(images), line)
    return [fragments(stack(images, i), line) & ~whole for i in range(len(images))]


def tile(img, box, k, marks=None):
    x0, y0, x1, y1 = box
    t = Image.new("RGBA", (x1 - x0, y1 - y0), LIGHT)
    t.alpha_composite(Image.fromarray(np.ascontiguousarray(img[y0:y1, x0:x1])))
    t = t.resize(((x1 - x0) * k, (y1 - y0) * k), Image.NEAREST)
    if marks is None:
        return t
    draw = ImageDraw.Draw(t)
    for y, x in zip(*np.nonzero(marks[y0:y1, x0:x1])):
        draw.rectangle([x * k, y * k, x * k + k - 1, y * k + k - 1], outline=CRUMB, width=max(1, k // 3))
    return t


def parts_sheet(images, names, lost, path, k=3, cols=7):
    """Per part: the part alone over the figure with it hidden (crumbs outlined in magenta)."""
    m = stack(images)[..., 3] > 0
    ys, xs = np.nonzero(m)
    h, w = m.shape
    box = (max(0, xs.min() - 2), max(0, ys.min() - 2), min(w, xs.max() + 3), min(h, ys.max() + 3))
    tw, th = (box[2] - box[0]) * k, (box[3] - box[1]) * k
    rows = -(-len(images) // cols)
    sheet = Image.new("RGBA", (min(cols, len(images)) * (tw + 6) + 6, rows * (2 * th + 22) + 6), (255, 255, 255, 255))
    draw = ImageDraw.Draw(sheet)
    for i, (img, name) in enumerate(zip(images, names)):
        x, y = 6 + (i % cols) * (tw + 6), 6 + (i // cols) * (2 * th + 22)
        draw.text((x, y), f"{name}  crumbs {int(lost[i].sum())}", fill=(0, 0, 0, 255))
        sheet.paste(tile(img, box, k), (x, y + 14))
        sheet.paste(tile(stack(images, i), box, k, lost[i]), (x, y + 16 + th))
    sheet.save(path)


def stand(rig, parts, rest, setup, path):
    """The setup pose and every bone turned to its rest angle, feet back on the ground, at 4x: (pieces, clipped px)."""
    pose = rig2d.toward(rig, rest["pivots"], rest["ends"])
    w, h = rig["canvas"]
    tall = rig2d.compose({**rig, "canvas": [w, 2 * h]}, parts, pose)[0]   # straight legs may reach below the canvas
    rows = np.nonzero(tall[..., 3].any(1))[0]
    root = next(b["name"] for b in rig["bones"] if b["parent"] is None)
    pose["move"] = {root: np.array([0.0, rig["ground_y"] - (rows.max() if len(rows) else rig["ground_y"])])}
    body, _, clipped = rig2d.compose(rig, parts, pose)
    rig2d.sheet([setup, body], path, 4)
    return rig2d.stats(body)["pieces"], clipped


def aseprite(file, canvas, colors, layers):
    """Build the .aseprite with parts.lua, then flatten it with the CLI: (flattened image, error)."""
    import aseprite_io
    try:
        aseprite_io.build_layers(file, canvas, colors, layers)
        return aseprite_io.export(file), None
    except (OSError, subprocess.SubprocessError) as e:
        return None, str(e)


def run(d, recut=False, joints=False, proposal=False):
    d = Path(d)
    try:
        _, spec, sent, progress, _ = status.load(d)
    except status.Stop as e:
        sys.exit(str(e))
    if "05-joints" not in progress["steps"]:
        sys.exit("부위 없이 요청한 캐릭터라 관절과 부위 단계가 없습니다. 픽셀 그림을 확정하면 끝납니다.")
    step = "05-joints" if joints or proposal else "06-parts"
    fit_step = "05-joints"
    out = d / step
    if progress["steps"]["04-touch"]["state"] != "done":
        sys.exit("픽셀 그림을 앱에서 확정한 뒤 관절과 부위를 만듭니다.")
    if step == "06-parts" and (progress["steps"]["05-joints"]["state"] != "done" or not (d / fit_step / "fit.json").exists()):
        sys.exit("관절을 앱에서 확정한 뒤 부위를 자릅니다.")
    ase, rec = d / "04-touch" / "base.aseprite", d / "04-touch" / "touch.json"
    if ase.exists() and rec.exists() and status.sha256(ase) != read(rec, {}).get("aseprite"):
        sys.exit("확정한 픽셀 그림이 바뀌었습니다. 앱에서 픽셀 그림을 다시 요청합니다. 관절과 부위 단계에서는 기준 그림을 고치지 않습니다.")
    colors = spec["criteria"]["palette"]["colors"]
    line = darkest(colors) if spec["criteria"]["outline"] == "darkest" else None
    if proposal:
        if (out / "fit.json").exists():
            print(f"{out / 'fit.json'} already exists: left as it is")
            return 0
        out.mkdir(parents=True, exist_ok=True)
        fit = propose(load_rgba(d / "04-touch" / "base.png"), sent, line, material.load(d, spec))
        (out / "fit.json").write_text(json.dumps(fit, indent=1) + "\n", encoding="utf-8")
        print(out / "fit.json")
        return 0
    skeleton = fitted(d, sent, fit_step)
    if joints:
        (out / "review").mkdir(parents=True, exist_ok=True)
        joints_image(load_rgba(d / "04-touch" / "base.png"), skeleton, 8, grid=True).save(out / "review" / "joints-8x.png")
        print(out / "review" / "joints-8x.png")
        return 0
    edits = read(out / "edits.json", [])
    if recut or not (out / "rig.json").exists():
        cut(d, out, skeleton, colors, line, material.load(d, spec), edits)
    rig, parts = rig2d.load(out)
    if joint_points(rig) != joint_points(skeleton) or rig.get("edits", []) != edits:
        sys.exit(f"{fit_step}/fit.json or {step}/edits.json changed after the cut: run again with --recut")
    canvas = rig["canvas"]
    base = load_rgba(d / "04-touch" / "base.png")
    body = rig2d.compose(rig, parts, rig2d.SETUP)[0]
    Image.fromarray(body).save(out / "recompose.png")
    slots = [s for s in rig["slots"] if s["part"]]
    names = [s["part"] for s in slots]
    images = [on_canvas(parts[n], canvas) for n in names]
    for sub in ("layers", "review"):
        (out / sub).mkdir(exist_ok=True)
    layers = []
    for n, img in zip(names, images):
        Image.fromarray(img).save(out / "layers" / f"{n}.png")
        layers.append((f"{n}.base", out / "layers" / f"{n}.png"))
        t = Image.new("RGBA", tuple(canvas), LIGHT)
        t.alpha_composite(Image.fromarray(img))
        t.resize((canvas[0] * 4, canvas[1] * 4), Image.NEAREST).save(out / "review" / f"{n}-4x.png")
    top = np.full(body.shape[:2], -1)
    for i, img in enumerate(images):
        top[img[..., 3] > 0] = i
    hidden = [n for i, n in enumerate(names) if ((images[i][..., 3] > 0) & (top != i)).any()]
    pivots = {b["name"]: b["pivot"] for b in rig["bones"]}
    off = [f"{s['bone']} ({pivots[s['bone']][0]}, {pivots[s['bone']][1]})" for s in slots
           if not base[max(0, pivots[s["bone"]][1] - 1):pivots[s["bone"]][1] + 2,
                       max(0, pivots[s["bone"]][0] - 1):pivots[s["bone"]][0] + 2, 3].any()]
    joints_image(base, rig, 4).save(out / "review" / "joints-4x.png")
    connections, misassigned = part_checks.check(rig, names, images, material.load(d, spec), out / "review", line)
    failed_joints = [j["joint"] for j in connections if not j["ok"]]
    warnings = sum(j["severity"] == "warning" for j in connections)
    suspect_counts = {n: sum(len(s["cells"]) for s in misassigned if s["part"] == n) for n in names}
    was = joint_points(sent)
    moved = {n: float(np.hypot(p[0] - was[n][0], p[1] - was[n][1])) for n, p in joint_points(rig).items() if n in was}
    moved = {n: m for n, m in moved.items() if m}
    far = max(moved, key=moved.get) if moved else None
    lost = crumbs(images, line)
    parts_sheet(images, names, lost, out / "review" / "parts-sheet.png")
    lost_by = {n: int(m.sum()) for n, m in zip(names, lost) if m.any()}
    seen = [(int((top == i).sum()), int((top == i).any(1).sum())) for i in range(len(names))]
    tiny = [f"{n} {px}칸 {rows}줄" for n, (px, rows) in zip(names, seen) if px < TINY_PX or rows < TINY_ROWS]
    # A part with no cell at all lost them to its neighbour, e.g. a foot after the 관절 stage joined the bone above it
    # into the shin (2026-11-18 mouse_2): the slot is there but cannot be posed.
    empty = [n for n, img in zip(names, images) if not img[..., 3].any()]
    seg = segments(rig)
    on_own = {}
    for i, bones in enumerate(part_bones(slots)):
        pts = [a + t * (b - a) for a, b, _ in (seg[n] for n in bones) if np.hypot(*(b - a)) >= 1 for t in np.linspace(0, 1, 11)]
        hits = [0 <= x < canvas[0] and 0 <= y < canvas[1] and images[i][y, x, 3] > 0 for x, y in np.rint(pts).astype(int)]
        on_own[names[i]] = float(np.mean(hits)) if hits else 1.0
    astray = [f"{n} {v:.0%}" for n, v in on_own.items() if v < BONE_ON]
    rest = sent.get("rest")
    standing = stand(rig, parts, rest, body, out / "review" / "stand-4x.png") if rest else None
    diff = differ(body, base)
    flat, err = aseprite(out / f"{rig['char']}.aseprite", canvas, colors, layers)
    # 2026-11-18: parts are for posing the same asset later (then a new image request), not a rotation rig. Only the
    # picture itself must hold (recompose, crumbs, aseprite); rotation, suspect cells, small pieces, bone lines and the
    # rest pose only inform: ok stays true and severity is "warning" when there is something to look at.
    def inform(fine):
        return {"ok": True, "severity": "pass" if fine else "warning"}

    checks = [
        {"id": "recompose", "ok": diff == 0, "detail": f"기준 그림과 차이 {diff}px"},
        {"id": "joints", **inform(not off and not failed_joints and not warnings), "angle": part_checks.QUALITY_LIMITS["angle"],
         "detail": f"±{part_checks.QUALITY_LIMITS['angle']}° 연결 검사 {len(connections)}개, 실패 {len(failed_joints)}개, 주의 {warnings}개" +
         (f", 그림 밖 관절: {', '.join(off)}" if off else ""), "joints": connections, "offPicture": off},
        {"id": "misassigned", **inform(not misassigned),
         "detail": "잘못 배정 의심: " + (", ".join(f"{n} {c}칸" for n, c in suspect_counts.items() if c) or "없음"),
         "parts": suspect_counts, "suspects": misassigned},
        {"id": "hidden", "ok": True, "detail": f"가려진 곳 채움: {', '.join(hidden) or '없음'}"},
        {"id": "fit", "ok": True, "detail": f"관절 {len(moved)}개를 그림에 맞춤" + (f", 가장 많이 옮긴 것 {far} {moved[far]:.0f}칸" if far else "")},
        {"id": "crumbs", "ok": not lost_by, "detail": "부스러기 없음" if not lost_by else
         "부스러기: " + ", ".join(f"{n} 숨기면 {k}칸" for n, k in lost_by.items())},
        {"id": "emptyParts", **inform(not empty), "parts": empty,
         "detail": "빈 부위 없음" if not empty else f"빈 부위: {', '.join(empty)} (이웃 조각에 칸이 모두 들어감, 조각을 합친 뒤 생길 수 있음)"},
        {"id": "tinyParts", **inform(not tiny), "detail": f"부위 {len(names)}개, 작은 조각 없음" if not tiny else f"작은 조각: {', '.join(tiny)}"},
        {"id": "boneOnPart", **inform(not astray), "detail": "뼈 선이 모두 제 부위 위" if not astray else
         f"뼈 선이 제 부위 밖: {', '.join(astray)}"},
        {"id": "stand", **inform(standing == (1, 0)),   # made, one piece, nothing outside the canvas
         "detail": "skeleton.json에 rest가 없습니다" if standing is None else
         f"기본 자세 변환 점검: 조각 {standing[0]}개" + (f", 그림 밖 {standing[1]}px" if standing[1] else "")},
        {"id": "aseprite", "ok": flat is not None and differ(flat, base) == 0,
         "detail": f"Aseprite 합친 그림과 기준 그림 차이 {differ(flat, base)}px" if flat is not None else f"Aseprite 저장 실패: {err}"},
    ]
    status.write_json_atomic(out / "checks.json", checks)
    print(json.dumps({"checks": checks, "parts": names}, ensure_ascii=False, indent=1))
    return 0 if all(c["ok"] for c in checks) else 1


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("char_dir", type=Path)
    how = ap.add_mutually_exclusive_group()
    how.add_argument("--recut", action="store_true", help="cut again from 04-touch/base.png (drops edits to the parts' rows)")
    how.add_argument("--joints", action="store_true", help="only draw the joint review at 8x (05-joints/review/joints-8x.png)")
    how.add_argument("--propose", action="store_true", help="only write a first 05-joints/fit.json when there is none")
    a = ap.parse_args()
    sys.exit(run(a.char_dir, a.recut, a.joints, a.propose))
