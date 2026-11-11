"""Cut-out helpers shared by the three motions: a *piece* is a cluster cut from an old key with a polygon,
re-posed by a nearest-neighbour rotation about a joint, and drawn back with a rebuilt 1-px contour.
This is code-assisted reuse; every frame also gets explicit hand-painted repairs in its build script."""
from __future__ import annotations

import math

import numpy as np

from lib import *

OUTLINES = {(0x18, 0x13, 0x17), (0x1f, 0x19, 0x1e), (0x24, 0x1d, 0x23)}
IVORY_LUM = 190
TOUCHED = []          # masks of every re-posed piece drawn since the last reset (used to limit edge clean-up to limbs)
RING_DIAG = True      # 8-neighbour contour ring keeps corner pixels (4-neighbour ring made limbs ~13 % thinner)


def lum(rgb) -> np.ndarray:
    rgb = np.asarray(rgb, float)
    return 0.3 * rgb[..., 0] + 0.59 * rgb[..., 1] + 0.11 * rgb[..., 2]


def rot_pt(pt, pivot, angle_deg):
    """rotate a point about pivot (clockwise-positive on screen)"""
    a = math.radians(angle_deg)
    x, y = pt[0] - pivot[0], pt[1] - pivot[1]
    return (pivot[0] + math.cos(a) * x - math.sin(a) * y, pivot[1] + math.sin(a) * x + math.cos(a) * y)


class Piece:
    """A cut cluster.  interior = fur without its silhouette ring and without ivory claw pixels;
    claws = [(x, y, (r,g,b))] re-placed by explicit painting after every re-pose."""

    def __init__(self, frame, mask, pivot):
        layer = cut(frame, mask)
        self.pivot = tuple(pivot)
        a = layer[..., 3] > 0
        ring = a & (neighbours4(a) < 4)
        lm = lum(layer[..., :3].astype(float))
        ivory = a & (lm > IVORY_LUM)
        self.claws = [(int(x), int(y), tuple(int(v) for v in layer[y, x, :3])) for y, x in zip(*np.nonzero(ivory))]
        inter = layer.copy()
        inter[ivory] = 0                 # claws are re-placed by explicit painting; the old contour travels with the piece
        self.interior = inter

    def interior_posed(self, angle=0.0, dx=0, dy=0):
        return rotate(self.interior, angle, self.pivot, dx, dy)

    def claws_posed(self, angle=0.0, dx=0, dy=0):
        out = []
        for x, y, c in self.claws:
            nx, ny = rot_pt((x, y), self.pivot, angle)
            out.append((int(round(nx + dx)), int(round(ny + dy)), c))
        return out


def draw_parts(dst, parts, contour=OUTLINE, open_circles=(), skip_mask=None, rebuild_ring=False):
    """parts: [(interior_layer, claws)] drawn in order (later on top).  A 1-px contour ring is built around the union of the
    interiors; no ring inside `open_circles` [(cx,cy,r)] (joints that must merge into the body) or on `skip_mask` (own cap)."""
    union = np.zeros((H, W), bool)
    for inter, _ in parts:
        union |= inter[..., 3] > 0
    for _, claws in parts:
        for x, y, _c in claws:
            if 0 <= x < W and 0 <= y < H:
                union[y, x] = True
    TOUCHED.append(union.copy())
    ring = (dilate(union, diag=RING_DIAG) & ~union) if rebuild_ring else np.zeros((H, W), bool)
    yy, xx = np.mgrid[0:H, 0:W]
    for cx, cy, r in open_circles:
        ring &= ((xx - cx) ** 2 + (yy - cy) ** 2) > r * r
    if skip_mask is not None:
        ring &= ~skip_mask
    for inter, _ in parts:
        paste(dst, inter)
    dst[ring, :3] = contour
    dst[ring, 3] = 255
    for _, claws in parts:
        for x, y, c in claws:
            if 0 <= x < W and 0 <= y < H:
                px(dst, x, y, c)
    return dst


def fix_exposed_cut(frame, mask):
    """pixels of `mask` that now touch the background but are not contour-coloured are cut artefacts -> contour colour"""
    a = alpha(frame)
    edge = mask & a & (neighbours4(a) < 4)
    for y, x in zip(*np.nonzero(edge)):
        c = tuple(int(v) for v in frame[y, x, :3])
        if c not in OUTLINES and lum(c) <= IVORY_LUM:
            frame[y, x, :3] = OUTLINE
    return frame


def tone_map(src_pixels, ref_pixels):
    """Quantile matching of the non-outline luminance ramp of src onto ref (colours come from ref's own pixels)."""
    s_l = lum(src_pixels)
    r_sorted = ref_pixels[np.argsort(lum(ref_pixels))]
    n = len(s_l)
    pct = np.empty(n)
    pct[np.argsort(s_l, kind="stable")] = (np.arange(n) + 0.5) / n
    per_col = {}
    for i, c in enumerate(map(tuple, src_pixels.tolist())):
        per_col.setdefault(c, []).append(pct[i])
    out = {}
    for c, ps in per_col.items():
        j = min(int(float(np.mean(ps)) * len(r_sorted)), len(r_sorted) - 1)
        out[c] = tuple(int(v) for v in r_sorted[j])
    return out


def retone(layer, mapping):
    out = layer.copy()
    for y, x in zip(*np.nonzero(layer[..., 3] > 0)):
        c = tuple(int(v) for v in layer[y, x, :3])
        if c in mapping:
            out[y, x, :3] = mapping[c]
    return out


def nonoutline_pixels(layer):
    ys, xs = np.nonzero(layer[..., 3] > 0)
    cols = layer[ys, xs, :3]
    keep = np.array([tuple(int(v) for v in c) not in OUTLINES and lum(c) > 45 and lum(c) <= IVORY_LUM for c in cols])
    return cols[keep]


def remove_spurs(frame, mask, passes=2):
    """drop 1-px protrusions (opaque pixel with <=1 opaque 4-neighbour) inside `mask`, never ivory/eye-coloured pixels"""
    for _ in range(passes):
        a = alpha(frame)
        nb = neighbours4(a)
        for y, x in zip(*np.nonzero(mask & a & (nb <= 1))):
            c = frame[y, x, :3]
            if lum(c) <= IVORY_LUM and not (c[0] > 200 and c[2] < 140):      # keep claws/teeth and the golden eye
                frame[y, x] = 0
    return frame


def clean_limb_edges(frame, region, passes=2):
    """after limbs were re-posed: recolour non-contour fur on the silhouette inside `region` to the contour colour, then
    drop spurs and fill pinholes (all inside `region`); repeated because removing a spur exposes new silhouette pixels"""
    for _ in range(passes):
        fix_exposed_cut(frame, region)
        remove_spurs(frame, region)
        a = alpha(frame)
        holes = region & ~a & (neighbours4(a) >= 3)
        for y, x in zip(*np.nonzero(holes)):
            cols = [tuple(int(v) for v in frame[y + dy, x + dx, :3]) for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)) if a[y + dy, x + dx]]
            frame[y, x, :3] = max(set(cols), key=cols.count)
            frame[y, x, 3] = 255
    fix_exposed_cut(frame, region)
    return frame
