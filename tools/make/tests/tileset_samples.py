"""Portable synthetic samples from the independent P6 review probes/synth.py and e6_harmonize.py."""
import collections
import tileset as T
import numpy as np
import tileset_geometry as g

def settings(layout=16, view="side", size=16):
    return {"tileSize": size, "layout": layout, "view": view,
            "upper": {"source": "words", "description": "grass"}, "lower": {"source": "words", "description": "dirt"}}

def classify(s, mask, x, y, w, h):
    """True = upper at pixel (x,y) of a tile with `mask` (the reference rule, no grid lines)."""
    quarter = s["view"] == "quarter"
    u = (x + .5) / w + (y + .5) / h - .5 if quarter else (x + .5) / w
    v = (y + .5) / h - (x + .5) / w + .5 if quarter else (y + .5) / h
    if s["layout"] == 16:
        val = ((mask & 1) and (1 - u) * (1 - v)) + ((mask & 2) and u * (1 - v)) + ((mask & 4) and u * v) + ((mask & 8) and (1 - u) * v)
        return val >= .5
    if mask is None:
        return False
    dx = -1 if u < .25 else 1 if u > .75 else 0
    dy = -1 if v < .25 else 1 if v > .75 else 0
    if dx == 0 and dy == 0:
        return True
    return any(b["dx"] == dx and b["dy"] == dy and (mask & b["bit"]) for b in g.RULES["neighbors"])

def paint(s, upper_color, lower_color, tile_painter=None, island=None):
    """Sample picture. tile_painter(mask, x, y, w, h, is_upper, gx, gy) -> RGBA tuple, default flat colours."""
    cols, rows = g.island_size(s)
    w, h = g.tile_size(s)
    W, H = g.canvas(s)
    img = np.zeros((H, W, 4), np.uint8)
    tm = g.tile_mask(s)
    rowsd = island or g.ISLAND
    for gy in range(rows):
        for gx in range(cols):
            mask = g.mask_at(s["layout"], gx, gy, rowsd)
            px, py = g.position(s, gx, gy)
            for y in range(h):
                for x in range(w):
                    if not tm[y, x]:
                        continue
                    up = classify(s, mask, x, y, w, h)
                    img[py + y, px + x] = tile_painter(mask, x, y, w, h, up, gx, gy) if tile_painter else (upper_color if up else lower_color)
    return img


def reference_harmonize(tiles, lower, s):
    layout = s["layout"]
    parent = {}
    def find(x):
        while parent.setdefault(x, x) != x:
            parent[x] = parent[parent[x]]; x = parent[x]
        return x
    arrs = {i: t for i, t in enumerate(tiles)}; arrs[-1] = lower
    for direction in ("right", "bottom"):
        if s["view"] == "quarter":
            ay, ax, by, bx = T.shared_pixels(s, direction)
        elif direction == "right":
            ay = by = np.arange(tiles[0].shape[0]); ax, bx = np.full_like(ay, -1), np.zeros_like(ay)
        else:
            ax = bx = np.arange(tiles[0].shape[1]); ay, by = np.full_like(ax, -1), np.zeros_like(ax)
        for a, b in g.neighbour_pairs(layout, direction):
            for y1, x1, y2, x2 in zip(ay, ax, by, bx):
                ra = find((a, int(y1) % arrs[a].shape[0], int(x1) % arrs[a].shape[1])); rb = find((b, int(y2) % arrs[b].shape[0], int(x2) % arrs[b].shape[1]))
                parent[ra] = rb
    groups = collections.defaultdict(list)
    for node in list(parent):
        groups[find(node)].append(node)
    changed = 0
    for nodes in groups.values():
        cnt = collections.Counter(tuple(arrs[i][y, x]) for i, y, x in nodes)
        win = np.array(cnt.most_common(1)[0][0], np.uint8)
        for i, y, x in nodes:
            if tuple(arrs[i][y, x]) != tuple(win):
                arrs[i][y, x] = win; changed += 1
    return changed, len(parent)
