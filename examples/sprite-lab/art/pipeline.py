"""Sprite Lab knight: native-grid sheets -> pipeline frames -> knight.aseprite -> workbench strips.

    python3 art/pipeline.py            (from examples/sprite-lab; any cwd works)
    python3 art/pipeline.py --force    (overwrite an existing art/knight.aseprite = hand edits are lost)

It never generates or edits a source image. It reads three sheets that image_gen drew on a
coarse pixel grid (chosen by the prompt experiment: prompt-lab/report.md, metrics-r2.json, and for
walk/attack the round-3 blind review, metrics-r3.json):

  idle   prompt-lab/idle-p4-v1.png    2x2 sheet, ONLY frame 1 is used (the key frame)
  walk   prompt-lab/walk-p6-v1.png    4x2 sheet, 8 frames
  attack prompt-lab/attack-p6-v2.png  3x2 sheet, 6 frames

and writes:

  art/aseprite/frames/{idle,walk,attack}.png        the pipeline frames (80n x 64, binary alpha)
  art/knight.aseprite                               built from those by aseprite/build_knight.lua
  assets/characters/knight/{idle,walk,attack}.png   final strips, exported from knight.aseprite by
                                                    aseprite/export.sh (checked pixel-identical)
  assets/characters/knight/parts/<slot>.<variant>/  one strip per part layer and motion, exported by
                                                    aseprite/export-parts.sh (checked: stacked in
                                                    parts.json order they equal the strips above)
  palettes/sprite-lab.gpl                           the one shared palette
  art/results.json                                  hashes, grids, anchors, bounds, scale factors
  art/review/                                       review images (not read by the game)

After knight.aseprite has been edited by hand, run only aseprite/export.sh and export-parts.sh. This
script refuses to run while knight.aseprite exists, unless --force (it would rebuild it from the sources).

Steps
 1. Logical pixels: the grid detection and block-mode sampling are copied from
    prompt-lab/measure.py (`detect_grid`, `split_frames_grid`, `snap_palette`), so a frame here
    is pixel-for-pixel the logical frame the experiment measured.
 2. Walk height and bob: image_gen drew walk 2 px taller than idle (54 vs 52 in the
    standing frames, STANDING) with an uneven bob. WALK_FIT picks how it is matched
    (rows: WALK_CUT_ROWS are cut from the legs of each walk frame, chosen per frame so the crest
    follows WALK_CREST_TARGET; scale: the whole walk clip is reduced once). Both are rendered to
    review/walk-height-compare-4x.png.
 3. Placement on W x H (80 x 64), lowest opaque row on y = GROUND_Y (61), 1 px transparent ring.
    Every clip is at scale 1.0; W and GROUND_Y are the smallest that hold every clip (checked).
      walk    in place: the back edge of the helmet (`helmet`, measure.py's steel test) is the
              same canvas x in every frame, so the body stays put and the feet move under it.
      idle    the key frame uses the same helmet x as walk, so idle <-> walk does not jump.
      attack  the back (left) foot is planted: the toe of the leftmost foot in the bottom
              FOOT_ROWS rows is the same canvas x in every frame; the clip is placed so that
              frame 1's helmet back edge is on the same x as idle/walk (torso follows, see results).
    The frames of a clip are composed on one union canvas; the clips share one helmet column.
    Then patches.json is applied (apply_patches): listed pixel edits, each with the colour it
    expects ('before'); any mismatch stops the run before anything is written.
 4. Idle frames 2-4 are a programmatic edit of the key frame (no new drawing): three horizontal
    bands above the belt (IDLE_BANDS) move down by 0 or 1 px per frame (IDLE_OFFSETS). A band
    moving down overwrites the last row of the band above the seam (that row is dropped) and the
    top row of the moved area becomes transparent. Belt, sword hand, sword, legs and feet never
    move.
 5. Alpha >= 128 -> 255, else 0 (already true for logical pixels; kept as a guard).
 6. One palette for all clips: (a) the 24-colour design list from the prompts, or (b) a <= 32
    colour median cut over every opaque output pixel. Both are rendered to
    review/palette-compare-4x.png; PALETTE_CHOICE is the one picked after looking at it.
 7. Face stamp (stamp_faces, from the round-4 experiment, prompt-lab/report.md "4차"): on the
    palette-mapped walk/attack frames the idle key frame's FACE_BOX is pasted at the position where the
    key frame's HELMET_BOX matches best (align_helmet). Armour parts reaching outside the box (helmet rim,
    sword, arm, buckler, pauldron) and the outline next to non-helmet ones are protected (stamp_face).
 8. aseprite/build_knight.lua builds art/knight.aseprite from art/aseprite/frames/ (tags, fps from
    .workbench/judgments.json, the .gpl as palette); aseprite/export.sh writes the strips.
 9. aseprite/split_parts.lua splits that single layer into shield.round / body.base / helmet.iron /
    sword.long using parts/labels/ (made by parts/label_parts.py from hand-written per-frame specs and
    reviewed) and adds parts/hidden/ (parts/fill_hidden.py: the head under the helmet, the shield behind
    the body, all under a front layer); export-parts.sh writes the part strips. parts/labels/sources.json holds the sha256 of the
    frames the labels were made from: if the frames change, the run stops until the labels are redone.
"""
import hashlib
import json
import os
import shutil
import subprocess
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
ASSET_MANIFEST = OUT_CHAR / 'asset.json'
ASE_DIR = ART / 'aseprite'
FRAMES_DIR = ASE_DIR / 'frames'
KNIGHT_ASE = ART / 'knight.aseprite'
BUILD_LUA = ASE_DIR / 'build_knight.lua'
EXPORT_SH = ASE_DIR / 'export.sh'
SPLIT_LUA = ASE_DIR / 'split_parts.lua'
EXPORT_PARTS_SH = ASE_DIR / 'export-parts.sh'
LABELS_DIR = ART / 'parts' / 'labels'
PARTS_JSON = OUT_CHAR / 'parts.json'

# Frame and ground line: the smallest width in FRAME_WIDTHS and the ground line nearest to y = 60
# (moved down only as far as needed) that hold every clip at scale 1.0 with the shared placement and a transparent 1 px ring.
# build() recomputes both and refuses to run if these constants (or knight/asset.json) disagree.
FRAME_WIDTHS = (80, 96)
W, H = 80, 64
GROUND_Y = 61
MAX_W, MAX_H = W - 2, GROUND_Y   # inside the 1 px ring, lowest row on y = GROUND_Y
MEASURE_W = 64                   # frame width of prompt-lab/measure.py output (cross-check only)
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

# "Standing" frames, used to compare knight height across clips (height = ground row - top opaque
# row + 1): idle key frame (frames 2-4 are it with the upper body sunk 1 px), walk contact frames
# (both feet on the ground, body lowest), attack guard frames (before and after the swing).
STANDING = {'idle': (1,), 'walk': (1, 5), 'attack': (1, 6)}

# Walk height fix (walk standing 54 px vs idle 52 px). Both are rendered side by side with idle
# in review/walk-height-compare-4x.png; WALK_FIT is the one picked after looking at it.
#   'rows'  : cut WALK_CUT_ROWS[frame] (rows counted up from the lowest row of the as-drawn walk crop,
#             0 = soles) from each walk frame. Only leg rows: below the lowest sword pixel and the tunic
#             hem, never a foot (the lifted foot, a toe's top outline, a sole). Head, face, helmet,
#             torso, arms and sword are not touched.
#   'scale' : one nearest-neighbour reduction of the whole walk clip by idle / walk standing height.
WALK_FIT = 'rows'
# The cut also sets the bob. As drawn (with rows 5-6 cut everywhere) the crest (first helmet-brass row)
# was at y 11, 10, 8, 9, 11, 10, 7, 9: the passing frames 3/7 stood 3-4 px taller than the contact
# frames because their legs are drawn ~6 px longer, and 4/8 sat 2 px above 1/5. Target: contact lowest,
# passing highest, at most 2 px, 3 = 7, 4 = 8, 2 = 6. build checks the result against it.
WALK_CREST_TARGET = (11, 10, 9, 10, 11, 10, 9, 10)
WALK_CUT_ROWS = {1: (5, 6), 2: (5,), 3: (7, 8, 9), 4: (4, 6, 7),
                 5: (5, 6), 6: (5, 6), 7: (4, 9, 10, 13), 8: (4, 6, 7)}
WALK_CUT_WHY = {
    1: 'contact: boot shafts of both legs (the first cut, unchanged); the rear-ankle step it leaves is patched',
    2: 'one boot-shaft row (was 5-6): its helmet has the same doubled top outline as 3/7 (patched), so with '
       'two rows cut its crest sat 1 px below frame 6',
    3: 'passing: support-leg boot cuff and shaft, lifted-leg shin; the lifted foot (rows 3-6) and the knee '
       'guards stay. Rows 5-6 would cut the lifted foot',
    4: 'reach: 4 = a front-foot row as wide as row 3, 6-7 = rear-boot upright part and front ankle. Row 5 '
       'is the top outline of the front toe (rows 5-6 cut it open), rows 8-9 the rear thigh diagonal',
    5: 'contact: boot shafts (the first cut, unchanged)',
    6: 'boot shafts (the first cut, unchanged)',
    7: 'passing: 4 = support ankle below the lifted foot, 9 = support boot cuff, 10 and 13 = two of the '
       'four support knee-guard rows (the lifted shin stays a clean diagonal); the lifted foot (rows 5-8) '
       'stays. Rows 5-6 cut its sole outline',
    8: 'reach: same rows and reasons as frame 4',
}
WALK_FIT_REASON = (
    'Picked after viewing review/walk-height-compare-4x.png (idle key frame + walk 1-8, 4x, light and dark). '
    'Both reach idle height (standing 52 px). (b) cuts only leg rows (first boot-shaft rows 5-6 in every '
    'frame; now WALK_CUT_ROWS per frame, which also evens out the bob): head, face, helmet (18 px wide, idle '
    '17), torso and sword stay exactly as drawn and the legs read shorter. (a) 0.963 drops union rows 0, 18, '
    '45 and columns 13, 40, 54 on one grid; '
    'because the body bobs, row 18 crosses a different part of the head in each frame (helmet rim in 1/5, '
    'the eye in 4/8), so the face changes from frame to frame, column 13 runs through the helmet, hair and '
    'shield, and column 40 through the blade. (a) also makes the helmet 17 px wide, which matches idle '
    'exactly, but (b) is already within 1 px.')

# Pixel patches (patches.json): small, listed edits for defects the cut/placement cannot fix. Applied to the
# placed frames before idle frames 2-4 are derived and before the palette; every 'before' is checked.
PATCHES = ART / 'patches.json'
BRASS = ('b58a2e', 'e8c45a')   # helmet crest colours (design list); the crest is the first row holding one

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
    'walk/attack to the p6 sheets: the same holds (distances 9.6 vs 17.3). After the walk row cut (80x64 '
    'frames) the distances are 9.0 vs 17.3, after the per-frame walk cuts and patches 9.15 vs 17.33; the choice '
    'was kept, not re-reviewed. 23 of the 24 listed '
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


def drop_rows(crop, rows):
    """Remove rows counted up from the lowest row of the crop (0 = lowest)."""
    h = crop.shape[0]
    return crop[[y for y in range(h) if h - 1 - y not in rows]]


def helmet_back(img):
    """Helmet back edge x in img's own columns (img: a union or a placed frame)."""
    return bounds(img)[0] + helmet_bbox(tight(img))[0]


def standing_height(f):
    return GROUND_Y + 1 - bounds(f)[1]


def crest_y(f):
    """First canvas row holding a helmet-brass pixel (frames already on the design palette)."""
    rgb = f[..., :3].astype(np.int64) @ [65536, 256, 1]
    m = (f[..., 3] == 255) & np.isin(rgb, [int(h, 16) for h in BRASS])
    return int(np.nonzero(m.any(1))[0].min())


def pixel_code(p):
    return '.' if p[3] == 0 else '#%02x%02x%02x' % tuple(int(v) for v in p[:3])


def load_patches():
    return json.loads(PATCHES.read_text(encoding='utf-8'))['patches']


def apply_patches(frames, patches):
    """Apply patches.json entries to copies of the placed frames, in file order. Entry: clip, frame
    (1-based), reason, edits [{x, y, before, after}] ('#rrggbb' or '.' = transparent), optional
    shiftDown n (after the edits the whole frame moves down n rows; rows that would pass the ground
    line must be empty). Every 'before' must equal the pixel, no pixel is edited twice and edits stay
    on the canvas; otherwise ValueError and nothing is returned (the input is never modified)."""
    out = {n: [f.copy() for f in fs] for n, fs in frames.items()}
    seen = set()
    for p in patches:
        clip, i = p['clip'], p['frame']
        if clip not in out or not 1 <= i <= len(out[clip]):
            raise ValueError(f'patch {clip} frame {i}: no such frame')
        if not p.get('reason') or not (p.get('edits') or p.get('shiftDown')):
            raise ValueError(f'patch {clip} frame {i}: needs a reason and edits or shiftDown')
        f = out[clip][i - 1]
        for e in p.get('edits', []):
            x, y = e['x'], e['y']
            if not (0 <= x < W and 0 <= y < H):
                raise ValueError(f'patch {clip} frame {i}: ({x}, {y}) is off the canvas')
            if (clip, i, x, y) in seen:
                raise ValueError(f'patch {clip} frame {i}: ({x}, {y}) is edited twice')
            seen.add((clip, i, x, y))
            if pixel_code(f[y, x]) != e['before'].lower():
                raise ValueError(f'patch {clip} frame {i}: ({x}, {y}) is {pixel_code(f[y, x])}, '
                                 f'patches.json expects {e["before"]}; the frame changed, re-check the patch')
            f[y, x] = (0, 0, 0, 0) if e['after'] == '.' else hex_rgb(e['after'].lstrip('#')) + (255,)
        dy = p.get('shiftDown', 0)
        if dy:
            if f[GROUND_Y + 1 - dy:, :, 3].any():
                raise ValueError(f'patch {clip} frame {i}: shiftDown {dy} would push pixels below y {GROUND_Y}')
            f[dy:] = f[:-dy].copy()
            f[:dy] = 0
    return out


def clip_unions(crops, kind):
    anchors = [anchor_x(c, kind) for c in crops]
    unions, _ = union_canvas(crops, anchors)
    return unions, anchors


def build(patches=None):
    """patches: patches.json entries (default: the file); [] gives the unpatched frames."""
    patches = load_patches() if patches is None else patches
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

    # Walk height: both candidates are built; WALK_FIT goes into the strips.
    idle_h = crops['idle'][0].shape[0]
    walk_hs = [crops['walk'][i - 1].shape[0] for i in STANDING['walk']]
    if len(set(walk_hs)) != 1:
        raise ValueError(f'walk standing frames differ in height: {walk_hs}')
    walk_factor = idle_h / walk_hs[0]
    raw_walk, walk_anchors = clip_unions(crops['walk'], 'helmetBack')
    cut_crops = [drop_rows(c, WALK_CUT_ROWS[i + 1]) for i, c in enumerate(crops['walk'])]
    walk_variants = {'rows': clip_unions(cut_crops, 'helmetBack')[0],
                     'scale': [shrink(u, walk_factor) for u in raw_walk]}

    unions, anchors = {}, {}
    for name in CLIPS:
        unions[name], anchors[name] = clip_unions(crops[name], CLIPS[name]['anchor'])
    unions['walk'] = walk_variants[WALK_FIT]

    # One shared helmet column: frame 1 of every clip (idle key, walk contact, attack guard) has
    # its helmet back edge on it. Centre the joint union of all clips inside the ring.
    ref = {n: helmet_back(u[0]) for n, u in unions.items()}
    lo = min(-ref[n] for n in unions)
    hi = max(u[0].shape[1] - ref[n] for n, u in unions.items())
    span_w, span_h = hi - lo, max(u[0].shape[0] for u in unions.values())
    fits = {w: span_w <= w - 2 for w in FRAME_WIDTHS}
    need_w = next((w for w in FRAME_WIDTHS if fits[w]), None)
    need_ground = max(60, span_h)
    layouts = json.loads(ASSET_MANIFEST.read_text(encoding='utf-8'))['motions']
    if (need_w, need_ground) != (W, GROUND_Y) or need_ground > H - 2:
        raise ValueError(f'joint union {span_w}x{span_h} needs frame width {need_w} and ground y {need_ground}; '
                         f'constants are W={W}, GROUND_Y={GROUND_Y}')
    for motion, count in FRAME_COUNTS.items():
        if layouts.get(motion) != {'frameWidth': W, 'frameHeight': H, 'frameCount': count}:
            raise ValueError(f'knight/asset.json {motion} must be {count} frames of {W}x{H}')
    helmet_col = 1 + (MAX_W - span_w) // 2 - lo
    layout = {'frameSize': [W, H], 'groundY': GROUND_Y, 'helmetBackX': int(helmet_col),
              'jointUnionSize': [int(span_w), int(span_h)],
              'frameWidthFits': {str(w): v for w, v in fits.items()},
              'rule': 'smallest frame width in FRAME_WIDTHS and ground y >= 60 that hold the joint union of all '
                      'clips at scale 1.0 inside the 1 px ring; frame 1 of every clip has its helmet back edge on '
                      'helmetBackX'}

    placed = {}
    for name in CLIPS:
        u = unions[name]
        nh, nw = u[0].shape[:2]
        x0 = helmet_col - ref[name]
        frames = [binarize(f) for f in place(u, x0)]
        r = rec[name]
        r['logicalFrameSizes'] = [[int(c.shape[1]), int(c.shape[0])] for c in crops[name]]
        r['anchorInCrop'] = anchors[name]
        r['unionSize'] = [int(nw), int(nh)]
        r['scaleFactor'] = 1.0
        r['reduction'] = None
        r['unionOrigin'] = [int(x0), int(GROUND_Y + 1 - nh)]
        placed[name] = frames
    w = rec['walk']
    w['heightFit'] = {
        'choice': WALK_FIT, 'reason': WALK_FIT_REASON, 'idleStandingHeight': int(idle_h),
        'walkStandingHeightAsDrawn': int(walk_hs[0]),
        'rows': {'cutRowsPerFrame': {str(k): list(v) for k, v in WALK_CUT_ROWS.items()},
                 'why': {str(k): v for k, v in WALK_CUT_WHY.items()},
                 'note': 'rows counted up from the lowest row of the as-drawn walk crop (0 = soles); only leg '
                         'rows below the lowest sword pixel and the tunic hem, never a foot'},
        'scale': {'factor': round(walk_factor, 4),
                  'method': 'nearest, bottom-anchored, one sampling grid for the whole clip'},
        'comparison': 'art/review/walk-height-compare-4x.png'}
    w['unionSizeAsDrawn'] = [int(raw_walk[0].shape[1]), int(raw_walk[0].shape[0])]
    if WALK_FIT == 'scale':
        w['scaleFactor'] = round(walk_factor, 4)
        w['reduction'] = {'factor': round(walk_factor, 4), 'finalUnionSize': w['unionSize'],
                          'method': 'nearest, bottom-anchored, one sampling grid for the whole clip',
                          'why': 'match idle standing height'}
    others = {v: [binarize(f) for f in place(u, helmet_col - helmet_back(u[0]))] for v, u in walk_variants.items()}
    for name in CLIPS:
        rec[name]['tightSizesBeforePatches'] = [list(tight(f).shape[1::-1]) for f in placed[name]]
    placed = apply_patches(placed, patches)
    if WALK_FIT == 'rows':
        others['rows'] = placed['walk']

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
    rec['attack']['helmetBackXVsIdle'] = int(helmet_back(placed['attack'][0]) - helmet_back(key))
    return placed, rec, layout, others


# --------------------------------- face stamp (copied from prompt-lab/measure.py, round 4 `--face-r4`) ---
# The idle key frame's face is pasted onto every walk/attack frame (prompt-lab/report.md, "4차"). Boxes
# [x0, y0, x1, y1) are in the canvas of the idle key frame; FACE_KEY_HELMET is where its helmet sits
# (helmet_bbox origin) when the boxes were chosen, and the stamp refuses to run if the key frame moved.
FACE_STAMP_CLIPS = ('walk', 'attack')
HELMET_BOX = (19, 9, 42, 21)   # helmet dome, crest and brim row: the alignment template
FACE_BOX = (20, 21, 41, 30)    # under the brim: back hair, ear, brow, lid, eye, skin, nose, chin
NECK_ROWS = {'walk': 2}        # extra rows below FACE_BOX per clip: walk heads are drawn 1-2 px longer than idle, so a
                               # box ending at the idle chin (y 29) left the walk chin row under it, which read as a
                               # scarf (prompt-lab 5차). Not attack: in attack 3 the raised arm sits in those rows
FACE_KEY_HELMET = (21, 12)
STAMP_MIN_OUTSIDE = 1          # an armour-coloured part with >= 1 px outside FACE_BOX is never overwritten
_D = [int(h, 16) for h in DESIGN_24]
FACE_CLASSES = {'outline': _D[0:1], 'steel': _D[1:5], 'green': _D[5:9], 'trim': _D[9:10], 'leather': _D[10:14],
                'brass': _D[14:17], 'skin': _D[17:20], 'hair': _D[20:23], 'eye': _D[23:24]}
ARMOUR = FACE_CLASSES['steel'] + FACE_CLASSES['brass'] + FACE_CLASSES['green'] + FACE_CLASSES['trim'] + FACE_CLASSES['leather']


def rgb_key(f):
    return np.where(f[..., 3] == 255, f[..., :3].astype(np.int64) @ np.array([65536, 256, 1]), -1)


def window(a, x0, y0, x1, y1, fill):
    """a[y0:y1, x0:x1], filled with `fill` outside a."""
    h, w = a.shape[:2]
    out = np.full((y1 - y0, x1 - x0) + a.shape[2:], fill, a.dtype)
    sy0, sy1, sx0, sx1 = max(y0, 0), min(y1, h), max(x0, 0), min(x1, w)
    if sy0 < sy1 and sx0 < sx1:
        out[sy0 - y0:sy1 - y0, sx0 - x0:sx1 - x0] = a[sy0:sy1, sx0:sx1]
    return out


def helmet_classes(k):
    c = np.full(k.shape, 4, np.int8)   # 4 = any other opaque colour
    c[k == -1] = 0
    c[np.isin(k, FACE_CLASSES['outline'])] = 1
    c[np.isin(k, FACE_CLASSES['steel'])] = 2
    c[np.isin(k, FACE_CLASSES['brass'])] = 3
    return c


def helmet_origin(f):
    try:
        b, hb = bounds(f), helmet_bbox(tight(f))
    except ValueError:
        return None
    return b[0] + hb[0], b[1] + hb[1]


def align_helmet(key_f, f):
    """Translation (dx, dy) moving the key frame's HELMET_BOX onto f: the largest share of pixels whose
    class (transparent / outline / steel / brass / other) agrees, over the box pixels opaque in either
    frame; searched over every position that keeps the box on f's canvas (helmet_bbox alone is fooled by
    a steel smear or blade), ties -> closest to the helmet_bbox estimate."""
    kc, fc = helmet_classes(rgb_key(key_f)), helmet_classes(rgb_key(f))
    x0, y0, x1, y1 = HELMET_BOX
    kw = kc[y0:y1, x0:x1]
    hk, hf = helmet_origin(key_f), helmet_origin(f)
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


def face_box_mask(shape, al, box=FACE_BOX):
    """`box` (key-frame coordinates) moved by the alignment, clipped to the canvas."""
    m = np.zeros(shape, bool)
    x0, y0, x1, y1 = box
    m[max(y0 + al['dy'], 0):max(y1 + al['dy'], 0), max(x0 + al['dx'], 0):max(x1 + al['dx'], 0)] = True
    return m


def face_box(clip):
    """FACE_BOX with the clip's NECK_ROWS added at the bottom."""
    x0, y0, x1, y1 = FACE_BOX
    return x0, y0, x1, y1 + NECK_ROWS.get(clip, 0)


def stamp_protection(f, al, box=FACE_BOX):
    """(moved face box, protected pixels, protected outline pixels) for stamp_face."""
    k = rgb_key(f)
    h, w = k.shape
    inbox, hbox = face_box_mask((h, w), al, box), face_box_mask((h, w), al, HELMET_BOX)
    parts = [c for c in components4(np.isin(k, ARMOUR)) if (~inbox[c[0], c[1]]).sum() >= STAMP_MIN_OUTSIDE]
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
    prot_out = np.isin(k, FACE_CLASSES['outline']) & adj
    return inbox, prot | prot_out, prot_out


def stamp_face(key_f, f, al, box=FACE_BOX):
    """Paste the key frame's `box` (FACE_BOX, or face_box(clip)) onto f at the helmet-aligned position. Rule: a pixel of the moved box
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
    inbox, prot, prot_out = stamp_protection(f, al, box)
    g = f.copy()
    ys, xs = np.nonzero(inbox & ~prot)
    g[ys, xs] = key_f[ys - dy, xs - dx]
    keep = inbox & prot
    kept_diff = int(sum(not np.array_equal(f[y, x], key_f[y - dy, x - dx]) for y, x in zip(*np.nonzero(keep))))
    return g, {'pixelsChanged': int((g != f).any(-1).sum()), 'protectedInBox': int(keep.sum()),
               'protectedOutlineInBox': int((inbox & prot_out).sum()),
               'protectedDifferingFromKey': kept_diff}


def stamp_faces(final):
    """Face stamp on the palette-mapped frames: walk/attack get the idle key frame's face. Returns the new
    frames (idle unchanged) and the per-clip record."""
    key_f = final['idle'][0]
    if helmet_origin(key_f) != FACE_KEY_HELMET:
        raise SystemExit(f'idle key frame helmet at {helmet_origin(key_f)}, FACE_BOX/HELMET_BOX were set for '
                         f'{FACE_KEY_HELMET}; re-check the boxes. Nothing was written')
    out, rec = dict(final), {}
    for clip in FACE_STAMP_CLIPS:
        frames, per = [], []
        for i, f in enumerate(final[clip]):
            al = align_helmet(key_f, f)
            g, s = stamp_face(key_f, f, al, face_box(clip))
            frames.append(g)
            per.append({'frame': i + 1, 'offset': [al['dx'], al['dy']], 'helmetMatch': al['helmetMatch'],
                        'helmetBboxEstimate': al['helmetBboxEstimate'], **s,
                        'eyePixels': int((rgb_key(g) == FACE_CLASSES['eye'][0]).sum())})
        out[clip] = frames
        exp = LAB / 'face-r4' / f'{clip}-stamped.png'
        rec[clip] = {'perFrame': per, 'pixelsChanged': sum(p['pixelsChanged'] for p in per),
                     'experimentOutput': 'art/' + str(exp.relative_to(ART)),
                     'equalsExperimentOutput': bool(exp.exists() and np.array_equal(load(exp), strip(frames)))}
    return out, rec


def measured_match(name, crops_placed):
    """Do the unscaled logical frames equal the ones measure.py wrote (cross-check, not required)."""
    p = ART / CLIPS[name]['measured']
    if not p.exists():
        return None
    m = load(p)
    theirs = [tight(m[:, i * MEASURE_W:(i + 1) * MEASURE_W]) for i in range(m.shape[1] // MEASURE_W)]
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
    (ground row y = GROUND_Y in red, anchor column in blue)."""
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


def guide_rows(img, ys, k, g, colours):
    """Horizontal guides on a review_strip: the top edge of canvas row y (k = zoom, g = gap)."""
    d = ImageDraw.Draw(img)
    for y, c in zip(ys, colours):
        d.rectangle([0, g + y * k - 1, img.width - 1, g + y * k], fill=c)
    return img


def height_rows(frame_sets, labels, bg, top):
    """One 4x review strip per frame set, with a red line at row `top` (head top) and a blue line
    under the ground row."""
    rows = [guide_rows(review_strip(fs, bg, 4), [top, GROUND_Y + 1], 4, 16, [(220, 30, 30), (30, 90, 220)])
            for fs in frame_sets]
    return rows, labels


def write_reviews(final, pal_cands, pre_palette, fps, walk_variants):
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
    # Walk height: idle key frame + the 8 walk frames for each candidate, red = idle head top.
    key = final['idle'][0]
    top = bounds(key)[1]
    rows, labels = [], []
    for bg, tag in [(LIGHT, 'light'), (DARK, 'dark')]:
        for v, title in [('scale', '(a) whole clip reduced'), ('rows', '(b) leg rows cut per frame + patches + face stamp')]:
            r, _ = height_rows([[key] + walk_variants[v]], [], bg, top)
            rows += r
            labels.append(f'{title}: idle key frame, then walk 1-8, 4x, {tag}; red = idle head top (y {top}), '
                          f'blue = under ground row {GROUND_Y}' + ('  <- used' if v == WALK_FIT else ''))
    labelled(rows, labels).save(REVIEW / 'walk-height-compare-4x.png')
    # All clips: the standing frames (STANDING) side by side, same guides.
    stand = [final[n][i - 1] for n in STANDING for i in STANDING[n]]
    names = ', '.join(f'{n} {i}' for n in STANDING for i in STANDING[n])
    rows, labels = [], []
    for bg, tag in [(LIGHT, 'light'), (DARK, 'dark')]:
        r, _ = height_rows([stand], [], bg, top)
        rows += r
        labels.append(f'standing frames: {names}, 4x, {tag}; red = idle head top (y {top}), blue = under ground row {GROUND_Y}')
    # Walk bob: the 8 walk frames with lines on the top edge of the passing and contact crest rows.
    hi, lo = min(WALK_CREST_TARGET), max(WALK_CREST_TARGET)
    for bg, tag in [(LIGHT, 'light'), (DARK, 'dark')]:
        rows.append(guide_rows(review_strip(final['walk'], bg, 4), [hi, lo, GROUND_Y + 1], 4, 16,
                               [(30, 160, 60), (220, 30, 30), (30, 90, 220)]))
        labels.append(f'walk 1-8 bob, 4x, {tag}; crest y {list(WALK_CREST_TARGET)}: green = top of row {hi} '
                      f'(passing 3/7), red = top of row {lo} (contact 1/5), blue = under ground row {GROUND_Y}')
    labelled(rows, labels).save(REVIEW / 'heights-4x.png')


# --------------------------------------------------------------------- main ---

def strip(frames):
    return np.concatenate(frames, 1)


def save_png(a, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(a).save(path, optimize=False)


TUNIC = [hex_rgb(h) for h in DESIGN_24[5:9]]


def torso_x(f):
    """Mean x of the tunic greens (clip-switch alignment check)."""
    m = (f[..., 3] == 255) & np.isin(f[..., :3].astype(np.int64) @ [65536, 256, 1],
                                     [r * 65536 + g * 256 + b for r, g, b in TUNIC])
    return round(float(np.nonzero(m)[1].mean()), 2)


def aseprite_exe():
    exe = os.environ.get('ASEPRITE') or shutil.which('aseprite')
    if not exe:
        raise SystemExit('aseprite CLI not found; put it on PATH or set ASEPRITE=/path/to/aseprite')
    return exe


def build_and_export(force):
    """aseprite/build_knight.lua: frames -> knight.aseprite; split_parts.lua: one layer per part;
    export.sh: -> strips; export-parts.sh: -> part strips."""
    sources = json.loads((LABELS_DIR / 'sources.json').read_text(encoding='utf-8'))
    for name in FRAME_COUNTS:
        if sources.get(name) != sha(FRAMES_DIR / f'{name}.png'):
            raise SystemExit(f'art/parts/labels/{name}.png was made from other {name} frames; re-run '
                             f'art/parts/label_parts.py and check its review images. Nothing was built')
    exe = aseprite_exe()
    if force and KNIGHT_ASE.exists():
        KNIGHT_ASE.unlink()
    subprocess.run([exe, '-b', '--script', str(BUILD_LUA)], check=True)
    if not KNIGHT_ASE.exists():
        raise SystemExit(f'{BUILD_LUA.name} did not write {KNIGHT_ASE}')
    subprocess.run([exe, '-b', '--script', str(SPLIT_LUA)], check=True)
    env = os.environ | {'ASEPRITE': exe}
    subprocess.run(['sh', str(EXPORT_SH)], check=True, env=env)
    subprocess.run(['sh', str(EXPORT_PARTS_SH)], check=True, env=env)


def part_layers():
    """Part folders in parts.json order (back to front): one <slot>.<variant> folder per slot."""
    order = json.loads(PARTS_JSON.read_text(encoding='utf-8'))['order']
    out = []
    for slot in order:
        found = sorted(p.name for p in (OUT_CHAR / 'parts').glob(f'{slot}.*') if p.is_dir())
        if len(found) != 1:
            raise SystemExit(f'parts/{slot}.*: expected one variant folder, found {found}')
        out.append(found[0])
    return out


def check_parts(final):
    """The exported part strips, stacked back to front, equal the pipeline frames. A part's hidden pixels
    (parts/fill_hidden.py) are the ones a part in front of it covers."""
    rec = {}
    for name, fr in final.items():
        want = strip(fr)
        acc = np.zeros_like(want)
        layers = [(layer, OUT_CHAR / 'parts' / layer / f'{name}.png') for layer in part_layers()]
        strips = [load(path) for _, path in layers]
        for (layer, path), p in zip(layers, strips):
            if p.shape != want.shape:
                raise SystemExit(f'{path.relative_to(GAME)}: {p.shape[1]}x{p.shape[0]}, expected {want.shape[1]}x{want.shape[0]}')
            acc[p[..., 3] > 0] = p[p[..., 3] > 0]
        if not (acc == want).all():
            raise SystemExit(f'the {name} part strips stacked in parts.json order differ from the pipeline frames')
        for k, ((layer, path), p) in enumerate(zip(layers, strips)):
            front = np.zeros(want.shape[:2], bool)
            for q in strips[k + 1:]:
                front |= q[..., 3] > 0
            rec.setdefault(layer, {})[name] = {'sha256': sha(path), 'pixels': int((p[..., 3] > 0).sum()),
                                               'hiddenPixels': int(((p[..., 3] > 0) & front).sum())}
    return rec


def run(force=False):
    if KNIGHT_ASE.exists() and not force:
        raise SystemExit(f'{KNIGHT_ASE.relative_to(GAME)} exists and may hold hand edits; nothing was written.\n'
                         f'After editing it, run only art/aseprite/export.sh and export-parts.sh. To rebuild it from the '
                         f'sources (hand edits are lost) run: python3 art/pipeline.py --force')
    placed, rec, layout, walk_variants = build()
    rec['idle']['matchesMeasureOutput'] = measured_match('idle', [tight(placed['idle'][0])])
    # measure.py reduced these (its feet-aligned union is wider): walk by 0.9394, attack by 0.9254.
    rec['walk']['matchesMeasureOutput'] = None
    rec['attack']['matchesMeasureOutput'] = None

    cands, stats, n_src = palette_candidates(placed)
    palette = cands[PALETTE_CHOICE]
    final, stamp_rec = stamp_faces(apply_palette(placed, PALETTE_CHOICE, palette))
    walk_final = apply_palette(walk_variants, PALETTE_CHOICE, palette)
    if WALK_FIT == 'rows':
        walk_final['rows'] = final['walk']
    crests = [crest_y(f) for f in final['walk']]
    if WALK_FIT == 'rows' and tuple(crests) != WALK_CREST_TARGET:
        raise SystemExit(f'walk crest y {crests} != WALK_CREST_TARGET {list(WALK_CREST_TARGET)}; nothing was written')
    write_gpl(palette, PALETTE_PATH)

    fps = {k.split('/')[1]: v for k, v in json.loads(JUDGMENTS.read_text(encoding='utf-8'))['fps'].items()}
    for name, fr in final.items():
        assert len(fr) == FRAME_COUNTS[name], name
        save_png(strip(fr), FRAMES_DIR / f'{name}.png')
    build_and_export(force)

    for name, fr in final.items():
        out = OUT_CHAR / f'{name}.png'
        exported = load(out)
        if exported.shape != strip(fr).shape or not (exported == strip(fr)).all():
            raise SystemExit(f'{out.relative_to(GAME)} (Aseprite export) differs from the pipeline frames')
        r = rec[name]
        r['pipelineFrames'] = f'art/aseprite/frames/{name}.png'
        r['pipelineFramesSha256'] = sha(FRAMES_DIR / f'{name}.png')
        r['output'] = f'assets/characters/knight/{name}.png'
        r['outputSha256'] = sha(out)
        r['exportMatchesPipelineFrames'] = True
        r['frames'] = [{'frame': i + 1, 'bounds': bounds(f), 'height': bounds(f)[3] - bounds(f)[1],
                        'lowestRow': bounds(f)[3] - 1,
                        'anchorX': bounds(f)[0] + anchor_x(tight(f), CLIPS[name]['anchor'])}
                       for i, f in enumerate(fr)]
        r['standingFrames'] = list(STANDING[name])
        r['standingHeights'] = [standing_height(fr[i - 1]) for i in STANDING[name]]
        r['clipSwitch'] = [{'frame': i, 'helmetBackX': helmet_back(fr[i - 1]),
                            'helmetWidth': helmet_bbox(tight(fr[i - 1]))[2] - helmet_bbox(tight(fr[i - 1]))[0],
                            'torsoMeanX': torso_x(fr[i - 1])} for i in STANDING[name]]
        r['uniqueFrames'] = len({f.tobytes() for f in fr})
        r['eyePixelsPerFrame'] = [int(eye_mask(f[f[..., 3] == 255][:, :3]).sum()) for f in placed[name]]
        r['fps'] = fps[name]
        r['frameDurationMs'] = int(round(1000 / fps[name]))
    parts_rec = check_parts(final)
    rec['walk']['heightFit']['standingHeights'] = {
        v: [standing_height(fs[i - 1]) for i in STANDING['walk']] for v, fs in walk_final.items()}
    rec['walk']['heightFit']['helmetWidth'] = {
        v: helmet_bbox(tight(fs[0]))[2] - helmet_bbox(tight(fs[0]))[0] for v, fs in walk_final.items()}
    rec['walk']['bob'] = {
        'crestTarget': list(WALK_CREST_TARGET), 'crestY': crests,
        'headTopY': [bounds(f)[1] for f in final['walk']],
        'cutRowsPerFrame': {str(k): list(v) for k, v in WALK_CUT_ROWS.items()},
        'note': 'crest = first canvas row holding helmet brass (#b58a2e, #e8c45a); contact 1/5 lowest, passing '
                '3/7 highest; the cut rows are in heightFit.rows'}
    patches = load_patches()
    write_reviews(final, cands, placed, fps, walk_final)
    report = {
        'frameSize': [W, H], 'groundY': GROUND_Y, 'alphaThreshold': ALPHA,
        'layout': layout,
        'aseprite': {'file': 'art/knight.aseprite', 'sha256': sha(KNIGHT_ASE),
                     'build': 'art/aseprite/build_knight.lua', 'export': 'art/aseprite/export.sh',
                     'colorMode': 'RGB (sprite-lab.gpl loaded as the palette)',
                     'tags': {n: [sum(FRAME_COUNTS[m] for m in list(FRAME_COUNTS)[:k]) + 1,
                                  sum(FRAME_COUNTS[m] for m in list(FRAME_COUNTS)[:k + 1])]
                              for k, n in enumerate(FRAME_COUNTS)},
                     'split': 'art/aseprite/split_parts.lua', 'exportParts': 'art/aseprite/export-parts.sh',
                     'note': 'sha256 of knight.aseprite as built by the pipeline; a different hash means it was '
                             'edited by hand (then run only export.sh and export-parts.sh)'},
        'parts': {'labels': 'art/parts/labels/', 'specs': 'art/parts/specs/', 'tool': 'art/parts/label_parts.py',
                  'hidden': 'art/parts/hidden/ (art/parts/fill_hidden.py)',
                  'order': part_layers(), 'restackEqualsStrips': True, 'layers': parts_rec},
        'palette': {'file': 'palettes/sprite-lab.gpl', 'sha256': sha(PALETTE_PATH), 'choice': PALETTE_CHOICE,
                    'colors': len(palette), 'reason': PALETTE_REASON, 'sourceUniqueColors': n_src,
                    'candidates': stats, 'comparison': 'art/review/palette-compare-4x.png'},
        'patches': {'file': 'art/patches.json', 'sha256': sha(PATCHES), 'beforeColoursVerified': True,
                    'appliedTo': 'placed frames, before idle frames 2-4 are derived and before the palette',
                    'pixelsEdited': sum(len(p.get('edits', [])) for p in patches),
                    'entries': [{'clip': p['clip'], 'frame': p['frame'], 'edits': len(p.get('edits', [])),
                                 'shiftDown': p.get('shiftDown', 0), 'reason': p['reason']} for p in patches]},
        'faceStamp': {
            'source': 'idle key frame (assets/characters/knight/idle.png frame 1)', 'clips': list(FACE_STAMP_CLIPS),
            'appliedTo': 'palette-mapped frames, after the walk cuts, patches and palette, before the Aseprite build',
            'origin': 'round-4 experiment: art/prompt-lab/report.md (4차), prompt-lab/measure.py --face-r4',
            'helmetBox': list(HELMET_BOX), 'faceBox': list(FACE_BOX), 'neckRows': NECK_ROWS,
            'keyHelmetOrigin': list(FACE_KEY_HELMET),
            'boxesIn': 'key-frame canvas coordinates [x0, y0, x1, y1); offset = (dx, dy) moving them onto the frame',
            'align': ' '.join(align_helmet.__doc__.split()), 'rule': ' '.join(stamp_face.__doc__.split()),
            **stamp_rec},
        'clips': rec,
        'review': sorted(p.name for p in REVIEW.iterdir()),
    }
    RESULTS.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({n: {'frames': len(f), 'scale': rec[n]['scaleFactor'], 'standing': rec[n]['standingHeights'],
                          'sha256': rec[n]['outputSha256'][:12]}
                      for n, f in final.items()} | {'palette': f'{PALETTE_CHOICE} ({len(palette)})'}))
    return report


if __name__ == '__main__':
    run(force='--force' in sys.argv[1:])
