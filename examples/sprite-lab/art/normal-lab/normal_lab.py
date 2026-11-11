"""Normal-map experiment for the AI knight (README.md in this folder, Korean).

    python3 art/normal-lab/normal_lab.py      (from examples/sprite-lab; any cwd works, ~40 s)

Reads (never edits): the shipped strips assets/characters/knight/{idle,walk,attack}.png (walk/attack are
already face-stamped; attack is byte-equal to prompt-lab/face-r4/attack-stamped.png, walk differs from it in
the neck rows the stamp now also covers, pipeline.NECK_ROWS), the 3D walk passes
blender-lab/out/walk-3d-{toon,albedo,normal}.png and palettes/sprite-lab.gpl. The pre-stamp walk/attack
frames and the stamp alignment come from ../pipeline.py (`build`, `align_helmet`, `stamp_protection`):
build() is pure (it writes nothing; only run() writes), and the script checks that stamping its frames
gives the shipped strips byte for byte. Writes only into this folder:

  out/<motion>.png             copy of the colour strip the normals belong to (idle, walk, attack)
  out/<motion>_n.png           (b) generated normal map, same size and alpha as <motion>.png, face stamped
  out/<motion>_albedo.png      (c) unshaded colour: every ramp mapped to one base step
  out/walk_n-transfer.png      (a) 3D normals moved onto the AI walk, gaps filled from the nearest 3D normal
  out/walk_n-transfer-raw.png  (a) the same before filling (alpha = AI pixels that got a 3D normal)
  review/normals-4x.png        colour / albedo / normals, and the (a) silhouette overlap overlay
  review/lit-<clip>-<method>-4x.png   rows = 8 light positions orbiting the sprite, columns = frames
  review/contact-4x.png        walk F1 and attack F4: every method x 8 light positions
  review/face-<clip>-8x.png    face crops under a low side light (left / right), every frame
  metrics.json                 every number quoted in README.md

Conventions (atlas normal-map-2d, blender-lab): RGB = n * 0.5 + 0.5, x right, y UP (green up, OpenGL /
Godot), z out of the screen, flat = (128, 128, 255). Transparent pixels are written as (128, 128, 255, 0).
"""
import hashlib
import importlib.util
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

sys.dont_write_bytecode = True
LAB = Path(__file__).resolve().parent
ART = LAB.parent
GAME = ART.parent
OUT, REV = LAB / 'out', LAB / 'review'
KNIGHT = GAME / 'assets' / 'characters' / 'knight'
GPL = GAME / 'palettes' / 'sprite-lab.gpl'
B3D = {p: ART / 'blender-lab' / 'out' / f'walk-3d-{p}.png' for p in ('toon', 'albedo', 'normal')}
CLIPS = ('idle', 'walk', 'attack')
W, H = 80, 64

# Palette groups by .gpl index (same split as pipeline.FACE_CLASSES): ramps are dark -> light.
GROUPS = {'outline': [0], 'steel': [1, 2, 3, 4], 'green': [5, 6, 7, 8], 'trim': [9], 'leather': [10, 11, 12, 13],
          'brass': [14, 15, 16], 'skin': [17, 18, 19], 'hair': [20, 21, 22], 'eye': [23]}
GNAMES = list(GROUPS)
RAMPS = {g: ids for g, ids in GROUPS.items() if len(ids) >= 3}

# (b) height and normal settings
BEVEL_BODY = 5.0      # px: distance to the silhouette edge over which the body rises to full height
BEVEL_PART = 2.0      # px: distance to a different material / outline over which a part rises
W_BODY, W_PART = 0.55, 0.45
STRENGTH = 5.0        # height gradient -> tilt
HINT = 0.35           # ramp-step slope hint (only for materials whose painted light is upper-left)
HINT_MIN_COS = 0.7    # cos(painted light direction of a material, upper-left) needed to use the hint
UPPER_LEFT = np.array([-1.0, 1.0]) / np.sqrt(2)   # (x right, y up)
FLAT_DEG, SPLIT_DEG = 15.0, 45.0                  # quantize: < 15 deg -> flat, < 45 -> 30 deg, else 60 deg

# Lighting (previews): point light orbiting the clip's bbox centre, no distance falloff.
ORBIT = 0.75          # orbit radius / sprite height
LIGHT_Z = 0.4         # light height / sprite height (atlas: 0.3-0.5)
FACE_LIGHT_Z = 0.3    # lower light for the face side-light check
AMB, DIFF = 0.35, 0.85
ANGLES = [i * 45 for i in range(8)]               # 0 = right, 90 = above (counter-clockwise on screen)
BG = (22, 22, 30, 255)
K4, K8 = 4, 8


# ---------------------------------------------------------------- io ---

def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def load(path):
    return np.array(Image.open(path).convert('RGBA'))


def save(a, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(a.astype(np.uint8)).save(path, optimize=False)


def frames_of(a):
    return [a[:, i * W:(i + 1) * W].copy() for i in range(a.shape[1] // W)]


def strip(fs):
    return np.concatenate(fs, axis=1)


def load_pipeline():
    spec = importlib.util.spec_from_file_location('art_pipeline', ART / 'pipeline.py')
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def read_gpl():
    rows = []
    for line in GPL.read_text(encoding='utf-8').splitlines():
        p = line.split()
        if len(p) >= 3 and all(v.isdigit() for v in p[:3]):
            rows.append([int(v) for v in p[:3]])
    return np.array(rows, np.int64)


PAL = read_gpl()
PAL_KEY = PAL @ np.array([65536, 256, 1])
GROUP_OF = np.zeros(len(PAL), np.int64)
STEP_OF = np.zeros(len(PAL), np.int64)
RAMP_LEN = np.ones(len(PAL), np.int64)
for gi, (g, ids) in enumerate(GROUPS.items()):
    for s, i in enumerate(ids):
        GROUP_OF[i], STEP_OF[i], RAMP_LEN[i] = gi, s, len(ids)


def index_map(f):
    """.gpl index per pixel, -1 = transparent. Every opaque pixel must be a palette colour."""
    k = f[..., :3].astype(np.int64) @ np.array([65536, 256, 1])
    idx = np.full(k.shape, -1, np.int64)
    op = f[..., 3] == 255
    for i, v in enumerate(PAL_KEY):
        idx[op & (k == v)] = i
    bad = int((op & (idx < 0)).sum())
    if bad:
        raise SystemExit(f'{bad} opaque pixels are not .gpl colours; nothing was written')
    return idx


def group_map(idx):
    return np.where(idx >= 0, GROUP_OF[np.maximum(idx, 0)], -1)


# ------------------------------------------------------------ normals ---

def shift(a, dy, dx, fill):
    h, w = a.shape[:2]
    out = np.full_like(a, fill)
    out[max(dy, 0):h + min(dy, 0), max(dx, 0):w + min(dx, 0)] = a[max(-dy, 0):h + min(-dy, 0), max(-dx, 0):w + min(-dx, 0)]
    return out


N4 = ((-1, 0), (1, 0), (0, -1), (0, 1))
N8 = N4 + ((-1, -1), (-1, 1), (1, -1), (1, 1))


def erode(m, nb):
    out = m.copy()
    for dy, dx in nb:
        out &= shift(m, dy, dx, False)
    return out


def edge_distance(m):
    """Octagonal distance (alternating 4/8-neighbour erosion) to the nearest pixel outside m; 1 = rim."""
    d = np.zeros(m.shape, np.float64)
    cur, k = m.copy(), 0
    while cur.any():
        k += 1
        d[cur] = k
        cur = erode(cur, N4 if k % 2 else N8)
    return d


def bevel(d, b):
    """Round profile: 0 outside, rises over b px. d = 1 on the rim -> (d - 0.5) / b."""
    t = np.clip((d - 0.5) / b, 0, 1)
    return np.where(d > 0, np.sqrt(1 - (1 - t) ** 2), 0.0)


def painted_light(idx):
    """Mean step change per px (+1 = one ramp step lighter) along x (right) and y (UP) per ramp material,
    over 4-neighbour pairs of the same material. Returns {material: {gx, gy, cosUpperLeft}}."""
    out = {}
    for g, ids in RAMPS.items():
        st = np.full(idx.shape, np.nan)
        for s, i in enumerate(ids):
            st[idx == i] = s
        gx = st[:, 1:] - st[:, :-1]
        gyd = st[1:] - st[:-1]
        gx, gyd = gx[~np.isnan(gx)], gyd[~np.isnan(gyd)]
        v = np.array([gx.mean(), -gyd.mean()])
        cos = float(v @ UPPER_LEFT / (np.linalg.norm(v) + 1e-9))
        out[g] = {'gx': round(float(v[0]), 4), 'gyUp': round(float(v[1]), 4), 'cosUpperLeft': round(cos, 3)}
    return out


def height_map(idx):
    op = idx >= 0
    grp = group_map(idx)
    body = bevel(edge_distance(op), BEVEL_BODY)
    part = np.zeros(idx.shape)
    for gi in range(len(GNAMES)):
        m = grp == gi
        if m.any():
            part[m] = bevel(edge_distance(m), BEVEL_PART)[m]
    return np.where(op, W_BODY * body + W_PART * part, 0.0)


def raw_normals(idx, hint_groups):
    """Float normals (x right, y up, z out) from the height gradient + the ramp-step slope hint."""
    h = height_map(idx)
    gx = (shift(h, 0, -1, 0.0) - shift(h, 0, 1, 0.0)) / 2      # h[x+1] - h[x-1]
    gyd = (shift(h, -1, 0, 0.0) - shift(h, 1, 0, 0.0)) / 2     # h[y+1] - h[y-1] (y down)
    n = np.stack([-STRENGTH * gx, STRENGTH * gyd, np.ones_like(h)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    if hint_groups:
        st = STEP_OF[np.maximum(idx, 0)].astype(np.float64)
        ln = RAMP_LEN[np.maximum(idx, 0)].astype(np.float64)
        s = np.where(ln > 1, (st - (ln - 1) / 2) / np.maximum((ln - 1) / 2, 1), 0)
        on = np.isin(group_map(idx), [GNAMES.index(g) for g in hint_groups])
        n[..., 0] += np.where(on, HINT * s * UPPER_LEFT[0], 0)
        n[..., 1] += np.where(on, HINT * s * UPPER_LEFT[1], 0)
        n[..., 2] = np.maximum(n[..., 2], 0.2)
        n /= np.linalg.norm(n, axis=-1, keepdims=True)
    n[idx < 0] = (0, 0, 1)
    return n


def normal_palette():
    """17 normals: flat + 8 directions x tilts 30 and 60 deg (atlas). Index 0 = flat."""
    out = [(0.0, 0.0, 1.0)]
    for t in (30, 60):
        for a in range(0, 360, 45):
            tr, ar = np.radians(t), np.radians(a)
            out.append((np.sin(tr) * np.cos(ar), np.sin(tr) * np.sin(ar), np.cos(tr)))
    return np.array(out)


NPAL = normal_palette()


def encode(n):
    return np.clip(np.round((n * 0.5 + 0.5) * 255), 0, 255).astype(np.uint8)


def decode(rgb):
    n = rgb[..., :3].astype(np.float64) / 255 * 2 - 1
    return n / np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-9)


def quantize(n):
    """Nearest of the 17 by tilt band and 45-degree direction. Returns palette index per pixel."""
    tilt = np.degrees(np.arccos(np.clip(n[..., 2], -1, 1)))
    d = np.round(np.degrees(np.arctan2(n[..., 1], n[..., 0])) / 45).astype(np.int64) % 8
    band = np.where(tilt < SPLIT_DEG, 0, 1)
    return np.where(tilt < FLAT_DEG, 0, 1 + band * 8 + d)


def normal_rgba(n, alpha):
    a = np.zeros(n.shape[:2] + (4,), np.uint8)
    a[..., :3] = encode(n)
    a[..., 3] = alpha
    a[alpha == 0] = (128, 128, 255, 0)
    return a


def generate(f, hint_groups):
    """(b): quantized normal map RGBA for one colour frame + stats."""
    idx = index_map(f)
    n = raw_normals(idx, hint_groups)
    q = quantize(n)
    nq = NPAL[q]
    op = idx >= 0
    err = np.degrees(np.arccos(np.clip((n * nq).sum(-1), -1, 1)))[op]
    return normal_rgba(nq, f[..., 3]), {'quantErrMeanDeg': round(float(err.mean()), 2),
                                        'quantErrMaxDeg': round(float(err.max()), 2)}


# ----------------------------------------------------------- measures ---

def rim_stats(alpha, nmap):
    """Silhouette rim pixels (opaque with a transparent 4-neighbour): share whose normal leans outward
    (n_xy . outward > 0.25, i.e. > ~15 deg) and share leaning inward (< -0.25). Flat or inward rims are
    what shows as a bright/dark line around the sprite when the light moves."""
    op = alpha == 255
    o = np.zeros(op.shape + (2,))
    for (dy, dx), v in zip(N4, ((0, 1), (0, -1), (-1, 0), (1, 0))):   # up, down, left, right in y-up coords
        o[..., 0] += np.where(op & ~shift(op, -dy, -dx, False), v[0], 0)
        o[..., 1] += np.where(op & ~shift(op, -dy, -dx, False), v[1], 0)
    ln = np.linalg.norm(o, axis=-1)
    rim = op & (ln > 0)
    n = decode(nmap)
    dot = (n[..., 0] * o[..., 0] + n[..., 1] * o[..., 1]) / np.maximum(ln, 1e-9)
    top = rim & (o[..., 1] > 0)
    return {'rimPixels': int(rim.sum()), 'rimOutward': round(float((dot[rim] > 0.25).mean()), 4),
            'rimInward': round(float((dot[rim] < -0.25).mean()), 4),
            'rimFlat': round(float((np.abs(dot[rim]) <= 0.25).mean()), 4),
            'topRimMeanNy': round(float(n[..., 1][top].mean()), 3)}


def colour_count(a):
    op = a[..., 3] == 255
    return len(np.unique(a[op][:, :3], axis=0))


def silhouette_mismatch(colour, nmap):
    return int(((colour[..., 3] == 255) != (nmap[..., 3] == 255)).sum())


# ------------------------------------------------------------- albedo ---

def albedo(f):
    """(c): every ramp pixel -> the ramp's base step (index len // 2: steel/green/leather 2 of 0-3,
    brass/skin/hair 1 of 0-2). Outline, trim and eye stay."""
    idx = index_map(f)
    g = f.copy()
    op = idx >= 0
    ii = np.maximum(idx, 0)
    ramp = op & (RAMP_LEN[ii] >= 3)
    base = np.array([GROUPS[GNAMES[GROUP_OF[i]]][RAMP_LEN[i] // 2] if RAMP_LEN[i] >= 3 else i for i in range(len(PAL))])
    g[ramp, :3] = PAL[base[ii[ramp]]]
    return g


# -------------------------------------------------------------- light ---

def clip_frame_box(frames):
    a = np.any([f[..., 3] == 255 for f in frames], axis=0)
    ys, xs = np.nonzero(a)
    return (xs.min() + xs.max() + 1) / 2, (ys.min() + ys.max() + 1) / 2, ys.max() + 1 - ys.min()


def light_pos(centre, angle, z_ratio=LIGHT_Z):
    cx, cy, sh = centre
    r = ORBIT * sh
    return cx + r * np.cos(np.radians(angle)), cy - r * np.sin(np.radians(angle)), z_ratio * sh


def ndotl(nmap, lp):
    lx, ly, lz = lp
    yy, xx = np.mgrid[0:nmap.shape[0], 0:nmap.shape[1]] + 0.5
    L = np.stack([lx - xx, -(ly - yy), np.full(xx.shape, lz)], -1)
    L /= np.linalg.norm(L, axis=-1, keepdims=True)
    return np.clip((decode(nmap) * L).sum(-1), 0, 1)


def shade(nmap, lp, centre):
    """Smooth Lambert: AMB + DIFF * N.L, normalised so a flat pixel at the clip centre gets 1.0."""
    nl = ndotl(nmap, lp)
    sh = centre[2]
    flat = LIGHT_Z * sh / np.hypot(ORBIT * sh, LIGHT_Z * sh)
    return (AMB + DIFF * nl) / (AMB + DIFF * flat), nl


def render(colour, nmap, lp, centre, mode):
    """mode: 'full' (albedo x light), 'half' (painted x light at half strength), 'ramp' (albedo: light picks
    the ramp step, so the output stays in the palette; outline/trim/eye use 'full')."""
    s, nl = shade(nmap, lp, centre)
    rgb = colour[..., :3].astype(np.float64)
    out = rgb * (1 + 0.5 * (s[..., None] - 1)) if mode == 'half' else rgb * s[..., None]
    if mode == 'ramp':
        idx = index_map(colour)
        ii = np.maximum(idx, 0)
        ln = RAMP_LEN[ii]
        level = np.clip(0.2 + 0.85 * nl, 0, 1)
        step = np.minimum((level * ln).astype(np.int64), ln - 1)
        ramp = (idx >= 0) & (ln >= 3)
        first = np.array([GROUPS[GNAMES[GROUP_OF[i]]][0] for i in range(len(PAL))])
        out[ramp] = PAL[first[ii[ramp]] + step[ramp]]
    o = np.zeros(colour.shape, np.uint8)
    o[..., :3] = np.clip(np.round(out), 0, 255)
    o[..., 3] = colour[..., 3]
    return o


def luma(rgb):
    return rgb[..., :3].astype(np.float64) @ np.array([0.299, 0.587, 0.114])


# ------------------------------------------------------------ sheets ---

def on_bg(f, k, bg=BG):
    c = Image.new('RGBA', (f.shape[1], f.shape[0]), bg)
    c.alpha_composite(Image.fromarray(f))
    return c.resize((f.shape[1] * k, f.shape[0] * k), Image.NEAREST)


def compass(size, angle, label):
    im = Image.new('RGBA', (size, size), (40, 40, 52, 255))
    d = ImageDraw.Draw(im)
    c, r = size / 2, size * 0.32
    d.ellipse([c - r, c - r, c + r, c + r], outline=(120, 120, 140, 255))
    if angle is not None:
        x, y = c + r * np.cos(np.radians(angle)), c - r * np.sin(np.radians(angle))
        d.ellipse([x - 5, y - 5, x + 5, y + 5], fill=(255, 210, 90, 255))
    d.text((4, size - 14), label, fill=(220, 220, 230, 255))
    return im


def grid(rows, cell_w, cell_h, label_w, title, gap=2):
    """rows: list of (label image or None, [PIL cells])."""
    ncol = max(len(c) for _, c in rows)
    tw = label_w + ncol * (cell_w + gap)
    im = Image.new('RGBA', (tw, 20 + len(rows) * (cell_h + gap)), (12, 12, 16, 255))
    d = ImageDraw.Draw(im)
    d.text((4, 4), title, fill=(230, 230, 235, 255))
    for r, (lab, cells) in enumerate(rows):
        y = 20 + r * (cell_h + gap)
        if lab is not None:
            im.paste(lab, (0, y))
        for c, cell in enumerate(cells):
            if cell is not None:
                im.paste(cell, (label_w + c * (cell_w + gap), y))
    return im


def text_label(w, h, s):
    im = Image.new('RGBA', (w, h), (40, 40, 52, 255))
    ImageDraw.Draw(im).multiline_text((4, 4), s, fill=(225, 225, 235, 255), spacing=3)
    return im


# ----------------------------------------------------------- (a) 3D ---

def anchors(P, f):
    b = P.bounds(f)
    hb = P.helmet_bbox(P.tight(f))
    return {'top': b[1], 'bottom': b[3], 'helmetX0': b[0] + hb[0], 'helmetX1': b[0] + hb[2]}


def transfer(P, ai, n3, b3, t3):
    """Map every AI pixel into the 3D frame: y by helmet top + feet bottom (scale sy), x by helmet centre
    and helmet width (scale sx). Nearest sample. Returns raw normals (alpha = got a 3D normal), filled
    normals and the numbers."""
    A, T = anchors(P, ai), anchors(P, t3)
    sy = (T['bottom'] - T['top']) / (A['bottom'] - A['top'])
    sx = (T['helmetX1'] - T['helmetX0']) / (A['helmetX1'] - A['helmetX0'])
    acx, tcx = (A['helmetX0'] + A['helmetX1']) / 2, (T['helmetX0'] + T['helmetX1']) / 2
    yy, xx = np.mgrid[0:H, 0:W]
    x3 = np.floor(tcx + (xx + 0.5 - acx) * sx).astype(np.int64)
    y3 = np.floor(T['bottom'] + (yy + 0.5 - A['bottom']) * sy).astype(np.int64)
    inb = (x3 >= 0) & (x3 < W) & (y3 >= 0) & (y3 < H)
    x3c, y3c = np.clip(x3, 0, W - 1), np.clip(y3, 0, H - 1)
    op_ai, op3 = ai[..., 3] == 255, n3[..., 3] == 255
    cov = op_ai & inb & op3[y3c, x3c]
    # inverse: 3D pixels whose position maps back inside the AI silhouette
    xa = np.floor(acx + (xx + 0.5 - tcx) / sx).astype(np.int64)
    ya = np.floor(A['bottom'] + (yy + 0.5 - T['bottom']) / sy).astype(np.int64)
    inb2 = (xa >= 0) & (xa < W) & (ya >= 0) & (ya < H)
    hit = op3 & inb2 & op_ai[np.clip(ya, 0, H - 1), np.clip(xa, 0, W - 1)]
    # material agreement on covered pixels
    ga = group_map(index_map(ai))
    gb = group_map(index_map(b3))[y3c, x3c]
    agree = (ga == gb) & cov
    by_group = {}
    for gi, g in enumerate(GNAMES):
        m = cov & (ga == gi)
        if m.sum() >= 10:
            by_group[g] = round(float(agree[m].sum() / m.sum()), 3)
    raw = np.zeros((H, W, 4), np.uint8)
    raw[...] = (128, 128, 255, 0)
    raw[cov] = n3[y3c[cov], x3c[cov]]
    filled = fill_nearest(decode(raw), cov, op_ai)
    filled_rgba = normal_rgba(filled, ai[..., 3])
    # best translation-only fit (no scaling), for comparison
    best = (-1, 0, 0)
    for dy in range(-12, 13):
        for dx in range(-20, 21):
            s3 = shift(op3, dy, dx, False)
            iou = (s3 & op_ai).sum() / (s3 | op_ai).sum()
            if iou > best[0]:
                best = (float(iou), dx, dy)
    nai, n3c = int(op_ai.sum()), int(op3.sum())
    return raw, filled_rgba, {
        'fit': {'sx': round(sx, 4), 'sy': round(sy, 4), 'ai': A, '3d': T},
        'aiOpaque': nai, 'aiWith3dNormal': int(cov.sum()), 'aiWith3dNormalPct': round(100 * cov.sum() / nai, 1),
        'aiOutside3dPct': round(100 * (1 - cov.sum() / nai), 1),
        '3dOpaque': n3c, '3dOutsideAiPct': round(100 * (1 - hit.sum() / n3c), 1),
        'materialAgreementPct': round(100 * agree.sum() / max(cov.sum(), 1), 1), 'materialAgreementByGroup': by_group,
        'filledPixels': int((op_ai & ~cov).sum()),
        'bestTranslationIoU': round(best[0], 3), 'bestTranslation': [best[1], best[2]],
        'anchorFitIoU': round(float((cov.sum()) / (nai + n3c - hit.sum())), 3),
        'rawSilhouetteMismatch': silhouette_mismatch(ai, raw),
        'raw3dSilhouetteVsAi': int((op_ai != op3).sum()),
        'rawRim': rim_stats(ai[..., 3], np.where(cov[..., None], raw, np.array([128, 128, 255, 255], np.uint8))),
        'filledRim': rim_stats(ai[..., 3], filled_rgba),
        'filledPaletteSize': colour_count(filled_rgba)}


def fill_nearest(n, known, want):
    """Grow the known normals outward (mean of known 8-neighbours, renormalised) until every `want`
    pixel has one. Growth runs over the whole canvas so detached AI parts are reached too."""
    n, known = n.copy(), known.copy()
    while (want & ~known).any():
        acc, cnt = np.zeros(n.shape), np.zeros(known.shape)
        for dy, dx in N8:
            k = shift(known, dy, dx, False)
            acc += np.where(k[..., None], shift(n, dy, dx, 0.0), 0)
            cnt += k
        new = ~known & (cnt > 0)
        if not new.any():
            break
        v = acc[new] / cnt[new][:, None]
        n[new] = v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)
        known |= new
    return n


# -------------------------------------------------------------- main ---

def main():
    P = load_pipeline()
    OUT.mkdir(exist_ok=True)
    REV.mkdir(exist_ok=True)
    shipped = {c: load(KNIGHT / f'{c}.png') for c in CLIPS}
    colour = {c: frames_of(a) for c, a in shipped.items()}
    # walk no longer equals face-r4: its stamp box now covers the neck too (pipeline.NECK_ROWS)
    assert np.array_equal(shipped['attack'], load(ART / 'prompt-lab' / 'face-r4' / 'attack-stamped.png'))

    # Pre-stamp frames and stamp masks from the pipeline itself (build() writes nothing).
    placed, _, _, _ = P.build()
    cands, _, _ = P.palette_candidates(placed)
    pre = P.apply_palette(placed, P.PALETTE_CHOICE, cands[P.PALETTE_CHOICE])
    key_f = pre['idle'][0]
    assert np.array_equal(key_f, colour['idle'][0])
    stamp = {}
    for c in ('walk', 'attack'):
        per = []
        for i, f in enumerate(pre[c]):
            al = P.align_helmet(key_f, f)
            inbox, prot, _ = P.stamp_protection(f, al, P.face_box(c))
            g, _ = P.stamp_face(key_f, f, al, P.face_box(c))
            assert np.array_equal(g, colour[c][i]), (c, i)
            per.append({'al': al, 'mask': inbox & ~prot, 'inbox': inbox})
        stamp[c] = per

    pl = painted_light(index_map(key_f))
    hint_groups = [g for g, v in pl.items() if v['cosUpperLeft'] >= HINT_MIN_COS]

    # (b) generate, (d) stamp the key frame's face normals with the colour stamp's mask/offsets
    key_n, _ = generate(key_f, hint_groups)
    gen, gen_raw, gen_stats, alb = {}, {}, {}, {}
    for c in CLIPS:
        nf, st = [], []
        for f in colour[c]:
            n, s = generate(f, hint_groups)
            nf.append(n)
            st.append(s)
        gen_raw[c] = [n.copy() for n in nf]
        if c in stamp:
            for n, p in zip(nf, stamp[c]):
                ys, xs = np.nonzero(p['mask'])
                n[ys, xs] = key_n[ys - p['al']['dy'], xs - p['al']['dx']]
        gen[c], gen_stats[c] = nf, st
        alb[c] = [albedo(f) for f in colour[c]]
        save(shipped[c], OUT / f'{c}.png')
        save(strip(nf), OUT / f'{c}_n.png')
        save(strip(alb[c]), OUT / f'{c}_albedo.png')

    # (a) transfer the 3D walk normals
    t3, b3, n3 = (frames_of(load(B3D[p])) for p in ('toon', 'albedo', 'normal'))
    tr_raw, tr_fill, tr_stats = [], [], []
    for i, f in enumerate(colour['walk']):
        raw, filled, s = transfer(P, f, n3[i], b3[i], t3[i])
        tr_raw.append(raw)
        tr_fill.append(filled)
        tr_stats.append(s)
    save(strip(tr_raw), OUT / 'walk_n-transfer-raw.png')
    save(strip(tr_fill), OUT / 'walk_n-transfer.png')

    # ---------------------------------------------------------- metrics
    M = {'inputs': {'idle': sha(KNIGHT / 'idle.png'), 'walk': sha(KNIGHT / 'walk.png'),
                    'attack': sha(KNIGHT / 'attack.png'), **{f'3d-{p}': sha(v) for p, v in B3D.items()},
                    'gpl': sha(GPL)},
         'settings': {'bevelBody': BEVEL_BODY, 'bevelPart': BEVEL_PART, 'wBody': W_BODY, 'wPart': W_PART,
                      'strength': STRENGTH, 'hint': HINT, 'hintMinCos': HINT_MIN_COS,
                      'normalPalette': '17 = flat + 8 directions x (30, 60) deg; <15 deg flat, <45 -> 30',
                      'light': {'orbitRadius': f'{ORBIT} x clip height', 'height': f'{LIGHT_Z} x clip height',
                                'faceSideLightHeight': f'{FACE_LIGHT_Z} x clip height', 'ambient': AMB,
                                'diffuse': DIFF, 'falloff': 'none', 'angles': ANGLES,
                                'painted': 'half strength: colour x (1 + 0.5 (s - 1))',
                                'albedo': 'colour x s', 'ramp': 'step = floor((0.2 + 0.85 N.L) x ramp length)'}},
         'paintedLightPerMaterial': pl, 'hintMaterials': hint_groups}

    def gen_summary(c, maps):
        mism = [silhouette_mismatch(f, n) for f, n in zip(colour[c], maps)]
        rims = [rim_stats(f[..., 3], n) for f, n in zip(colour[c], maps)]
        return {'silhouetteMismatchPerFrame': mism, 'paletteSize': colour_count(strip(maps)),
                'paletteSubsetOf17': bool(len({tuple(v) for v in strip(maps)[strip(maps)[..., 3] == 255][:, :3].tolist()}
                                              - {tuple(v) for v in encode(NPAL).tolist()}) == 0),
                'rimOutwardMin': min(r['rimOutward'] for r in rims), 'rimInwardMax': max(r['rimInward'] for r in rims),
                'rimFlatMax': max(r['rimFlat'] for r in rims), 'topRimMeanNyMin': min(r['topRimMeanNy'] for r in rims),
                'quantErrMeanDeg': round(float(np.mean([s['quantErrMeanDeg'] for s in gen_stats[c]])), 2)}

    M['b_generated'] = {c: gen_summary(c, gen[c]) for c in CLIPS}
    M['a_transfer'] = {'perFrame': tr_stats, 'summary': {
        'aiWith3dNormalPct': [s['aiWith3dNormalPct'] for s in tr_stats],
        'aiOutside3dPct': [s['aiOutside3dPct'] for s in tr_stats],
        '3dOutsideAiPct': [s['3dOutsideAiPct'] for s in tr_stats],
        'materialAgreementPct': [s['materialAgreementPct'] for s in tr_stats],
        'anchorFitIoU': [s['anchorFitIoU'] for s in tr_stats],
        'bestTranslationIoU': [s['bestTranslationIoU'] for s in tr_stats],
        'raw3dSilhouetteVsAi': [s['raw3dSilhouetteVsAi'] for s in tr_stats],
        'filledPixels': [s['filledPixels'] for s in tr_stats],
        'filledRimOutward': [s['filledRim']['rimOutward'] for s in tr_stats],
        'filledRimInward': [s['filledRim']['rimInward'] for s in tr_stats],
        'rawRimFlat': [s['rawRim']['rimFlat'] for s in tr_stats],
        'filledPaletteSize': colour_count(strip(tr_fill)),
        'silhouetteMismatchAfterFill': [silhouette_mismatch(f, n) for f, n in zip(colour['walk'], tr_fill)]}}

    # (c) albedo
    def face_box(a, al):
        x0, y0, x1, y1 = P.FACE_BOX
        return P.window(a, x0 + al['dx'], y0 + al['dy'], x1 + al['dx'], y1 + al['dy'], 0)

    zero = {'dx': 0, 'dy': 0}
    kfb, kfa = face_box(key_f, zero), face_box(alb['idle'][0], zero)
    kop = kfb[..., 3] == 255
    M['c_albedo'] = {c: {'pixelsChanged': int((strip(alb[c]) != shipped[c]).any(-1).sum()),
                         'opaquePixels': int((shipped[c][..., 3] == 255).sum()),
                         'coloursPainted': colour_count(shipped[c]), 'coloursAlbedo': colour_count(strip(alb[c]))}
                     for c in CLIPS}
    # The AI paints shadows with the near-black darkest steps of other materials (#22301c green, #2e1d14
    # leather): on the helmet/face they are shading, not cloth; the albedo lifts them to the base step.
    kidx = index_map(key_f)
    head = np.zeros((H, W), bool)
    head[P.HELMET_BOX[1]:P.FACE_BOX[3], P.HELMET_BOX[0]:P.HELMET_BOX[2]] = True
    M['c_albedo']['keyHeadNearBlackSteps'] = {
        'green0': int((head & (kidx == 5)).sum()), 'leather0': int((head & (kidx == 10)).sum()),
        'hair0': int((head & (kidx == 20)).sum()), 'headOpaque': int((head & (kidx >= 0)).sum())}
    M['c_albedo']['keyFaceBox'] = {'opaque': int(kop.sum()), 'changed': int(((kfb != kfa).any(-1) & kop).sum()),
                                   'coloursPainted': colour_count(kfb), 'coloursAlbedo': colour_count(kfa)}

    # (d) face stamp on normals
    def seam(nmap, mask, alpha):
        n, op = decode(nmap), alpha == 255
        ang_seam, ang_all = [], []
        for dy, dx in ((0, 1), (1, 0)):
            a, b = n[:H - dy, :W - dx], n[dy:, dx:]
            oa = op[:H - dy, :W - dx] & op[dy:, dx:]
            ang = np.degrees(np.arccos(np.clip((a * b).sum(-1), -1, 1)))
            ma, mb = mask[:H - dy, :W - dx], mask[dy:, dx:]
            ang_all.append(ang[oa])
            ang_seam.append(ang[oa & (ma != mb)])
        s, al_ = np.concatenate(ang_seam), np.concatenate(ang_all)
        return round(float(s.mean()), 2) if len(s) else None, round(float(al_.mean()), 2)

    key_fb_n = face_box(key_n, zero)
    d = {}
    for c in ('walk', 'attack'):
        per = []
        for i, p in enumerate(stamp[c]):
            ys, xs = np.nonzero(p['mask'])
            src = key_n[ys - p['al']['dy'], xs - p['al']['dx']]
            st_fb, raw_fb = face_box(gen[c][i], p['al']), face_box(gen_raw[c][i], p['al'])
            ss, sa = seam(gen[c][i], p['mask'], colour[c][i][..., 3])
            rs, _ = seam(gen_raw[c][i], p['mask'], colour[c][i][..., 3])
            per.append({'frame': i + 1, 'offset': [p['al']['dx'], p['al']['dy']], 'maskPixels': int(p['mask'].sum()),
                        'stampedNormalsEqualKeyAtMask': bool(np.array_equal(gen[c][i][ys, xs], src)),
                        'faceBoxNormalsEqualKey': {
                            'stamped': round(float((st_fb == key_fb_n).all(-1).mean()), 4),
                            'generatedOnly': round(float((raw_fb == key_fb_n).all(-1).mean()), 4)},
                        'seamAngleDeg': {'stamped': ss, 'generatedOnly': rs, 'frameNeighbourMean': sa}})
        masks = [p['mask'] for p in stamp[c]]
        common = np.ones((P.FACE_BOX[3] - P.FACE_BOX[1], P.FACE_BOX[2] - P.FACE_BOX[0]), bool)
        for p in stamp[c]:
            common &= face_box(p['mask'][..., None].astype(np.uint8), p['al'])[..., 0] > 0
        pats_s = {face_box(n, p['al'])[common].tobytes() for n, p in zip(gen[c], stamp[c])}
        pats_r = {face_box(n, p['al'])[common].tobytes() for n, p in zip(gen_raw[c], stamp[c])}
        d[c] = {'perFrame': per, 'commonMaskPixels': int(common.sum()),
                'distinctFaceNormalPatternsOnCommonMask': {'stamped': len(pats_s), 'generatedOnly': len(pats_r)},
                'allStampedEqualKey': all(q['stampedNormalsEqualKeyAtMask'] for q in per),
                'maskPixelsRange': [min(int(m.sum()) for m in masks), max(int(m.sum()) for m in masks)]}
    M['d_faceStamp'] = d

    # ------------------------------------------------------- renders
    centre = {c: clip_frame_box(colour[c]) for c in CLIPS}
    methods = {'b-painted': ('walk', 'attack', 'idle'), 'b-albedo': ('walk', 'attack', 'idle'),
               'b-ramp': ('walk', 'attack', 'idle'), 'a-painted': ('walk',), 'a-albedo': ('walk',)}

    def lit(c, method, i, lp):
        src, nm = method.split('-')
        nmap = tr_fill[i] if src == 'a' else gen[c][i]
        col = colour[c][i] if nm == 'painted' else alb[c][i]
        return render(col, nmap, lp, centre[c], {'painted': 'half', 'albedo': 'full', 'ramp': 'ramp'}[nm])

    cw, ch = W * K4, H * K4
    for c in ('walk', 'attack'):
        for m, clips in methods.items():
            if c not in clips:
                continue
            rows = [(text_label(96, ch, 'unlit\n' + ('painted' if 'painted' in m else 'albedo')),
                     [on_bg(colour[c][i] if 'painted' in m else alb[c][i], K4) for i in range(len(colour[c]))])]
            for a in ANGLES:
                lp = light_pos(centre[c], a)
                rows.append((compass(96, a, f'{a} deg'), [on_bg(lit(c, m, i, lp), K4) for i in range(len(colour[c]))]))
            grid(rows, cw, ch, 96, f'{c} {m}: light orbit r={ORBIT}h z={LIGHT_Z}h, ambient {AMB}, 4x nearest '
                                    f'(row 1 = unlit)').save(REV / f'lit-{c}-{m}-4x.png', optimize=False)

    # contact sheet: walk F1, attack F4
    rows = []
    for c, i in (('walk', 0), ('attack', 3)):
        for m in ('unlit-painted', 'unlit-albedo', 'a-painted', 'a-albedo', 'b-painted', 'b-albedo', 'b-ramp'):
            lab = text_label(132, ch, f'{c} F{i + 1}\n{m}')
            if m.startswith('unlit'):
                img = colour[c][i] if m.endswith('painted') else alb[c][i]
                cells = [on_bg(img, K4)] + [None] * 7 + [on_bg(gen[c][i], K4)]
            elif m.startswith('a') and c != 'walk':
                cells = [None] * 9
                lab = text_label(132, ch, f'{c} F{i + 1}\n{m}\n(no 3D attack)')
            else:
                cells = [on_bg(lit(c, m, i, light_pos(centre[c], a)), K4) for a in ANGLES]
                cells.append(on_bg(tr_fill[i] if m.startswith('a') else gen[c][i], K4))
            rows.append((lab, cells))
    grid(rows, cw, ch, 132, 'columns: light at 0,45,...,315 deg (0 = right, 90 = above), last = normal map used; '
                            'a = 3D transfer, b = generated; painted = half strength').save(REV / 'contact-4x.png', optimize=False)

    # normals overview with the (a) overlap overlay
    def overlay(i):
        ai, op_ai = colour['walk'][i], colour['walk'][i][..., 3] == 255
        cov = tr_raw[i][..., 3] == 255
        s = tr_stats[i]['fit']
        o = np.zeros((H, W, 4), np.uint8)
        o[op_ai & cov] = (150, 150, 160, 255)
        o[op_ai & ~cov] = (230, 60, 60, 255)
        # 3D pixels that land outside the AI silhouette
        yy, xx = np.mgrid[0:H, 0:W]
        A, T = s['ai'], s['3d']
        acx, tcx = (A['helmetX0'] + A['helmetX1']) / 2, (T['helmetX0'] + T['helmetX1']) / 2
        xa = np.floor(acx + (xx + 0.5 - tcx) / s['sx']).astype(np.int64)
        ya = np.floor(A['bottom'] + (yy + 0.5 - T['bottom']) / s['sy']).astype(np.int64)
        op3 = n3[i][..., 3] == 255
        ok = op3 & (xa >= 0) & (xa < W) & (ya >= 0) & (ya < H)
        out = ok & ~op_ai[np.clip(ya, 0, H - 1), np.clip(xa, 0, W - 1)]
        o[ya[out].clip(0, H - 1), xa[out].clip(0, W - 1)] = (70, 120, 255, 255)
        return o

    rows = [(text_label(150, ch, lab), [on_bg(f, K4) for f in fs]) for lab, fs in (
        ('walk colour\n(face-stamped)', colour['walk']), ('walk albedo (c)', alb['walk']),
        ('walk normals (b)\ngenerated+face', gen['walk']),
        ('(a) overlap\ngrey = got 3D\nred = AI only\nblue = 3D only', [overlay(i) for i in range(8)]),
        ('(a) raw 3D\nnormals', tr_raw), ('(a) filled', tr_fill),
        ('attack colour', colour['attack']), ('attack albedo', alb['attack']), ('attack normals (b)', gen['attack']),
        ('idle colour', colour['idle']), ('idle normals (b)', gen['idle']))]
    grid(rows, cw, ch, 150, 'normal maps, 4x nearest (Godot: R = +x right, G = +y up, B = +z)').save(
        REV / 'normals-4x.png', optimize=False)

    # face side-light check (8x crops, CROP_BOX moved by the stamp alignment)
    cx0, cy0, cx1, cy1 = 17, 15, 43, 32
    fw, fh = (cx1 - cx0) * K8, (cy1 - cy0) * K8
    face_light = {}
    for c in ('walk', 'attack'):
        als = [zero] + [p['al'] for p in stamp[c]]
        rows = []
        for m in ('b-painted', 'b-albedo', 'b-ramp', 'a-albedo'):
            if m.startswith('a') and c != 'walk':
                continue
            for side, a in (('left', 180), ('right', 0)):
                cells = []
                for j, al in enumerate(als):
                    cc = 'idle' if j == 0 else c
                    i = 0 if j == 0 else j - 1
                    lp = light_pos(centre[c], a, FACE_LIGHT_Z)
                    if m.startswith('a') and j == 0:
                        cells.append(None)
                        continue
                    f = lit(cc, m, i, lp) if not m.startswith('a') else lit(c, m, i, lp)
                    crop = P.window(f, cx0 + al['dx'], cy0 + al['dy'], cx1 + al['dx'], cy1 + al['dy'], 0)
                    cells.append(on_bg(crop, K8))
                rows.append((text_label(110, fh, f'{m}\nlight {side}\nlow z={FACE_LIGHT_Z}h'), cells))
        grid(rows, fw, fh, 110, f'{c} face, 8x: col 1 = idle key frame, then {c} F1..; light at the side, '
                                f'low (z = {FACE_LIGHT_Z} x height)').save(REV / f'face-{c}-8x.png', optimize=False)
    kidx = index_map(key_f)
    fbm = np.zeros((H, W), bool)
    x0, y0, x1, y1 = P.FACE_BOX
    fbm[y0:y1, x0:x1] = True
    em, sm = fbm & (kidx == 23), fbm & np.isin(kidx, [17, 18, 19])
    for m in ('b-painted', 'b-albedo', 'b-ramp'):
        r = {}
        for side, a in (('left', 180), ('right', 0)):
            f = lit('idle', m, 0, light_pos(centre['walk'], a, FACE_LIGHT_Z))
            lu = luma(f)
            r[side] = {'skinLuma': round(float(lu[sm].mean()), 1), 'eyeLuma': round(float(lu[em].mean()), 1),
                       'faceColours': colour_count(np.where(fbm[..., None], f, 0).astype(np.uint8))}
        face_light[m] = r
    M['faceSideLight'] = {'keyFrame': face_light, 'eyePixels': int(em.sum()), 'skinPixels': int(sm.sum()),
                          'unlit': {'skinLuma': round(float(luma(key_f)[sm].mean()), 1),
                                    'eyeLuma': round(float(luma(key_f)[em].mean()), 1)}}

    # mechanical checks proposed for the app, run on every map written here
    def checks(colour_strip, nmap_strip):
        op_c, op_n = colour_strip[..., 3] == 255, nmap_strip[..., 3] == 255
        rgb = nmap_strip[op_n][:, :3].astype(np.float64) / 255 * 2 - 1
        ln = np.linalg.norm(rgb, axis=-1)
        fr = [rim_stats(f[..., 3], n) for f, n in zip(frames_of(colour_strip), frames_of(nmap_strip))]
        return {'sameSize': colour_strip.shape == nmap_strip.shape,
                'alphaMismatch': int((op_c != op_n).sum()),
                'unitLengthBad': int(((ln < 0.9) | (ln > 1.1)).sum()),
                'backFacing': int((rgb[:, 2] <= 0).sum()),
                'paletteSize': colour_count(nmap_strip),
                'transparentNotFlat': int((~op_n & (nmap_strip[..., :3] != (128, 128, 255)).any(-1)).sum()),
                'rimOutwardMin': min(r['rimOutward'] for r in fr), 'rimInwardMax': max(r['rimInward'] for r in fr),
                'topRimMeanNyMin': min(r['topRimMeanNy'] for r in fr)}

    M['checks'] = {f'{c}_n.png': checks(shipped[c], strip(gen[c])) for c in CLIPS}
    M['checks']['walk_n-transfer.png'] = checks(shipped['walk'], strip(tr_fill))
    M['checks']['walk-3d-normal.png vs AI walk.png'] = checks(shipped['walk'], strip(n3))
    M['checks']['walk-3d-normal.png vs walk-3d-toon.png'] = checks(load(B3D['toon']), strip(n3))
    (LAB / 'metrics.json').write_text(json.dumps(M, ensure_ascii=False, indent=1, default=int) + '\n', encoding='utf-8')

    print('painted light', pl, 'hint', hint_groups)
    print('b', json.dumps(M['b_generated']))
    print('a', json.dumps(M['a_transfer']['summary']))
    print('c', json.dumps(M['c_albedo']))
    print('d', json.dumps({c: {k: v for k, v in d[c].items() if k != 'perFrame'} for c in d}))
    for c in d:
        print(' ', c, [(q['faceBoxNormalsEqualKey'], q['seamAngleDeg']) for q in d[c]['perFrame']])
    print('face', json.dumps(M['faceSideLight']))
    print('checks', json.dumps(M['checks'], indent=0))


if __name__ == '__main__':
    main()
