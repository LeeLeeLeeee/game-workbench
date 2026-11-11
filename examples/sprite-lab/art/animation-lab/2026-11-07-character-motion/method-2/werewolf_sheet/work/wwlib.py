"""Planner helpers for the werewolf method-2 redraw (Python plans; Aseprite applies).

Nothing here writes into a .aseprite file.  Everything produces either a preview PNG, an ASCII dump, or a *patch text*
(`@px` / `@patch` blocks understood by tool.py) which tool.py compiles to per-pixel ops and applies through
Aseprite Lua (lua/apply_patch.lua -> Image:drawPixel).  Each applied pixel is journalled in pixel-edits.json with
before/after/reason/kind.
"""
import sys
from pathlib import Path
import numpy as np
from PIL import Image
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE / 'lib'))
sys.path.insert(0, str(HERE))
import lib, tool
from zoomview import render

ASSET = 'werewolf_sheet'
W, H = lib.W, lib.H
C2RGB, RGB2C = lib.char_maps(ASSET)


# ------------------------------------------------------------------ arrays <-> ascii
def cur(clip):
    """Export the draft through Aseprite and return the 8 frames as RGBA arrays (transparent = 0,0,0,0)."""
    tool.export(ASSET, clip)
    return [f.copy() for f in tool.frames(ASSET, clip)]


def key(k):
    a = lib.load_png(lib.M2 / ASSET / 'keys' / f'{k:02d}.png')
    a[a[..., 3] == 0] = 0
    return a


def ch_at(a, x, y):
    if a[y, x, 3] == 0:
        return '.'
    return RGB2C.get(tuple(int(v) for v in a[y, x, :3]), '?')


def chars(a):
    out = np.full(a.shape[:2], '.', dtype='<U1')
    for y in range(a.shape[0]):
        for x in range(a.shape[1]):
            out[y, x] = ch_at(a, x, y)
    return out


def set_ch(a, x, y, c):
    if c == '.':
        a[y, x] = 0
    else:
        a[y, x] = (*C2RGB[c], 255)


def from_rows(a, x0, y0, rows):
    """Write ASCII rows into array a at (x0,y0); '~' keeps the pixel, '.' clears it."""
    for dy, r in enumerate(rows):
        for dx, c in enumerate(r):
            if c == '~':
                continue
            set_ch(a, x0 + dx, y0 + dy, c)


def rows_of(a, x0, y0, x1, y1):
    return [''.join(ch_at(a, x, y) for x in range(x0, x1 + 1)) for y in range(y0, y1 + 1)]


def dump(a, x0, y0, x1, y1):
    return lib.dump(a, ASSET, x0, y0, x1, y1)


# ------------------------------------------------------------------ transforms (these are TRANSFORM kind, not hand drawing)
def shift_block(a, rect, dx, dy, src=None, clear=True):
    """Move the pixels inside rect (x0,y0,x1,y1 inclusive) of `src` (default a) by (dx,dy) into a copy of a.
    Pixels in the rect are first cleared (when clear) so the block really moves; transparent source pixels do not overwrite."""
    out = a.copy()
    s = a if src is None else src
    x0, y0, x1, y1 = rect
    if clear:
        out[y0:y1 + 1, x0:x1 + 1] = 0
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            if s[y, x, 3]:
                nx, ny = x + dx, y + dy
                if 0 <= nx < W and 0 <= ny < H:
                    out[ny, nx] = s[y, x]
    return out


def rowmap(a, mapping, x0=0, x1=W - 1):
    """Rebuild rows: mapping = {new_y: old_y}; rows not in mapping are kept.  (squash/stretch by dropping/duplicating rows)"""
    out = a.copy()
    for ny, oy in mapping.items():
        out[ny, x0:x1 + 1] = a[oy, x0:x1 + 1]
    return out


# ------------------------------------------------------------------ patch emission
def diff_tokens(cur_a, tgt_a):
    toks = []
    for y in range(H):
        for x in range(W):
            c, t = cur_a[y, x], tgt_a[y, x]
            cz = (c[3] == 0)
            tz = (t[3] == 0)
            if cz and tz:
                continue
            if not cz and not tz and tuple(c) == tuple(t):
                continue
            toks.append((x, y, ch_at(tgt_a, x, y)))
    return toks


def emit_px(name, frame, kind, reason, cur_a, tgt_a):
    toks = diff_tokens(cur_a, tgt_a)
    if not toks:
        return '', 0
    lines = [f'@px {name} frame={frame} kind={kind} reason="{reason}"']
    row = []
    for i, (x, y, c) in enumerate(toks):
        row.append(f'{x},{y}={c}')
        if len(row) == 12:
            lines.append(' '.join(row)); row = []
    if row:
        lines.append(' '.join(row))
    lines.append('@end')
    return '\n'.join(lines) + '\n', len(toks)


def emit_rows(name, frame, kind, reason, x0, y0, rows):
    out = [f'@patch {name} frame={frame} kind={kind} x={x0} y={y0} reason="{reason}"']
    out += list(rows)
    out.append('@end')
    return '\n'.join(out) + '\n'


# ------------------------------------------------------------------ previews
def strip_png(arrs, out, zoom=4, crop=None, bg=(200, 200, 200), titles=None, ruler=False, grid=10):
    imgs = [Image.fromarray(a.astype(np.uint8), 'RGBA') for a in arrs]
    render(imgs, zoom=zoom, crop=crop, bg=bg, titles=titles, ruler=ruler, grid=grid).save(out)
    return out


# ------------------------------------------------------------------ breathing warp (TRANSFORM): head block A | chest block B | static block C
def body_warp(a, hd, td, neck=44, waist=54):
    """Rows < neck move by hd (head+upper mane), rows neck..waist move by td (chest/shoulders/upper arms), rows > waist stay.
    Gaps at a seam are filled by repeating the row above (stretch); overlaps drop the covered row (squash)."""
    out = np.zeros_like(a)
    cov = np.zeros(H, bool)
    # paint B first, then A (may overwrite B's top rows), then C last (static block wins at the waist seam)
    for y in range(neck, waist + 1):
        ny = y + td
        if 0 <= ny < H:
            out[ny] = a[y]; cov[ny] = True
    for y in range(0, neck):
        ny = y + hd
        if 0 <= ny < H:
            out[ny] = a[y]; cov[ny] = True
    for y in range(waist + 1, H):
        out[y] = a[y]; cov[y] = True
    # fill gaps (rows between the blocks that nobody painted) by repeating the row above
    for y in range(1, H):
        if not cov[y]:
            out[y] = out[y - 1]; cov[y] = True
    return out


# ------------------------------------------------------------------ limb rasteriser (REDRAW helper: joints -> outlined, shaded pixels)
def capsule_mask(points, radii, shape=(H, W)):
    """union of capsules along a polyline (points=[(x,y),...] in pixel-centre coords, radii per point)."""
    m = np.zeros(shape, bool)
    for (p0, r0), (p1, r1) in zip(zip(points[:-1], radii[:-1]), zip(points[1:], radii[1:])):
        n = int(max(abs(p1[0] - p0[0]), abs(p1[1] - p0[1])) * 3) + 2
        for i in range(n + 1):
            t = i / n
            cx, cy, r = p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t, r0 + (r1 - r0) * t
            for y in range(int(cy - r - 1), int(cy + r + 2)):
                for x in range(int(cx - r - 1), int(cx + r + 2)):
                    if 0 <= x < shape[1] and 0 <= y < shape[0] and (x - cx) ** 2 + (y - cy) ** 2 <= (r + 0.25) ** 2:
                        m[y, x] = True
    return m


def outline_of(mask):
    o = np.zeros_like(mask)
    for y in range(mask.shape[0]):
        for x in range(mask.shape[1]):
            if mask[y, x]:
                continue
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                ny, nx = y + dy, x + dx
                if 0 <= ny < mask.shape[0] and 0 <= nx < mask.shape[1] and mask[ny, nx]:
                    o[y, x] = True
                    break
    return o


def paint_limb(a, mask, fill='r', lit='r', shade='B', deep='b', edge='K', outline=True, light=(-1, -1)):
    """paint a limb mask into a copy of a: outline K, lit edge colour on the up-left rim, shadow colour on the down-right rim."""
    out = a.copy()
    if outline:
        for y, x in zip(*np.where(outline_of(mask))):
            set_ch(out, x, y, edge)
    for y, x in zip(*np.where(mask)):
        def solid(dx, dy):
            nx, ny = x + dx, y + dy
            return 0 <= ny < mask.shape[0] and 0 <= nx < mask.shape[1] and mask[ny, nx]
        up, left = not solid(0, -1), not solid(-1, 0)
        down, right = not solid(0, 1), not solid(1, 0)
        if down or right:
            c = shade
        elif up or left:
            c = lit
        else:
            c = fill
        set_ch(out, x, y, c)
    return out
