"""05 관절 맞춤, 06 부위 나누기·저장: confirmed 04-touch/base.png -> one part per skeleton slot.

  python3 tools/make/split.py <char_dir> [--propose | --joints [<prefix>] | --recut | --fill-hidden | --draw-hidden [<min>] | --take-drawn <name>] [--look [codex|claude]]

--propose/--joints use 05-joints, cutting uses 06-parts (OUT below) and its <char>.aseprite. Only characters requested
with parts have these steps in their manifest. The stages never change 04-touch/base.* and require the preceding
confirmation. The old single 05-split step is retired: status.py refuses its manifests.

Joints: skeleton.json is the app's and never changes. image_gen follows the stick figure only loosely, so the agent
puts the joints on the confirmed drawing in 05-joints/fit.json: {"pivots": {bone: [x, y]}, "ends": {ik chain: [x, y]},
"tips": {bone: [x, y]}}, only the joints it moves. A tip is where an open bone (no child, no IK end: weapon, head,
foot) ends; without one the bone runs on in its parent's direction (a foot: forward, +x). A joint fit.json leaves out
whose only child sat on it in skeleton.json (a shoulder or hip girdle, 0 px long from the side) follows that child.
--propose writes a first fit.json when there is none: the stick figure's joints snapped to the drawing's limbs.
--joints draws the drawing at 8x with a cell grid and the fitted joints, a colour per limb and far limbs dashed
(05-joints/review/joints-8x.png; --joints <prefix> also those limbs alone at 16x, joints-<prefix>-16x.png), writes the
joint alerts to 05-joints/checks.json (joint_checks()) and does nothing else. A fit.json or edits.json changed after the cut needs --recut. A 04-touch/base.aseprite edited after touch.py
exported it (04-touch/touch.json) stops every run: request the pixel stage again.

The cut (first run, or --recut):
1. every opaque pixel goes to the nearest bone among the bones whose joints it lies between (else the nearest bone),
   ties to the part drawn later; bones join into parts by the slot's "bones";
2. the front part wins where parts overlap: a part takes from parts drawn before it the pixels its capsule covers
   (its bone lines + the limb's half thickness measured on the drawing); a limb in front of the torso also takes the
   torso's pixels within that half thickness of the joint it hangs from (a shoulder stone, a thigh from the hip);
3. a piece of one material inside another part's region of that material goes to that part when it is a sliver
   (SLIVER_PX or less), or when it is small (VOTE_PX, VOTE_SHARE of the region and of its part), the two parts do
   not meet at a joint and the piece holds none of its part's bone line;
4. OUT/edits.json, in order: [{"part": p, "cells": [[x, y], ...]} | {"part": p, "box": [x0, y0, x1, y1],
   "from": q}] (box corners included: q's pixels in it go to p); the later passes leave these pixels alone;
5. an outline pixel goes to the part whose fill it borders (4 sides first, then corners; the front-most of several);
   pieces of a part of ISLAND_PX or less, off its bone lines, join the part around them;
6. under-fill: each part grows UNDERFILL_PX around its joints under parts drawn later, never under a held part (all
   its bones without flesh, radius 0: the weapon), in the part's plain surface colour. The setup pose stays.
7. whole parts: every part takes the cells of its whole shape that parts drawn later hide (whole(): a limb the
   capsule of its bone with its own thickness, round ends under its neighbours; the torso, head and open ends their
   convex hull; not the weapon), the colours of the part's shown cells carried on (each hidden cell the most common
   colour of the nearest shown cells as deep inside the part, continued()) with the outline colour on the part's new
   edge. The setup pose stays. --fill-hidden does only this on the parts as they are (keeps rows the agent painted).
   --draw-hidden writes, for parts with many hidden cells, the picture the image model completes (OUT/draw/); after
   tools/make/gen.sh (or Codex's own image_gen), --take-drawn <name> lays the drawing over that part's hidden cells
   only when the shown cells come back as they are (take_drawn()), then checks and saves as below.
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
OUT/review/order.png (parts back to front), OUT/review/whole-4x.png (each part alone over the figure's shadow, cells
still missing from its whole shape in magenta), <char>.aseprite (RGB, one `<part>.base` layer per part, back to front)
and Aseprite's flattened image == base.
OUT/review/flex-4x.png shows every limb bent far on the whole figure (flex(); the "flex" check counts pieces, holes
and hidden fill shown per pose).
--look then shows the figure, review/whole-4x.png and the bent limbs to another model told only the part names, which
judges each part for anatomy and physics, twice apart (OUT/look.json; the "look" check warns about what both answers
name or one names as visible, and OUT/look-accepted.json does not let go, while the parts are unchanged).
Checks -> OUT/checks.json.
The status is the agent's: 05 and 06 are separate gates.
"""
import argparse
import hashlib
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
from model_review import run_review_command, validate_review_answer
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


def fitted(d, skeleton, fit_step="05-joints", fit=None):
    """skeleton with the joints from fit_step/fit.json (or the fit given) put on the drawing, and its tips."""
    fit = read(d / fit_step / "fit.json", {}) if fit is None else fit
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


def sides(skeleton):
    """{bone: "near" | "far" | "centre"}: the bone's "side" in skeleton.json ("center" = "centre"), else guessed from its
    name (_near, _far), else its parent's. A bone the user added (bone_1) has no side in its name."""
    out = {}
    for b in skeleton["bones"]:   # parents come first
        s = b.get("side")
        out[b["name"]] = ("centre" if s == "center" else s) if s else \
            "far" if "_far" in b["name"] else "near" if "_near" in b["name"] else out.get(b["parent"], "centre")
    return out


def is_group(bone, group):
    """The bone's "group" in skeleton.json is group; without one, guessed from the name (a head named head, a foot
    with foot in its name)."""
    if "group" in bone:
        return bone["group"] == group
    return bone["name"] == group if group == "head" else group in bone["name"]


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
        direction = np.array([1.0, 0.0]) if is_group(b, "foot") else back / np.hypot(*back) if back.any() else np.array([0.0, -1.0])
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
    """Step 2. A limb drawn in front of the root part (torso) also takes the root part's pixels within its half
    thickness of the joint where it hangs from it: the user put the shoulder stone on the arm and the thigh from the
    hip down (2026-11-21 rock golem, decisions d20, d22-d23), which the hand edits had to move."""
    seg = segments(skeleton)
    radius = {b["name"]: b.get("radius", 0) for b in skeleton["bones"]}
    of = {n: i for i, bones in enumerate(part_bones(slots)) for n in bones}
    parent = {b["name"]: b["parent"] for b in skeleton["bones"]}
    trunk = of.get(next(b["name"] for b in skeleton["bones"] if b["parent"] is None))
    skip = set(held(skeleton, slots))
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
        if trunk is not None and k > trunk and k not in skip:
            own = np.zeros((h, w), bool)
            own[ys[cur == k], xs[cur == k]] = True
            half = half_thickness(own, lines, r) if own.any() else r
            for n in bones:
                if parent[n] is not None and of.get(parent[n]) == trunk:
                    cover |= (np.hypot(*(p - seg[n][0]).T) <= half) & (cur == trunk)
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


def underfill(base, owner, skeleton, slots, line):
    """Step 6: {part index: [(y, x, rgb)]}, in the part's plain surface colour: the nearest own pixel's colour filled
    the golem's hip with a crack's dark brown, a dark lump under the waist when the leg lifts (2026-11-22)."""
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
        colour = surface(np.where(mask[..., None], base, 0).astype(np.uint8), line)[:3]
        extra[i] = [(y, x, colour) for y, x in zip(*np.nonzero(grown & ~mask))]
    return extra


def assign(base, skeleton, slots, line, mats, edits, step="06-parts"):
    """Steps 1-5: part index per pixel (-1 = transparent). bench_parts.py measures this against the confirmed parts."""
    is_line = line_mask(base, line)
    owner = nearest_bone(base, skeleton, slots)
    front_wins(base, owner, skeleton, slots)
    keep = core(skeleton, slots, owner.shape)
    vote(owner, materials(base, mats), is_line, joined(skeleton, slots), keep)
    locked = claim(owner, edits, slots, step)
    outline_follows(owner, is_line, locked)
    islands(owner, len(slots), locked, keep)
    return owner


def cut(d, out, skeleton, colors, line, mats, edits):
    base = load_rgba(d / "04-touch" / "base.png")
    sym = dict(zip(colors, SYMBOLS))
    used = {f"#{r:02x}{g:02x}{b:02x}" for r, g, b in base[base[..., 3] > 0][:, :3]}
    if used - set(colors):
        sys.exit(f"04-touch/base.png has colours outside the palette: {sorted(used - set(colors))}")
    slots = [s for s in skeleton["slots"] if s["part"]]
    owner = assign(base, skeleton, slots, line, mats, edits, out.name)
    extra = underfill(base, owner, skeleton, slots, line)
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
    side = sides(sk)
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
    heads = [n for n, b in bones.items() if n in prior and is_group(b, "head")
             and not (b["parent"] and is_group(bones[b["parent"]], "head"))]
    legs = [b["pivot"][1] for b in sk["bones"] if is_group(b, "leg")]
    for head in (n for n in heads if not any(y < bones[n]["pivot"][1] for y in legs)):
        # the head's joint under the pieces that reach the top fifth of the figure, unless the figure's legs rise
        # above its head (a spider's knees): then the top is not the head. A bat's wings may (2026-11-22).
        top, bottom = ys.min(), ys.max()
        region = np.zeros((h, w), bool)
        for lab, _ in pieces:
            region |= np.isin(lab, [v for v in np.unique(lab[top:top + int(0.2 * (bottom - top)) + 1]) if v >= 0])
        under = np.array([np.nonzero(region[:, x])[0].max() if region[:, x].any() else 0 for x in range(w)])
        c = cand[head]
        unary[head] = unary[head] + 2.0 * np.abs(c[:, 1] - under[c[:, 0]])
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


LIMB_COLOURS = [(230, 25, 75, 255), (60, 140, 40, 255), (0, 90, 220, 255), (245, 130, 0, 255), (145, 30, 180, 255),
                (0, 150, 150, 255), (200, 0, 200, 255), (130, 90, 0, 255), (90, 90, 90, 255), (220, 170, 0, 255)]


def limb_names(skeleton):
    """{bone: limb}: a near or far bone belongs to the limb of its topmost ancestor on the same side, named by the IK
    chain in that limb (else by that bone); centre bones are the "body"."""
    side = sides(skeleton)
    top = {}
    for b in skeleton["bones"]:   # parents come first
        n, p = b["name"], b["parent"]
        top[n] = "body" if side[n] == "centre" else top[p] if p and side[p] == side[n] else n
    chain = {top[c["bones"][0]]: k for k, c in reversed(list(skeleton["ik"].items()))}
    return {n: chain.get(t, t) for n, t in top.items()}


def dashed(draw, a, b, fill, width, dash):
    a, b = np.array(a, float), np.array(b, float)
    n = max(1, int(np.hypot(*(b - a)) // dash))
    for i in range(0, n, 2):
        draw.line([tuple(a + (b - a) * i / n), tuple(a + (b - a) * min(i + 1, n) / n)], fill=fill, width=width)


def joints_image(base, skeleton, k, grid=False, only=None):
    """The drawing at k x on LIGHT with the bones as lines and the joints as dots, a colour per limb, far limbs dashed;
    with grid, a line every 5 cells, the joint names and a legend. only: just the limbs with a bone whose name starts
    with it, cut out around their joints (None when no bone does)."""
    h, w = base.shape[:2]
    limb = limb_names(skeleton)
    side = sides(skeleton)
    order = list(dict.fromkeys(v for v in limb.values() if v != "body"))
    colour = {"body": BONE, **{n: LIMB_COLOURS[i % len(LIMB_COLOURS)] for i, n in enumerate(order)}}
    piv = {b["name"]: b["pivot"] for b in skeleton["bones"]}
    lines = [(b["name"], piv[b["parent"]], b["pivot"]) for b in skeleton["bones"] if b["parent"]]
    lines += [(ch["bones"][1], piv[ch["bones"][1]], ch["end"]) for ch in skeleton["ik"].values()]
    lines += [(n, piv[n], p) for n, p in skeleton.get("tips", {}).items()]
    owner = {**{b["name"]: b["name"] for b in skeleton["bones"]},
             **{k_: c["bones"][1] for k_, c in skeleton["ik"].items()}, **{f"{n}.tip": n for n in skeleton.get("tips", {})}}
    x0, y0, x1, y1 = 0, 0, w, h
    if only is not None:
        keep = {limb[n] for n in limb if n.startswith(only)}
        pts = [p for name, p in joint_points(skeleton).items() if limb[owner[name]] in keep]
        if not pts:
            return None
        xs, ys = [p[0] for p in pts], [p[1] for p in pts]
        x0, y0, x1, y1 = max(0, min(xs) - 6), max(0, min(ys) - 6), min(w, max(xs) + 7), min(h, max(ys) + 7)
        order = [n for n in order if n in keep]
    tile = Image.new("RGBA", (x1 - x0, y1 - y0), LIGHT)
    tile.alpha_composite(Image.fromarray(np.ascontiguousarray(base[y0:y1, x0:x1])))
    legend = 150 if grid else 0
    big = Image.new("RGBA", ((x1 - x0) * k + legend, (y1 - y0) * k), (255, 255, 255, 255))
    big.paste(tile.resize(((x1 - x0) * k, (y1 - y0) * k), Image.NEAREST), (0, 0))
    draw = ImageDraw.Draw(big)
    c = lambda p: ((p[0] - x0) * k + k / 2, (p[1] - y0) * k + k / 2)  # noqa: E731
    if grid:
        for i in range(0, max(w, h), 5):
            if x0 <= i < x1:
                draw.line([((i - x0) * k, 0), ((i - x0) * k, (y1 - y0) * k)], fill=(120, 120, 120, 255))
                draw.text(((i - x0) * k + 2, 2), str(i), fill=(0, 0, 0, 255))
            if y0 <= i < y1:
                draw.line([(0, (i - y0) * k), ((x1 - x0) * k, (i - y0) * k)], fill=(120, 120, 120, 255))
                draw.text((2, (i - y0) * k + 2), str(i), fill=(0, 0, 0, 255))
    for bone, a, b in lines:
        fill, width = colour[limb[bone]], max(1, k // 4)
        if side[bone] == "far":
            dashed(draw, c(a), c(b), fill, width, k)
        else:
            draw.line([c(a), c(b)], fill=fill, width=width)
    for name, p in joint_points(skeleton).items():
        x, y = c(p)
        draw.ellipse([x - k / 3, y - k / 3, x + k / 3, y + k / 3], fill=JOINT, outline=colour[limb[owner[name]]])
        if grid:
            draw.text((x + k / 2, y - k / 2), name, fill=colour[limb[owner[name]]])
    if grid:
        lx = (x1 - x0) * k + 8
        for i, n in enumerate(["body", *order]):
            far = any(side[b] == "far" for b, v in limb.items() if v == n)
            draw.rectangle([lx, 8 + i * 16, lx + 10, 18 + i * 16], fill=colour[n])
            draw.text((lx + 16, 7 + i * 16), n + (" (far, dashed)" if far else ""), fill=(0, 0, 0, 255))
    return big


JOINT_MIN_SIDE_PX = 40          # a part with fewer fill cells is left out of the sides check (a mouse's paws)
JOINT_LENGTH = (0.5, 2.0)       # a fitted bone this many times its skeleton.json length is worth a look
JOINT_SHARE = 0.5               # share of a bone line within 1 cell of another bone's line: one drawn limb for two


def joint_checks(base, skeleton, sent, line, mats):
    """05-joints/checks.json, every one an alert (ok true, severity warning when there is something to look at): the
    bone lines over the drawing, joints off the drawing, two bones of different parts along one drawn limb, a limb bone
    much longer or shorter than in skeleton.json against the drawing's scale (the median of all bones; a drawn tail or
    chest may differ from the stick figure, a knee on the foot is a mistake), and near/far pairs that disagree on which
    side is brighter. A joint
    mistake caught here costs less than one caught at the parts: asking for the joints again cuts the parts again."""
    h, w = base.shape[:2]
    opaque = base[..., 3] > 0
    seg, was = segments(skeleton), segments(sent)
    slots = [s for s in skeleton["slots"] if s["part"]]
    part_of = {n: s["part"] for s in slots for n in s.get("bones", [s["bone"]])}
    bones = {b["name"]: b for b in skeleton["bones"]}
    real = {n: (a, b) for n, (a, b, open_end) in seg.items() if not open_end and np.hypot(*(b - a)) >= 1}

    def points(a, b):
        return np.rint([a + t * (b - a) for t in np.linspace(0, 1, 11)]).astype(int)
    on = {}
    for n, (a, b) in real.items():
        hits = [0 <= x < w and 0 <= y < h and opaque[y, x] for x, y in points(a, b)]
        on[n] = float(np.mean(hits))
    astray = [f"{n} {v:.0%}" for n, v in on.items() if v < BONE_ON]
    off = [f"{n} ({p[0]}, {p[1]})" for n, p in joint_points(skeleton).items()
           if not opaque[max(0, p[1] - 1):p[1] + 2, max(0, p[0] - 1):p[0] + 2].any()]
    shared = []
    long_ = {n: ab for n, ab in real.items() if np.hypot(*(ab[1] - ab[0])) >= 3}
    for i, (n, (a, b)) in enumerate(long_.items()):
        for m, (c, e) in list(long_.items())[i + 1:]:
            if part_of.get(n) == part_of.get(m) or bones[n]["parent"] == m or bones[m]["parent"] == n:
                continue
            short, other = ((a, b), (c, e)) if np.hypot(*(b - a)) <= np.hypot(*(e - c)) else ((c, e), (a, b))
            share = float(np.mean(along(points(*short).astype(float), *other, False)[0] <= 1.0))
            if share >= JOINT_SHARE:
                shared.append(f"{n}·{m} {share:.0%}")
    ratio = {n: float(np.hypot(*(b - a)) / np.hypot(*(was[n][1] - was[n][0]))) for n, (a, b) in real.items()
             if not was[n][2] and np.hypot(*(was[n][1] - was[n][0])) >= 2}
    scale = float(np.median(list(ratio.values()))) if ratio else 1.0   # the drawing's size against the skeleton's
    side = sides(skeleton)
    lengths = [f"{n} {v / scale:.1f}배" for n, v in ratio.items()
               if side[n] != "centre" and not JOINT_LENGTH[0] <= v / scale <= JOINT_LENGTH[1]]
    pairs = sides_check(base, skeleton, slots, line, mats)
    crossed = [p for p in pairs if p["odd"]]

    def inform(fine):
        return {"ok": True, "severity": "pass" if fine else "warning"}
    return [
        {"id": "boneOnFill", **inform(not astray), "bones": on,
         "detail": "뼈 선이 모두 그림 위" if not astray else f"뼈 선이 그림 밖: {', '.join(astray)}"},
        {"id": "offPicture", **inform(not off), "joints": off,
         "detail": "그림 밖 관절 없음" if not off else f"그림 밖 관절: {', '.join(off)}"},
        {"id": "sharedLine", **inform(not shared), "pairs": shared,
         "detail": "뼈가 서로 다른 팔다리 위" if not shared else
         f"두 뼈가 한 팔다리 위(그림의 한 팔다리에 두 뼈를 붙였는지 봅니다): {', '.join(shared)}"},
        {"id": "boneLength", **inform(not lengths), "bones": lengths,
         "detail": "팔다리 뼈 길이가 뼈대의 0.5~2배 안(그림 크기에 맞춰 견줌)" if not lengths else
         f"뼈대와 길이가 많이 다른 팔다리 뼈(그림 크기에 맞춰 견줌): {', '.join(lengths)}"},
        {"id": "sides", **inform(not crossed), "pairs": pairs,
         "detail": "비교할 쌍 없음(부위가 작음)" if not pairs else "가까운 쪽·먼 쪽 밝기 방향이 모든 쌍에서 같음" if not crossed else
         "다른 쌍과 밝기 방향이 엇갈림(앞뒤가 바뀌었는지 그림으로 봅니다): " +
         ", ".join(f"{p['near']} {p['nearLum']:.0f} 대 {p['far']} {p['farLum']:.0f}" for p in crossed)},
    ]


def sides_check(base, skeleton, slots, line, mats):
    """Near/far part pairs (names with _near and _far) cut with these joints, both with JOINT_MIN_SIDE_PX fill cells
    or more: mean brightness of the fill they show, and odd when the pair's brighter side differs from most pairs'
    (a tie: the pairs whose far side is brighter). Brightness alone cannot tell near from far (a mouse's small paws
    disagree), but a character whose pairs disagree has a pair the wrong way round (2026-11-21 rock golem arms)."""
    owner = assign(base, skeleton, slots, line, mats, [], "05-joints")
    fill = (owner >= 0) & ~line_mask(base, line)
    lum = base[..., :3].astype(float) @ np.array([0.2126, 0.7152, 0.0722])
    names = [s["part"] for s in slots]
    pairs = []
    for i, n in enumerate(names):
        if "_near" not in n or n.replace("_near", "_far") not in names:
            continue
        j = names.index(n.replace("_near", "_far"))
        a, b = fill & (owner == i), fill & (owner == j)
        if a.sum() >= JOINT_MIN_SIDE_PX and b.sum() >= JOINT_MIN_SIDE_PX:
            pairs.append({"near": n, "far": names[j], "nearLum": round(float(lum[a].mean()), 1),
                          "farLum": round(float(lum[b].mean()), 1), "nearCells": int(a.sum()), "farCells": int(b.sum())})
    brighter = [p["nearLum"] > p["farLum"] for p in pairs]
    most = sum(brighter) * 2 >= len(brighter)
    for p, near in zip(pairs, brighter):
        p["odd"] = near != most
    return pairs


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


HIDDEN_PX = 6     # a hidden fill piece this small is left out (alone it shows as loose outline dots); also the alert
EDGE_Q = 90       # percentile of a part's cells' distance to its bone lines = its half thickness


def hull(mask):
    """Cells inside the convex hull of the mask's cells, edges included. Measured on cell positions, not corners, so
    the hull of a filled hull is the same hull and filling again adds nothing."""
    ys, xs = np.nonzero(mask)
    pts = sorted(set(zip(xs.tolist(), ys.tolist())))

    def side(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    lo, hi = [], []
    for out, seq in ((lo, pts), (hi, pts[::-1])):
        for q in seq:
            while len(out) >= 2 and side(out[-2], out[-1], q) <= 0:
                out.pop()
            out.append(q)
    poly = lo[:-1] + hi[:-1]
    if len(poly) < 3:
        return mask.copy()
    yy, xx = np.mgrid[0:mask.shape[0], 0:mask.shape[1]]
    inside = np.ones(mask.shape, bool)
    for (x0, y0), (x1, y1) in zip(poly, poly[1:] + poly[:1]):
        inside &= (x1 - x0) * (yy - y0) - (y1 - y0) * (xx - x0) >= 0
    return inside


def opened(mask):
    """Shrink then grow by an octagon 5 cells across: corners and thin strips go, round shapes stay."""
    def octagon(m):
        return grow(grow(m, N4))
    return octagon(~octagon(~mask))


def half_thickness(own, segs, fallback):
    """EDGE_Q percentile of the part's cells' distance to its bone lines, between the joints."""
    ys, xs = np.nonzero(own)
    p = np.stack([xs, ys], 1).astype(float)
    d = np.full(len(p), np.inf)
    for seg in segs:
        dist, inside = along(p, *seg)
        d = np.minimum(d, np.where(inside, dist, np.inf))
    d = d[np.isfinite(d)]
    return float(np.percentile(d, EDGE_Q)) if len(d) >= HIDDEN_PX else float(fallback)


def limbs(rig, slots, images):
    """{part index: (bone lines between two joints, half thickness)} for the parts that are limbs: not the root part,
    not a held part, at least one bone between two joints. The thickness is measured once on the cells the picture
    shows of the part as cut and kept in rig.json "thickness" (run()), so filling again does not grow the parts."""
    seg = segments(rig)
    radius = {b["name"]: b.get("radius", 1) for b in rig["bones"]}
    root = next(b["name"] for b in rig["bones"] if b["parent"] is None)
    skip = set(held(rig, slots))
    top = np.full(images[0].shape[:2], -1)
    for i, img in enumerate(images):
        top[img[..., 3] > 0] = i
    kept = rig.get("thickness", {})
    out = {}
    for i, (s, bones) in enumerate(zip(slots, part_bones(slots))):
        lines = [seg[n] for n in bones if not seg[n][2] and np.hypot(*(seg[n][1] - seg[n][0])) >= 1]
        if lines and root not in bones and i not in skip and (top == i).any():
            out[i] = (lines, kept.get(s["part"]) or half_thickness(top == i, lines, max(radius[n] for n in bones)))
    return out


def caps(rig, slots, images, locked):
    """Where two limbs meet at a joint (elbow, knee, ankle), the one drawn in front gets a copy of the shown cells of
    the one behind within its half thickness of the joint and joined to it: its end is round over the joint, and the
    limb behind keeps its own drawing there under it. A joint cut flat shows the cut as soon as it bends (2026-11-21
    rock golem); moving the cells instead left the limb behind without its drawing at the joint. Joints with the
    torso are left to whole(): the shoulder and hip belong to the drawing's own judgement (a shoulder stone, moss over
    the hip), not to a circle. Cells the edits put in a part are not copied. The copy has the colours shown, so the
    picture stays. images change in place; {part: cells}."""
    names = [s["part"] for s in slots]
    of = {n: i for i, bones in enumerate(part_bones(slots)) for n in bones}
    shapes = limbs(rig, slots, images)
    h, w = images[0].shape[:2]
    yy, xx = np.mgrid[0:h, 0:w]
    taken = {}
    for b in rig["bones"]:
        if b["parent"] is None or b["name"] not in of or b["parent"] not in of or of[b["name"]] == of[b["parent"]]:
            continue
        front, back = max(of[b["name"]], of[b["parent"]]), min(of[b["name"]], of[b["parent"]])
        if front not in shapes or back not in shapes:
            continue
        top = np.full((h, w), -1)
        for i, img in enumerate(images):
            top[img[..., 3] > 0] = i
        x, y = b["pivot"]
        own = images[front][..., 3] > 0
        near = (np.hypot(xx - x, yy - y) <= shapes[front][1]) & (top == back) & ~locked
        lab, _ = label(own | near, N8)
        move = near & np.isin(lab, np.unique(lab[own]))   # only cells joined to the part, never a loose piece
        if move.any():
            images[front][move] = images[back][move]
            taken[names[front]] = taken.get(names[front], 0) + int(move.sum())
    return taken


STUB_PX = 2       # a limb whose nearest cell is farther than this from one of its joints is a stub


def stub(rig, slots, images):
    """[(part, joint)] for limbs (limbs()) with no cell of their own, hidden fill included, within STUB_PX of one of
    their joints (not the tips): a thigh whose hip cells went to the torso is a stub hanging under the hip, which
    shows as soon as it turns (2026-11-22, research list 12)."""
    names = [s["part"] for s in slots]
    out = []
    for i in limbs(rig, slots, images):
        ys, xs = np.nonzero(images[i][..., 3])
        for n in part_bones(slots)[i]:
            for x, y in joints_of(rig, n):
                if np.hypot(xs - x, ys - y).min() > STUB_PX and (names[i], [x, y]) not in out:
                    out.append((names[i], [x, y]))
    return out


def attached(own, add):
    """The cells of add in a piece (8 neighbours) with a cell of own."""
    lab, _ = label(own | add, N8)
    return add & np.isin(lab, np.unique(lab[own]))


def whole(rig, slots, images):
    """Per part, the cells the whole part should have that parts drawn later hide and it lacks (None: left as cut).
    A drawing cut into parts leaves every part as the piece that showed: the far upper arm a sliver beside the torso,
    a thigh a stub under the hip, the back the shape of the arm over it (2026-11-21 rock golem). Whole shapes:
    a limb (limbs()): the capsule of its bone with its own half thickness and, at each joint, the circle of the
    thicker of the two parts there (the joint ball: a foot cut flat under the shin shows its flat top as soon as the
    ankle bends), inside the convex hull with its cells; the root part (torso) and parts on open bones: the
    convex hull of their cells, corners rounded and pieces of HIDDEN_PX or less left out; the root part's hull also
    takes in the circle (that limb's half thickness) at the joint of each limb in front hanging from it, whose root
    the limb took (front_wins()), so the torso is round under a thigh that lifts; never past the box of its own
    cells (no bump beside the torso where an arm hung). A held part (the weapon)
    stays as cut and nothing is filled under it. Only cells a part drawn later covers are added, so the picture
    stays, and only those joined to the part's own cells: the head's neck ball reached under the near legs past a row
    of torso shown under the chin, and that piece hung loose below the head (2026-11-23 spider, 20 of 76 cells).
    Past a joint (beyond its pivot, away from the limb) a limb takes only cells the part on the joint's other side
    covers, or cells inside its own cells' hull: the round end is for under its neighbour at that joint (a thigh
    under the torso, a foot under the shin). The spider's head is a limb on its neck, and its neck ball under the
    near legs hung below the chin as a lump (2026-11-23)."""
    h, w = images[0].shape[:2]
    yy, xx = np.mgrid[0:h, 0:w]
    grid = np.stack([xx.ravel(), yy.ravel()], 1).astype(float)
    skip = set(held(rig, slots))
    shapes = limbs(rig, slots, images)
    of = {n: i for i, bones in enumerate(part_bones(slots)) for n in bones}
    trunk = of.get(next(b["name"] for b in rig["bones"] if b["parent"] is None))
    balls = {i: [] for i in shapes}   # the joint ball: both limbs at a joint hold the thicker one's circle
    ends = {i: [] for i in shapes}    # (joint, direction into the limb, the part on the other side)
    seg = segments(rig)
    pivot = {b["name"]: np.array(b["pivot"], float) for b in rig["bones"]}
    for b in rig["bones"]:
        if b["parent"] in of and b["name"] in of and of[b["name"]] != of[b["parent"]]:
            pair = (of[b["name"]], of[b["parent"]])
            r = max(shapes[k][1] for k in pair if k in shapes) if any(k in shapes for k in pair) else 0
            for k in pair:
                if k in balls:
                    balls[k].append((b["pivot"], r))
                    into = seg[b["name"]][1] - pivot[b["name"]] if k == of[b["name"]] else pivot[b["parent"]] - pivot[b["name"]]
                    ends[k].append((b["pivot"], into, pair[1] if k == pair[0] else pair[0]))
    out, front = [None] * len(slots), np.zeros((h, w), bool)
    for i in reversed(range(len(slots))):
        own = images[i][..., 3] > 0
        if i not in skip and own.any():
            if i in shapes:
                lines, r = shapes[i]
                shape = own.copy()
                for a, b, _ in lines:
                    shape |= (along(grid, a, b, False)[0] <= r).reshape(h, w)
                for (x, y), rb in balls[i]:
                    shape |= np.hypot(xx - x, yy - y) <= rb
                add = hull(shape) & front & ~own
                loose = np.zeros((h, w), bool)   # past a joint and not under the part on its other side
                for (x, y), (dx, dy), k in ends[i]:
                    under = (images[k][..., 3] > 0) | (out[k] if out[k] is not None else False) if k > i else np.zeros((h, w), bool)
                    loose |= ((xx - x) * dx + (yy - y) * dy < 0) & ~under
                # inside the hull of the rest it stays; measured on what is kept, so filling again adds nothing
                out[i] = attached(own, add & (~loose | hull(own | (add & ~loose))))
            else:
                shape = own.copy()
                oy, ox = np.nonzero(own)
                box = (yy >= oy.min()) & (yy <= oy.max()) & (xx >= ox.min()) & (xx <= ox.max())
                for b in rig["bones"]:   # the root part round under the root of a limb in front (front_wins())
                    k = of.get(b["name"])
                    if i == trunk and k in shapes and k > i and of.get(b["parent"]) == i:
                        shape |= (np.hypot(xx - b["pivot"][0], yy - b["pivot"][1]) <= shapes[k][1]) & box
                add = hull(shape) & front & ~own
                add &= opened(own | add)
                out[i] = attached(own, add & ~small_pieces(add, HIDDEN_PX))   # alone a few cells show as loose outline dots
        if i not in skip:   # nothing is filled under a held part, as the cut's under-fill
            front |= own
    return out


def surface(img, line):
    """The part's plain surface colour (RGBA): the most common colour of its cells whose four neighbours have the same
    colour, so not a crack, a highlight line or the outline (the nearest cell's colour filled a mostly hidden upper
    arm with crack brown, 2026-11-21 rock golem); else its most common colour that is not the outline."""
    own = img[..., 3] > 0
    rgb = img[..., :3].astype(int) @ np.array([1 << 16, 1 << 8, 1])
    p = np.pad(np.where(own, rgb, -1), 1, constant_values=-1)
    flat = own & ~line_mask(img, line)
    for dy, dx in N4:
        flat &= p[1 + dy:1 + dy + own.shape[0], 1 + dx:1 + dx + own.shape[1]] == rgb
    pick = flat if flat.any() else own & ~line_mask(img, line) if (own & ~line_mask(img, line)).any() else own
    v = int(np.bincount(rgb[pick]).argmax())
    return np.array([v >> 16, (v >> 8) & 255, v & 255, 255], np.uint8)


def locked_cells(rig, slots, images):
    """Cells the edits (the agent's or the app's part fixes) put in a part: caps() leaves them where they are."""
    names = [s["part"] for s in slots]
    out = np.zeros(images[0].shape[:2], bool)
    for e in rig.get("edits", []):
        for x, y in e.get("cells", []):
            out[y, x] = True
        if "box" in e:
            x0, y0, x1, y1 = e["box"]
            out[y0:y1 + 1, x0:x1 + 1] |= images[names.index(e["part"])][y0:y1 + 1, x0:x1 + 1, 3] > 0
    return out


FILL_VOTE = 7     # a hidden cell takes the most common colour of this many nearest shown cells at its edge depth


def edge_depth(mask):
    """Each cell's 4-neighbour steps to the outside of mask (1 on its edge, 0 outside)."""
    depth = np.zeros(mask.shape, int)
    seen, ring, k = ~mask, ~mask, 0
    while True:
        k += 1
        p = np.pad(ring, 1)
        ring = (p[:-2, 1:-1] | p[2:, 1:-1] | p[1:-1, :-2] | p[1:-1, 2:]) & ~seen
        if not ring.any():
            return depth
        depth[ring] = k
        seen |= ring


def continued(img, add, shown, line):
    """Colours for the cells add from the part's cells shown in the picture: each takes the most common colour of
    the FILL_VOTE nearest shown cells as deep inside the whole part (own cells and add) as itself, so the rim, bands
    and stripes of the part go on under the parts in front. One plain colour made every hidden area a flat slab
    (2026-11-23 spider: a grey abdomen and a brown torso top); a vote, not the one nearest cell, so a crack does not
    run on. The outline colour is not carried (complete() puts it on the new edge): a thick outline carried on made
    a dark band under the head that broke off as crumbs once the head was hidden. (n, 4) in the order of
    np.nonzero(add); None when nothing of the part but its outline shows."""
    shown = shown & ~line_mask(img, line)
    if not shown.any():
        return None
    depth = edge_depth((img[..., 3] > 0) | add)
    sy, sx = np.nonzero(shown)
    sd = depth[sy, sx]
    code = img[sy, sx, :3].astype(int) @ np.array([1 << 16, 1 << 8, 1])
    out = []
    for y, x in zip(*np.nonzero(add)):
        gap = np.abs(sd - depth[y, x])
        pick = np.nonzero(gap == gap.min())[0]
        near = pick[np.argsort((sx[pick] - x) ** 2 + (sy[pick] - y) ** 2, kind="stable")[:FILL_VOTE]]
        votes = {}
        for c in code[near]:   # the most votes; a tie goes to the nearer cell's colour
            votes[int(c)] = votes.get(int(c), 0) + 1
        v = max(votes, key=lambda c: (votes[c], -list(code[near]).index(c)))
        out.append((v >> 16, (v >> 8) & 255, v & 255, 255))
    return np.array(out, np.uint8)


def part_text(img, sym):
    """A part on the canvas as parts/<part>.json text."""
    ys, xs = np.nonzero(img[..., 3])
    part = {"at": [0, 0], "rows": ["."]}
    if len(ys):
        part = {"at": [int(xs.min()), int(ys.min())],
                "rows": ["".join(sym["#%02x%02x%02x" % tuple(px[:3])] if px[3] else "." for px in row)
                         for row in img[ys.min():ys.max() + 1, xs.min():xs.max() + 1]]}
    return json.dumps(part, indent=1) + "\n"


def complete(rig, slots, images, line, parts_dir):
    """After every cut and with --fill-hidden: caps() at the joints, then whole() painted into each part: the colours
    of its shown cells carried on (continued(); its plain surface colour when none shows) with the outline colour on
    the part's new edge; the changed parts/<part>.json rewritten. {part: cells taken or added}."""
    sym = {v: k for k, v in rig["symbols"].items() if v}
    images = [img.copy() for img in images]
    made = caps(rig, slots, images, locked_cells(rig, slots, images))
    for s, img, add, hid in zip(slots, images, whole(rig, slots, images), hidden_of(images)):
        if add is None or not add.any():
            continue
        own = img[..., 3] > 0
        colours = continued(img, add, own & ~hid, line)
        img[add] = surface(img, line) if colours is None else colours
        if line is not None:
            p = np.pad(own | add, 1)
            img[add & ~(p[:-2, 1:-1] & p[2:, 1:-1] & p[1:-1, :-2] & p[1:-1, 2:]), :3] = line
        made[s["part"]] = made.get(s["part"], 0) + int(add.sum())
    for s, img in zip(slots, images):
        f = parts_dir / f"{s['part']}.json"
        text = part_text(img, sym)
        if text != f.read_text(encoding="utf-8"):
            f.write_text(text, encoding="utf-8")
    return made


DRAW_MIN = 60     # --draw-hidden: a part with at least this many hidden cells gets them drawn by the image model
DRAW_SCALE = 8    # the picture the image model edits: each cell an 8x8 block
DRAW_MARGIN = 2   # cells of empty canvas around the part in that picture
DRAW_MATCH = 0.85 # --take-drawn keeps a drawing only when this share of the part's shown cells comes back as they are
DRAW_KEYS = {"magenta": (255, 0, 255), "cyan": (0, 255, 255), "lime": (0, 255, 0)}
DRAW_PROMPT = """Pixel art edit. The first image is one body part, "{part}", cut out of a pixel-art character sprite and shown {s}x enlarged: each pixel-art pixel is a {s}x{s} block. The character: {what}. The solid {key} ({hex}) area is the part of "{part}" that other parts drawn in front of it hide in the full sprite. The second image is the whole sprite, for reference.

Repaint ONLY the {key} area so that "{part}" becomes complete, as if the artist had drawn the whole part before the parts in front were placed over it: continue its own colors, pattern (plates, stripes, scales, cloth folds), shading and outline from its visible pixels. Use only colors already present in this part. Keep every other pixel exactly as it is, keep the same image size, the same {s}x{s} pixel grid and the same silhouette (paint nothing outside the {key} area and the existing pixels), transparent background. Add no new features (eyes, spikes, text) unless the visible pixels clearly continue into the hidden area."""


def hidden_of(images):
    """Per part, its cells a part drawn after it covers: the hidden fill."""
    top = np.full(images[0].shape[:2], -1)
    for i, img in enumerate(images):
        top[img[..., 3] > 0] = i
    return [(img[..., 3] > 0) & (top != i) for i, img in enumerate(images)]


def draw_inputs(out, rig, slots, images, base, what, least, only=None):
    """--draw-hidden (2026-11-23): for each part with at least `least` hidden cells, the picture the image model
    completes (draw/<part>-v<n>.in.png: the part DRAW_SCALE times, its hidden cells in a key colour the sprite does
    not use), its prompt (<part>-v<n>.prompt.txt) and where it sits (<part>-v<n>.in.json); draw/whole.png is the
    whole sprite at the same scale; `only`: just these parts. The parts stay as they are. [{part, name, hidden}]."""
    draw = out / "draw"
    draw.mkdir(exist_ok=True)
    s = DRAW_SCALE
    used = np.array([px[:3] for img in images for px in img[img[..., 3] > 0]], int)
    key = max(DRAW_KEYS, key=lambda k: np.abs(used - DRAW_KEYS[k]).sum(1).min())
    Image.fromarray(base).resize((base.shape[1] * s, base.shape[0] * s), Image.NEAREST).save(draw / "whole.png")
    h, w = base.shape[:2]
    made = []
    for slot, img, hid in zip(slots, images, hidden_of(images)):
        if hid.sum() < least or (only is not None and slot["part"] not in only) or slot["part"] in [slots[i]["part"] for i in held(rig, slots)]:
            continue
        n = 1 + max([int(f.name[len(slot["part"]) + 2:-len(".in.png")]) for f in draw.glob(f"{slot['part']}-v*.in.png")
                     if f.name[len(slot["part"]) + 2:-len(".in.png")].isdigit()] or [0])
        name = f"{slot['part']}-v{n}"
        ys, xs = np.nonzero(img[..., 3])
        box = [max(0, int(xs.min()) - DRAW_MARGIN), max(0, int(ys.min()) - DRAW_MARGIN),
               min(w, int(xs.max()) + 1 + DRAW_MARGIN), min(h, int(ys.max()) + 1 + DRAW_MARGIN)]
        pic = img.copy()
        pic[hid] = (*DRAW_KEYS[key], 255)
        crop = Image.fromarray(pic[box[1]:box[3], box[0]:box[2]])
        crop.resize((crop.width * s, crop.height * s), Image.NEAREST).save(draw / f"{name}.in.png")
        (draw / f"{name}.prompt.txt").write_text(DRAW_PROMPT.format(
            part=slot["part"], s=s, what=what, key=key, hex="#%02x%02x%02x" % DRAW_KEYS[key]) + "\n", encoding="utf-8")
        status.write_json_atomic(draw / f"{name}.in.json", {
            "part": slot["part"], "scale": s, "key": key, "cells": [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1],
            "hidden": int(hid.sum())})
        made.append({"part": slot["part"], "name": name, "hidden": int(hid.sum())})
    return made


def drawn_cells(gen, cells, at):
    """The drawing's median colour (or None) at the centre of each cell, with the drawing's opaque box laid over the
    part's cell box `cells` [x0, y0, x1, y1) and shifted by `at` cells. A drawing with no transparency has its corner
    colour taken as the background."""
    alpha = gen[..., 3] > 128
    if alpha.all():
        corner = np.median(np.stack([gen[0, 0], gen[0, -1], gen[-1, 0], gen[-1, -1]])[:, :3], 0)
        alpha = np.abs(gen[..., :3].astype(int) - corner).sum(-1) > 48
    gy, gx = np.nonzero(alpha)
    X0, Y0 = gx.min(), gy.min()
    cw = (gx.max() + 1 - X0) / (cells[2] - cells[0])
    ch = (gy.max() + 1 - Y0) / (cells[3] - cells[1])
    r = max(1, int(min(cw, ch) / 4))

    def at_cell(x, y):
        cx = int(X0 + (x - cells[0] + 0.5 + at[0]) * cw)
        cy = int(Y0 + (y - cells[1] + 0.5 + at[1]) * ch)
        blk = gen[max(0, cy - r):cy + r + 1, max(0, cx - r):cx + r + 1]
        ok = alpha[max(0, cy - r):cy + r + 1, max(0, cx - r):cx + r + 1]
        return np.median(blk[ok][:, :3], 0) if ok.sum() * 2 > ok.size else None
    return at_cell


def take_drawn(out, rig, slots, images, name, line):
    """--take-drawn NAME: the image model's draw/NAME.png laid back on the grid (the best of small shifts), each cell
    snapped to the nearest colour the part shows; kept only when DRAW_MATCH of the part's shown cells come back as
    they are, and then only its hidden cells change, so the picture stays. Writes parts/<part>.json and
    draw/NAME.take.json. {part, match, cells, ok}."""
    draw = out / "draw"
    meta = read(draw / f"{name}.in.json", None)
    if meta is None or not (draw / f"{name}.png").exists():
        sys.exit(f"draw/{name}.in.json과 draw/{name}.png가 필요합니다(--draw-hidden 뒤 그림 생성)")
    i = [s["part"] for s in slots].index(meta["part"])
    img = images[i]
    ys, xs = np.nonzero(img[..., 3])
    if [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1] != meta["cells"]:
        sys.exit(f"{meta['part']}의 모양이 {name}을 준비한 뒤 바뀌었습니다: --draw-hidden부터 다시 합니다")
    hid = hidden_of(images)[i]
    shown = (img[..., 3] > 0) & ~hid
    pal = np.unique(img[shown][:, :3], axis=0).astype(int)
    if line is not None:
        pal = np.unique(np.vstack([pal, [line]]), axis=0)
    gen = np.array(Image.open(draw / f"{name}.png").convert("RGBA"))

    def snapped(c):
        return None if c is None else pal[np.argmin(((pal - c) ** 2).sum(1))]
    best = None
    for dx in (-0.25, 0, 0.25):
        for dy in (-0.25, 0, 0.25):
            at_cell = drawn_cells(gen, meta["cells"], (dx, dy))
            same = sum(1 for y, x in zip(*np.nonzero(shown)) if (c := snapped(at_cell(x, y))) is not None and (c == img[y, x, :3]).all())
            if best is None or same > best[0]:
                best = (same, at_cell)
    match = best[0] / max(1, int(shown.sum()))
    result = {"part": meta["part"], "match": round(match, 3), "cells": 0, "ok": match >= DRAW_MATCH}
    if result["ok"]:
        new = img.copy()
        for y, x in zip(*np.nonzero(hid)):
            c = snapped(best[1](x, y))
            if c is not None and (c != new[y, x, :3]).any():
                new[y, x, :3] = c
                result["cells"] += 1
        sym = {v: k for k, v in rig["symbols"].items() if v}
        (out / "parts" / f"{meta['part']}.json").write_text(part_text(new, sym), encoding="utf-8")
    status.write_json_atomic(draw / f"{name}.take.json", result)
    return result


def whole_sheet(images, names, missing, path, k=4, cols=4):
    """review/whole-4x.png: each part alone over the figure's shadow, cells still missing from its whole shape in
    magenta. Every part is seen whole once an animation turns it."""
    whole_img = stack(images)
    ys, xs = np.nonzero(whole_img[..., 3])
    h, w = whole_img.shape[:2]
    box = (max(0, xs.min() - 2), max(0, ys.min() - 2), min(w, xs.max() + 3), min(h, ys.max() + 3))
    shadow = np.zeros_like(whole_img)
    shadow[whole_img[..., 3] > 0] = (205, 205, 212, 255)
    tw, th = (box[2] - box[0]) * k, (box[3] - box[1]) * k
    sheet = Image.new("RGBA", (min(cols, len(images)) * (tw + 6) + 6, -(-len(images) // cols) * (th + 20) + 6),
                      (255, 255, 255, 255))
    draw = ImageDraw.Draw(sheet)
    for i, (img, n, m) in enumerate(zip(images, names, missing)):
        x, y = 6 + (i % cols) * (tw + 6), 6 + (i // cols) * (th + 20)
        draw.text((x, y), f"{n}" + (f"  missing {int(m.sum())}" if m is not None and m.any() else ""), fill=(0, 0, 0, 255))
        both = shadow.copy()
        both[img[..., 3] > 0] = img[img[..., 3] > 0]
        sheet.paste(tile(both, box, k, m), (x, y + 14))
    sheet.save(path)


LOOK_MODELS = {"codex": ("gpt-6.2-astra", "high"), "claude": ("claude-fable-5-2", None)}   # as clip.py look
LOOK_PROMPT = """첫 그림은 픽셀 캐릭터(옆모습)입니다. 둘째 그림은 이 캐릭터를 애니메이션용 부위로 나눈 뒤 부위를 하나씩 떼어 놓은 것입니다(회색 그림자가 전체 몸, 칸 위 글자가 부위 이름입니다. arm=팔, leg=다리, up=위쪽(위팔·허벅지), lo=아래쪽(아래팔·정강이), far=먼 쪽, near=가까운 쪽, foot=발, torso=몸통, head=머리, 그 밖의 이름은 그대로 읽습니다).
셋째 그림은 팔다리마다 관절을 크게 꺾어 본 전신입니다. 한 줄이 한 팔다리이고(줄 위 글자가 그 팔다리 이름), 왼쪽부터 원래 자세, 앞으로 60°, 뒤로 45°, 가운데 관절 60° 굽힘, 위로 들기입니다. 이번에 볼 팔다리: {limbs}
부위: {names}
애니메이션에서는 부위가 관절을 축으로 돌기 때문에, 각 부위는 다른 부위에 가려졌던 곳까지 온전한 모양이어야 합니다. 부위마다 해부적으로, 물리적으로 온전한지 봅니다. 특히 셋째 그림에서 어느 칸에 잘린 면·틈·남의 덩어리·끊긴 팔다리가 보이는지 봅니다.
- 빠진 곳: 관절에서 관절까지 이어지지 않거나 덩어리가 빠짐, 꺾으면 팔다리가 끊김
- 남의 덩어리: 다른 부위에 들어가야 할 덩어리를 품고 있음(어느 부위로 옮길지 적음)
- 잘린 면: 칼로 자른 듯 반듯한 면이 있어 움직이면 단면이 드러남
- 굵기·모양: 굵기가 이어지지 않거나 그 부위로 읽히지 않는 모양
- 관절 겹침: 관절 끝이 둥글지 않아 돌리면 이웃 부위와 틈이 생김
- 채운 색: 가려졌던 곳이 한 가지 색 판이거나 무늬·음영·외곽선이 끊겨, 드러나면 그 부위의 그림으로 읽히지 않음
문제가 있는 부위만 적고(같은 부위의 다른 문제는 따로), 어떻게 고치면 되는지 한국어로 짧게 씁니다. pose에는 보이는 그림(정지, 앞으로, 뒤로, 굽힘, 위로)을 적습니다. severity는 움직이면 바로 눈에 띄면 visible, 크게 확대해야 보이는 자잘한 것이면 minor입니다. 모든 부위가 온전하면 whole을 true로 씁니다."""
LOOK_KINDS = ["빠진 곳", "남의 덩어리", "잘린 면", "굵기·모양", "관절 겹침", "채운 색"]
LOOK_ROUNDS = 2         # asked apart; a problem both rounds name (same part and kind), or one names as visible, is to fix
LOOK_GROUP = 4          # more limbs than this: one ask per side (near limbs, far limbs, the rest)


def parts_sha(out, names):
    return hashlib.sha256(b"".join((out / "parts" / f"{n}.json").read_bytes() for n in names)).hexdigest()


def ask(work, tag, pictures, prompt, schema, by):
    """One answer of another model (codex or claude) to prompt over pictures, checked against the review schema;
    the log in work/<tag>.<by>.log."""
    model, effort = LOOK_MODELS[by]
    schema_file, answer_file, log = work / "schema.json", work / f"{tag}.answer.json", work / f"{tag}.{by}.log"
    answer_file.unlink(missing_ok=True)
    if by == "codex":
        schema_file.write_text(json.dumps(schema, ensure_ascii=False), encoding="utf-8")
    text, returncode = run_review_command(by, model, effort, work, pictures, prompt, schema=schema,
                                          schema_file=schema_file, answer_file=answer_file, log=log)
    try:
        answer = json.loads(text[text.find("{"):text.rfind("}") + 1])
    except (ValueError, AttributeError):
        sys.exit(f"{by}의 답을 읽지 못했습니다(종료 코드 {returncode}). 기록: {log}")
    try:
        validate_review_answer(answer, schema)
    except ValueError as error:
        sys.exit(f"{by}의 답을 읽지 못했습니다(종료 코드 {returncode}). {error} 기록: {log}")
    return answer


def merge_looks(rounds, accepted):
    """The problems of LOOK_ROUNDS separate answers: both true when every round names the part with that kind (to fix,
    as is one named once as visible: to_fix()); accepted (OUT/look-accepted.json [{part, kind, reason}]) when the user or the agent chose to
    let that one go. The same picture asked twice differs in its small remarks (2026-11-22)."""
    keys = [{(q["part"], q["kind"]) for q in r["parts"]} for r in rounds]
    let_go = {(a.get("part"), a.get("kind")): a.get("reason", "") for a in accepted}
    out, seen = [], set()
    for r in rounds:
        for q in r["parts"]:
            key = (q["part"], q["kind"])
            if key in seen:
                continue
            seen.add(key)
            same = [x for rr in rounds for x in rr["parts"] if (x["part"], x["kind"]) == key]
            item = {**q, "severity": "visible" if any(x.get("severity") == "visible" for x in same) else "minor",
                    "both": all(key in k for k in keys)}
            if key in let_go:
                item.update(accepted=True, reason=let_go[key])
            out.append(item)
    return out


def to_fix(q):
    """A look problem to fix (the "look" check warns): both rounds named it, or one did and it shows as soon as the
    part moves (severity visible); never one in look-accepted.json. A minor one named once is a note."""
    return not q.get("accepted") and (q.get("both") or q.get("severity") == "visible")


def look(out, names, by, groups):
    """--look: another model, told only the part names, judges each part alone (review/whole-4x.png beside the
    figure) and the limbs bent far (look/flex-<group>.png) for anatomy and physics. A cut leaves pieces the shapes
    alone cannot settle (thigh stones cut into the torso, a wedge-shaped upper arm), and a picture judged by the one
    who made it misses them (2026-11-21 rock golem). Asked LOOK_ROUNDS times apart (in parallel), per limb group when
    there are many limbs (a spider's 19 parts on one sheet come out small). Writes OUT/look.json {by, model,
    partsSha256, answers, problems}; the "look" check reads it while the parts match."""
    from concurrent.futures import ThreadPoolExecutor
    model, _ = LOOK_MODELS[by]
    work = out / "look"
    work.mkdir(exist_ok=True)
    fig = Image.open(out / "recompose.png")
    fig.resize((fig.width * 4, fig.height * 4), Image.NEAREST).save(work / "figure.png")
    (work / "parts.png").write_bytes((out / "review" / "whole-4x.png").read_bytes())
    schema = {"type": "object", "additionalProperties": False, "required": ["parts", "whole"], "properties": {
        "parts": {"type": "array", "items": {"type": "object", "additionalProperties": False,
                  "required": ["part", "kind", "pose", "severity", "what", "fix"], "properties": {
                      "part": {"type": "string", "enum": names},
                      "kind": {"type": "string", "enum": LOOK_KINDS},
                      "pose": {"type": "string"},
                      "severity": {"type": "string", "enum": ["visible", "minor"]},
                      "what": {"type": "string"}, "fix": {"type": "string"}}}},
        "whole": {"type": "boolean"}}}
    jobs = [(f"r{r + 1}-{g}", [work / "figure.png", work / "parts.png", sheet],
             LOOK_PROMPT.format(names=", ".join(names), limbs=", ".join(limbs)))
            for r in range(LOOK_ROUNDS) for g, (limbs, sheet) in groups.items()]
    with ThreadPoolExecutor(len(jobs)) as pool:
        answers = list(pool.map(lambda j: ask(work, j[0], j[1], j[2], schema, by), jobs))
    rounds = []
    for r in range(LOOK_ROUNDS):
        mine = [a for (tag, _, _), a in zip(jobs, answers) if tag.startswith(f"r{r + 1}-")]
        rounds.append({"parts": [q for a in mine for q in a["parts"]], "whole": all(a["whole"] for a in mine)})
    problems = merge_looks(rounds, read(out / "look-accepted.json", []))
    status.write_json_atomic(out / "look.json", {"by": by, "model": model, "partsSha256": parts_sha(out, names),
                                                 "answers": rounds, "problems": problems})


FLEX_POSES = ("0", "fwd60", "back45", "bend60", "up")


def flex(rig, parts, images, slots):
    """Every limb bent far on the whole figure: the setup pose, its upper bone 60 degrees forward (+x, where a foot
    points) and 45 back, its middle joint bent 60 the way its IK chain bends, and the limb raised straight up. Parts
    were judged only still and at +/-15 degrees, so a cut shoulder or a thigh stub showed only once an attack was
    built on them (2026-11-21 rock golem, parts asked six times). {limb: [(pose, body, numbers)]}: numbers are the
    pieces and enclosed holes of the figure (rig2d.stats), the pinholes among them (HIDDEN_PX or less: a hole in the
    body, not the space a bent leg closes), the hidden fill cells it shows and the cells off the canvas."""
    seg = segments(rig)
    limb = limb_names(rig)
    of = {n: s["part"] for s in slots for n in s.get("bones", [s["bone"]])}
    trunk = of.get(next(b["name"] for b in rig["bones"] if b["parent"] is None))
    kids = {b["name"]: [c["name"] for c in rig["bones"] if c["parent"] == b["name"]] for b in rig["bones"]}
    top = np.full(images[0].shape[:2], -1)
    for i, img in enumerate(images):
        top[img[..., 3] > 0] = i
    hid = {}
    for i, (s, img) in enumerate(zip(slots, images)):
        mark = img.copy()
        mark[(img[..., 3] > 0) & (top != i)] = (255, 0, 255, 255)   # not a palette colour: counted after posing
        hid[f"{s['part']}~hidden"] = {"at": [0, 0], "img": mark}
    marked = {s["name"]: f"{s['part']}~hidden" for s in slots}
    result = {}
    for name in dict.fromkeys(v for v in limb.values() if v != "body"):
        bones = [b["name"] for b in rig["bones"] if limb[b["name"]] == name]
        upper = next((n for n in bones if of.get(n) not in (None, trunk) and not seg[n][2]
                      and np.hypot(*(seg[n][1] - seg[n][0])) >= 1), None)
        if upper is None:
            continue
        lower = next((n for n in kids[upper] if n in bones), None)
        way = seg[upper][1] - seg[upper][0]
        fwd = 1 if way[1] > 0 else -1          # counter-clockwise on screen swings a hanging limb to +x
        bend = next((c.get("bend", 1) for c in rig["ik"].values() if c["bones"][0] == upper), -fwd)
        poses = [("0", rig2d.SETUP), ("fwd60", {**rig2d.SETUP, "rot": {upper: fwd * 60}}),
                 ("back45", {**rig2d.SETUP, "rot": {upper: -fwd * 45}})]
        if lower:
            poses.append(("bend60", {**rig2d.SETUP, "rot": {lower: -bend * 60}}))
        poses.append(("up", {**rig2d.SETUP, "world": {upper: 90 - rig2d.ang(way)}}))
        rows = []
        for tag, pose in poses:
            body, _, clipped = rig2d.compose(rig, parts, pose)
            shown = rig2d.compose(rig, hid, {**pose, "attach": marked})[0]
            st = rig2d.stats(body)
            gaps, n = label(np.pad(body[..., 3] == 0, 1), N4)
            size = np.bincount(gaps[gaps >= 0], minlength=n)
            inner = [k for k in range(n) if k != gaps[0, 0] and size[k] <= HIDDEN_PX]   # not a gap between limbs
            rows.append((tag, body, {"pose": tag, "pieces": st["pieces"], "holes": st["holes"],
                                       "pinholes": int(size[inner].sum()),
                                       "hiddenShown": int((shown[..., :3] == (255, 0, 255)).all(-1).sum()),
                                       "clipped": clipped}))
        result[name] = rows
    return result


def flex_sheet(rows, path, k=4):
    """review/flex-4x.png: a row per limb (its name above), the poses side by side, cut to their shared box."""
    frames = [body for r in rows.values() for _, body, _ in r]
    m = np.zeros(frames[0].shape[:2], bool)
    for f in frames:
        m |= f[..., 3] > 0
    ys, xs = np.nonzero(m)
    x0, y0, x1, y1 = max(0, xs.min() - 2), max(0, ys.min() - 2), xs.max() + 3, ys.max() + 3
    tw, th = (x1 - x0) * k, (y1 - y0) * k
    cols = max(len(r) for r in rows.values())
    out = Image.new("RGBA", (cols * (tw + 6) + 6, len(rows) * (th + 20) + 6), (255, 255, 255, 255))
    draw = ImageDraw.Draw(out)
    for j, (name, r) in enumerate(rows.items()):
        y = 6 + j * (th + 20)
        draw.text((6, y), f"{name}: " + " | ".join(label for label, _, _ in r), fill=(0, 0, 0, 255))
        for i, (_, body, _) in enumerate(r):
            t = Image.new("RGBA", (x1 - x0, y1 - y0), LIGHT)
            t.alpha_composite(Image.fromarray(np.ascontiguousarray(body[y0:y1, x0:x1])))
            out.paste(t.resize((tw, th), Image.NEAREST), (6 + i * (tw + 6), y + 14))
    out.save(path)


def flex_groups(rig, rows, work):
    """{group: (limbs, sheet)} for look(): one group, or near / far / the rest when there are more than LOOK_GROUP
    limbs, each sheet in work/flex-<group>.png."""
    side = sides(rig)
    limb = limb_names(rig)
    split_by = {n: next((side[b] for b, v in limb.items() if v == n), "centre") for n in rows}
    groups = {"all": list(rows)} if len(rows) <= LOOK_GROUP else \
        {g: [n for n in rows if split_by[n] == g] for g in ("near", "far", "centre") if any(split_by[n] == g for n in rows)}
    work.mkdir(exist_ok=True)
    out = {}
    for g, limbs in groups.items():
        flex_sheet({n: rows[n] for n in limbs}, work / f"flex-{g}.png")
        out[g] = (limbs, work / f"flex-{g}.png")
    return out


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


def run(d, recut=False, joints=False, proposal=False, fill=False, by=None, draw=None, take=None):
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
        base = load_rgba(d / "04-touch" / "base.png")
        joints_image(base, skeleton, 8, grid=True).save(out / "review" / "joints-8x.png")
        made = [out / "review" / "joints-8x.png"]
        if isinstance(joints, str):
            zoom = joints_image(base, skeleton, 16, grid=True, only=joints)
            if zoom is None:
                sys.exit(f"--joints {joints}: 이 이름으로 시작하는 뼈가 없습니다")
            zoom.save(out / "review" / f"joints-{joints}-16x.png")
            made.append(out / "review" / f"joints-{joints}-16x.png")
        checks = joint_checks(base, skeleton, sent, line, material.load(d, spec))
        status.write_json_atomic(out / "checks.json", checks)
        print(json.dumps({"checks": checks, "images": [str(f) for f in made]}, ensure_ascii=False, indent=1))
        return 0
    edits = read(out / "edits.json", [])
    cutting = recut or not (out / "rig.json").exists()
    if cutting:
        cut(d, out, skeleton, colors, line, material.load(d, spec), edits)
    rig, parts = rig2d.load(out)
    if joint_points(rig) != joint_points(skeleton) or rig.get("edits", []) != edits:
        sys.exit(f"{fit_step}/fit.json or {step}/edits.json changed after the cut: run again with --recut")
    canvas = rig["canvas"]
    base = load_rgba(d / "04-touch" / "base.png")
    if draw is not None or take is not None:
        slots0 = [s for s in rig["slots"] if s["part"]]
        images0 = [on_canvas(parts[s["part"]], canvas) for s in slots0]
        if draw is not None:
            names0 = [s["part"] for s in slots0]
            only = None if draw.isdigit() else draw.split(",")
            if only and set(only) - set(names0):
                sys.exit(f"--draw-hidden: 없는 부위 {', '.join(sorted(set(only) - set(names0)))}")
            made = draw_inputs(out, rig, slots0, images0, base, spec["criteria"].get("description") or spec["char"],
                               int(draw) if only is None else 1, only)
            print(json.dumps({"draw": made, "next": [f'tools/make/gen.sh "{d}" 06-parts/draw/{m["name"]} "{out}/draw/{m["name"]}.in.png" "{out}/draw/whole.png"'
                                                     for m in made]}, ensure_ascii=False, indent=1))
            return 0
        taken = take_drawn(out, rig, slots0, images0, take, line)
        print(json.dumps({"take": taken}, ensure_ascii=False))
        if not taken["ok"]:
            print(f"{take}: 보이는 칸이 {taken['match']:.0%}만 원래와 같아(기준 {DRAW_MATCH:.0%}) 쓰지 않았습니다. 다시 그리거나 지금 채움을 둡니다.", file=sys.stderr)
            return 1
        rig, parts = rig2d.load(out)
    if cutting or fill:
        slots0 = [s for s in rig["slots"] if s["part"]]
        images0 = [on_canvas(parts[s["part"]], canvas) for s in slots0]
        if "thickness" not in rig:
            rig["thickness"] = {slots0[i]["part"]: round(r, 2) for i, (_, r) in limbs(rig, slots0, images0).items()}
            status.write_json_atomic(out / "rig.json", rig)
        if complete(rig, slots0, images0, line, out / "parts"):
            rig, parts = rig2d.load(out)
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
    stubs = stub(rig, slots, images)
    missing = whole(rig, slots, images)
    whole_sheet(images, names, missing, out / "review" / "whole-4x.png")
    short = {n: int(m.sum()) for n, m in zip(names, missing) if m is not None and m.sum() > HIDDEN_PX}
    bent = flex(rig, parts, images, slots)
    if bent:
        flex_sheet(bent, out / "review" / "flex-4x.png")
    else:   # no limb to bend (a slime): the figure as it is, so the step's outputs are the same for every character
        rig2d.sheet([body], out / "review" / "flex-4x.png", 4)
    flexed = {n: [q for _, _, q in r] for n, r in bent.items()}
    broke = [f"{n} {q['pose']} 조각 {q['pieces']}개·작은 구멍 {q['pinholes']}칸" for n, r in flexed.items() for q in r[1:]
             if q["pieces"] > r[0]["pieces"] or q["pinholes"] > r[0]["pinholes"]]
    if by:
        look(out, names, by, flex_groups(rig, bent, out / "look"))
    seen = read(out / "look.json", None)
    seen = seen if seen and seen.get("partsSha256") == parts_sha(out, names) else None
    # a look.json from before 2026-11-22 holds one answer: its problems are notes, never asked twice
    said = (seen.get("problems") or [{**q, "both": False} for q in seen.get("answer", {}).get("parts", [])]) if seen else []
    fix_now = [q for q in said if to_fix(q)]
    notes = [q for q in said if not to_fix(q) and not q.get("accepted")]
    let_go = [q for q in said if q.get("accepted")]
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
        {"id": "whole", **inform(not short), "parts": short,
         "detail": "가려진 곳까지 모든 부위가 온전함" if not short else
         "덜 채운 부위: " + ", ".join(f"{n} {c}칸" for n, c in short.items()) +
         " — 움직이면 잘린 조각처럼 보입니다. split.py --fill-hidden(손으로 칠한 줄은 그대로)이나 손으로 채우고 review/whole-4x.png를 봅니다"},
        {"id": "stub", **inform(not stubs), "parts": stubs,
         "detail": "팔다리가 모두 관절에 닿음" if not stubs else
         "관절에 닿지 않는 팔다리(토막): " + ", ".join(f"{n} {j}" for n, j in stubs) +
         " — 관절 쪽 칸이 이웃 부위에 들어갔는지 봅니다(앞쪽 팔다리는 뿌리까지 제 것)"},
        {"id": "flex", **inform(not broke), "limbs": flexed, "image": "review/flex-4x.png",
         "detail": "팔다리 없음" if not bent else "크게 꺾어도 몸이 끊기거나 뚫리지 않음(review/flex-4x.png)" if not broke else
         "크게 꺾으면 떨어진 조각·작은 구멍이 늘어남(원래 자세보다): " + ", ".join(broke) + " — review/flex-4x.png를 봅니다"},
        {"id": "look", **inform(seen is not None and not fix_now), "by": seen and seen["by"], "problems": said,
         "detail": "다른 모델이 지금 부위를 보지 않았습니다(split.py D --look)" if seen is None else
         "다른 모델: 모든 부위가 온전함" if not said else
         "; ".join(x for x in (
             f"다른 모델의 지적(두 번 다 짚었거나 바로 보임): " + "; ".join(f"{q['part']} {q['kind']}: {q['what']}" for q in fix_now) if fix_now else "",
             f"한 번만 짚은 자잘한 것(참고) {len(notes)}개: " + ", ".join(f"{q['part']} {q['kind']}" for q in notes) if notes else "",
             f"넘어감 {len(let_go)}개(look-accepted.json): " + ", ".join(f"{q['part']} {q['kind']}" for q in let_go) if let_go else "")
             if x)},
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
    how.add_argument("--joints", nargs="?", const=True, default=False, metavar="PREFIX",
                     help="only draw the joint review at 8x (05-joints/review/joints-8x.png) and write 05-joints/checks.json; "
                          "with PREFIX also the limbs whose bone names start with it at 16x (joints-PREFIX-16x.png)")
    how.add_argument("--propose", action="store_true", help="only write a first 05-joints/fit.json when there is none")
    how.add_argument("--fill-hidden", action="store_true", help="fill every part's hidden cells up to its whole shape (rows only, the picture stays)")
    how.add_argument("--draw-hidden", nargs="?", const=str(DRAW_MIN), default=None, metavar="MIN|PARTS",
                     help=f"only write 06-parts/draw/ pictures for the image model: parts with at least MIN (default {DRAW_MIN}) "
                          "hidden cells, or the parts named (comma separated, e.g. one the look found flat)")
    how.add_argument("--take-drawn", metavar="NAME",
                     help="lay the image model's 06-parts/draw/NAME.png over that part's hidden cells (the picture stays), then check and save")
    ap.add_argument("--look", nargs="?", const="codex", choices=sorted(LOOK_MODELS),
                    help="after the run, another model judges each part alone (codex unless claude); OUT/look.json")
    a = ap.parse_args()
    sys.exit(run(a.char_dir, a.recut, a.joints, a.propose, a.fill_hidden, a.look, a.draw_hidden, a.take_drawn))
