"""Small light feature normalization (automated rule, part of the conversion; NOT hand drawing).

Why: claws, teeth and eye highlights are ~1 enlarged source pixel (7-10 source px). Where the source's
irregular grid made the snapped cells narrow (5-6 px), one feature covered the majority of two cells and
came out 2-3 px; where neighbouring columns snapped their rows differently, claws standing in one row in
the source landed on different rows.

Rule, per source cell (logical coordinates):
 1. Features: 4-connected source pixels with alpha >= 250 and OKLab L >= 0.80, 15..200 px.
 2. Footprint size: nx = max(1, round(w / s)), ny = max(1, round(h / s)) (w, h = feature bbox, s = 7.5).
 3. Target = the nx x ny block of opaque cells (5x5 around the centroid cell, overlapping the feature) whose
    centre is nearest the feature's source centroid (ties: larger overlap).
 4. Row groups: 1-px features whose centroids are < 0.5 s apart vertically and < 3.5 s apart horizontally
    (transitively; claws of one foot, the two teeth) share one row = the candidate row whose cell centres
    are closest to their source centroids. Their columns keep the source spacing: the best placed member
    is the anchor, every other member takes, among its own target / currently light columns, the one whose
    offset from the anchor is closest to round(source dx / s).
 5. Light cells that the feature overlaps more than any other feature, outside its target, are given
    (a) the dominant non-light colour of their own source rectangle: alpha >= 128, L < 0.80 and at least
        RIM px away from the feature (the generator's soft edge is a blend, not a source colour), >= 8 px,
        median, palette-mapped; else
    (c) the colour of the next cell on the side away from the target (what the source shows beyond the
        feature, e.g. the foot above a claw); else
    (d) the most common non-light 4-neighbour.
    A target cell that is not light gets the feature's own colour (mean of its pixels, palette-mapped) only
    when its current colour is clearly not feature-like (L < 0.60, e.g. outline or fur after a row move);
    a gold eye sampled just under the lightness limit keeps its own sampled colour.
Returns the edited logical image and the list of edits {logical, before, after, reason}.
"""
import numpy as np

from palette import oklab

LIGHT_L = 0.80
AREA = (15, 200)
RIM = 2


def components(mask):
    H, W = mask.shape
    seen = np.zeros_like(mask)
    out = []
    for y, x in zip(*np.nonzero(mask)):
        if seen[y, x]:
            continue
        stack, pts = [(y, x)], []
        seen[y, x] = True
        while stack:
            cy, cx = stack.pop()
            pts.append((cy, cx))
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                ny, nx = cy + dy, cx + dx
                if 0 <= ny < H and 0 <= nx < W and mask[ny, nx] and not seen[ny, nx]:
                    seen[ny, nx] = True
                    stack.append((ny, nx))
        out.append(np.array(pts))
    return out


def dilate(m):
    """3x3 binary dilation."""
    H, W = m.shape
    p = np.pad(m, 1)
    out = np.zeros_like(m)
    for dy in range(3):
        for dx in range(3):
            out |= p[dy:dy + H, dx:dx + W]
    return out


def lightness(rgb):
    return oklab(np.asarray(rgb, np.float64).reshape(-1, 3))[:, 0]


def nearest(pal_rgb, rgb):
    plab = oklab(np.array(pal_rgb))
    c = oklab(np.asarray(rgb, np.float64)[None])[0]
    return list(pal_rgb[int(((plab - c) ** 2).sum(1).argmin())])


def rect(meta, i, j):
    return meta["xLines"][j][i], meta["xLines"][j][i + 1], meta["yLines"][i][j], meta["yLines"][i][j + 1]


def normalize(a, meta, lg, pal_rgb, scale):
    rows, cols = meta["rows"], meta["cols"]
    op = a[..., 3] >= 250
    Ls = np.zeros(op.shape)
    Ls[op] = lightness(a[op][:, :3])
    feats = [c for c in components(op & (Ls >= LIGHT_L)) if AREA[0] <= len(c) <= AREA[1]]
    lop = lg[..., 3] > 0
    Ll = np.zeros(lop.shape)
    Ll[lop] = lightness(lg[lop][:, :3])
    llight = lop & (Ll >= LIGHT_L)
    fmask = np.zeros(a.shape[:2], np.int32) - 1
    for n, c in enumerate(feats):
        fmask[c[:, 0], c[:, 1]] = n

    def overlap(n, i, j):
        x0, x1, y0, y1 = rect(meta, i, j)
        return int((fmask[y0:y1, x0:x1] == n).sum()), max((x1 - x0) * (y1 - y0), 1)

    def centre(i, j):
        x0, x1, y0, y1 = rect(meta, i, j)
        return (x0 + x1) / 2.0, (y0 + y1) / 2.0

    info = []
    for n, c in enumerate(feats):
        cy, cx = c.mean(0)
        h, w = int(np.ptp(c[:, 0])) + 1, int(np.ptp(c[:, 1])) + 1
        nx, ny = max(1, int(round(w / scale))), max(1, int(round(h / scale)))
        nx, ny = min(nx, 3), min(ny, 3)
        # centroid cell
        ci = cj = None
        for j in range(rows):
            for i in range(cols):
                x0, x1, y0, y1 = rect(meta, i, j)
                if x0 <= cx < x1 and y0 <= cy < y1:
                    ci, cj = i, j
        if ci is None:
            ci, cj = int((cx - meta["phase"][0]) // scale), int((cy - meta["phase"][1]) // scale)
        ov = {}
        for j in range(max(cj - 2, 0), min(cj + 3, rows)):
            for i in range(max(ci - 2, 0), min(ci + 3, cols)):
                ov[(i, j)] = overlap(n, i, j)
        lit = [cc for cc, (cnt, _) in ov.items() if cnt > 0 and llight[cc[1], cc[0]]]
        best = None
        for j0 in range(max(cj - 2, 0), min(cj + 3, rows) - ny + 1):
            for i0 in range(max(ci - 2, 0), min(ci + 3, cols) - nx + 1):
                cells = [(i0 + di, j0 + dj) for dj in range(ny) for di in range(nx)]
                if not all(lop[jj, ii] for ii, jj in cells):
                    continue
                tot = sum(ov[cc][0] for cc in cells)
                if tot == 0:
                    continue
                bx = np.mean([centre(*cc)[0] for cc in cells])
                by = np.mean([centre(*cc)[1] for cc in cells])
                key = (-round(float(np.hypot(bx - cx, by - cy)), 3), tot)   # nearest to the centroid, then overlap
                if best is None or key > best[0]:
                    best = (key, cells)
        if best is None:
            continue
        info.append({"n": n, "centroid": (float(cx), float(cy)), "size": (w, h), "foot": (nx, ny),
                     "target": best[1], "dist": -best[0][0], "ov": ov, "lit": lit,
                     "colour": nearest(pal_rgb, a[c[:, 0], c[:, 1], :3].mean(0))})
    # row groups of 1x1 features (claws on one foot, the two teeth): one shared row, source spacing kept
    singles = [f for f in info if f["foot"] == (1, 1)]
    parent = list(range(len(singles)))

    def find(k):
        while parent[k] != k:
            parent[k] = parent[parent[k]]
            k = parent[k]
        return k
    for p in range(len(singles)):
        for q in range(p + 1, len(singles)):
            (xa, ya), (xb, yb) = singles[p]["centroid"], singles[q]["centroid"]
            if abs(ya - yb) < 0.5 * scale and abs(xa - xb) < 3.5 * scale:
                parent[find(p)] = find(q)
    groups = {}
    for k in range(len(singles)):
        groups.setdefault(find(k), []).append(singles[k])
    for g in groups.values():
        if len(g) < 2:
            continue
        # shared row: the candidate row closest to the members' source centroids
        cand_rows = {f["target"][0][1] for f in g} | {cc[1] for f in g for cc in f["lit"]}
        cost = {}
        for r in cand_rows:
            if all(0 <= r < rows and lop[r, f["target"][0][0]] for f in g):
                cost[r] = sum(abs(f["centroid"][1] - centre(f["target"][0][0], r)[1]) for f in g)
        if not cost:
            continue
        r = min(cost, key=lambda k: (cost[k], k))
        # columns: anchor = best placed member; others keep round(source dx / s) from it
        anchor = min(g, key=lambda f: f["dist"])
        ca = anchor["target"][0][0]
        for f in g:
            col = f["target"][0][0]
            if f is not anchor:
                e = int(round((f["centroid"][0] - anchor["centroid"][0]) / scale))
                options = sorted({col} | {cc[0] for cc in f["lit"]})
                options = [o for o in options if lop[r, o]]
                if options:
                    col = min(options, key=lambda o: (abs((o - ca) - e), abs(o - col)))
            if (col, r) != f["target"][0]:
                f["grouped"] = True
            f["target"] = [(col, r)]
    out = lg.copy()
    edits = []
    claimed = set(cc for f in info for cc in f["target"])
    for f in info:
        n = f["n"]
        for (i, j) in f["target"]:
            if not llight[j, i] and (not lop[j, i] or Ll[j, i] < 0.60):
                after = f["colour"] + [255]
                edits.append({"logical": [i, j], "before": out[j, i].tolist(), "after": after,
                              "reason": f"light feature {f['size'][0]}x{f['size'][1]} src px -> {f['foot'][0]}x{f['foot'][1]} px: target cell"
                                        + (" (row shared with neighbouring claws/teeth)" if f.get("grouped") else "")})
                out[j, i] = after
        for (i, j), (cnt, area) in f["ov"].items():
            if (i, j) in f["target"] or (i, j) in claimed or not llight[j, i] or cnt == 0:
                continue
            others = [g for g in info if g is not f and (i, j) in g["ov"]]
            if any(g["ov"][(i, j)][0] > cnt for g in others):
                continue
            x0, x1, y0, y1 = rect(meta, i, j)
            blk = a[y0:y1, x0:x1]
            fm = fmask == n
            for _ in range(RIM):
                fm = dilate(fm)
            near = fm[y0:y1, x0:x1]                       # the feature plus its soft rim
            keep = (blk[..., 3] >= 128) & ~near
            def nonlight(mask):
                if not mask.any():
                    return np.zeros((0, 3))
                kl = lightness(blk[mask][:, :3])
                return blk[mask][kl < LIGHT_L][:, :3]
            px = nonlight(keep)
            ti, tj = min(f["target"], key=lambda t: abs(t[0] - i) + abs(t[1] - j))
            bi, bj = i + int(np.sign(i - ti)), j + int(np.sign(j - tj))
            if len(px) >= 8:
                after = nearest(pal_rgb, np.median(px, axis=0)) + [255]
                how = "dominant non-light colour of its own source rectangle"
            elif 0 <= bi < cols and 0 <= bj < rows and lop[bj, bi] and not llight[bj, bi]:
                after = out[bj, bi].tolist()
                how = "colour of the next cell on the side away from the target"
            else:
                nb = [tuple(out[jj, ii, :3]) for ii, jj in ((i - 1, j), (i + 1, j), (i, j - 1), (i, j + 1))
                      if 0 <= ii < cols and 0 <= jj < rows and lop[jj, ii] and not llight[jj, ii]]
                if not nb:
                    continue
                vals, cnts = np.unique(np.array(nb), axis=0, return_counts=True)
                after = [int(v) for v in vals[cnts.argmax()]] + [255]
                how = "most common non-light neighbour (source rectangle is almost all feature)"
            edits.append({"logical": [i, j], "before": out[j, i].tolist(), "after": after,
                          "reason": f"light feature {f['size'][0]}x{f['size'][1]} src px drawn {f['foot'][0]}x{f['foot'][1]} px: extra cell -> {how}"})
            out[j, i] = after
    return out, edits, info
