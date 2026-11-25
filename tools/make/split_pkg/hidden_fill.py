"""Reconstruct hidden pixels and import hand-drawn fills."""
import json
import sys

import numpy as np
from PIL import Image

import status
from _common.image_ops import label_components as label, N4, N8

from .geometry import along, half_thickness, HIDDEN_PX, joints_of, read, segments
from .segment import grow, held, line_mask, part_bones, small_pieces, surface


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
