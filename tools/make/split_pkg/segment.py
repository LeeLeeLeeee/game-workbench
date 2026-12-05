"""Assign visible pixels to rig parts."""
import string
import sys

import numpy as np

import status
from _common.files import replace_bytes
from _common.image_ops import dilate, label_components as label, N4, N8
from pixel import load_rgba

from .geometry import along, half_thickness, joints_of, part_text, segments


SYMBOLS = string.digits[1:] + string.ascii_lowercase + string.ascii_uppercase + "0+*"   # 64; '.' = transparent


DIAG = tuple(o for o in N8 if o not in N4)


DEPTH_Q = 30          # percentile of the background distance along a part's bones = its capsule radius


SLIVER_PX = 6


VOTE_PX, VOTE_SHARE = 40, 0.25


ISLAND_PX = 6


UNDERFILL_PX = 2


UNDERFILL_R = 4


def grow(mask, conn=N8):
    return dilate(mask, connectivity=conn)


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
                    # A distant attached mass can inflate the 90th-percentile width of the whole part.
                    # Keep the usual joint overlap unless that width dwarfs the bone and its local depth.
                    local_radius = max(r, radius[n])
                    joint_radius = local_radius if half > 3.75 * local_radius else half
                    cover |= (np.hypot(*(p - seg[n][0]).T) <= joint_radius) & (cur == trunk)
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
        if e.get("eraseHidden") is True:
            continue  # A hidden-cell deletion does not claim visible ownership.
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


def cleared_hidden(edits):
    cleared = {}
    for move in edits:
        for entry in move.get("clearHidden", []):
            cleared.setdefault(entry["part"], set()).update(map(tuple, entry["cells"]))
    return cleared


def cut(d, out, skeleton, colors, line, mats, edits):
    base = load_rgba(d / "04-touch" / "base.png")
    sym = dict(zip(colors, SYMBOLS))
    used = {f"#{r:02x}{g:02x}{b:02x}" for r, g, b in base[base[..., 3] > 0][:, :3]}
    if used - set(colors):
        sys.exit(f"04-touch/base.png has colours outside the palette: {sorted(used - set(colors))}")
    slots = [s for s in skeleton["slots"] if s["part"]]
    owner = assign(base, skeleton, slots, line, mats, edits, out.name)
    extra = underfill(base, owner, skeleton, slots, line)
    cleared = cleared_hidden(edits)
    parts = out / "parts"
    parts.mkdir(parents=True, exist_ok=True)
    stale = set(parts.glob("*.json"))
    for i, slot in enumerate(slots):
        img = np.where((owner == i)[..., None], base, 0).astype(np.uint8)
        for y, x, colour in extra.get(i, []):
            if (x, y) not in cleared.get(slot["part"], ()):
                img[y, x] = (*colour, 255)
        target = parts / f"{slot['part']}.json"
        replace_bytes(target, part_text(img, sym).encode("utf-8"))
        stale.discard(target)
    for file in stale:
        file.unlink()
    for sub, pattern in (("layers", "*.png"), ("review", "*-4x.png")):
        (out / sub).mkdir(parents=True, exist_ok=True)
        for file in (out / sub).glob(pattern):
            file.unlink()
    rig = {**skeleton, "edits": edits, "base": "../04-touch/base.png",
           "symbols": {".": None, **{v: k for k, v in sym.items()}}}
    status.write_json_atomic(out / "rig.json", rig)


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
