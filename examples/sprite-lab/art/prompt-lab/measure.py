"""Measure the 64-native idle prompt experiment (README.md in this folder).

    python3 art/prompt-lab/measure.py      (from examples/sprite-lab; any cwd works)

Reads idle-p{1..4}-v{1,2}.png, the baseline strip ../v1-illustration/strips/idle.png (the v1 idle that
shipped in assets/ before the native-grid pipeline replaced it) and its source ../raw/idle-body-v1.png. Never edits them. Writes:

  out/<name>/frames.png   64n x 64 strip, binary alpha, colours snapped to the sheet's own palette
  metrics.json            every number below, per candidate
  blind/<LETTER>.png      review sheets (1x and 4x, light #e8e8e8 / dark #101010), no names
  blind-map.json          letter -> candidate (for after the review)

Per sheet:
 1. Grid: image_gen does not keep the asked 8x block, so the block size is detected per axis.
    Period candidates = the strongest peaks (period 4..20 px) of the power spectrum of the
    summed colour+alpha edge profile; offset = the phase where the edge comb is strongest.
    Among the top-3 x 3 period pairs the one with the largest 2D mode-fit contrast wins
    (fit at the chosen offset minus fit with the grid shifted half a block: a true grid
    loses most of its fit when shifted, a wrong one barely changes). The offset is then
    refined (+-1 px, 0.25 steps) on the fit score itself.
    fitScore = share of opaque (alpha>=128) image pixels whose colour is within 16 (max RGB
    channel) of their block's mode colour (mode over 5-bit-per-channel bins, mode colour =
    mean of the modal bin). gridContrast = fitScore - fit with the grid shifted half a block:
    the honest "is there a grid at all" number (a smooth illustration scores ~0.01).
    fitScoreExact = share exactly equal to the block's most frequent
    exact RGB (low for every sheet: the PNGs carry ~80-90k noisy colours).
 2. Logical image: one pixel per block, opaque when the majority of the block has alpha>=128,
    colour = mode colour. Colours are then snapped to the sheet's own palette (greedy
    clustering by frequency, RGB distance <= 12). Frames = connected alpha components
    (8-connected) grouped into the 2x2 sheet cells (cells split at the emptiest column/row
    near the middle). Each frame is placed unscaled on a 64x64 canvas: lowest opaque row
    on y=60; frames 2..n shifted in x so their feet band (bottom 4 rows) best overlaps
    frame 1's (IoU); the union is centred inside the 1 px transparent ring. If the union is
    taller than 58 px or wider than 62 px, every frame is reduced by the same smallest factor
    that fits (nearest neighbour, one sampling grid, bottom-anchored) and that is recorded.
 3. Metrics: see `frame_metrics` / `sheet_metrics`.

Round 2 (walk / attack, report.md "결정"):

    python3 art/prompt-lab/measure.py --round2

Reads the sheets in ROUND2 (walk 4x2, attack 3x2) and the idle key frame
out/idle-p4-v1/frames.png frame 0 (written by round 1; run round 1 first). Never edits them.
Writes out/<name>/frames.png and metrics-r2.json; round-1 files are not touched.
Same steps 1-3 as above, except the sheet is split into its cols x rows cells (`split_frames_grid`),
plus identity metrics against the key frame (`identity`), measured on the logical frames
before any reduction:
  helmet       = the highest steel-coloured component (sat < 0.30, value >= 0.25) after a 3x3
                 opening (drops the 1-2 px sword blade and smear arc), ignoring parts smaller than
                 1/4 of the frame's largest steel part or filling < 45% of their bbox (a thick raised
                 blade on the grid-less sheets); width = its bbox width (dome + brim + face guard,
                 without the dark outline and brass crest).
  bodyHeight   = helmet top row -> lowest opaque row (ignores a raised sword; crest and the
                 outline above the dome are excluded the same way for every frame).
  ratios       = median over frames / key frame value; cropHeightRatio uses the full crop height;
                 proportionRatio = (helmet width / bodyHeight) / the key frame's, independent of scale.
  colorHistDistance = total-variation distance (0 same .. 1 disjoint) between the frame's and the
                 key frame's histograms after mapping every opaque pixel to the nearest of the 24
                 prompt colours.
  bucklerOnBackArm = manual visual check (BUCKLER_VISUAL), not computed.

Round 3 (p6 = p5 with only the ANIMATION paragraph changed; report.md "2차" next steps):

    python3 art/prompt-lab/measure.py --round3      (~3 min; run round 1 first for the key frame)

Measures ROUND3 (the p6 sheets and the current final sources walk-p5-v2 / attack-p5-v1) like round 2,
then assembles each one with ../pipeline.py's own functions (`assemble`) and adds walk_r3 / attack_r3
metrics (docstrings of `boots`, `blade`, `smear`, `back_toe_union`). Writes out/<name>/frames.png,
out-r3/<name>.png (assembled strips), blind-r3/<clip>-<LETTER>.png, blind-r3-map.json and
metrics-r3.json. Round-1/2 outputs are not touched. One deviation from the pipeline: when the grid
picks a half-period harmonic (attack-p6-v1), the guarded grid (`spectral_periods_guarded`) is used
and the as-is result is kept as out-r3/<name>.pipeline-grid.png and in metrics-r3.json.

Round 4 (face consistency; p7 = p6 + the face close-up reference ref-face-8x.png + a FACE paragraph):

    python3 art/prompt-lab/measure.py --face-r4     (~1 min; reads round 1's key frame for `identity`)

Face metrics against the shipped idle key frame (assets/characters/knight/idle.png frame 1) for every
frame of the shipped strips, the p6/p7 sheets assembled with ../pipeline.py's functions (`assemble_r4`,
no walk row cuts and no patches: those are tuned to the shipped p6 frames) and "face-stamped" copies of
the shipped walk/attack strips (`stamp_face`). The helmet is aligned to the key frame (`align_helmet`),
then the face box below it is compared (`face_metrics`). Writes only face-r4/: <name>.png (assembled
strips), walk-stamped.png, attack-stamped.png, face-crops-<clip>-8x.png and metrics-r4.json.
"""
import hashlib
import json
import sys
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

LAB = Path(__file__).resolve().parent
ART = LAB.parent
sys.dont_write_bytecode = True  # no __pycache__ next to the v1 pipeline.py
sys.path.insert(0, str(ART / 'v1-illustration'))  # the v1 pipeline this experiment was measured with
from pipeline import median_cut, nearest  # noqa: E402  (same 32-colour quantizer as the shipped strips)
BASELINE = ART / 'v1-illustration' / 'strips' / 'idle.png'
BASELINE_SOURCE = ART / 'raw' / 'idle-body-v1.png'
VARIANTS = [f'idle-p{p}-v{v}' for p in (1, 2, 3, 4) for v in (1, 2)]
PALETTE_PROMPTED = {'p3', 'p4', 'p5', 'p6'}
ROUND2 = {'walk-p5-v1': (4, 2), 'walk-p5-v2': (4, 2), 'walk-p2-v1': (4, 2), 'walk-p3-v1': (4, 2),
          'attack-p5-v1': (3, 2), 'attack-p5-v2': (3, 2), 'attack-p2-v1': (3, 2), 'attack-p3-v1': (3, 2)}
KEY_FRAME = LAB / 'out' / 'idle-p4-v1' / 'frames.png'  # frame 0 = the idle key frame (round 1 output)
PROMPT_PALETTE = ['14121a', '3b4252', '6b7385', 'a3abbb', 'dde3ec', '22301c', '3d5230', '5f7a45', '8ea26a',
                  'd9c99a', '2e1d14', '5a3622', '8a5a36', 'b98454', '6e4f1e', 'b58a2e', 'e8c45a', '8a5040',
                  'c98a6a', 'f0c09a', '4a1f14', '8a3a20', 'c0602e', '2a5a7a']
PROMPT_PAL = np.array([[int(h[i:i + 2], 16) for i in (0, 2, 4)] for h in PROMPT_PALETTE], np.int64)
# Fixed shuffled order for blind review (hard-coded on purpose; not alphabetical by variant).
BLIND = {'A': 'idle-p3-v2', 'B': 'baseline', 'C': 'idle-p1-v1', 'D': 'idle-p4-v2', 'E': 'idle-p2-v1',
         'F': 'idle-p3-v1', 'G': 'idle-p1-v2', 'H': 'idle-p4-v1', 'I': 'idle-p2-v2'}
W = H = 64
GROUND_Y = 60
MAX_H, MAX_W = 58, 62
ALPHA = 128
FIT_TOL = 16
SNAP_DIST = 12
DARK_LUMA = 64
FEET_ROWS = 4
LIGHT, DARK = (0xe8, 0xe8, 0xe8), (0x10, 0x10, 0x10)


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def load(path):
    return np.array(Image.open(path).convert('RGBA'))


# ------------------------------------------------------------------ grid ---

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
        if all(abs(s - t) / t > 0.03 for t in out):  # skip near-duplicates of one broad peak
            out.append(float(s))
        if len(out) == k:
            break
    return out


def comb_offset(E, s):
    """Offset in [0, s) where block boundaries sit on the strongest edges."""
    offs = np.arange(0, s, 0.25)
    k = np.arange(-1, int(len(E) / s) + 2)
    b = np.floor(offs[:, None] + k[None, :] * s + 0.5).astype(int)  # boundary before pixel b
    ok = (b >= 1) & (b <= len(E))
    g = np.where(ok, E[np.clip(b - 1, 0, len(E) - 1)], 0.0)
    r = g.sum(1) / np.maximum(ok.sum(1), 1)
    return float(offs[int(np.argmax(r))])


def block_index(n, s, o):
    """Block id of every pixel 0..n-1 for period s and offset o (block starts at o + k*s)."""
    i = np.floor((np.arange(n) + 0.5 - o) / s).astype(np.int64)
    return i - i.min()


def block_mode(a, sx, ox, sy, oy, exact=False):
    """Mode colour per block. Returns (logical rgba, fit score, fit exact)."""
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
    # mode bin per block
    comb = ob * 32768 + key
    u, cnt = np.unique(comb, return_counts=True)
    ub = u // 32768
    order = np.lexsort((u, -cnt, ub))  # per block: highest count, then lowest key (deterministic)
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
    fit_exact = None
    if exact:
        ek = oc[:, 0] * 65536 + oc[:, 1] * 256 + oc[:, 2]
        u2, c2 = np.unique(ob * (1 << 24) + ek, return_counts=True)
        b2 = u2 >> 24
        o2 = np.lexsort((u2, -c2, b2))
        f2 = np.ones(len(o2), bool)
        f2[1:] = b2[o2][1:] != b2[o2][:-1]
        fit_exact = float(c2[o2][f2].sum() / max(len(oc), 1))
    alpha = (nop * 2 > total) & (cm > 0)
    logical = np.zeros((nby * nbx, 4), np.uint8)
    logical[alpha, :3] = mean[alpha]
    logical[alpha, 3] = 255
    return logical.reshape(nby, nbx, 4), fit, fit_exact


def detect_grid(a, periods=spectral_periods):
    ex, ey = edge_profile(a, 1), edge_profile(a, 0)
    cx, cy = periods(ex), periods(ey)
    trials = []
    for sx in cx:
        for sy in cy:
            ox, oy = comb_offset(ex, sx), comb_offset(ey, sy)
            _, fit, _ = block_mode(a, sx, ox, sy, oy)
            _, half, _ = block_mode(a, sx, (ox + sx / 2) % sx, sy, (oy + sy / 2) % sy)
            trials.append({'sx': sx, 'sy': sy, 'ox': ox, 'oy': oy, 'fit': fit, 'halfShiftFit': half,
                           'contrast': fit - half})
    best = max(trials, key=lambda t: (round(t['contrast'], 9), -t['sx'] - t['sy']))
    sx, sy = best['sx'], best['sy']
    ref = []
    for dx in np.arange(-1, 1.01, 0.25):
        for dy in np.arange(-1, 1.01, 0.25):
            ox, oy = (best['ox'] + dx) % sx, (best['oy'] + dy) % sy
            ref.append((block_mode(a, sx, ox, sy, oy)[1], -abs(dx) - abs(dy), ox, oy))
    fit, _, ox, oy = max(ref)
    logical, fit, fit_exact = block_mode(a, sx, ox, sy, oy, exact=True)
    half = block_mode(a, sx, (ox + sx / 2) % sx, sy, (oy + sy / 2) % sy)[1]
    return logical, {
        'blockSize': [round(sx, 3), round(sy, 3)], 'offset': [round(float(ox), 2), round(float(oy), 2)],
        'fitScore': round(fit, 4), 'fitScoreExact': round(fit_exact, 4),
        'halfShiftFit': round(half, 4), 'gridContrast': round(fit - half, 4),
        'periodCandidates': {'x': [round(v, 3) for v in cx], 'y': [round(v, 3) for v in cy]},
        'logicalSheetSize': [int(logical.shape[1]), int(logical.shape[0])]}


# --------------------------------------------------------------- colours ---

def snap_palette(logical_frames):
    """Greedy clustering of the opaque colours, most frequent first (deterministic)."""
    px = np.concatenate([f[f[..., 3] == 255][:, :3] for f in logical_frames]).astype(np.int64)
    cols, cnt = np.unique(px, axis=0, return_counts=True)
    order = np.lexsort((cols[:, 2], cols[:, 1], cols[:, 0], -cnt))
    centres = []
    for c in cols[order]:
        if not centres or np.sqrt(((np.array(centres) - c) ** 2).sum(1)).min() > SNAP_DIST:
            centres.append(c)
    pal = np.array(centres, np.int64)
    out = []
    for f in logical_frames:
        g = f.copy()
        m = g[..., 3] == 255
        d = ((g[m][:, None, :3].astype(np.int64) - pal[None]) ** 2).sum(-1)
        g[m, :3] = pal[np.argmin(d, 1)].astype(np.uint8)
        out.append(g)
    return out, int(len(cols))


def luma(rgb):
    rgb = np.asarray(rgb, np.float64)
    return rgb[..., 0] * 0.299 + rgb[..., 1] * 0.587 + rgb[..., 2] * 0.114


def palette_adherence(rgb):
    rgb = np.asarray(rgb, np.int64).reshape(-1, 3)
    if len(rgb) == 0:
        return None
    d = np.sqrt(((rgb[:, None, :] - PROMPT_PAL[None]) ** 2).sum(-1)).min(1)
    return {'exactShare': round(float((d == 0).mean()), 4), 'meanNearestDistance': round(float(d.mean()), 2),
            'within16Share': round(float((d <= 16).mean()), 4)}


# ----------------------------------------------------------------- frames ---

def components(mask):
    """8-connected components; returns list of (ys, xs) arrays in scan order."""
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


def split_line(counts):
    """Emptiest line in the middle 30-70% (centre of the longest run of the minimum)."""
    n = len(counts)
    lo, hi = int(n * 0.3), int(n * 0.7)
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
    return best[1], int(m)


def split_frames(logical):
    mask = logical[..., 3] == 255
    cx, cxn = split_line(mask.sum(0))
    cy, cyn = split_line(mask.sum(1))
    cells = [[] for _ in range(4)]
    for ys, xs in components(mask):
        c = (int(ys.mean() >= cy)) * 2 + int(xs.mean() >= cx)
        cells[c].append((ys, xs))
    frames = []
    hh, hw = logical.shape[0] / 2, logical.shape[1] / 2
    for i, comp in enumerate(cells):
        ys = np.concatenate([c[0] for c in comp]); xs = np.concatenate([c[1] for c in comp])
        crop = np.zeros((ys.max() - ys.min() + 1, xs.max() - xs.min() + 1, 4), np.uint8)
        crop[ys - ys.min(), xs - xs.min()] = logical[ys, xs]
        fx = np.nonzero(feet_mask(crop).any(0))[0]
        # Where the model put the feet inside its own 2x2 cell (sheet halves), in logical px.
        feet_in_cell = [round(float(xs.min() + (fx.min() + fx.max()) / 2 - (i % 2) * hw), 1),
                        round(float(ys.max() - (i // 2) * hh), 1)]
        frames.append({'crop': crop, 'components': len(comp), 'feetInCell': feet_in_cell,
                       'componentSizes': sorted((len(c[0]) for c in comp), reverse=True)[:5]})
    return frames, {'splitColumn': cx, 'splitColumnOpaque': cxn, 'splitRow': cy, 'splitRowOpaque': cyn}


def split_line_near(counts, centre, half):
    """Emptiest line within centre +- half (centre of the longest run of the minimum), like split_line."""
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
    return best[1], int(m)


def split_frames_grid(logical, cols, rows):
    """Round 2: split_frames for a cols x rows sheet. Each cut = emptiest line within +-40% of a cell
    around the nominal boundary (the round-1 2x2 window 30-70% is the same +-40% of a cell).
    Components go to the cell holding their centroid; empty cells are dropped."""
    mask = logical[..., 3] == 255
    h, w = mask.shape
    cw, ch = w / cols, h / rows
    xc = [split_line_near(mask.sum(0), k * cw, 0.4 * cw) for k in range(1, cols)]
    yc = [split_line_near(mask.sum(1), k * ch, 0.4 * ch) for k in range(1, rows)]
    bx, by = [c for c, _ in xc], [c for c, _ in yc]
    cells = [[] for _ in range(cols * rows)]
    for ys, xs in components(mask):
        c = int(np.searchsorted(by, ys.mean(), 'right')) * cols + int(np.searchsorted(bx, xs.mean(), 'right'))
        cells[c].append((ys, xs))
    frames = []
    for i, comp in enumerate(cells):
        if not comp:
            continue
        ys = np.concatenate([c[0] for c in comp]); xs = np.concatenate([c[1] for c in comp])
        crop = np.zeros((ys.max() - ys.min() + 1, xs.max() - xs.min() + 1, 4), np.uint8)
        crop[ys - ys.min(), xs - xs.min()] = logical[ys, xs]
        fx = np.nonzero(feet_mask(crop).any(0))[0]
        feet_in_cell = [round(float(xs.min() + (fx.min() + fx.max()) / 2 - (i % cols) * cw), 1),
                        round(float(ys.max() - (i // cols) * ch), 1)]
        frames.append({'crop': crop, 'cell': i, 'components': len(comp), 'feetInCell': feet_in_cell,
                       'componentSizes': sorted((len(c[0]) for c in comp), reverse=True)[:5]})
    return frames, {'layout': [cols, rows], 'splitColumns': bx, 'splitColumnsOpaque': [n for _, n in xc],
                    'splitRows': by, 'splitRowsOpaque': [n for _, n in yc], 'cellsFilled': len(frames)}


def feet_mask(crop):
    m = crop[..., 3] == 255
    return m[-FEET_ROWS:]


def align(crops):
    """x offset of each crop's left edge relative to crop 0, maximizing feet-band IoU."""
    ref = feet_mask(crops[0])
    out = [0]
    for c in crops[1:]:
        f = feet_mask(c)
        best = None
        for dx in range(-16, 17):
            lo = min(0, dx); hi = max(ref.shape[1], dx + f.shape[1])
            A = np.zeros((FEET_ROWS, hi - lo), bool); B = A.copy()
            A[:, -lo:-lo + ref.shape[1]] = ref
            B[:, dx - lo:dx - lo + f.shape[1]] = f
            iou = (A & B).sum() / max((A | B).sum(), 1)
            cand = (iou, -abs(dx), dx)
            if best is None or cand > best:
                best = cand
        out.append(best[2])
    return out


def compose(crops):
    """Feet-aligned, bottom-aligned union canvases (same size for every frame)."""
    dxs = align(crops)
    left = min(dxs)
    uw = max(d + c.shape[1] for d, c in zip(dxs, crops)) - left
    uh = max(c.shape[0] for c in crops)
    out = []
    for d, c in zip(dxs, crops):
        u = np.zeros((uh, uw, 4), np.uint8)
        u[uh - c.shape[0]:, d - left:d - left + c.shape[1]] = c
        out.append(u)
    return out, dxs


def shrink(u, f):
    """Nearest-neighbour reduction by f < 1, bottom-anchored (the ground row is always sampled)."""
    uh, uw = u.shape[:2]
    oh, ow = int(np.floor(uh * f)), int(np.floor(uw * f))
    sb = np.minimum(np.floor((np.arange(oh) + 0.5) / f).astype(int), uh - 1)  # source rows from bottom
    rows = (uh - 1 - sb)[::-1]
    cols = np.minimum(np.floor((np.arange(ow) + 0.5) / f).astype(int), uw - 1)
    return u[rows][:, cols]


def to_canvas(unions):
    uh, uw = unions[0].shape[:2]
    x0, y0 = 1 + (MAX_W - uw) // 2, GROUND_Y + 1 - uh
    out = []
    for u in unions:
        f = np.zeros((H, W, 4), np.uint8)
        f[y0:y0 + uh, x0:x0 + uw] = u
        out.append(f)
    band = out[0][GROUND_Y + 1 - FEET_ROWS:GROUND_Y + 1, :, 3] == 255
    fx = np.nonzero(band.any(0))[0]
    return out, float((fx.min() + fx.max()) / 2)


# ---------------------------------------------------------------- metrics ---

def hsv(rgb):
    rgb = np.asarray(rgb, np.float64) / 255
    mx, mn = rgb.max(-1), rgb.min(-1)
    d = mx - mn
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    with np.errstate(invalid='ignore', divide='ignore'):
        h = np.where(mx == r, (g - b) / d % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) * 60
        s = np.where(mx > 0, d / mx, 0)
    return np.nan_to_num(h), s, mx


def brass_mask(f):
    h, s, v = hsv(f[..., :3])
    return (f[..., 3] == 255) & (h >= 33) & (h <= 62) & (s >= 0.40) & (v >= 0.30)


def hilt_like(px):
    """Grip/fist/pommel colours: brass, brown leather or dark outline (not steel, green, skin)."""
    h, s, v = hsv(px)
    return (v < 0.25) | ((h >= 10) & (h <= 62) & (s >= 0.35) & (v < 0.85))


def sword(f):
    """Tip = centre of the rightmost opaque column. Guard = brass component (8-conn) closest to the
    tip within 3..25 px left of it and +-14 rows. bladeLength = guard centroid -> tip. pommelToPoint =
    tip -> last hilt-coloured pixel reached walking back from the guard along the tip->guard axis
    (<= 9 px; the fist covers the grip, so this is fist+grip+pommel, an upper estimate and noisy:
    it stops early on steel gauntlets and runs on into brown sleeves).
    Lengths are in final 64-canvas px; bladeLengthLogical = bladeLength / reduction factor."""
    a = f[..., 3] == 255
    xs = np.nonzero(a.any(0))[0]
    tx = int(xs.max())
    ty = float(np.nonzero(a[:, tx])[0].mean())
    tip = np.array([tx + 0.5, ty + 0.5])
    best = None
    for ys, xx in components(brass_mask(f)):
        c = np.array([xx.mean() + 0.5, ys.mean() + 0.5])
        if 3 <= tip[0] - c[0] <= 25 and abs(c[1] - tip[1]) <= 14:
            cand = (c[0], -abs(c[1] - tip[1]), c, len(ys))
            if best is None or cand[:2] > best[:2]:
                best = cand
    if best is None:
        return {'tip': [round(float(v), 1) for v in tip], 'guard': None, 'bladeLength': None, 'pommelToPoint': None}
    g = best[2]
    u = (g - tip) / np.linalg.norm(g - tip)
    end = g
    for t in np.arange(0.5, 9.01, 0.5):
        p = g + u * t
        x, y = int(np.floor(p[0])), int(np.floor(p[1]))
        if not (0 <= x < W and 0 <= y < H) or not a[y, x] or not hilt_like(f[y, x, :3][None])[0]:
            break
        end = p
    return {'tip': [round(float(v), 1) for v in tip], 'guard': [round(float(v), 1) for v in g],
            'guardPixels': int(best[3]),
            'bladeLength': round(float(np.linalg.norm(g - tip)), 2),
            'pommelToPoint': round(float(np.linalg.norm(end - tip)), 2),
            'angleDeg': round(float(np.degrees(np.arctan2(tip[1] - g[1], tip[0] - g[0]))), 1)}


def frame_metrics(f):
    a = f[..., 3] == 255
    rgb = f[..., :3].astype(np.int64)
    key = rgb[..., 0] * 65536 + rgb[..., 1] * 256 + rgb[..., 2]
    key = np.where(a, key, -1)
    pk = np.pad(key, 1, constant_values=-1)
    same = np.zeros_like(a)
    for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
        same |= pk[1 + dy:1 + dy + H, 1 + dx:1 + dx + W] == key
    isolated = int((a & ~same).sum())
    pa = np.pad(a, 1)
    trans_nb = np.zeros_like(a)
    for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
        trans_nb |= ~pa[1 + dy:1 + dy + H, 1 + dx:1 + dx + W]
    edge = a & trans_nb
    dark = luma(rgb) < DARK_LUMA
    ys, xs = np.nonzero(a)
    return {'bounds': [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1],
            'height': int(ys.max() - ys.min() + 1), 'width': int(xs.max() - xs.min() + 1),
            'opaquePixels': int(a.sum()), 'colors': int(len(np.unique(key[a]))),
            'isolatedPixels': isolated,
            'outlineCoverage': round(float((edge & dark).sum() / max(edge.sum(), 1)), 4),
            'sword': sword(f)}


def feet_stability(frames):
    band = [f[GROUND_Y + 1 - FEET_ROWS:GROUND_Y + 1, :, 3] == 255 for f in frames]
    ext = []
    for b in band:
        xs = np.nonzero(b.any(0))[0]
        ext.append((int(xs.min()), int(xs.max())))
    bottoms = [int(np.nonzero(f[..., 3].any(1))[0].max()) for f in frames]
    return {'maxEdgeShiftPx': max(max(abs(l - ext[0][0]), abs(r - ext[0][1])) for l, r in ext),
            'bandExtents': ext, 'bottomRows': bottoms,
            'bandMismatchPx': [int((b ^ band[0]).sum()) for b in band]}


def workbench_checks(strip_rgba, frame_count=4):
    h, w = strip_rgba.shape[:2]
    al = strip_rgba[..., 3]
    own = {tuple(c) for c in strip_rgba[al == 255][:, :3].tolist()}
    border = 0
    for i in range(w // W):
        a = al[:, i * W:(i + 1) * W] > 0
        border += int(a[0].sum() + a[-1].sum() + a[:, 0].sum() + a[:, -1].sum())
    res = {'size': h == H and w % W == 0, 'frameCount': w // W == frame_count,
           'transparency': int(((al > 0) & (al < 255)).sum()) == 0,
           'palette': True,  # own palette = exactly the strip's colours (the .gpl you would write)
           'borderRingClear': border == 0, 'ownPaletteColors': len(own),
           'fitsPipelineMax32': len(own) <= 32}
    res['pass'] = all(res[k] for k in ('size', 'frameCount', 'transparency', 'palette', 'borderRingClear'))
    return res


def at32(frames):
    """Isolated pixels / outline after the pipeline's own median cut to <= 32 colours, so sheets
    with leftover generator colour noise compare fairly with the 32-colour baseline."""
    px = np.concatenate([f[f[..., 3] == 255][:, :3] for f in frames])
    cols, cnt = np.unique(px, axis=0, return_counts=True)
    pal = median_cut(cols.astype(np.int64), cnt, 32)
    q = []
    for f in frames:
        g = f.copy(); m = g[..., 3] == 255
        g[m, :3] = nearest(g[m, :3], pal)
        q.append(g)
    per = [frame_metrics(g) for g in q]
    return {'colors': int(len(np.unique(np.concatenate([g[g[..., 3] == 255][:, :3] for g in q]), axis=0))),
            'isolatedPixelsPerFrame': [p['isolatedPixels'] for p in per],
            'outlineCoveragePerFrame': [p['outlineCoverage'] for p in per]}


def sheet_metrics(frames):
    strip = np.concatenate(frames, 1)
    per = [frame_metrics(f) for f in frames]
    counts = np.sort(np.unique(strip[strip[..., 3] == 255][:, :3], axis=0, return_counts=True)[1])[::-1]
    blades = [p['sword']['bladeLength'] for p in per if p['sword']['bladeLength'] is not None]
    pommel = [p['sword']['pommelToPoint'] for p in per if p['sword']['pommelToPoint'] is not None]
    return strip, {
        'frames': per,
        'distinctOpaqueColors': len(counts),
        'colorsFor95Percent': int(np.searchsorted(np.cumsum(counts) / counts.sum(), 0.95) + 1),
        'isolatedPixelsPerFrame': [p['isolatedPixels'] for p in per],
        'outlineCoveragePerFrame': [p['outlineCoverage'] for p in per],
        'feet': feet_stability(frames),
        'bladeLengthPerFrame': [p['sword']['bladeLength'] for p in per],
        'bladeLengthSpread': round(max(blades) - min(blades), 2) if blades else None,
        'pommelToPointPerFrame': [p['sword']['pommelToPoint'] for p in per],
        'pommelToPointSpread': round(max(pommel) - min(pommel), 2) if pommel else None,
        'uniqueFrames': len({hashlib.sha256(f.tobytes()).hexdigest() for f in frames}),
        'at32Colors': at32(frames),
        'workbench': workbench_checks(strip, len(frames))}


# --------------------------------------------------------- identity (r2) ---

HELMET_MIN_SHARE = 0.25  # ignore steel bits smaller than this share of the frame's largest steel part
HELMET_MIN_FILL = 0.45   # area / bbox area: a raised diagonal blade that survives the opening fills <= 0.40


def opening3(m):
    """3x3 binary opening (erode then dilate); drops lines thinner than 3 px."""
    def nb(x, fn):
        p = np.pad(x, 1)
        return fn([p[1 + dy:1 + dy + x.shape[0], 1 + dx:1 + dx + x.shape[1]]
                   for dy in (-1, 0, 1) for dx in (-1, 0, 1)], axis=0)
    return nb(nb(m, np.all), np.any)


def helmet(crop):
    """Highest steel component after a 3x3 opening (see module docstring). crop = tight logical frame."""
    h, s, v = hsv(crop[..., :3])
    steel = opening3((crop[..., 3] == 255) & (s < 0.30) & (v >= 0.25))
    comps = [(int(ys.min()), -len(ys), ys, xs) for ys, xs in components(steel)]
    if not comps:
        return None
    big = max(-c[1] for c in comps)
    fill = lambda c: len(c[2]) / ((c[3].max() - c[3].min() + 1) * (c[2].max() - c[2].min() + 1))  # noqa: E731
    ok = [c for c in comps if -c[1] >= HELMET_MIN_SHARE * big and fill(c) >= HELMET_MIN_FILL]
    if not ok:
        return None
    top, _, ys, xs = min(ok, key=lambda c: c[:2])
    return {'bbox': [int(xs.min()), top, int(xs.max()) + 1, int(ys.max()) + 1],
            'width': int(xs.max() - xs.min() + 1), 'bodyHeight': int(crop.shape[0] - top)}


def hist24(crop):
    px = crop[crop[..., 3] == 255][:, :3].astype(np.int64)
    idx = ((px[:, None, :] - PROMPT_PAL[None]) ** 2).sum(-1).argmin(1)
    return np.bincount(idx, minlength=len(PROMPT_PAL)) / max(len(idx), 1)


def tight(f):
    ys, xs = np.nonzero(f[..., 3] == 255)
    return f[ys.min():ys.max() + 1, xs.min():xs.max() + 1]


def key_frame():
    k = tight(load(KEY_FRAME)[:, :W])
    hm = helmet(k)
    return k, {'source': 'out/idle-p4-v1/frames.png frame 0', 'sourceSha256': sha(KEY_FRAME),
               'cropHeight': int(k.shape[0]), 'helmet': hm}


def identity(crops, key, key_info):
    kh, khist = key_info['helmet'], hist24(key)
    per = []
    for c in crops:
        hm = helmet(c)
        per.append({'cropHeight': int(c.shape[0]), 'helmet': hm,
                    'colorHistDistance': round(float(np.abs(hist24(c) - khist).sum() / 2), 4)})
    found = [p['helmet'] for p in per if p['helmet']]
    med = lambda vals: float(np.median(vals)) if vals else None  # noqa: E731
    bh, hw = med([p['bodyHeight'] for p in found]), med([p['width'] for p in found])
    d = [p['colorHistDistance'] for p in per]
    return {'perFrame': per, 'helmetFoundFrames': len(found),
            'bodyHeightMedian': bh,
            'heightRatio': None if bh is None else round(bh / kh['bodyHeight'], 3),
            'cropHeightRatio': round(med([p['cropHeight'] for p in per]) / key_info['cropHeight'], 3),
            'helmetWidthMedian': hw,
            'helmetWidthRatio': None if hw is None else round(hw / kh['width'], 3),
            # scale-free head/body proportion (helmet width / bodyHeight) vs the key frame: still
            # meaningful when the grid detection has no real grid to find
            'proportionRatio': None if not found else round(
                med([p['width'] / p['bodyHeight'] for p in found]) / (kh['width'] / kh['bodyHeight']), 3),
            'colorHistDistanceMean': round(float(np.mean(d)), 4), 'colorHistDistanceMax': max(d)}


# ------------------------------------------------------------------ output ---

def save(arr, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(arr).save(path, optimize=False)


def flatten(f, bg):
    base = Image.new('RGBA', (f.shape[1], f.shape[0]), bg + (255,))
    base.alpha_composite(Image.fromarray(f))
    return base.convert('RGB')


def strip_img(frames, bg, k, gap):
    sheet = Image.new('RGB', (len(frames) * (W * k + gap) + gap, H * k + 2 * gap), (0x80, 0x80, 0x80))
    for i, f in enumerate(frames):
        im = flatten(f, bg)
        sheet.paste(im.resize((W * k, H * k), Image.Resampling.NEAREST), (gap + i * (W * k + gap), gap))
    return sheet


def blind_sheet(letter, frames):
    rows = [strip_img(frames, LIGHT, 1, 4), strip_img(frames, DARK, 1, 4),
            strip_img(frames, LIGHT, 4, 16), strip_img(frames, DARK, 4, 16)]
    label = 22
    width = max(r.width for r in rows)
    small = rows[0].width
    h = label + rows[0].height + rows[2].height * 2
    img = Image.new('RGB', (width, h), (0x80, 0x80, 0x80))
    ImageDraw.Draw(img).text((8, 5), f'Candidate {letter}   (1x light | 1x dark, then 4x light, 4x dark)',
                             fill=(255, 255, 255))
    img.paste(rows[0], (0, label)); img.paste(rows[1], (small + 8, label))
    y = label + rows[0].height
    img.paste(rows[2], (0, y)); img.paste(rows[3], (0, y + rows[2].height))
    return img


# -------------------------------------------------------------------- main ---

def run_variant(name):
    frames, result, _ = measure_sheet(name)
    return frames, result


def measure_sheet(name, layout=None, detect=detect_grid, out_name=None):
    """layout None = round-1 2x2 split; (cols, rows) = round-2 split. Also returns the snapped logical crops.
    detect / out_name: round 3 only (grid with the half-harmonic guard, written under another name)."""
    path = LAB / f'{name}.png'
    a = load(path)
    logical, grid = detect(a)
    raw_frames, split = split_frames(logical) if layout is None else split_frames_grid(logical, *layout)
    crops = [fr['crop'] for fr in raw_frames]
    snapped, raw_colors = snap_palette(crops)
    logical_h = [int(c.shape[0]) for c in crops]
    logical_w = [int(c.shape[1]) for c in crops]
    unions, dxs = compose(snapped)
    uh, uw = unions[0].shape[:2]
    f = min(1.0, MAX_H / uh, MAX_W / uw)
    if f < 1:
        unions = [shrink(u, f) for u in unions]
    frames, pivot = to_canvas(unions)
    strip, m = sheet_metrics(frames)
    pre = np.concatenate([c[c[..., 3] == 255][:, :3] for c in crops])
    raw_op = a[a[..., 3] >= ALPHA][:, :3]
    pv = name.split('-')[1]
    out = LAB / 'out' / (out_name or name) / 'frames.png'
    save(strip, out)
    return frames, {
        'source': f'{name}.png', 'sourceSha256': sha(path), 'sourceSize': [int(a.shape[1]), int(a.shape[0])],
        'grid': grid, 'split': split,
        'framesFound': len(raw_frames), 'componentsPerFrame': [fr['components'] for fr in raw_frames],
        'componentSizesPerFrame': [fr['componentSizes'] for fr in raw_frames],
        'logicalHeight': logical_h, 'logicalWidth': logical_w, 'logicalUnionSize': [int(uw), int(uh)],
        'tallerThan58': uh > MAX_H, 'widerThan62': uw > MAX_W,
        'reduction': None if f == 1 else {'factor': round(f, 4), 'method': 'nearest, bottom-anchored, one grid for all frames',
                                         'finalUnionSize': [int(unions[0].shape[1]), int(unions[0].shape[0])]},
        'feetAlignDx': dxs,
        'feetInCellPerFrame': [fr['feetInCell'] for fr in raw_frames],
        'feetInCellDrift': [round(max(v[k] for v in (fr['feetInCell'] for fr in raw_frames))
                                  - min(v[k] for v in (fr['feetInCell'] for fr in raw_frames)), 1) for k in (0, 1)], 'pivotX': pivot, 'groundY': GROUND_Y,
        'colorsBeforeSnap': raw_colors,
        'paletteAdherence': {
            'prompted': pv in PALETTE_PROMPTED,
            'rawImageOpaquePixels': palette_adherence(raw_op),
            'logicalBeforeSnap': palette_adherence(pre),
            'finalFrames': palette_adherence(strip[strip[..., 3] == 255][:, :3])},
        **m, 'bladeLengthLogicalPerFrame': [None if b is None else round(b / f, 2) for b in m['bladeLengthPerFrame']],
        'output': f'out/{out_name or name}/frames.png', 'outputSha256': sha(out)}, snapped


def run_baseline():
    a = load(BASELINE)
    frames = [a[:, i * W:(i + 1) * W].copy() for i in range(a.shape[1] // W)]
    strip, m = sheet_metrics(frames)
    out = LAB / 'out' / 'baseline' / 'frames.png'
    save(strip, out)
    src = load(BASELINE_SOURCE)
    _, src_grid = detect_grid(src)
    ys = np.nonzero(a[..., 3].any(1))[0]
    return frames, {
        'source': 'art/v1-illustration/strips/idle.png', 'sourceSha256': sha(BASELINE),
        'note': 'already a 64x64 strip from ../pipeline.py (scaled illustration + pasted shared sword); '
                'no grid detection, block size 1 by construction',
        'rawSource': 'art/raw/idle-body-v1.png', 'rawSourceSha256': sha(BASELINE_SOURCE),
        'rawSourceGrid': src_grid,
        'grid': {'blockSize': [1, 1], 'offset': [0, 0], 'fitScore': 1.0},
        'logicalHeight': [frame_metrics(f)['height'] for f in frames],
        'logicalWidth': [frame_metrics(f)['width'] for f in frames],
        'reduction': None, 'groundY': GROUND_Y,
        'paletteAdherence': {'prompted': False,
                             'finalFrames': palette_adherence(strip[strip[..., 3] == 255][:, :3])},
        **m, 'output': 'out/baseline/frames.png', 'outputSha256': sha(out)}


def main():
    results, all_frames = {}, {}
    all_frames['baseline'], results['baseline'] = run_baseline()
    for name in VARIANTS:
        all_frames[name], results[name] = run_variant(name)
    assert sorted(BLIND.values()) == sorted(results), 'blind map must cover every candidate once'
    for letter, name in BLIND.items():
        p = LAB / 'blind' / f'{letter}.png'
        p.parent.mkdir(parents=True, exist_ok=True)
        blind_sheet(letter, all_frames[name]).save(p, optimize=False)
    (LAB / 'blind-map.json').write_text(json.dumps(BLIND, indent=2) + '\n', encoding='utf-8')
    settings = {'fitTolerance': FIT_TOL, 'snapDistance': SNAP_DIST, 'darkLumaBelow': DARK_LUMA,
                'feetRows': FEET_ROWS, 'groundY': GROUND_Y, 'maxHeight': MAX_H, 'maxUnionWidth': MAX_W,
                'alphaThreshold': ALPHA}
    (LAB / 'metrics.json').write_text(json.dumps({'settings': settings, 'candidates': results},
                                                 ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    for name, r in results.items():
        g = r['grid']
        print(f"{name:12s} block={g['blockSize']} fit={g['fitScore']} H={max(r['logicalHeight'])} "
              f"red={r['reduction']} colors={r['distinctOpaqueColors']} iso={r['isolatedPixelsPerFrame']} "
              f"outline={r['outlineCoveragePerFrame']} feet={r['feet']['maxEdgeShiftPx']} "
              f"blade={r['bladeLengthPerFrame']} uniq={r['uniqueFrames']} wb={r['workbench']['pass']}")


# Manual visual check (not computed): per frame, True = buckler on the back (far, left) arm.
BUCKLER_METHOD = ('Manual visual check, not computed. Each source sheet and its out/<name>/frames.png were viewed '
                  'enlarged on a light background (attack wind-up and strike frames cropped and zoomed). A frame '
                  'passes when the buckler is on the side away from the sword hand (left, behind the torso) and the '
                  'near-side parts (near pauldron, breastplate or tunic, near arm) are drawn over its edge rather than '
                  'the buckler over them, with the far gauntlet at its centre as in the idle key frame. All 8 sheets '
                  'pass in every frame. In attack frames 2-3 (both p5 tries) the buckler slides toward the chest '
                  'while the sword arm is raised, but the near pauldron still overlaps it, so it stays on the far arm.')
BUCKLER_VISUAL = {name: [True] * (8 if name.startswith('walk') else 6) for name in ROUND2}


def main_round2():
    key, key_info = key_frame()
    results = {}
    for name, layout in ROUND2.items():
        _, r, snapped = measure_sheet(name, layout)
        r['identity'] = identity(snapped, key, key_info)
        v = BUCKLER_VISUAL.get(name)
        r['identity']['bucklerOnBackArm'] = {'perFrame': v, 'allFrames': None if v is None else all(v),
                                             'method': 'manual visual check, see top-level bucklerCheck'}
        results[name] = r
    settings = {'fitTolerance': FIT_TOL, 'snapDistance': SNAP_DIST, 'darkLumaBelow': DARK_LUMA,
                'feetRows': FEET_ROWS, 'groundY': GROUND_Y, 'maxHeight': MAX_H, 'maxUnionWidth': MAX_W,
                'alphaThreshold': ALPHA, 'helmetSteel': 'sat < 0.30, value >= 0.25, 3x3 opening, highest component with area >= helmetMinShareOfLargestSteel x the largest and bbox fill >= helmetMinFill',
                'helmetMinShareOfLargestSteel': HELMET_MIN_SHARE, 'helmetMinFill': HELMET_MIN_FILL, 'identityMeasuredOn': 'logical frames before reduction'}
    (LAB / 'metrics-r2.json').write_text(json.dumps(
        {'settings': settings, 'keyFrame': key_info, 'bucklerCheck': BUCKLER_METHOD, 'candidates': results},
        ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    for name, r in results.items():
        g, i, p = r['grid'], r['identity'], r['paletteAdherence']['logicalBeforeSnap']
        print(f"{name:13s} block={g['blockSize']} contrast={g['gridContrast']} frames={r['framesFound']} "
              f"H={max(r['logicalHeight'])} red={None if r['reduction'] is None else r['reduction']['factor']} "
              f"pal={p['meanNearestDistance']}/{p['within16Share']} iso32={r['at32Colors']['isolatedPixelsPerFrame']} "
              f"outline={min(r['outlineCoveragePerFrame'])} hR={i['heightRatio']} cropR={i['cropHeightRatio']} "
              f"helmR={i['helmetWidthRatio']} prop={i['proportionRatio']} hist={i['colorHistDistanceMean']} helmets={i['helmetFoundFrames']} "
              f"wb={r['workbench']['pass']}")


# ------------------------------------------------------------------ round 3 ---
# p6 = p5 with only the ANIMATION paragraph changed (walk: alternating legs + bob; attack: short
# lunge, solid 2 px two-tone smear, solid blade apart from the helmet, all frames in 60x60).

ROUND3 = {'walk-p5-v2': (4, 2), 'walk-p6-v1': (4, 2), 'walk-p6-v2': (4, 2),
          'attack-p5-v1': (3, 2), 'attack-p6-v1': (3, 2), 'attack-p6-v2': (3, 2)}
CURRENT_FINAL = {'walk': 'walk-p5-v2', 'attack': 'attack-p5-v1'}  # what ../pipeline.py ships now
# Fixed shuffled letters per clip for the blind review (hard-coded on purpose).
BLIND_R3 = {'walk': {'A': 'walk-p6-v2', 'B': 'walk-p5-v2', 'C': 'walk-p6-v1'},
            'attack': {'A': 'attack-p5-v1', 'B': 'attack-p6-v2', 'C': 'attack-p6-v1'}}
BOOT_ROWS = 14             # boots = brown parts in the bottom 14 canvas rows (y 47..60)
BOOT_HUE_MAX = 33          # boot browns measured at hue 13-31; brass crossguard is 37-48
BOOT_MIN_PIXELS = 10
NEAR_FAR_MIN_GAP = 8       # mean-luma gap below which the near/far label is called unsure
LIFT_MIN = 2               # a boot whose lowest row is >= 2 px above the ground is lifted
WINDUP = (1, 2)            # attack frames 2 and 3 (0-based)
PROMPT_BOX = 60            # p6 attack: all frames overlaid inside 60x60


def spectral_periods_guarded(E, k=3, lo=4.0, hi=20.0):
    """spectral_periods without a candidate that is half (+-3%) of another candidate: on attack-p6-v1
    the 4.03 px x-harmonic of the 8.02 px grid wins the contrast test and doubles every frame's width."""
    c = spectral_periods(E, k, lo, hi)
    return [s for s in c if not any(abs(2 * s - t) / t <= 0.03 for t in c)]


def detect_grid_guarded(a):
    return detect_grid(a, spectral_periods_guarded)


def art_pipeline():
    """../pipeline.py (the final-set assembly) under its own module name; `pipeline` is the v1 one."""
    import importlib.util
    spec = importlib.util.spec_from_file_location('art_pipeline', ART / 'pipeline.py')
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def pipeline_crops(P, name, layout, guarded=False):
    """Logical frames exactly as pipeline.build() makes them (its detect_grid, split, snap)."""
    a = load(LAB / f'{name}.png')
    logical, grid = detect_grid_guarded(a) if guarded else P.detect_grid(a)
    return P.snap_palette(P.split_frames_grid(logical, *layout)), grid


def assemble(P, clip, crops, idle_key):
    """pipeline.build() + run() for one clip: anchor, union, clip-wide reduction, placement, alpha,
    design24 palette with the eye rule. Walk shares the helmet column with the idle key frame."""
    kind = 'helmetBack' if clip == 'walk' else 'backToe'
    anchors = [P.anchor_x(c, kind) for c in crops]
    unions, acol = P.union_canvas(crops, anchors)
    uh, uw = unions[0].shape[:2]
    factor = min(1.0, P.MAX_W / uw, P.MAX_H / uh)
    if factor < 1:
        unions = [P.shrink(u, factor) for u in unions]
    nh, nw = unions[0].shape[:2]
    if clip == 'attack':
        x0 = 1 + (P.MAX_W - nw) // 2
    else:
        pairs = [(c, P.anchor_x(c, 'helmetBack')) for c in [idle_key] + list(crops)]
        lo = min(-a for _, a in pairs)
        hi = max(c.shape[1] - a for c, a in pairs)
        x0 = 1 + (P.MAX_W - (hi - lo)) // 2 - lo - acol
    placed = [P.binarize(f) for f in P.place(unions, x0)]
    final = P.apply_palette({clip: placed}, 'design24', [P.hex_rgb(h) for h in P.DESIGN_24])[clip]
    return placed, final, {'anchor': kind, 'anchorInCrop': anchors, 'unionSize': [int(uw), int(uh)],
                           'scaleFactor': round(factor, 4), 'finalUnionSize': [int(nw), int(nh)],
                           'unionOrigin': [int(x0), int(P.GROUND_Y + 1 - nh)]}


def prompt_diff(a, b):
    la = (LAB / f'{a}.prompt.txt').read_text(encoding='utf-8').splitlines()
    lb = (LAB / f'{b}.prompt.txt').read_text(encoding='utf-8').splitlines()
    changed = [i for i in range(max(len(la), len(lb))) if (la[i:i + 1] or [None]) != (lb[i:i + 1] or [None])]
    return {'from': f'{a}.prompt.txt', 'to': f'{b}.prompt.txt', 'changedLines': [i + 1 for i in changed],
            'changedParagraphs': [(lb[i].split(':')[0] if i < len(lb) else None) for i in changed]}


# --- walk -------------------------------------------------------------------------------------

def boots(f):
    """Two largest brown parts (hue <= BOOT_HUE_MAX) in the bottom BOOT_ROWS rows of a placed frame.
    near = the brighter boot by mean luma (the prompt asks for the far leg one shade darker)."""
    h, s, v = hsv(f[..., :3])
    m = (f[..., 3] == 255) & (h <= BOOT_HUE_MAX) & (s >= 0.30) & (v >= 0.15) & (v <= 0.85)
    m[:GROUND_Y + 1 - BOOT_ROWS] = False
    L = luma(f[..., :3])
    comps = sorted((c for c in components(m) if len(c[0]) >= BOOT_MIN_PIXELS), key=lambda c: (-len(c[0]), int(c[1].min())))[:2]
    bs = [{'centroid': [round(float(xs.mean()), 1), round(float(ys.mean()), 1)], 'heelX': int(xs.min()), 'toeX': int(xs.max()),
           'lowestRow': int(ys.max()), 'lift': int(GROUND_Y - ys.max()), 'pixels': int(len(ys)),
           'meanLuma': round(float(L[ys, xs].mean()), 1)} for ys, xs in comps]
    if len(bs) < 2:
        return {'near': bs[0] if bs else None, 'far': None, 'lumaGap': None, 'labelSure': False,
                'frontLeg': None, 'liftedLeg': None, 'note': 'fewer than two boots found (merged or hidden)'}
    near, far = sorted(bs, key=lambda b: -b['meanLuma'])
    gap = round(near['meanLuma'] - far['meanLuma'], 1)
    lifted = None
    if max(near['lift'], far['lift']) >= LIFT_MIN and near['lift'] != far['lift']:
        lifted = 'near' if near['lift'] > far['lift'] else 'far'
    return {'near': near, 'far': far, 'lumaGap': gap, 'labelSure': bool(gap >= NEAR_FAR_MIN_GAP),
            'frontLeg': 'near' if near['centroid'][0] > far['centroid'][0] else 'far', 'liftedLeg': lifted}


def silhouette_diff(f, g, rows=None):
    a, b = f[..., 3] == 255, g[..., 3] == 255
    if rows is not None:
        a, b = a[rows:], b[rows:]
    x, u = int((a ^ b).sum()), int((a | b).sum())
    return {'differentPixels': x, 'unionPixels': u, 'share': round(x / max(u, 1), 3)}


def opposite(b1, b2, key):
    if not (b1['labelSure'] and b2['labelSure']) or b1[key] is None or b2[key] is None:
        return None
    return b1[key] != b2[key]


def walk_r3(P, placed):
    per = [boots(f) for f in placed]
    tops = []
    for f in placed:
        b = P.bounds(f)
        tops.append({'helmetTopY': b[1] + P.helmet_bbox(P.tight(f))[1], 'topY': b[1]})
    hy = [t['helmetTopY'] for t in tops]
    p6 = {0: ('frontLeg', 'near'), 4: ('frontLeg', 'far'), 2: ('liftedLeg', 'far'), 6: ('liftedLeg', 'near')}
    band = GROUND_Y + 1 - BOOT_ROWS
    return {
        'bootsPerFrame': per,
        'F1vsF5': {'frontLeg': [per[0]['frontLeg'], per[4]['frontLeg']], 'oppositeLegForward': opposite(per[0], per[4], 'frontLeg'),
                   'silhouette': silhouette_diff(placed[0], placed[4]), 'silhouetteLegBand': silhouette_diff(placed[0], placed[4], band)},
        'F3vsF7': {'liftedLeg': [per[2]['liftedLeg'], per[6]['liftedLeg']], 'oppositeLegLifted': opposite(per[2], per[6], 'liftedLeg'),
                   'silhouette': silhouette_diff(placed[2], placed[6]), 'silhouetteLegBand': silhouette_diff(placed[2], placed[6], band)},
        'p6LegSpecPerFrame': {f'F{i + 1}': {'asked': f'{k} = {want}', 'got': per[i][k], 'labelSure': per[i]['labelSure']}
                              for i, (k, want) in p6.items()},
        'helmetTopYPerFrame': hy, 'topYPerFrame': [t['topY'] for t in tops],
        'bob': {'rangePx': max(hy) - min(hy),
                'lowestFrames': [i + 1 for i, y in enumerate(hy) if y == max(hy)],
                'highestFrames': [i + 1 for i, y in enumerate(hy) if y == min(hy)],
                'contactLowest': hy[0] == max(hy) and hy[4] == max(hy),
                'passingHighest': hy[2] == min(hy) and hy[6] == min(hy)}}


# --- attack -----------------------------------------------------------------------------------

def back_toe_union(P, crops):
    """pipeline.py attack rule on the unscaled logical frames: back toe on one column."""
    anchors = [P.anchor_x(c, 'backToe') for c in crops]
    unions, acol = P.union_canvas(crops, anchors)
    uh, uw = unions[0].shape[:2]
    behind = [int(a) for a in anchors]
    ahead = [int(c.shape[1] - 1 - a) for c, a in zip(crops, anchors)]
    return {'unionSize': [int(uw), int(uh)], 'toeColumnInUnion': int(acol),
            'behindToePerFrame': behind, 'aheadOfToePerFrame': ahead,
            'farthestBehindFrame': int(np.argmax(behind)) + 1, 'farthestAheadFrame': int(np.argmax(ahead)) + 1,
            'fits62x60': uw <= P.MAX_W and uh <= P.MAX_H, 'reductionToFit62x60': round(min(1.0, P.MAX_W / uw, P.MAX_H / uh), 4),
            'fits60x60Prompt': uw <= PROMPT_BOX and uh <= PROMPT_BOX,
            'reductionToFit60x60': round(min(1.0, PROMPT_BOX / uw, PROMPT_BOX / uh), 4)}


def steel_mask(f, vmin=0.25):
    _, s, v = hsv(f[..., :3])
    return (f[..., 3] == 255) & (s < 0.30) & (v >= vmin)


def helmet_pixels(f):
    """Pixels of measure.py's `helmet` component (opened steel, highest qualifying part)."""
    hm = helmet(f)
    if hm is None:
        return None
    x0, y0, x1, y1 = hm['bbox']
    m = np.zeros(f.shape[:2], bool)
    m[y0:y1, x0:x1] = opening3(steel_mask(f))[y0:y1, x0:x1]
    return m


def pale_of(f, ys, xs):
    m = np.zeros(f.shape[:2], bool)
    m[ys, xs] = True
    return m & (hsv(f[..., :3])[2] >= 0.6)


def blade(f):
    """Thin steel (steel minus its 3x3 opening: the 1-2 px blade survives only here). Main piece =
    the largest thin component; its principal axis is followed and every thin component lying within
    1.5 px of that axis and within 4 px of the chain's ends is chained on. pieces = 8-connected parts
    in the chain (1 = unbroken); maxAxisGap = largest step between pixel projections on the axis
    (~1-1.4 on a continuous line). palePieces = 8-connected parts of the chain's pale pixels (value
    >= 0.6, the #a3abbb/#dde3ec line) alone: > 1 = the light line is cut by darker pixels. bladeToHelmet: Chebyshev distance between blade and helmet steel,
    and whether a transparent pixel lies on the straight line between the closest pair."""
    thin = steel_mask(f) & ~opening3(steel_mask(f))
    comps = components(thin)
    if not comps:
        return None
    mi = max(range(len(comps)), key=lambda i: (len(comps[i][0]), -int(comps[i][0].min())))
    ys, xs = comps[mi]
    p = np.c_[xs, ys].astype(np.float64)
    mu = p.mean(0)
    if len(p) >= 2:
        _, vec = np.linalg.eigh(np.cov((p - mu).T))
        u, n = vec[:, 1], vec[:, 0]
    else:
        u, n = np.array([1.0, 0.0]), np.array([0.0, 1.0])

    def proj(c):
        q = np.c_[c[1], c[0]].astype(np.float64) - mu
        return q @ u, np.abs(q @ n)
    chain, lo, hi = [mi], proj(comps[mi])[0].min(), proj(comps[mi])[0].max()
    rest, grew = [i for i in range(len(comps)) if i != mi], True
    while grew:
        grew = False
        for i in list(rest):
            t, d = proj(comps[i])
            if d.max() <= 1.5 and t.min() <= hi + 4 and t.max() >= lo - 4:
                chain.append(i); rest.remove(i); grew = True
                lo, hi = min(lo, t.min()), max(hi, t.max())
    ts = np.sort(np.concatenate([proj(comps[i])[0] for i in chain]))
    by = np.concatenate([comps[i][0] for i in chain]); bx = np.concatenate([comps[i][1] for i in chain])
    out = {'pieces': len(chain), 'pieceSizes': sorted((len(comps[i][0]) for i in chain), reverse=True),
           'pixels': int(len(by)), 'axisLength': round(float(hi - lo), 1),
           'palePieces': len(components(pale_of(f, by, bx))),
           'maxAxisGap': round(float(np.diff(ts).max()), 2) if len(ts) > 1 else 0.0,
           'bbox': [int(bx.min()), int(by.min()), int(bx.max()) + 1, int(by.max()) + 1]}
    hp = helmet_pixels(f)
    if hp is not None and hp.any():
        hy, hx = np.nonzero(hp)
        d = np.maximum(np.abs(by[:, None] - hy[None]), np.abs(bx[:, None] - hx[None]))
        i, j = np.unravel_index(int(np.argmin(d)), d.shape)
        line = [(int(round(by[i] + (hy[j] - by[i]) * t)), int(round(bx[i] + (hx[j] - bx[i]) * t))) for t in np.linspace(0, 1, 25)]
        out['bladeToHelmet'] = {'chebyshev': int(d[i, j]),
                                'transparentBetween': bool(any(f[y, x, 3] == 0 for y, x in line))}
    return out


def run_lengths(m, dy, dx):
    """Per pixel of m: length of the run of m pixels through it along (dy, dx)."""
    h, w = m.shape
    out = np.zeros((h, w), np.int64)
    for y in range(h):
        for x in range(w):
            if not m[y, x] or (0 <= y - dy < h and 0 <= x - dx < w and m[y - dy, x - dx]):
                continue
            pts = []
            v, u = y, x
            while 0 <= v < h and 0 <= u < w and m[v, u]:
                pts.append((v, u)); v += dy; u += dx
            for v, u in pts:
                out[v, u] = len(pts)
    return out


def smear(f):
    """Smear = steel-coloured parts (sat < 0.30, value >= 0.35) drawn WITHOUT the dark outline: an
    8-connected steel component of which >= 20% of the pixels touch transparency (4-neighbour). Armour,
    helmet and blade are outlined, so their components touch transparency at 0-few pixels.
    thickness per pixel = the shortest of its horizontal, vertical and two diagonal runs inside the
    smear; pieces = components (gaps = pieces - 1); holes = transparent pockets fully enclosed.
    Steel pixels with a dark-outline 4-neighbour are dropped first, so an outlined blade touching the
    smear is not counted as smear (the smear's own pixels next to the blade outline drop out too)."""
    a = f[..., 3] == 255
    h, w = a.shape
    dark = np.pad(a & (luma(f[..., :3]) < DARK_LUMA), 1)
    pa = np.pad(a, 1)
    touch = np.zeros_like(a)
    near_dark = np.zeros_like(a)
    for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
        touch |= ~pa[1 + dy:1 + dy + h, 1 + dx:1 + dx + w]
        near_dark |= dark[1 + dy:1 + dy + h, 1 + dx:1 + dx + w]
    st = steel_mask(f, 0.35) & ~near_dark
    parts = [c for c in components(st) if touch[c[0], c[1]].sum() >= max(1, 0.2 * len(c[0]))]
    if not parts:
        return {'pixels': 0}
    m = np.zeros_like(a)
    for ys, xs in parts:
        m[ys, xs] = True
    thick = np.minimum.reduce([run_lengths(m, dy, dx) for dy, dx in ((0, 1), (1, 0), (1, 1), (1, -1))])[m]
    ys, xs = np.nonzero(m)
    x0, y0, x1, y1 = xs.min(), ys.min(), xs.max() + 1, ys.max() + 1
    box = np.pad(~a[y0:y1, x0:x1], 1, constant_values=True)
    holes = [c for c in components(box) if c[0].min() > 0 and c[1].min() > 0
             and c[0].max() < box.shape[0] - 1 and c[1].max() < box.shape[1] - 1]
    idx = ((f[m][:, None, :3].astype(np.int64) - PROMPT_PAL[None]) ** 2).sum(-1).argmin(1)
    cnt = np.bincount(idx, minlength=len(PROMPT_PAL))
    order = [int(i) for i in np.argsort(-cnt, kind='stable') if cnt[i]][:4]
    return {'pixels': int(m.sum()), 'pieces': len(parts), 'gaps': len(parts) - 1,
            'pieceSizes': sorted((len(c[0]) for c in parts), reverse=True)[:6],
            'enclosedHoles': len(holes),
            'thicknessMedian': float(np.median(thick)), 'thicknessP90': float(np.percentile(thick, 90)),
            'thicknessMax': int(thick.max()), 'bbox': [int(x0), int(y0), int(x1), int(y1)],
            'nearestPromptColours': {f'#{PROMPT_PALETTE[i]}': round(float(cnt[i] / cnt.sum()), 3) for i in order}}


def attack_r3(P, crops, final, idle_key, ident):
    kh = P.helmet_bbox(idle_key)
    kw, kh_h = kh[2] - kh[0], idle_key.shape[0]
    hw_final = [(lambda b: b[2] - b[0])(P.helmet_bbox(P.tight(f))) for f in final]
    sm_l = [smear(c) for c in crops]
    sm_f = [smear(f) for f in final]
    sf = int(np.argmax([s['pixels'] for s in sm_l]))
    return {
        'backToeUnion': back_toe_union(P, crops),
        'bladeWindup': {f'F{i + 1}': {'logical': blade(crops[i]), 'assembled': blade(P.tight(final[i]))} for i in WINDUP},
        'smearPixelsPerFrame': {'logical': [s['pixels'] for s in sm_l], 'assembled': [s['pixels'] for s in sm_f]},
        'smearFrame': sf + 1,
        'smear': {'logical': sm_l[sf], 'assembled': sm_f[sf]},
        'helmetWidth': {'idleKeyFrame': int(kw),
                        'logicalPerFrame': [None if p['helmet'] is None else p['helmet']['width'] for p in ident['perFrame']],
                        'logicalRatioMedian': ident['helmetWidthRatio'],
                        'assembledPerFrame': [int(v) for v in hw_final],
                        'assembledRatioMedian': round(float(np.median(hw_final)) / kw, 3)},
        'standHeightF1': {'assembled': int(P.tight(final[0]).shape[0]), 'idleKeyFrame': int(kh_h),
                          'ratio': round(P.tight(final[0]).shape[0] / kh_h, 3)}}


# --- review sheets ----------------------------------------------------------------------------

def blind_sheet_r3(P, clip, letter, frames):
    top = blind_sheet(f'{clip} {letter}', frames)
    if clip == 'walk':
        guides = [P.bounds(frames[0])[0] + P.helmet_bbox(P.tight(frames[0]))[0]]
    else:
        guides = [P.bounds(frames[0])[0] + P.back_foot(P.tight(frames[0]))[1] - 1]
    on = P.onion(frames, guides)
    label = 22
    img = Image.new('RGB', (max(top.width, on.width + 16), top.height + label + on.height + 16), (0x80, 0x80, 0x80))
    img.paste(top, (0, 0))
    ImageDraw.Draw(img).text((8, top.height + 5), 'onion 4x: all frames overlaid (red = ground y 60, blue = anchor column)',
                             fill=(255, 255, 255))
    img.paste(on, (16, top.height + label))
    return img


def main_round3():
    P = art_pipeline()
    key, key_info = key_frame()
    idle_a = load(ART / P.CLIPS['idle']['source'])
    idle_key = P.snap_palette(P.split_frames_grid(P.detect_grid(idle_a)[0], *P.CLIPS['idle']['layout']))[0]
    shipped = {c: load(P.OUT_CHAR / f'{c}.png') for c in ('walk', 'attack')}
    results, finals = {}, {}
    (LAB / 'out-r3').mkdir(exist_ok=True)
    for name, layout in ROUND3.items():
        clip = name.split('-')[0]
        _, r, snapped = measure_sheet(name, layout)
        r['identity'] = identity(snapped, key, key_info)
        r['identity']['bucklerOnBackArm'] = None  # the manual round-2 check was not repeated
        guarded_grid = detect_grid_guarded(load(LAB / f'{name}.png'))[1]
        guard = guarded_grid['blockSize'] != r['grid']['blockSize'] or guarded_grid['offset'] != r['grid']['offset']
        crops, pgrid = pipeline_crops(P, name, layout)
        r['pipelineGridEqualsMeasured'] = pgrid['blockSize'] == r['grid']['blockSize'] and pgrid['offset'] == r['grid']['offset']
        r['gridGuard'] = {'changed': guard, 'guardedGrid': guarded_grid if guard else None}
        if guard:
            placed0, final0, info0 = assemble(P, clip, crops, idle_key)
            P.save_png(P.strip(final0), LAB / 'out-r3' / f'{name}.pipeline-grid.png')
            r['gridGuard']['asIsAssembly'] = {**info0, 'output': f'out-r3/{name}.pipeline-grid.png',
                                              'logicalFrameSizes': [[int(c.shape[1]), int(c.shape[0])] for c in crops],
                                              'note': 'pipeline.py grid as is: x block = half the real block, '
                                                      'so every frame is twice as wide; not used for the review'}
            _, rg, snapped = measure_sheet(name, layout, detect_grid_guarded, f'{name}-gridguard')
            rg['identity'] = identity(snapped, key, key_info)
            r['gridGuard']['round2StyleMetrics'] = rg
            crops, _ = pipeline_crops(P, name, layout, guarded=True)
        same = len(crops) == len(snapped) and all(a.shape == b.shape and (a == b).all() for a, b in zip(crops, snapped))
        placed, final, info = assemble(P, clip, crops, idle_key)
        out = LAB / 'out-r3' / f'{name}.png'
        P.save_png(P.strip(final), out)
        info.update({'pipelineCropsEqualMeasured': same, 'gridUsed': 'guarded' if guard else 'pipeline.detect_grid',
                     'output': f'out-r3/{name}.png', 'outputSha256': sha(out),
                     'matchesShippedStrip': (bool(np.array_equal(P.strip(final), shipped[clip])) if name == CURRENT_FINAL[clip] else None)})
        r['assembly'] = info
        rid = r['gridGuard']['round2StyleMetrics']['identity'] if guard else r['identity']
        r['round3'] = walk_r3(P, placed) if clip == 'walk' else attack_r3(P, crops, final, idle_key, rid)
        results[name] = r
        finals[name] = final
    blind_dir = LAB / 'blind-r3'
    blind_dir.mkdir(exist_ok=True)
    for clip, m in BLIND_R3.items():
        assert sorted(m.values()) == sorted(n for n in ROUND3 if n.startswith(clip)), clip
        for letter, name in m.items():
            blind_sheet_r3(P, clip, letter, finals[name]).save(blind_dir / f'{clip}-{letter}.png', optimize=False)
    (LAB / 'blind-r3-map.json').write_text(json.dumps(BLIND_R3, indent=2) + '\n', encoding='utf-8')
    settings = {'round2Settings': 'same as metrics-r2.json', 'bootRows': BOOT_ROWS, 'bootHueMax': BOOT_HUE_MAX,
                'bootMinPixels': BOOT_MIN_PIXELS, 'nearFarMinLumaGap': NEAR_FAR_MIN_GAP, 'liftMin': LIFT_MIN,
                'windupFrames': [i + 1 for i in WINDUP], 'promptBox': PROMPT_BOX,
                'assembly': 'functions of ../pipeline.py: detect_grid, split_frames_grid, snap_palette, anchor_x, '
                            'union_canvas, shrink, place, binarize, apply_palette(design24 + eye rule); walk shares '
                            'the helmet column with the idle key frame as in build()',
                'gridGuard': spectral_periods_guarded.__doc__.strip()}
    docs = {'walk': {'boots': boots.__doc__.strip(), 'bob': 'helmetTopY = canvas row of the helmet top '
                     '(pipeline helmet_bbox) on the assembled frame; ground is y 60 in every frame'},
            'attack': {'blade': blade.__doc__.strip(), 'smear': smear.__doc__.strip(),
                       'backToeUnion': back_toe_union.__doc__.strip()}}
    (LAB / 'metrics-r3.json').write_text(json.dumps(
        {'settings': settings, 'methods': docs, 'keyFrame': key_info,
         'promptDiff': {'walk': prompt_diff('walk-p5-v2', 'walk-p6-v1'), 'attack': prompt_diff('attack-p5-v1', 'attack-p6-v1'),
                        'v1EqualsV2': {c: (LAB / f'{c}-p6-v1.prompt.txt').read_bytes() == (LAB / f'{c}-p6-v2.prompt.txt').read_bytes()
                                       for c in ('walk', 'attack')}},
         'currentFinal': CURRENT_FINAL, 'blindMap': 'blind-r3-map.json', 'candidates': results},
        ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    for name, r in results.items():
        g, a, x = r['grid'], r['assembly'], r['round3']
        line = f"{name:13s} block={g['blockSize']} contrast={g['gridContrast']} guard={r['gridGuard']['changed']} scale={a['scaleFactor']}"
        if name.startswith('walk'):
            line += (f" F1/F5 front={x['F1vsF5']['frontLeg']} opp={x['F1vsF5']['oppositeLegForward']} "
                     f"F3/F7 lifted={x['F3vsF7']['liftedLeg']} opp={x['F3vsF7']['oppositeLegLifted']} "
                     f"sil={x['F1vsF5']['silhouette']['share']}/{x['F3vsF7']['silhouette']['share']} helmY={x['helmetTopYPerFrame']}")
        else:
            u = x['backToeUnion']
            line += (f" union={u['unionSize']} red62={u['reductionToFit62x60']} "
                     f"blade={[x['bladeWindup'][k]['logical']['pieces'] for k in ('F2', 'F3')]}/"
                     f"{[x['bladeWindup'][k]['assembled']['pieces'] for k in ('F2', 'F3')]} "
                     f"pale={[x['bladeWindup'][k]['logical']['palePieces'] for k in ('F2', 'F3')]}/"
                     f"{[x['bladeWindup'][k]['assembled']['palePieces'] for k in ('F2', 'F3')]} "
                     f"helm={[x['bladeWindup'][k]['logical'].get('bladeToHelmet') for k in ('F2', 'F3')]} "
                     f"smear F{x['smearFrame']} thick={x['smear']['logical'].get('thicknessMedian')} pieces={x['smear']['logical'].get('pieces')} "
                     f"helmR={x['helmetWidth']['logicalRatioMedian']}/{x['helmetWidth']['assembledRatioMedian']}")
        print(line, 'shipped=' + str(a['matchesShippedStrip']))


# ------------------------------------------------------------------ round 4 ---
# Face consistency. p7 = p6 + ref-face-8x.png (the shipped idle key-frame face at 8x) + a FACE paragraph
# (and "the reference image" -> "Image 1" in SUBJECT). Post-processing alternative: stamp the key-frame face.

ROUND4 = {'walk-p6-v1': (4, 2), 'walk-p6-v2': (4, 2), 'walk-p7-v1': (4, 2), 'walk-p7-v2': (4, 2),
          'attack-p6-v1': (3, 2), 'attack-p6-v2': (3, 2), 'attack-p7-v1': (3, 2), 'attack-p7-v2': (3, 2)}
FACE_DIR = LAB / 'face-r4'
# Boxes [x0, y0, x1, y1) in the canvas of the idle key frame (shipped idle.png frame 1).
HELMET_BOX = (19, 9, 42, 21)   # helmet dome, crest and brim row: the alignment template
FACE_BOX = (20, 21, 41, 30)    # under the brim: back hair, ear, brow, lid, eye, skin, nose, chin
FRONT_BOX = (32, 21, 41, 30)   # the front part of FACE_BOX: brow, lid, eye, cheek, nose, chin
CROP_BOX = (17, 15, 43, 32)    # what face-crops-*.png shows (helmet lower half + face)
STAMP_MIN_OUTSIDE = 1          # an armour-coloured part with >= 1 px outside FACE_BOX is never overwritten


def rgb_key(f):
    return np.where(f[..., 3] == 255, f[..., :3].astype(np.int64) @ np.array([65536, 256, 1]), -1)


def colour_classes(P):
    D = [int(h, 16) for h in P.DESIGN_24]
    return {'outline': D[0:1], 'steel': D[1:5], 'green': D[5:9], 'trim': D[9:10], 'leather': D[10:14],
            'brass': D[14:17], 'skin': D[17:20], 'hair': D[20:23], 'eye': D[23:24]}


def window(a, x0, y0, x1, y1, fill):
    """a[y0:y1, x0:x1], filled with `fill` outside a."""
    h, w = a.shape[:2]
    out = np.full((y1 - y0, x1 - x0) + a.shape[2:], fill, a.dtype)
    sy0, sy1, sx0, sx1 = max(y0, 0), min(y1, h), max(x0, 0), min(x1, w)
    if sy0 < sy1 and sx0 < sx1:
        out[sy0 - y0:sy1 - y0, sx0 - x0:sx1 - x0] = a[sy0:sy1, sx0:sx1]
    return out


def helmet_classes(k, C):
    c = np.full(k.shape, 4, np.int8)   # 4 = any other opaque colour
    c[k == -1] = 0
    c[np.isin(k, C['outline'])] = 1
    c[np.isin(k, C['steel'])] = 2
    c[np.isin(k, C['brass'])] = 3
    return c


def helmet_origin(P, f):
    try:
        b, hb = P.bounds(f), P.helmet_bbox(P.tight(f))
    except ValueError:
        return None
    return b[0] + hb[0], b[1] + hb[1]


def align_helmet(P, key_f, f, C):
    """Translation (dx, dy) moving the key frame's HELMET_BOX onto f: the largest share of pixels whose
    class (transparent / outline / steel / brass / other) agrees, over the box pixels opaque in either
    frame; searched over every position that keeps the box on f's canvas (helmet_bbox alone is fooled by
    a steel smear or blade), ties -> closest to the helmet_bbox estimate."""
    kc, fc = helmet_classes(rgb_key(key_f), C), helmet_classes(rgb_key(f), C)
    x0, y0, x1, y1 = HELMET_BOX
    kw = kc[y0:y1, x0:x1]
    hk, hf = helmet_origin(P, key_f), helmet_origin(P, f)
    ex, ey = (0, 0) if hf is None else (hf[0] - hk[0], hf[1] - hk[1])
    best = None
    for dy in range(-y0, f.shape[0] - y1 + 1):
        for dx in range(-x0, f.shape[1] - x1 + 1):
            fw = window(fc, x0 + dx, y0 + dy, x1 + dx, y1 + dy, 0)
            m = (kw > 0) | (fw > 0)
            cand = (round(float((kw == fw)[m].mean()), 6), -abs(dx - ex) - abs(dy - ey), dx, dy)
            if best is None or cand[:2] > best[:2]:
                best = cand
    return {'dx': best[2], 'dy': best[3], 'helmetMatch': best[0], 'helmetBboxEstimate': [int(ex), int(ey)]}


def face_metrics(key_f, f, al, C):
    """FACE_BOX of the key frame vs the same box moved by the helmet alignment in f.
    faceDiff = share of box pixels whose RGBA differs (transparent counts as a colour); frontDiff = the
    same on FRONT_BOX; skinEyeHairDiff = share differing among box pixels that are skin/eye/hair in either.
    eye = #2a5a7a pixels (whole frame, and inside the box in key-frame coordinates)."""
    dx, dy = al['dx'], al['dy']
    x0, y0, x1, y1 = FACE_BOX
    kb = rgb_key(key_f)[y0:y1, x0:x1]
    fk = rgb_key(f)
    fb = window(fk, x0 + dx, y0 + dy, x1 + dx, y1 + dy, -1)
    diff = kb != fb
    front = diff[:, FRONT_BOX[0] - x0:]
    fset = C['skin'] + C['hair'] + C['eye']
    fm = np.isin(kb, fset) | np.isin(fb, fset)
    ey, ex = np.nonzero(fb == C['eye'][0])
    kyy, kxx = np.nonzero(kb == C['eye'][0])
    eye_xy = sorted([int(x + x0), int(y + y0)] for y, x in zip(ey, ex))
    shift = None if not len(ey) else [round(float(ex.mean() - kxx.mean()), 2), round(float(ey.mean() - kyy.mean()), 2)]
    return {'align': al, 'faceDiff': round(float(diff.mean()), 4), 'frontDiff': round(float(front.mean()), 4),
            'skinEyeHairDiff': round(float(diff[fm].mean()), 4) if fm.any() else None,
            'eyePixelsFrame': int((fk == C['eye'][0]).sum()), 'eyePixelsInBox': int(len(ey)),
            'eyeXYKeyCoords': eye_xy, 'eyeCentroidShiftVsKey': shift,
            'eyeSameAsKey': bool(np.array_equal(kb == C['eye'][0], fb == C['eye'][0]))}


def face_summary(per):
    d, fr, e = [p['faceDiff'] for p in per], [p['frontDiff'] for p in per], [p['eyePixelsFrame'] for p in per]
    return {'faceDiffMean': round(float(np.mean(d)), 4), 'faceDiffMax': max(d),
            'frontDiffMean': round(float(np.mean(fr)), 4), 'frontDiffMax': max(fr),
            'eyePixelsRange': [min(e), max(e)], 'framesWithoutEyeColour': [i + 1 for i, v in enumerate(e) if v == 0],
            'framesEyeSameAsKey': sum(p['eyeSameAsKey'] for p in per),
            'distinctEyeShapes': len({json.dumps(p['eyeXYKeyCoords']) for p in per}),
            'helmetMatchMin': min(p['align']['helmetMatch'] for p in per)}


def components4(mask):
    """4-connected components; list of (ys, xs)."""
    h, w = mask.shape
    seen = np.zeros_like(mask, bool)
    out = []
    for y0, x0 in zip(*np.nonzero(mask)):
        if seen[y0, x0]:
            continue
        q, ys, xs = deque([(y0, x0)]), [], []
        seen[y0, x0] = True
        while q:
            y, x = q.popleft()
            ys.append(y); xs.append(x)
            for v, u in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
                if 0 <= v < h and 0 <= u < w and mask[v, u] and not seen[v, u]:
                    seen[v, u] = True
                    q.append((v, u))
        out.append((np.array(ys), np.array(xs)))
    return out


def face_flicker(fs, per):
    """Frame-to-frame change of the face inside the clip itself (independent of the idle key frame): share of
    FACE_BOX pixels (each frame's box placed by its own helmet alignment) that differ between consecutive
    frames, looping last -> first."""
    x0, y0, x1, y1 = FACE_BOX
    boxes = [window(rgb_key(f), x0 + p['align']['dx'], y0 + p['align']['dy'], x1 + p['align']['dx'],
                    y1 + p['align']['dy'], -1) for f, p in zip(fs, per)]
    d = [round(float((boxes[i] != boxes[(i + 1) % len(boxes)]).mean()), 4) for i in range(len(boxes))]
    return {'consecutiveDiff': d, 'consecutiveDiffMean': round(float(np.mean(d)), 4), 'consecutiveDiffMax': max(d)}


def stamp_face(P, key_f, f, al, C):
    """Paste the key frame's FACE_BOX onto f at the helmet-aligned position. Rule: a pixel of the moved box
    is overwritten with the key pixel (including transparent) unless it is protected:
      (a) an armour-coloured pixel (steel, brass, green, trim, leather) of a 4-connected armour-coloured
          part that reaches outside the box: helmet rim / cheek guard, sword, arm, buckler, pauldron.
          Armour-coloured parts lying wholly inside the box (the eye-white speck, brow, leather-brown hair
          strands) are face details and are overwritten. 4-connected, because with 8-connectivity the
          eye-white/brass speck beside the eye touches the helmet steel diagonally and joins it;
      (b) an outline pixel 4-adjacent to a protected part of (a) other than the helmet (the part with
          the most pixels in the moved HELMET_BOX): the outline of a sword, arm or pauldron stays;
          outline shared only with the helmet or the face (brim edge, lid, chin) is the face's.
    Returns the new frame and counts."""
    dx, dy = al['dx'], al['dy']
    k = rgb_key(f)
    h, w = k.shape
    x0, y0, x1, y1 = FACE_BOX
    inbox = np.zeros((h, w), bool)
    inbox[max(y0 + dy, 0):max(y1 + dy, 0), max(x0 + dx, 0):max(x1 + dx, 0)] = True
    hbox = np.zeros((h, w), bool)
    hx0, hy0, hx1, hy1 = HELMET_BOX
    hbox[max(hy0 + dy, 0):max(hy1 + dy, 0), max(hx0 + dx, 0):max(hx1 + dx, 0)] = True
    armour = np.isin(k, C['steel'] + C['brass'] + C['green'] + C['trim'] + C['leather'])
    parts = [c for c in components4(armour) if (~inbox[c[0], c[1]]).sum() >= STAMP_MIN_OUTSIDE]
    prot = np.zeros((h, w), bool)
    for ys, xs in parts:
        prot[ys, xs] = True
    helm = max(range(len(parts)), key=lambda i: int(hbox[parts[i][0], parts[i][1]].sum())) if parts else None
    other = prot.copy()
    if helm is not None:
        other[parts[helm][0], parts[helm][1]] = False
    po = np.pad(other, 1)
    adj = np.zeros((h, w), bool)
    for ddy, ddx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
        adj |= po[1 + ddy:1 + ddy + h, 1 + ddx:1 + ddx + w]
    prot_out = np.isin(k, C['outline']) & adj
    prot |= prot_out
    write = inbox & ~prot
    g = f.copy()
    ys, xs = np.nonzero(write)
    g[ys, xs] = key_f[ys - dy, xs - dx]
    changed = int((g != f).any(-1).sum())
    keep = inbox & prot
    kept_diff = int(sum(not np.array_equal(f[y, x], key_f[y - dy, x - dx]) for y, x in zip(*np.nonzero(keep))))
    return g, {'pixelsChanged': changed, 'protectedInBox': int(keep.sum()),
               'protectedOutlineInBox': int((inbox & prot_out).sum()),
               'protectedDifferingFromKey': kept_diff}


def assemble_r4(P, clip, crops, helmet_col):
    """pipeline.build() placement for one clip at scale 1.0 when it fits: anchor (walk helmet back, attack
    back toe), union canvas, frame 1's helmet back edge on the shared helmet column, ground y GROUND_Y,
    binarize, design24 palette with the eye rule. No walk row cuts and no patches (tuned to the p6 frames).
    If the union is too big it is reduced like round 3; if the shared column pushes it out of the 1 px ring
    it is moved the least needed (both recorded)."""
    unions, anchors = P.clip_unions(crops, P.CLIPS[clip]['anchor'])
    uh, uw = unions[0].shape[:2]
    factor = min(1.0, P.MAX_W / uw, P.MAX_H / uh)
    if factor < 1:
        unions = [P.shrink(u, factor) for u in unions]
    nh, nw = unions[0].shape[:2]
    x0 = helmet_col - P.helmet_back(unions[0])
    xc = min(max(x0, 1), P.W - 1 - nw)
    placed = [P.binarize(f) for f in P.place(unions, xc)]
    final = P.apply_palette({clip: placed}, 'design24', [P.hex_rgb(h) for h in P.DESIGN_24])[clip]
    return placed, final, {'anchor': P.CLIPS[clip]['anchor'], 'unionSize': [int(uw), int(uh)],
                           'scaleFactor': round(factor, 4), 'finalUnionSize': [int(nw), int(nh)],
                           'unionOrigin': [int(xc), int(P.GROUND_Y + 1 - nh)], 'shiftedFromHelmetColumn': int(xc - x0)}


def up1(f):
    """Ground y 61 -> 60 for the round-3 walk metrics (row 0 is the empty ring)."""
    assert not f[0, :, 3].any()
    return np.concatenate([f[1:], np.zeros_like(f[:1])])


def crop_sheet(rows, title):
    """rows: (label, [(frame, align, caption)]) -> 8x crops of CROP_BOX (key coordinates), light background."""
    k, cw, ch = 8, CROP_BOX[2] - CROP_BOX[0], CROP_BOX[3] - CROP_BOX[1]
    cell_w, cell_h, lab = cw * k + 8, ch * k + 14, 16
    ncol = max(len(r[1]) for r in rows)
    img = Image.new('RGB', (ncol * cell_w + 8, 22 + len(rows) * (cell_h + lab)), (0x80, 0x80, 0x80))
    d = ImageDraw.Draw(img)
    d.text((8, 5), title, fill=(255, 255, 255))
    y = 22
    for label, cells in rows:
        d.text((8, y + 2), label, fill=(255, 255, 255))
        y += lab
        for i, (f, al, cap) in enumerate(cells):
            x0, y0, x1, y1 = CROP_BOX
            c = window(f, x0 + al['dx'], y0 + al['dy'], x1 + al['dx'], y1 + al['dy'], 0)
            im = flatten(np.ascontiguousarray(c), LIGHT).resize((cw * k, ch * k), Image.Resampling.NEAREST)
            px = 4 + i * cell_w
            img.paste(im, (px, y))
            fx0, fy0 = (FACE_BOX[0] - x0) * k, (FACE_BOX[1] - y0) * k
            fx1, fy1 = (FACE_BOX[2] - x0) * k - 1, (FACE_BOX[3] - y0) * k - 1
            d.rectangle([px + fx0, y + fy0, px + fx1, y + fy1], outline=(220, 30, 30))
            d.text((px + 2, y + ch * k + 1), cap, fill=(255, 255, 255))
        y += cell_h
    return img


def main_face_r4():
    P = art_pipeline()
    C = colour_classes(P)
    FACE_DIR.mkdir(exist_ok=True)
    shipped = {c: load(P.OUT_CHAR / f'{c}.png') for c in ('idle', 'walk', 'attack')}
    frames = {c: [a[:, i * P.W:(i + 1) * P.W] for i in range(a.shape[1] // P.W)] for c, a in shipped.items()}
    key_f = frames['idle'][0]
    _, _, layout, _ = P.build()
    helmet_col = layout['helmetBackX']
    key, key_info = key_frame()
    idle_key = P.snap_palette(P.split_frames_grid(P.detect_grid(load(ART / P.CLIPS['idle']['source']))[0],
                                                  *P.CLIPS['idle']['layout']))[0]

    def measure_frames(fs):
        als = [align_helmet(P, key_f, f, C) for f in fs]
        per = [face_metrics(key_f, f, al, C) for f, al in zip(fs, als)]
        return per, als, {**face_summary(per), **face_flicker(fs, per)}

    res, crops_rows = {}, {'walk': [], 'attack': []}

    def row(clip, label, fs, per, als):
        cap = lambda i, p: f"F{i + 1} {round(100 * p['faceDiff'])}% e{p['eyePixelsFrame']}"  # noqa: E731
        crops_rows[clip].append((label, [(key_f, {'dx': 0, 'dy': 0}, 'idle key')] +
                                 [(f, al, cap(i, p)) for i, (f, al, p) in enumerate(zip(fs, als, per))]))

    for clip in ('idle', 'walk', 'attack'):
        per, als, summ = measure_frames(frames[clip])
        res[f'shipped-{clip}'] = {'source': f'assets/characters/knight/{clip}.png',
                                  'sha256': sha(P.OUT_CHAR / f'{clip}.png'), 'perFrame': per, 'summary': summ}
        if clip != 'idle':
            row(clip, f'shipped {clip}', frames[clip], per, als)
            stamped, stats = [], []
            for f, al in zip(frames[clip], als):
                g, s = stamp_face(P, key_f, f, al, C)
                stamped.append(g); stats.append(s)
            out = FACE_DIR / f'{clip}-stamped.png'
            P.save_png(P.strip(stamped), out)
            sp, sal, ssum = measure_frames(stamped)
            pal = {int(h, 16) for h in P.DESIGN_24}
            res[f'{clip}-stamped'] = {
                'output': f'face-r4/{clip}-stamped.png', 'sha256': sha(out), 'from': f'shipped-{clip}',
                'stamp': stats, 'perFrame': sp, 'summary': ssum,
                'alignmentUnchanged': [a == b for a, b in zip(als, sal)],
                'allColoursInPalette': bool(set(np.unique(rgb_key(P.strip(stamped)))) - {-1} <= pal),
                'uniqueFrames': len({g.tobytes() for g in stamped}),
                'outsideFaceBoxUnchanged': None}
            row(clip, f'{clip} face-stamped', stamped, sp, sal)
        else:
            res['shipped-idle']['note'] = 'frames 2-4 are the key frame with bands moved 1 px: faceDiff must be 0'

    for name, layout_ in ROUND4.items():
        clip = name.split('-')[0]
        a = load(LAB / f'{name}.png')
        crops, grid = pipeline_crops(P, name, layout_)
        guarded = detect_grid_guarded(a)[1]
        guard = guarded['blockSize'] != grid['blockSize'] or guarded['offset'] != grid['offset']
        if guard:
            crops, _ = pipeline_crops(P, name, layout_, guarded=True)
        placed, final, info = assemble_r4(P, clip, crops, helmet_col)
        out = FACE_DIR / f'{name}.png'
        P.save_png(P.strip(final), out)
        per, als, summ = measure_frames(final)
        if info['scaleFactor'] < 1:
            big = P.apply_palette({clip: [P.binarize(u) for u in P.clip_unions(crops, P.CLIPS[clip]['anchor'])[0]]},
                                  'design24', [P.hex_rgb(h) for h in P.DESIGN_24])[clip]
            sp1, _, summ1 = measure_frames(big)
        r = {'source': f'{name}.png', 'sourceSha256': sha(LAB / f'{name}.png'), 'grid': grid,
             'gridGuard': {'changed': guard, 'guardedGrid': guarded if guard else None},
             'assembly': {**info, 'output': f'face-r4/{name}.png', 'outputSha256': sha(out),
                          'logicalFrameSizes': [[int(c.shape[1]), int(c.shape[0])] for c in crops]},
             'perFrame': per, 'summary': summ}
        if info['scaleFactor'] < 1:
            r['faceAtScale1'] = {'note': 'the same face metrics on the unreduced union frames (design24 palette, '
                                         'no 80x64 placement): the face as drawn, without the nearest-neighbour reduction',
                                 'perFrame': sp1, 'summary': summ1}
        ident = identity(crops, key, key_info)
        r['identity'] = {k_: ident[k_] for k_ in ('helmetWidthRatio', 'heightRatio', 'proportionRatio',
                                                   'colorHistDistanceMean', 'colorHistDistanceMax', 'helmetFoundFrames')}
        r['standingHeights'] = {f'F{i}': P.standing_height(final[i - 1]) for i in P.STANDING[clip]}
        r['heightsPerFrame'] = [P.standing_height(f) for f in final]
        if clip == 'walk':
            w3 = walk_r3(P, [up1(f) for f in placed])
            try:
                crest = [P.crest_y(f) for f in final]
            except ValueError:
                crest = None
            r['walk'] = {'F1vsF5': w3['F1vsF5'], 'F3vsF7': w3['F3vsF7'], 'p6LegSpecPerFrame': w3['p6LegSpecPerFrame'],
                         'bob': w3['bob'], 'helmetTopYPerFrame': [y + 1 for y in w3['helmetTopYPerFrame']],
                         'crestYPerFrame': crest, 'note': 'round-3 walk_r3 on the frames moved up 1 row (ground 61 -> 60); '
                                                          'helmetTopYPerFrame converted back to 80x64 canvas rows'}
        else:
            a3 = attack_r3(P, crops, final, idle_key, ident)
            r['attack'] = {'backToeUnion': a3['backToeUnion'], 'bladeWindup': a3['bladeWindup'],
                           'smearFrame': a3['smearFrame'], 'smearLogical': a3['smear']['logical'],
                           'helmetWidth': a3['helmetWidth'], 'standHeightF1': a3['standHeightF1']}
        res[name] = r
        row(clip, f'{name} (assembled, scale {info["scaleFactor"]})', final, per, als)

    for clip in ('walk', 'attack'):
        crop_sheet(crops_rows[clip], f'{clip}: 8x crops, helmet-aligned to the idle key frame; red = face box; '
                                     f'caption = face-box diff vs key, eye px (#2a5a7a) in frame').save(
            FACE_DIR / f'face-crops-{clip}-8x.png', optimize=False)
    # Stamping must not touch anything outside the moved face box.
    for clip in ('walk', 'attack'):
        st = load(FACE_DIR / f'{clip}-stamped.png')
        ok = True
        for i, (f, p) in enumerate(zip(frames[clip], res[f'shipped-{clip}']['perFrame'])):
            g = st[:, i * P.W:(i + 1) * P.W]
            al = p['align']
            m = np.ones(f.shape[:2], bool)
            x0, y0, x1, y1 = FACE_BOX
            m[max(y0 + al['dy'], 0):y1 + al['dy'], max(x0 + al['dx'], 0):x1 + al['dx']] = False
            ok &= bool((g[m] == f[m]).all())
        res[f'{clip}-stamped']['outsideFaceBoxUnchanged'] = ok

    prompts = {c: prompt_diff(f'{c}-p6-v1', f'{c}-p7-v1') for c in ('walk', 'attack')}
    for c in ('walk', 'attack'):
        prompts[c]['v1EqualsV2'] = (LAB / f'{c}-p7-v1.prompt.txt').read_bytes() == (LAB / f'{c}-p7-v2.prompt.txt').read_bytes()
        prompts[c]['references'] = json.loads((LAB / f'{c}-p7-v1.json').read_text(encoding='utf-8'))['references']
    settings = {'keyFrame': 'assets/characters/knight/idle.png frame 1 (sha256 %s)' % sha(P.OUT_CHAR / 'idle.png'),
                'helmetBox': HELMET_BOX, 'faceBox': FACE_BOX, 'frontBox': FRONT_BOX, 'cropBox': CROP_BOX,
                'boxesIn': 'key-frame canvas coordinates [x0, y0, x1, y1)',
                'sharedHelmetColumn': helmet_col,
                'methods': {'align': align_helmet.__doc__.strip(), 'face': face_metrics.__doc__.strip(),
                            'stamp': stamp_face.__doc__.strip(), 'assemble': assemble_r4.__doc__.strip()}}
    (FACE_DIR / 'metrics-r4.json').write_text(json.dumps(
        {'settings': settings, 'promptDiff': prompts, 'candidates': res}, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    for name, r in res.items():
        s = r['summary']
        line = (f"{name:16s} diff mean/max={s['faceDiffMean']}/{s['faceDiffMax']} flicker={s['consecutiveDiffMean']}/{s['consecutiveDiffMax']} front={s['frontDiffMean']}/{s['frontDiffMax']} "
                f"eye={s['eyePixelsRange']} noEye={s['framesWithoutEyeColour']} eyeSame={s['framesEyeSameAsKey']} "
                f"shapes={s['distinctEyeShapes']} helm={s['helmetMatchMin']}")
        if 'grid' in r:
            line += f" grid={r['grid']['blockSize']}/{r['grid']['gridContrast']} guard={r['gridGuard']['changed']} scale={r['assembly']['scaleFactor']} stand={r['standingHeights']}"
        print(line)


if __name__ == '__main__':
    if '--face-r4' in sys.argv[1:]:
        main_face_r4()
    elif '--round3' in sys.argv[1:]:
        main_round3()
    else:
        main_round2() if '--round2' in sys.argv[1:] else main()
