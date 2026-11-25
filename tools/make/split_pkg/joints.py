"""Fit and inspect joints on the confirmed sprite."""
import numpy as np
from PIL import Image, ImageDraw
from _common.image_ops import label_components as label, N4

from .geometry import along, BONE, is_group, JOINT, joint_points, LIGHT, segments, sides
from .segment import assign, held, line_mask, materials, part_bones


BONE_ON = 0.5         # share of a part's bone lines that must lie on its own pixels


PROPOSE_R, PROPOSE_SIGMA = 0.15, 0.1   # candidate radius and prior spread of --propose, shares of the height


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
