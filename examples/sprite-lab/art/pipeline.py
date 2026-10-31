"""Sprite Lab knight: native-grid sheets -> workbench strips (the final set; README.md).

    python3 art/pipeline.py            (from examples/sprite-lab; any cwd works)

It never generates or edits a source image. It reads three sheets that image_gen drew on a
coarse pixel grid (chosen by the prompt experiment: prompt-lab/report.md, metrics-r2.json, and for
walk/attack the round-3 blind review, metrics-r3.json):

  idle   prompt-lab/idle-p4-v1.png    2x2 sheet, ONLY frame 1 is used (the key frame)
  walk   prompt-lab/walk-p6-v1.png    4x2 sheet, 8 frames
  attack prompt-lab/attack-p6-v2.png  3x2 sheet, 6 frames

and writes:

  assets/characters/knight/{idle,walk,attack}.png   final strips (64n x 64, binary alpha)
  palettes/sprite-lab.gpl                           the one shared palette
  art/results.json                                  hashes, grids, anchors, bounds, scale factors
  art/review/                                       review images (not read by the game)

Steps
 1. Logical pixels: the grid detection and block-mode sampling are copied from
    prompt-lab/measure.py (`detect_grid`, `split_frames_grid`, `snap_palette`), so a frame here
    is pixel-for-pixel the logical frame the experiment measured.
 2. Placement on 64x64, lowest opaque row on y = 60 (GROUND_Y), 1 px transparent ring:
      walk    in place: the back edge of the helmet (`helmet`, measure.py's steel test) is the
              same canvas x in every frame, so the body stays put and the feet move under it.
      idle    the key frame uses the same helmet x as walk, so idle <-> walk does not jump.
      attack  the back (left) foot is planted: the toe of the leftmost foot in the bottom
              FOOT_ROWS rows is the same canvas x in every frame.
    The frames of a clip are composed on one union canvas. Only when that union is wider than
    62 or taller than 60 is the whole clip reduced, by one factor, nearest neighbour,
    bottom-anchored, one sampling grid (measure.py `shrink`). The factor is recorded.
 3. Idle frames 2-4 are a programmatic edit of the key frame (no new drawing): three horizontal
    bands above the belt (IDLE_BANDS) move down by 0 or 1 px per frame (IDLE_OFFSETS). A band
    moving down overwrites the last row of the band above the seam (that row is dropped) and the
    top row of the moved area becomes transparent. Belt, sword hand, sword, legs and feet never
    move.
 4. Alpha >= 128 -> 255, else 0 (already true for logical pixels; kept as a guard).
 5. One palette for all clips: (a) the 24-colour design list from the prompts, or (b) a <= 32
    colour median cut over every opaque output pixel. Both are rendered to
    review/palette-compare-4x.png; PALETTE_CHOICE is the one picked after looking at it.
"""
import hashlib
import json
import sys
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

sys.dont_write_bytecode = True
ART = Path(__file__).resolve().parent
GAME = ART.parent
LAB = ART / 'prompt-lab'
OUT_CHAR = GAME / 'assets' / 'characters' / 'knight'
PALETTE_PATH = GAME / 'palettes' / 'sprite-lab.gpl'
REVIEW = ART / 'review'
RESULTS = ART / 'results.json'
JUDGMENTS = GAME / '.workbench' / 'judgments.json'

W = H = 64
GROUND_Y = 60
MAX_W, MAX_H = 62, 60      # inside the 1 px ring, lowest row on y = 60
ALPHA = 128
FIT_TOL = 16
SNAP_DIST = 12
FOOT_ROWS = 3
LIGHT, DARK = (0xe8, 0xe8, 0xe8), (0x10, 0x10, 0x10)

CLIPS = {
    'idle': {'source': 'prompt-lab/idle-p4-v1.png', 'layout': (2, 2), 'anchor': 'helmetBack',
             'measured': 'prompt-lab/out/idle-p4-v1/frames.png'},
    'walk': {'source': 'prompt-lab/walk-p6-v1.png', 'layout': (4, 2), 'anchor': 'helmetBack',
             'measured': 'prompt-lab/out/walk-p6-v1/frames.png'},
    'attack': {'source': 'prompt-lab/attack-p6-v2.png', 'layout': (3, 2), 'anchor': 'backToe',
               'measured': 'prompt-lab/out/attack-p6-v2/frames.png'},
}
FRAME_COUNTS = {'idle': 4, 'walk': 8, 'attack': 6}

# Idle breathing, rows of the key frame's tight crop (row 0 = helmet top). Row 29 is the dark
# top edge of the belt; rows >= 29 never move. Bands: head (helmet + face, ends above the neck
# collar row 19), shoulders (pauldrons, buckler top, upper sword arm), waist (just above the belt).
IDLE_BANDS = [('head', 0, 20), ('shoulders', 20, 27), ('waist', 27, 29)]
IDLE_FIXED_FROM = 29
# Per frame, offset of (head, shoulders, waist): rest -> the whole upper body sinks 1 px ->
# it rises again from the waist up, the head last. Every offset is 0 or 1 and never larger
# for a lower band, so no row is ever duplicated.
IDLE_OFFSETS = [(0, 0, 0), (1, 1, 1), (1, 1, 0), (1, 0, 0)]

# The 24 colours every p3-p6 prompt listed (outline, steel, green, trim, leather, brass, skin,
# hair, eye), in prompt order.
DESIGN_24 = ['14121a', '3b4252', '6b7385', 'a3abbb', 'dde3ec', '22301c', '3d5230', '5f7a45', '8ea26a',
             'd9c99a', '2e1d14', '5a3622', '8a5a36', 'b98454', '6e4f1e', 'b58a2e', 'e8c45a', '8a5040',
             'c98a6a', 'f0c09a', '4a1f14', '8a3a20', 'c0602e', '2a5a7a']
MEDIAN_CUT_MAX = 32
EYE = '2a5a7a'
EYE_HUE = (180, 240)
EYE_MIN_SAT = 0.6
PALETTE_CHOICE = 'design24'
PALETTE_REASON = (
    'Picked after viewing review/palette-compare-4x.png (idle and attack, 4x, light and dark). (a) keeps '
    'the colours the brief names: a blue eye (with the eye rule, see eye_mask), auburn-red hair and a '
    'clearly green tunic. (b) is closer to the drawn colours in numbers (mean mapping distance 10.5 vs '
    '16.7 with the p5 sheets) but turns the eye into a dark grey dot, pulls the hair toward brown and the tunic toward '
    'olive. Steel, leather and outline look about the same in both. Re-checked after round 3 switched '
    'walk/attack to the p6 sheets: the same holds (distances now 9.6 vs 17.3). 23 of the 24 listed '
    'colours are used (#8a5040, the dark skin shade, is never the nearest); the .gpl keeps all 24 '
    'because it is the design list.')


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def load(path):
    return np.array(Image.open(path).convert('RGBA'))


# ------------------------------------------- grid (copied from prompt-lab/measure.py) ---

def edge_profile(a, axis):
    """Summed |colour+alpha| step between neighbours; index i = boundary between i and i+1."""
    op = a[..., 3] >= ALPHA
    c = np.concatenate([a[..., :3].astype(np.int32) * op[..., None], (op * 255)[..., None]], -1)
    d = np.abs(np.diff(c, axis=axis)).sum(-1)
    return d.sum(0 if axis == 1 else 1).astype(np.float64)


def spectral_periods(E, k=3, lo=4.0, hi=20.0):
    e = (E - E.mean()) * np.hanning(len(E))
    n = 1 << 16
    p = np.abs(np.fft.rfft(e, n)) ** 2
    f = np.fft.rfftfreq(n)
    idx = np.nonzero((f >= 1 / hi) & (f <= 1 / lo))[0]
    peaks = [i for i in idx[1:-1] if p[i] >= p[i - 1] and p[i] >= p[i + 1]]
    peaks.sort(key=lambda i: (-p[i], i))
    out = []
    for i in peaks:
        s = 1 / f[i]
        if all(abs(s - t) / t > 0.03 for t in out):
            out.append(float(s))
        if len(out) == k:
            break
    return out


def comb_offset(E, s):
    offs = np.arange(0, s, 0.25)
    k = np.arange(-1, int(len(E) / s) + 2)
    b = np.floor(offs[:, None] + k[None, :] * s + 0.5).astype(int)
    ok = (b >= 1) & (b <= len(E))
    g = np.where(ok, E[np.clip(b - 1, 0, len(E) - 1)], 0.0)
    r = g.sum(1) / np.maximum(ok.sum(1), 1)
    return float(offs[int(np.argmax(r))])


def block_index(n, s, o):
    i = np.floor((np.arange(n) + 0.5 - o) / s).astype(np.int64)
    return i - i.min()


def block_mode(a, sx, ox, sy, oy):
    """Mode colour per block -> (logical rgba, fit score). Same as measure.py without fitScoreExact."""
    h, w = a.shape[:2]
    bx, by = block_index(w, sx, ox), block_index(h, sy, oy)
    nbx, nby = int(bx.max()) + 1, int(by.max()) + 1
    bid = (by[:, None] * nbx + bx[None, :]).ravel()
    rgb = a[..., :3].reshape(-1, 3).astype(np.int64)
    op = a[..., 3].ravel() >= ALPHA
    nblocks = nbx * nby
    total = np.bincount(bid, minlength=nblocks)
    nop = np.bincount(bid[op], minlength=nblocks)
    ob, oc = bid[op], rgb[op]
    key = (oc[:, 0] >> 3) * 1024 + (oc[:, 1] >> 3) * 32 + (oc[:, 2] >> 3)
    comb = ob * 32768 + key
    u, cnt = np.unique(comb, return_counts=True)
    ub = u // 32768
    order = np.lexsort((u, -cnt, ub))
    first = np.ones(len(order), bool)
    first[1:] = ub[order][1:] != ub[order][:-1]
    sel = order[first]
    mode_key = np.full(nblocks, -1, np.int64)
    mode_key[ub[sel]] = u[sel] % 32768
    in_mode = key == mode_key[ob]
    sums = np.zeros((nblocks, 3))
    for ch in range(3):
        sums[:, ch] = np.bincount(ob[in_mode], weights=oc[in_mode, ch], minlength=nblocks)
    cm = np.bincount(ob[in_mode], minlength=nblocks)
    mean = np.floor(sums / np.maximum(cm, 1)[:, None] + 0.5).astype(np.int64)
    fit = float((np.abs(oc - mean[ob]).max(1) <= FIT_TOL).mean()) if len(oc) else 0.0
    alpha = (nop * 2 > total) & (cm > 0)
    logical = np.zeros((nby * nbx, 4), np.uint8)
    logical[alpha, :3] = mean[alpha]
    logical[alpha, 3] = 255
    return logical.reshape(nby, nbx, 4), fit


def detect_grid(a):
    ex, ey = edge_profile(a, 1), edge_profile(a, 0)
    cx, cy = spectral_periods(ex), spectral_periods(ey)
    trials = []
    for sx in cx:
        for sy in cy:
            ox, oy = comb_offset(ex, sx), comb_offset(ey, sy)
            fit = block_mode(a, sx, ox, sy, oy)[1]
            half = block_mode(a, sx, (ox + sx / 2) % sx, sy, (oy + sy / 2) % sy)[1]
            trials.append({'sx': sx, 'sy': sy, 'ox': ox, 'oy': oy, 'contrast': fit - half})
    best = max(trials, key=lambda t: (round(t['contrast'], 9), -t['sx'] - t['sy']))
    sx, sy = best['sx'], best['sy']
    ref = []
    for dx in np.arange(-1, 1.01, 0.25):
        for dy in np.arange(-1, 1.01, 0.25):
            ox, oy = (best['ox'] + dx) % sx, (best['oy'] + dy) % sy
            ref.append((block_mode(a, sx, ox, sy, oy)[1], -abs(dx) - abs(dy), ox, oy))
    _, _, ox, oy = max(ref)
    logical, fit = block_mode(a, sx, ox, sy, oy)
    half = block_mode(a, sx, (ox + sx / 2) % sx, sy, (oy + sy / 2) % sy)[1]
    return logical, {'blockSize': [round(sx, 3), round(sy, 3)], 'offset': [round(float(ox), 2), round(float(oy), 2)],
                     'fitScore': round(fit, 4), 'gridContrast': round(fit - half, 4),
                     'logicalSheetSize': [int(logical.shape[1]), int(logical.shape[0])]}


def snap_palette(frames):
    """Greedy clustering of the opaque colours, most frequent first (measure.py, per sheet)."""
    px = np.concatenate([f[f[..., 3] == 255][:, :3] for f in frames]).astype(np.int64)
    cols, cnt = np.unique(px, axis=0, return_counts=True)
    order = np.lexsort((cols[:, 2], cols[:, 1], cols[:, 0], -cnt))
    centres = []
    for c in cols[order]:
        if not centres or np.sqrt(((np.array(centres) - c) ** 2).sum(1)).min() > SNAP_DIST:
            centres.append(c)
    pal = np.array(centres, np.int64)
    out = []
    for f in frames:
        g = f.copy()
        m = g[..., 3] == 255
        d = ((g[m][:, None, :3].astype(np.int64) - pal[None]) ** 2).sum(-1)
        g[m, :3] = pal[np.argmin(d, 1)].astype(np.uint8)
        out.append(g)
    return out


def components(mask):
    """8-connected components; list of (ys, xs) in scan order."""
    h, w = mask.shape
    seen = np.zeros_like(mask, bool)
    out = []
    for y0, x0 in zip(*np.nonzero(mask)):
        if seen[y0, x0]:
            continue
        q = deque([(y0, x0)])
        seen[y0, x0] = True
        ys, xs = [], []
        while q:
            y, x = q.popleft()
            ys.append(y); xs.append(x)
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    v, u = y + dy, x + dx
                    if 0 <= v < h and 0 <= u < w and mask[v, u] and not seen[v, u]:
                        seen[v, u] = True
                        q.append((v, u))
        out.append((np.array(ys), np.array(xs)))
    return out


def split_line_near(counts, centre, half):
    lo, hi = max(1, int(centre - half)), min(len(counts) - 1, int(centre + half))
    seg = counts[lo:hi]
    m = seg.min()
    best, run, start = (0, lo), 0, 0
    for i, v in enumerate(seg):
        if v == m:
            if run == 0:
                start = i
            run += 1
            if run > best[0]:
                best = (run, lo + start + run // 2)
        else:
            run = 0
    return best[1]


def split_frames_grid(logical, cols, rows):
    """Cut at the emptiest line within +-40% of a cell around each nominal boundary; each
    component goes to the cell holding its centroid. Returns tight crops in reading order."""
    mask = logical[..., 3] == 255
    h, w = mask.shape
    bx = [split_line_near(mask.sum(0), k * w / cols, 0.4 * w / cols) for k in range(1, cols)]
    by = [split_line_near(mask.sum(1), k * h / rows, 0.4 * h / rows) for k in range(1, rows)]
    cells = [[] for _ in range(cols * rows)]
    for ys, xs in components(mask):
        c = int(np.searchsorted(by, ys.mean(), 'right')) * cols + int(np.searchsorted(bx, xs.mean(), 'right'))
        cells[c].append((ys, xs))
    crops = []
    for comp in cells:
        if not comp:
            continue
        ys = np.concatenate([c[0] for c in comp]); xs = np.concatenate([c[1] for c in comp])
        crop = np.zeros((ys.max() - ys.min() + 1, xs.max() - xs.min() + 1, 4), np.uint8)
        crop[ys - ys.min(), xs - xs.min()] = logical[ys, xs]
        crops.append(crop)
    return crops


def hsv(rgb):
    rgb = np.asarray(rgb, np.float64) / 255
    mx, mn = rgb.max(-1), rgb.min(-1)
    d = mx - mn
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    with np.errstate(invalid='ignore', divide='ignore'):
        h = np.where(mx == r, (g - b) / d % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) * 60
        s = np.where(mx > 0, d / mx, 0)
    return np.nan_to_num(h), s, mx


def opening3(m):
    def nb(x, fn):
        p = np.pad(x, 1)
        return fn([p[1 + dy:1 + dy + x.shape[0], 1 + dx:1 + dx + x.shape[1]]
                   for dy in (-1, 0, 1) for dx in (-1, 0, 1)], axis=0)
    return nb(nb(m, np.all), np.any)


def helmet_bbox(crop):
    """measure.py `helmet`: highest steel part after a 3x3 opening -> [x0, y0, x1, y1)."""
    _, s, v = hsv(crop[..., :3])
    steel = opening3((crop[..., 3] == 255) & (s < 0.30) & (v >= 0.25))
    comps = [(int(ys.min()), -len(ys), ys, xs) for ys, xs in components(steel)]
    big = max(-c[1] for c in comps)
    fill = lambda c: len(c[2]) / ((c[3].max() - c[3].min() + 1) * (c[2].max() - c[2].min() + 1))  # noqa: E731
    ok = [c for c in comps if -c[1] >= 0.25 * big and fill(c) >= 0.45]
    top, _, ys, xs = min(ok, key=lambda c: c[:2])
    return [int(xs.min()), top, int(xs.max()) + 1, int(ys.max()) + 1]


def back_foot(crop):
    """Leftmost opaque part in the bottom FOOT_ROWS rows -> [x0, x1) (x1 - 1 = toe)."""
    band = crop[-FOOT_ROWS:, :, 3] == 255
    parts = sorted((int(xs.min()), int(xs.max()) + 1) for _, xs in components(band))
    return list(parts[0])


def shrink(u, f):
    """Nearest-neighbour reduction by f < 1, bottom-anchored (measure.py)."""
    uh, uw = u.shape[:2]
    oh, ow = int(np.floor(uh * f)), int(np.floor(uw * f))
    sb = np.minimum(np.floor((np.arange(oh) + 0.5) / f).astype(int), uh - 1)
    rows = (uh - 1 - sb)[::-1]
    cols = np.minimum(np.floor((np.arange(ow) + 0.5) / f).astype(int), uw - 1)
    return u[rows][:, cols]


# ------------------------------------------------------------------- palette ---

def median_cut(colors, counts, max_colors):
    """Deterministic median cut on unique colours weighted by pixel count (v1 pipeline, unchanged)."""
    boxes = [(colors, counts)]
    while len(boxes) < max_colors:
        best, best_range = None, 0
        for i, (c, _) in enumerate(boxes):
            if len(c) < 2:
                continue
            r = int((c.max(0) - c.min(0)).max())
            if r > best_range:
                best, best_range = i, r
        if best is None:
            break
        c, n = boxes.pop(best)
        ch = int(np.argmax(c.max(0) - c.min(0)))
        order = np.lexsort((c[:, (ch + 2) % 3], c[:, (ch + 1) % 3], c[:, ch]))
        c, n = c[order], n[order]
        cum = np.cumsum(n)
        cut = int(np.searchsorted(cum, cum[-1] / 2, side='right'))
        cut = min(max(cut, 1), len(c) - 1)
        boxes[best:best] = [(c[:cut], n[:cut]), (c[cut:], n[cut:])]
    palette = [tuple(int(round(v)) for v in (c * n[:, None]).sum(0) / n.sum()) for c, n in boxes]
    return sorted(set(palette))


def nearest(rgb, palette):
    pal = np.array(palette, dtype=np.int64)
    d = ((rgb[:, None, :].astype(np.int64) - pal[None, :, :]) ** 2).sum(-1)
    return pal[np.argmin(d, axis=1)].astype(np.uint8)


def hex_rgb(h):
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def eye_mask(rgb):
    """Saturated blue = the eye. image_gen drew it darker than #2a5a7a, and plain nearest-RGB (also
    CIELAB) sends most eye pixels to steel #3b4252, so the eye flickers grey/blue between frames.
    Nothing else in the knight is this saturated and blue (steel stays below saturation 0.35)."""
    h, s, v = hsv(rgb)
    return (h >= EYE_HUE[0]) & (h <= EYE_HUE[1]) & (s >= EYE_MIN_SAT) & (v >= 0.25)


def map_colors(rgb, key, palette):
    out = nearest(rgb, palette)
    if key == 'design24':
        out[eye_mask(rgb)] = hex_rgb(EYE)
    return out


def apply_palette(clips, key, palette):
    out = {}
    for name, frames in clips.items():
        res = []
        for f in frames:
            g = f.copy(); m = g[..., 3] == 255
            g[m, :3] = map_colors(g[m, :3], key, palette)
            res.append(g)
        out[name] = res
    return out


def palette_candidates(clips):
    px = np.concatenate([f[f[..., 3] == 255][:, :3] for fs in clips.values() for f in fs]).astype(np.int64)
    cols, cnt = np.unique(px, axis=0, return_counts=True)
    cands = {'design24': [hex_rgb(h) for h in DESIGN_24],
             'mediancut32': median_cut(cols, cnt, MEDIAN_CUT_MAX)}
    stats = {}
    for k, pal in cands.items():
        mapped = map_colors(cols, k, pal).astype(np.int64)
        dist = np.sqrt(((mapped - cols) ** 2).sum(1))
        used = {tuple(c) for c in mapped.tolist()}
        stats[k] = {'colors': len(pal), 'usedColors': len(used),
                    'meanMappingDistance': round(float((dist * cnt).sum() / cnt.sum()), 2),
                    'maxMappingDistance': round(float(dist.max()), 2)}
    return cands, stats, int(len(cols))


def write_gpl(palette, path):
    lines = ['GIMP Palette', 'Name: sprite-lab', 'Columns: 8', '#']
    lines += [f'{r:3d} {g:3d} {b:3d}\t#{r:02x}{g:02x}{b:02x}' for r, g, b in palette]
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text('\n'.join(lines) + '\n', encoding='utf-8')


# ---------------------------------------------------------------- placement ---

def anchor_x(crop, kind):
    return helmet_bbox(crop)[0] if kind == 'helmetBack' else back_foot(crop)[1] - 1


def union_canvas(crops, anchors):
    """Bottom-aligned union of the crops with every anchor on one column. Returns
    (unions, anchor column in the union, per-crop left offset in the union)."""
    lefts = [-a for a in anchors]
    lo = min(lefts)
    uw = max(l + c.shape[1] for l, c in zip(lefts, crops)) - lo
    uh = max(c.shape[0] for c in crops)
    out = []
    for l, c in zip(lefts, crops):
        u = np.zeros((uh, uw, 4), np.uint8)
        u[uh - c.shape[0]:, l - lo:l - lo + c.shape[1]] = c
        out.append(u)
    return out, -lo


def place(unions, x0):
    uh, uw = unions[0].shape[:2]
    y0 = GROUND_Y + 1 - uh
    if x0 < 1 or x0 + uw > W - 1 or y0 < 1:
        raise ValueError(f'union {uw}x{uh} at x={x0} leaves the 1 px ring')
    frames = []
    for u in unions:
        f = np.zeros((H, W, 4), np.uint8)
        f[y0:y0 + uh, x0:x0 + uw] = u
        frames.append(f)
    return frames


def breathe(key, top, offsets):
    """Idle frame from the placed key frame: rows top+[band) move down by that band's offset."""
    f = key.copy()
    for y in range(top + IDLE_FIXED_FROM - 1, -1, -1):
        r = y - top
        off = next((o for (_, a, b), o in zip(IDLE_BANDS, offsets) if a <= r < b), 0) if r >= 0 else offsets[0]
        f[y] = key[y - off] if y - off >= 0 else 0
    return f


def binarize(f):
    g = f.copy()
    g[..., 3] = np.where(g[..., 3] >= ALPHA, 255, 0).astype(np.uint8)
    g[g[..., 3] == 0] = 0
    return g


def bounds(f):
    ys, xs = np.nonzero(f[..., 3])
    return [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1]


def tight(f):
    ys, xs = np.nonzero(f[..., 3] == 255)
    return f[ys.min():ys.max() + 1, xs.min():xs.max() + 1]


def build():
    rec, crops = {}, {}
    for name, c in CLIPS.items():
        a = load(ART / c['source'])
        logical, grid = detect_grid(a)
        cr = snap_palette(split_frames_grid(logical, *c['layout']))
        if name == 'idle':
            cr = cr[:1]
        crops[name] = cr
        rec[name] = {'source': 'art/' + c['source'], 'sourceSha256': sha(ART / c['source']),
                     'sourceSize': [int(a.shape[1]), int(a.shape[0])], 'grid': grid,
                     'sheetLayout': list(c['layout']), 'anchor': c['anchor']}

    # Walk and idle share one helmet column; centre their joint union inside the ring.
    hx = {n: [anchor_x(c, 'helmetBack') for c in crops[n]] for n in ('idle', 'walk')}
    lo = min(-a for n in hx for a in hx[n])
    hi = max(c.shape[1] - a for n in hx for c, a in zip(crops[n], hx[n]))
    helmet_col = 1 + (MAX_W - (hi - lo)) // 2 - lo

    placed = {}
    for name in CLIPS:
        cr, kind = crops[name], CLIPS[name]['anchor']
        anchors = [anchor_x(c, kind) for c in cr]
        unions, acol = union_canvas(cr, anchors)
        uh, uw = unions[0].shape[:2]
        factor = min(1.0, MAX_W / uw, MAX_H / uh)
        if factor < 1:
            unions = [shrink(u, factor) for u in unions]
        nh, nw = unions[0].shape[:2]
        if name == 'attack':
            x0 = 1 + (MAX_W - nw) // 2
        else:
            x0 = helmet_col - acol
        frames = [binarize(f) for f in place(unions, x0)]
        r = rec[name]
        r['logicalFrameSizes'] = [[int(c.shape[1]), int(c.shape[0])] for c in cr]
        r['anchorInCrop'] = anchors
        r['unionSize'] = [int(uw), int(uh)]
        r['scaleFactor'] = round(factor, 4)
        r['reduction'] = None if factor == 1 else {
            'factor': round(factor, 4), 'finalUnionSize': [int(nw), int(nh)],
            'method': 'nearest, bottom-anchored, one sampling grid for the whole clip',
            'why': f'union {uw}x{uh} does not fit {MAX_W}x{MAX_H}'}
        r['unionOrigin'] = [int(x0), int(GROUND_Y + 1 - nh)]
        placed[name] = frames

    # Idle: frames 2-4 are the key frame with the bands above the belt moved down.
    key = placed['idle'][0]
    top = rec['idle']['unionOrigin'][1] + (rec['idle']['unionSize'][1] - crops['idle'][0].shape[0])
    placed['idle'] = [breathe(key, top, o) for o in IDLE_OFFSETS]
    rec['idle']['framesUsedFromSheet'] = [1]
    rec['idle']['programmaticFrames'] = {
        'note': 'frames 2-4 are a programmatic edit of the key frame (frame 1 of the sheet); no new drawing',
        'keyFrameTopCanvasY': int(top),
        'bands': [{'name': n, 'canvasRows': [int(top + a), int(top + b)]} for n, a, b in IDLE_BANDS],
        'fixedFromCanvasRow': int(top + IDLE_FIXED_FROM),
        'offsetsPerFrame': [list(o) for o in IDLE_OFFSETS],
        'droppedCanvasRowPerFrame': [[int(top + b - 1) for (_, _, b), o, o2 in zip(IDLE_BANDS, offs, list(offs[1:]) + [0])
                                      if o > o2] for offs in IDLE_OFFSETS]}
    # Attack frame 1 vs idle: horizontal distance of the helmet back edge (clip switch).
    ak = helmet_bbox(tight(placed['attack'][0]))[0] + bounds(placed['attack'][0])[0]
    ik = helmet_bbox(tight(key))[0] + bounds(key)[0]
    rec['attack']['helmetBackXVsIdle'] = int(ak - ik)
    return placed, rec


def measured_match(name, crops_placed):
    """Do the unscaled logical frames equal the ones measure.py wrote (cross-check, not required)."""
    p = ART / CLIPS[name]['measured']
    if not p.exists():
        return None
    m = load(p)
    theirs = [tight(m[:, i * W:(i + 1) * W]) for i in range(m.shape[1] // W)]
    return [bool(a.shape == b.shape and (a == b).all()) for a, b in zip(theirs, crops_placed)]


# ------------------------------------------------------------------- review ---

def flatten(rgba, bg):
    base = Image.new('RGBA', (rgba.shape[1], rgba.shape[0]), bg + (255,))
    base.alpha_composite(Image.fromarray(rgba))
    return base.convert('RGB')


def zoom(img, k):
    return img.resize((img.width * k, img.height * k), Image.Resampling.NEAREST)


def review_strip(frames, bg, k, gap=4):
    g = gap * k if k > 1 else gap
    sheet = Image.new('RGB', (len(frames) * (W * k + g) + g, H * k + 2 * g), (0x80, 0x80, 0x80))
    for i, f in enumerate(frames):
        sheet.paste(zoom(flatten(f, bg), k), (g + i * (W * k + g), g))
    return sheet


def labelled(rows, labels):
    lh = 18
    width = max(r.width for r in rows)
    img = Image.new('RGB', (width, sum(r.height + lh for r in rows)), (0x80, 0x80, 0x80))
    d = ImageDraw.Draw(img); y = 0
    for r, t in zip(rows, labels):
        d.text((8, y + 3), t, fill=(255, 255, 255)); y += lh
        img.paste(r, (0, y)); y += r.height
    return img


def onion(frames, guides):
    """All frames of the clip stacked at 1/n opacity each, 4x, with guide lines
    (ground row y = 60 in red, anchor column in blue)."""
    acc = np.zeros((H, W, 3)); cov = np.zeros((H, W))
    for f in frames:
        m = f[..., 3] == 255
        acc[m] += f[m, :3]; cov[m] += 1
    n = len(frames)
    bg = np.array(LIGHT, np.float64)
    img = bg * (1 - cov[..., None] / n) + acc / n
    im = zoom(Image.fromarray(img.round().astype(np.uint8)), 4)
    d = ImageDraw.Draw(im)
    d.rectangle([0, GROUND_Y * 4 + 3, W * 4 - 1, GROUND_Y * 4 + 3], fill=(220, 30, 30))
    for x in guides:
        d.rectangle([x * 4 + 1, 0, x * 4 + 2, H * 4 - 1], fill=(30, 90, 220))
    return im


def write_reviews(final, pal_cands, pre_palette, fps):
    REVIEW.mkdir(parents=True, exist_ok=True)
    for old in REVIEW.iterdir():
        old.unlink()
    for name, fr in final.items():
        for bg, tag in [(LIGHT, 'light'), (DARK, 'dark')]:
            review_strip(fr, bg, 1).save(REVIEW / f'{name}-1x-{tag}.png')
            review_strip(fr, bg, 4).save(REVIEW / f'{name}-4x-{tag}.png')
        ms = int(round(1000 / fps[name] / 10)) * 10
        gif = [zoom(flatten(f, LIGHT), 4) for f in fr]
        gif[0].save(REVIEW / f'{name}-4x.gif', save_all=True, append_images=gif[1:], duration=ms, loop=0, disposal=1)
    rows, labels = [], []
    for name, fr in final.items():
        for bg, tag in [(LIGHT, 'light'), (DARK, 'dark')]:
            rows.append(review_strip(fr, bg, 4)); labels.append(f'{name}  {len(fr)} frames, 4x, {tag}')
    labelled(rows, labels).save(REVIEW / 'contact-4x.png')
    for name, fr in final.items():
        guides = []
        if name in ('idle', 'walk'):
            guides = [bounds(fr[0])[0] + helmet_bbox(tight(fr[0]))[0]]
        else:
            b = bounds(fr[0]); guides = [b[0] + back_foot(tight(fr[0]))[1] - 1]
        onion(fr, guides).save(REVIEW / f'{name}-onion-4x.png')
    # Palette comparison: every clip mapped to (a) and (b), 4x on light and dark.
    rows, labels = [], []
    for key, title in [('design24', '(a) 24-colour design list'), ('mediancut32', '(b) median cut <= 32')]:
        mapped = apply_palette(pre_palette, key, pal_cands[key])
        for bg, tag in [(LIGHT, 'light'), (DARK, 'dark')]:
            for name in ('idle', 'attack'):
                rows.append(review_strip(mapped[name][:4] if name == 'idle' else mapped[name][2:5], bg, 4))
                labels.append(f'{title}: {name}, 4x, {tag}')
    labelled(rows, labels).save(REVIEW / 'palette-compare-4x.png')


# --------------------------------------------------------------------- main ---

def strip(frames):
    return np.concatenate(frames, 1)


def save_png(a, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(a).save(path, optimize=False)


def run():
    placed, rec = build()
    rec['idle']['matchesMeasureOutput'] = measured_match('idle', [tight(placed['idle'][0])])
    # measure.py reduced these (its feet-aligned union is wider): walk by 0.9394, attack by 0.9254.
    # The strips equal the round-3 assemblies in prompt-lab/out-r3/ instead.
    rec['walk']['matchesMeasureOutput'] = None
    rec['attack']['matchesMeasureOutput'] = None

    cands, stats, n_src = palette_candidates(placed)
    palette = cands[PALETTE_CHOICE]
    final = apply_palette(placed, PALETTE_CHOICE, palette)
    write_gpl(palette, PALETTE_PATH)

    fps = {k.split('/')[1]: v for k, v in json.loads(JUDGMENTS.read_text(encoding='utf-8'))['fps'].items()}
    for name, fr in final.items():
        assert len(fr) == FRAME_COUNTS[name], name
        out = OUT_CHAR / f'{name}.png'
        save_png(strip(fr), out)
        r = rec[name]
        r['output'] = f'assets/characters/knight/{name}.png'
        r['outputSha256'] = sha(out)
        r['frames'] = [{'frame': i + 1, 'bounds': bounds(f), 'height': bounds(f)[3] - bounds(f)[1],
                        'lowestRow': bounds(f)[3] - 1,
                        'anchorX': bounds(f)[0] + anchor_x(tight(f), CLIPS[name]['anchor'])}
                       for i, f in enumerate(fr)]
        r['uniqueFrames'] = len({f.tobytes() for f in fr})
        r['eyePixelsPerFrame'] = [int(eye_mask(f[f[..., 3] == 255][:, :3]).sum()) for f in placed[name]]
        r['fps'] = fps[name]
    write_reviews(final, cands, placed, fps)
    report = {
        'frameSize': [W, H], 'groundY': GROUND_Y, 'alphaThreshold': ALPHA,
        'palette': {'file': 'palettes/sprite-lab.gpl', 'sha256': sha(PALETTE_PATH), 'choice': PALETTE_CHOICE,
                    'colors': len(palette), 'reason': PALETTE_REASON, 'sourceUniqueColors': n_src,
                    'candidates': stats, 'comparison': 'art/review/palette-compare-4x.png'},
        'clips': rec,
        'review': sorted(p.name for p in REVIEW.iterdir()),
    }
    RESULTS.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({n: {'frames': len(f), 'scale': rec[n]['scaleFactor'], 'sha256': rec[n]['outputSha256'][:12]}
                      for n, f in final.items()} | {'palette': f'{PALETTE_CHOICE} ({len(palette)})'}))
    return report


if __name__ == '__main__':
    run()
