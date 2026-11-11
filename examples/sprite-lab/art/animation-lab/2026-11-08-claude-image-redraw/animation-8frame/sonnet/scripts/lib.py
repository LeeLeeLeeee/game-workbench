"""Small pixel-authoring toolbox for the 8-frame werewolf animations (Pillow + numpy only).

A frame is an (84, 96, 4) uint8 RGBA array with binary alpha.  Everything here is either
  * copy/cut/paste of existing clusters (reuse),
  * an integer shift or a nearest-neighbour rotation of a cut cluster (local transform), or
  * explicit pixel painting (px / stamp / line / fill) -- the hand-authored part.
Nothing here resamples or blends colours: every output colour is copied from a source pixel or taken from the
48-colour palette recovered in the previous (4-pose) experiment.
"""
from __future__ import annotations

import json
import math
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent
OLD = OUT.parent.parent / "sonnet"          # read-only previous 4-pose results
W, H = 96, 84
OUTLINE = (0x18, 0x13, 0x17)


def hexrgb(h: str):
    h = h.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))


def load(path) -> np.ndarray:
    return np.array(Image.open(path).convert("RGBA"))


def save(arr: np.ndarray, path) -> None:
    Image.fromarray(arr.astype(np.uint8), "RGBA").save(path)


def old_frame(motion: str, n: int) -> np.ndarray:
    return load(OLD / motion / "frames" / f"{n:02d}.png")


def blank() -> np.ndarray:
    return np.zeros((H, W, 4), np.uint8)


def alpha(f: np.ndarray) -> np.ndarray:
    return f[..., 3] > 0


# ---------------------------------------------------------------- masks
def poly_mask(points, shape=(H, W)) -> np.ndarray:
    """Polygon (list of (x, y) pixel-centre coordinates) -> boolean mask.  Vertices are pixel indices;
    pixels whose centre is inside (or on the edge of) the polygon are selected."""
    im = Image.new("L", (shape[1], shape[0]), 0)
    ImageDraw.Draw(im).polygon([(float(x), float(y)) for x, y in points], fill=1, outline=1)
    return np.array(im, bool)


def rect_mask(x0, y0, x1, y1, shape=(H, W)) -> np.ndarray:
    m = np.zeros(shape, bool)
    m[y0:y1 + 1, x0:x1 + 1] = True
    return m


def shift_mask(m: np.ndarray, dx: int, dy: int) -> np.ndarray:
    out = np.zeros_like(m)
    ys, xs = np.nonzero(m)
    ys2, xs2 = ys + dy, xs + dx
    ok = (ys2 >= 0) & (ys2 < m.shape[0]) & (xs2 >= 0) & (xs2 < m.shape[1])
    out[ys2[ok], xs2[ok]] = True
    return out


def neighbours4(m: np.ndarray) -> np.ndarray:
    """count of 4-neighbours that are True"""
    p = np.pad(m, 1)
    return p[:-2, 1:-1].astype(int) + p[2:, 1:-1] + p[1:-1, :-2] + p[1:-1, 2:]


def dilate(m: np.ndarray, diag=False) -> np.ndarray:
    p = np.pad(m, 1)
    out = p[1:-1, 1:-1] | p[:-2, 1:-1] | p[2:, 1:-1] | p[1:-1, :-2] | p[1:-1, 2:]
    if diag:
        out |= p[:-2, :-2] | p[:-2, 2:] | p[2:, :-2] | p[2:, 2:]
    return out


def erode(m: np.ndarray) -> np.ndarray:
    return ~dilate(~m)


def components(m: np.ndarray, diag=False):
    """list of boolean masks, 4-connected (8 if diag)"""
    seen = np.zeros_like(m, bool)
    out = []
    steps = [(1, 0), (-1, 0), (0, 1), (0, -1)] + ([(1, 1), (1, -1), (-1, 1), (-1, -1)] if diag else [])
    for y, x in zip(*np.nonzero(m)):
        if seen[y, x]:
            continue
        comp = np.zeros_like(m, bool)
        dq = deque([(y, x)])
        seen[y, x] = True
        while dq:
            cy, cx = dq.popleft()
            comp[cy, cx] = True
            for dy, dx in steps:
                ny, nx = cy + dy, cx + dx
                if 0 <= ny < m.shape[0] and 0 <= nx < m.shape[1] and m[ny, nx] and not seen[ny, nx]:
                    seen[ny, nx] = True
                    dq.append((ny, nx))
        out.append(comp)
    return out


# ---------------------------------------------------------------- cut / paste
def cut(f: np.ndarray, mask: np.ndarray) -> np.ndarray:
    """Return a full-canvas layer holding f's opaque pixels inside mask (everything else transparent)."""
    out = blank()
    sel = mask & alpha(f)
    out[sel] = f[sel]
    return out


def paste(dst: np.ndarray, layer: np.ndarray, dx: int = 0, dy: int = 0, under: bool = False) -> np.ndarray:
    """alpha-over (binary alpha) of layer shifted by (dx, dy) onto dst (in place).  under=True puts it behind."""
    ys, xs = np.nonzero(layer[..., 3] > 0)
    ys2, xs2 = ys + dy, xs + dx
    ok = (ys2 >= 0) & (ys2 < H) & (xs2 >= 0) & (xs2 < W)
    ys, xs, ys2, xs2 = ys[ok], xs[ok], ys2[ok], xs2[ok]
    if under:
        free = dst[ys2, xs2, 3] == 0
        dst[ys2[free], xs2[free]] = layer[ys[free], xs[free]]
    else:
        dst[ys2, xs2] = layer[ys, xs]
    return dst


def erase(dst: np.ndarray, mask: np.ndarray) -> np.ndarray:
    dst[mask] = 0
    return dst


def rotate(layer: np.ndarray, angle_deg: float, pivot, dx: float = 0, dy: float = 0) -> np.ndarray:
    """Nearest-neighbour rotation of a layer about pivot (x, y) [pixel-centre coords], then integer shift.
    Positive angle = clockwise on screen (y down).  Destination pixel centres are mapped back to the source."""
    a = math.radians(angle_deg)
    ca, sa = math.cos(a), math.sin(a)
    px, py = pivot
    out = blank()
    ys, xs = np.mgrid[0:H, 0:W]
    # destination -> source (inverse rotation), with the shift removed first
    xr = xs - px - dx
    yr = ys - py - dy
    sx = ca * xr + sa * yr + px
    sy = -sa * xr + ca * yr + py
    sxi = np.rint(sx).astype(int)
    syi = np.rint(sy).astype(int)
    ok = (sxi >= 0) & (sxi < W) & (syi >= 0) & (syi < H)
    src_a = np.zeros((H, W), bool)
    src_a[ok] = layer[syi[ok], sxi[ok], 3] > 0
    sel = ok & src_a
    out[sel] = layer[syi[sel], sxi[sel]]
    return out


def fill_pinholes(f: np.ndarray, color_from_neighbours=True) -> np.ndarray:
    """Fill transparent pixels that have >=3 opaque 4-neighbours (rotation holes); colour = most common neighbour."""
    a = alpha(f)
    nb = neighbours4(a)
    holes = (~a) & (nb >= 3)
    for y, x in zip(*np.nonzero(holes)):
        cols = []
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < H and 0 <= nx < W and a[ny, nx]:
                cols.append(tuple(f[ny, nx, :3]))
        if cols:
            best = max(set(cols), key=cols.count)
            f[y, x, :3] = best
            f[y, x, 3] = 255
    return f


def rebuild_outline(layer: np.ndarray, color=OUTLINE, inside_only=True) -> np.ndarray:
    """Make the silhouette ring of a layer exactly 1px of `color` (ring = opaque pixels with a transparent 4-neighbour)."""
    a = layer[..., 3] > 0
    ring = a & (neighbours4(a) < 4)
    # image border counts as outside because neighbours4 pads with False
    layer[ring, :3] = color
    layer[ring, 3] = 255
    return layer


def strip_outline_ring(layer: np.ndarray) -> np.ndarray:
    """Remove the 1px silhouette ring (to get an interior-only cluster that can be rotated/rebuilt)."""
    a = layer[..., 3] > 0
    ring = a & (neighbours4(a) < 4)
    out = layer.copy()
    out[ring] = 0
    return out


# ---------------------------------------------------------------- painting (hand-authored pixels)
def px(f: np.ndarray, x: int, y: int, color) -> None:
    if isinstance(color, str):
        color = hexrgb(color)
    f[y, x, :3] = color
    f[y, x, 3] = 255


def clear(f: np.ndarray, x: int, y: int) -> None:
    f[y, x] = 0


def stamp(f: np.ndarray, x0: int, y0: int, rows, legend: dict, transparent="."):
    """Paint an ASCII grid: rows[r][c] -> pixel (x0+c, y0+r).  legend maps char -> '#rrggbb' | None(=erase).
    The `transparent` char leaves the canvas untouched; ' ' as well."""
    for r, row in enumerate(rows):
        for c, ch in enumerate(row):
            if ch in (transparent, " "):
                continue
            v = legend[ch]
            if v is None:
                f[y0 + r, x0 + c] = 0
            else:
                px(f, x0 + c, y0 + r, v)


def line(f: np.ndarray, x0, y0, x1, y1, color) -> None:
    """Bresenham 1-px line."""
    dx, dy = abs(x1 - x0), -abs(y1 - y0)
    sx, sy = (1 if x0 < x1 else -1), (1 if y0 < y1 else -1)
    err = dx + dy
    while True:
        px(f, x0, y0, color)
        if x0 == x1 and y0 == y1:
            break
        e2 = 2 * err
        if e2 >= dy:
            err += dy
            x0 += sx
        if e2 <= dx:
            err += dx
            y0 += sy


def diff_count(a: np.ndarray, b: np.ndarray) -> int:
    return int((a != b).any(axis=2).sum())


# ---------------------------------------------------------------- viewing
BG = {"light": (232, 228, 220), "dark": (24, 26, 32), "mid": (120, 120, 128)}


def contact(frames, scale=5, bg="light", cols=4, crop=None, pad=3, labels=True):
    ims = []
    for f in frames:
        im = Image.fromarray(f, "RGBA")
        if crop:
            im = im.crop(crop)
        ims.append(im)
    w, h = ims[0].size
    rows = (len(ims) + cols - 1) // cols
    canvas = Image.new("RGBA", (cols * (w * scale + pad) + pad, rows * (h * scale + pad) + pad), BG[bg] + (255,))
    d = ImageDraw.Draw(canvas)
    for i, im in enumerate(ims):
        big = im.resize((w * scale, h * scale), Image.NEAREST)
        x = pad + (i % cols) * (w * scale + pad)
        y = pad + (i // cols) * (h * scale + pad)
        canvas.alpha_composite(big, (x, y))
        if labels:
            d.text((x + 2, y + 2), str(i + 1), fill=(200, 0, 0, 255))
    return canvas.convert("RGB")


def grid_view(f: np.ndarray, box, scale=12, bg=(226, 222, 214), overlay=None):
    """Zoomed single frame with a coordinate grid.  overlay: dict color->mask to tint."""
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    im = Image.fromarray(f, "RGBA").crop(box).resize((w * scale, h * scale), Image.NEAREST)
    canvas = Image.new("RGBA", (w * scale + 22, h * scale + 22), bg + (255,))
    canvas.alpha_composite(im, (22, 22))
    if overlay:
        ov = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
        od = ImageDraw.Draw(ov)
        for col, m in overlay.items():
            ys, xs = np.nonzero(m[y0:y1, x0:x1])
            for yy, xx in zip(ys, xs):
                od.rectangle([22 + xx * scale, 22 + yy * scale, 22 + xx * scale + scale - 1, 22 + yy * scale + scale - 1],
                             fill=col)
        canvas.alpha_composite(ov)
    d = ImageDraw.Draw(canvas)
    for gx in range(x0, x1 + 1):
        if gx % 5 == 0:
            X = 22 + (gx - x0) * scale
            d.line([(X, 22), (X, 22 + h * scale)], fill=(90, 90, 200, 255) if gx % 10 == 0 else (170, 170, 220, 255))
            if gx % 10 == 0:
                d.text((X + 1, 8), str(gx), fill=(0, 0, 0, 255))
    for gy in range(y0, y1 + 1):
        if gy % 5 == 0:
            Y = 22 + (gy - y0) * scale
            d.line([(22, Y), (22 + w * scale, Y)], fill=(90, 90, 200, 255) if gy % 10 == 0 else (170, 170, 220, 255))
            if gy % 10 == 0:
                d.text((1, Y + 1), str(gy), fill=(0, 0, 0, 255))
    return canvas.convert("RGB")


def read_json(p):
    return json.loads(Path(p).read_text())


def write_json(p, obj):
    Path(p).write_text(json.dumps(obj, indent=2, ensure_ascii=False) + "\n")
