"""WALK plan for werewolf_sheet (method 2, private work-walk).

Planner only: builds candidate frames IN MEMORY from the current Aseprite draft (exported through Aseprite),
renders previews to /tmp/ww-walk, and emits patch text.  The draft is only ever changed by
`python3 tool.py apply werewolf_sheet walk <patch>` (Aseprite Lua -> Image:drawPixel, journalled per pixel).

Stage names
  transform : part motion of existing key pixels (shift / shear / row-drop / row-repeat) -- NOT counted as hand drawing
  redraw    : pixels I typed (ASCII rows) or changed one by one after looking at the preview
"""
import sys
from pathlib import Path
import numpy as np
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE)); sys.path.insert(0, str(HERE / 'lib'))
import wwlib as w
import lib

ASSET = w.ASSET
H, W = lib.H, lib.W
PREV = Path('/tmp/ww-walk'); PREV.mkdir(exist_ok=True)


# ----------------------------------------------------------------------------- generic pixel-block helpers
def blank():
    return np.zeros((H, W, 4), np.uint8)


def cut(a, rect):
    """return the (y,x) pixel dict of rect (x0,y0,x1,y1 inclusive); only opaque pixels"""
    x0, y0, x1, y1 = rect
    out = {}
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            if a[y, x, 3]:
                out[(x, y)] = a[y, x].copy()
    return out


def erase(a, rect):
    x0, y0, x1, y1 = rect
    a[y0:y1 + 1, x0:x1 + 1] = 0


def stamp(a, px, dx=0, dy=0, only_empty=False):
    for (x, y), v in px.items():
        nx, ny = x + dx, y + dy
        if 0 <= nx < W and 0 <= ny < H:
            if only_empty and a[ny, nx, 3]:
                continue
            a[ny, nx] = v


def shear(a, rect, dxfun):
    """horizontal shift of every row inside rect by dxfun(y); vacated pixels become transparent"""
    x0, y0, x1, y1 = rect
    out = a.copy()
    for y in range(y0, y1 + 1):
        d = dxfun(y)
        if d == 0:
            continue
        seg = {x: a[y, x].copy() for x in range(x0, x1 + 1) if a[y, x, 3]}
        for x in seg:
            out[y, x] = 0
        for x, v in seg.items():
            nx = x + d
            if 0 <= nx < W:
                out[y, nx] = v
    return out


def vshear(a, rect, dyfun):
    """vertical shift of every column inside rect by dyfun(x)"""
    x0, y0, x1, y1 = rect
    out = a.copy()
    for x in range(x0, x1 + 1):
        d = dyfun(x)
        if d == 0:
            continue
        col = {y: a[y, x].copy() for y in range(y0, y1 + 1) if a[y, x, 3]}
        for y in col:
            out[y, x] = 0
        for y, v in col.items():
            ny = y + d
            if 0 <= ny < H:
                out[ny, x] = v
    return out


def drop_rows(a, rect, rows):
    """delete the rows `rows` (absolute y) inside rect columns; rows below inside rect move up; the bottom rows become empty"""
    x0, y0, x1, y1 = rect
    out = a.copy()
    keep = [y for y in range(y0, y1 + 1) if y not in rows]
    sub = a[:, x0:x1 + 1].copy()
    out[y0:y1 + 1, x0:x1 + 1] = 0
    for i, y in enumerate(keep):
        out[y0 + i, x0:x1 + 1] = sub[y]
    return out


def dup_rows(a, rect, rows):
    """repeat the rows `rows` (absolute y) inside rect columns (each once more); rows below move down; the rect bottom is cut"""
    x0, y0, x1, y1 = rect
    out = a.copy()
    sub = a[:, x0:x1 + 1].copy()
    seq = []
    for y in range(y0, y1 + 1):
        seq.append(y)
        if y in rows:
            seq.append(y)
    out[y0:y1 + 1, x0:x1 + 1] = 0
    for i, y in enumerate(seq[:y1 - y0 + 1]):
        out[y0 + i, x0:x1 + 1] = sub[y]
    return out


def ascii_of(a, rect):
    x0, y0, x1, y1 = rect
    return w.dump(a, x0, y0, x1, y1)


def strip(frames, out, zoom=4, crop=(10, 20, 80, 84), titles=None, bg=(200, 200, 200), ruler=False):
    return w.strip_png(frames, out, zoom=zoom, crop=crop, bg=bg, titles=titles, ruler=ruler, grid=10)


# ----------------------------------------------------------------------------- measurements (for the bob / foot-track tables)
def measure(a):
    op = a[..., 3] == 255
    ys, xs = np.where(op)
    top = int(ys.min())
    W_ = (a[..., 0] == 0xf0) & (a[..., 1] == 0xe3) & (a[..., 2] == 0xbd) & op
    # chest patch = cream pixels between y 36 and 52, x 52..66
    cp = [(x, y) for y in range(36, 53) for x in range(50, 68) if W_[y, x]]
    cy = float(np.mean([p[1] for p in cp])) if cp else -1
    cx = float(np.mean([p[0] for p in cp])) if cp else -1
    # grounded pixels on y81
    g = [x for x in range(W) if op[81, x]]
    # lowest opaque pixel per x-range (left half / right half of feet)
    return {'top': top, 'chest': (round(cx, 1), round(cy, 1)), 'y81': (min(g), max(g)) if g else None, 'ncomp81': len(g)}


def feet(a):
    """foot extents by connected runs on rows 74..82 (x ranges and lowest y)"""
    op = a[..., 3] == 255
    cols = [x for x in range(W) if op[76:82, x].any()]
    runs, s = [], None
    for x in range(W + 1):
        on = x in cols
        if on and s is None:
            s = x
        if (not on) and s is not None:
            runs.append((s, x - 1)); s = None
    out = []
    for (a0, a1) in runs:
        ys = [y for y in range(60, 84) if op[y, a0:a1 + 1].any()]
        out.append((a0, a1, max(ys)))
    return out


# ============================================================================= STAGE A: leg bases (TRANSFORM of key leg pixels)
# Foot tracks (sprite space, in-place walk => a planted foot slides back ~6-12 px/frame):
#   leg N : F0 front 66 -> F1 59 -> F2 53 (support) -> F3 ~43 (heel up) -> F4 rear ~30 -> F5 lift-off -> F6 lifted 52 -> F7 reach ~60 -> F0
#   leg F : F0 rear 34 -> F1 lift-off ~37 -> F2 lifted 42 -> F3 reach ~57 -> F4 front 67 -> F5 59 -> F6 ~46 (support) -> F7 ~41 (heel up) -> F0
LEG_NEAR_FRONT = (50, 67, 77, 81)      # K0 / K4 front leg below the knee
LEG_REAR_K0 = (26, 66, 48, 81)         # K0 rear leg (thigh strip + shin + foot)
LEG_REAR_K4 = (22, 62, 48, 81)


def leg_regions_clear(a, rects):
    b = a.copy()
    for r in rects:
        erase(b, r)
    return b


def base_legs(K):
    """K = dict of cleaned key frames {0,2,4,6}.  Returns dict frame -> array with the leg bases (upper body untouched = key's)."""
    T = {}
    # ---- F1 : from K0 ------------------------------------------------------------------------------------------
    a = K[0].copy()
    a = shear(a, (50, 67, 77, 81), lambda y: -int(round(8 * (y - 66) / 15)))            # front leg rotates back about the knee: foot -8
    a = shear(a, (26, 67, 48, 81), lambda y: int(round(4 * (y - 67) / 14)))             # rear leg: foot trails forward +4
    a = drop_rows(a, (26, 70, 48, 81), {73, 76})                                       # ... and lifts 2 px (knee bends, shin shortens)
    T[1] = a
    # ---- F5 : from K4 (mirror roles) ----------------------------------------------------------------------------
    a = K[4].copy()
    a = shear(a, (50, 66, 77, 81), lambda y: -int(round(8 * (y - 65) / 16)))            # front leg back: foot -8
    a = shear(a, (22, 66, 48, 81), lambda y: int(round(5 * (y - 66) / 15)))             # rear leg foot trails forward +5
    a = drop_rows(a, (22, 68, 48, 81), {72, 76})                                       # lift 2 px
    T[5] = a
    return T


def base_legs_more(K, T):
    """F3, F6(support leg), F7, F4 grounding.  K = cleaned keys, T = dict of bases so far (updated)."""
    # ---- F4: rear foot toes sit at y80 -> ground it at y81 (repeat one shin row) -------------------------------
    a = K[4].copy()
    a = dup_rows(a, (22, 70, 40, 81), {74})
    T[4] = a
    # ---- F6: plum support leg is far behind the pelvis (foot 38) -> rotate it forward (foot ~46) ----------------
    a = K[6].copy()
    a = shear(a, (30, 64, 49, 81), lambda y: int(round(8 * (y - 63) / 18)))
    T[6] = a
    # ---- F7: from K6 : near leg reaches forward (foot +8, lowered 1), support leg pushes back (foot -6, heel up) ----
    a = K[6].copy()
    a = shear(a, (30, 64, 49, 81), lambda y: int(round(2 * (y - 63) / 18)))               # support leg: nearly the K6 pose but rotated
    a = shear(a, (30, 64, 56, 81), lambda y: -int(round(4 * (y - 63) / 18)) + 0)
    a = shear(a, (49, 66, 66, 78), lambda y: int(round(8 * (y - 65) / 12)))                # swing leg reaches
    a = dup_rows(a, (49, 66, 66, 79), {72})                                                # lower the swing foot 1 px
    T[7] = a
    # ---- F3: from K2 ---------------------------------------------------------------------------------------------
    a = K[2].copy()
    # lifted (far) leg x36..46,y62..77 is replaced by a reaching leg taken from K4's front leg
    erase(a, (34, 66, 47, 78))
    fr = cut(K[4], (50, 66, 77, 81))
    reach = blank()
    stamp(reach, fr)
    reach = shear(reach, (50, 66, 77, 81), lambda y: -int(round(9 * (y - 65) / 16)))
    reach = drop_rows(reach, (46, 70, 77, 81), {73, 76, 79})                                # lifted 3 px
    # keep only pixels of the reach leg that do not overwrite the support leg's thigh band (paint reach first, then K2 thigh above it)
    b = a.copy()
    px = cut(reach, (40, 60, 77, 81))
    stamp(b, px, only_empty=True)
    a = b
    # support leg pushes off: shear shin+paw back
    sup = (43, 69, 62, 81)
    a = shear(a, sup, lambda y: -int(round(10 * (y - 68) / 13)))
    T[3] = a
    return T


# ============================================================================= tube rasteriser for the legs I draw (REDRAW helper)
def tube(a, pts, radii, fill='B', back='b', rim='p', lit='o', hi=None, outline=True):
    """paint an outlined, shaded limb along the polyline pts (x,y) with radii: outline K; left/back rim `back`/`rim`; interior `fill`.
    Only used to *propose* pixels; the result is dumped, looked at and corrected by hand before it is written as a patch."""
    mask = w.capsule_mask(pts, radii)
    out = a.copy()
    if outline:
        for y, x in zip(*np.where(w.outline_of(mask))):
            w.set_ch(out, x, y, 'K')
    for y, x in zip(*np.where(mask)):
        def solid(dx, dy):
            nx, ny = x + dx, y + dy
            return 0 <= ny < H and 0 <= nx < W and mask[ny, nx]
        if not solid(-1, 0):
            c = back if ((x + y) % 3) else rim
        elif not solid(0, 1) and not solid(1, 0):
            c = fill
        else:
            c = fill
        w.set_ch(out, x, y, c)
    return out, mask


# ============================================================================= angular leg bands (REDRAW helper): rows of fixed width along a joint path
def band_rows(path, win):
    """path = [(y, xc), ...] joint list (top->bottom); returns {y: (x0, x1)} interior runs of width `win` (list or int) interpolated per row"""
    rows = {}
    for (ya, xa), (yb, xb) in zip(path[:-1], path[1:]):
        for y in range(ya, yb + 1):
            t = 0 if yb == ya else (y - ya) / (yb - ya)
            xc = xa + (xb - xa) * t
            ww = win if isinstance(win, int) else int(round(np.interp(y, [p[0] for p in path], win)))
            x0 = int(round(xc - (ww - 1) / 2)); x1 = x0 + ww - 1
            if y in rows:
                rows[y] = (min(rows[y][0], x0), max(rows[y][1], x1))
            else:
                rows[y] = (x0, x1)
    return rows


def paint_band(a, rows, fill='B', back='b', rim2='p', hi='o', overwrite=True, outline=True, solid_under=None):
    """Draw band `rows` into a copy of a: interior colours (left rim `back`, next `rim2`, interior `fill`, last interior px sometimes `hi`)
    plus a K outline on every empty 4-neighbour of the band.  Returns (array, mask)."""
    out = a.copy()
    mask = np.zeros((H, W), bool)
    for y, (x0, x1) in rows.items():
        mask[y, x0:x1 + 1] = True
    if outline:
        for y, x in zip(*np.where(w.outline_of(mask))):
            if out[y, x, 3] == 0 or overwrite:
                w.set_ch(out, x, y, 'K')
    for y, (x0, x1) in rows.items():
        for x in range(x0, x1 + 1):
            if x == x0:
                c = back
            elif x == x0 + 1 and (x1 - x0) >= 3:
                c = rim2 if (y % 2 == 0) else fill
            elif x == x1 and (x1 - x0) >= 3 and (y % 3 == 0):
                c = hi
            else:
                c = fill
            w.set_ch(out, x, y, c)
    return out, mask


# ============================================================================= STAGE A2: in-betweens derived from the CONTACT keys (K0 / K4) -- transform stage
def warp_up(a, hd, td, neck=42, waist=56, xmin=40):
    """head block (rows<neck) moves by hd, chest/shoulder/upper-arm block (neck..waist) by td, rows>waist static; seam gaps repeat the row
    above.  Only columns >= xmin (head/torso/arms); the tail (x<xmin) is untouched."""
    out = a.copy()
    cov = np.zeros(H, bool)
    out[:, xmin:] = 0
    src = a[:, xmin:]
    for y in range(neck, waist + 1):
        ny = y + td
        if 0 <= ny < H: out[ny, xmin:] = src[y]; cov[ny] = True
    for y in range(0, neck):
        ny = y + hd
        if 0 <= ny < H: out[ny, xmin:] = src[y]; cov[ny] = True
    for y in range(waist + 1, H):
        out[y, xmin:] = src[y]; cov[y] = True
    for y in range(1, H):
        if not cov[y]:
            out[y, xmin:] = out[y - 1, xmin:]; cov[y] = True
    return out


def tilt_muzzle(a, k, x_pivot=60, x0=60, y0=24, y1=43):
    """raise the muzzle/head columns right of x_pivot by up to k rows (vertical shear, rotates the head up about the neck)"""
    return vshear(a, (x0, y0, 80, y1), lambda x: -int(round(k * max(0, x - x_pivot) / 16.0)))


def droop_tail(a, tip_dy, x_root=36, xmin=12, y0=42, y1=72):
    """bend the tail tip down (tip_dy>0) / up : vertical shear of the tail columns, 0 at the root, tip_dy at the far end"""
    return vshear(a, (xmin, y0, x_root, y1), lambda x: int(round(tip_dy * (x_root - x) / float(x_root - 15))))


def inbetweens(K):
    T = {}
    # ---- F1 : K0 legs (front rotates back, rear lifts off) + body half-way to K2 --------------------------------
    a = K[0].copy()
    a = tilt_muzzle(a, 2)
    a = warp_up(a, -2, -2)
    a = shear(a, (50, 67, 77, 81), lambda y: -int(round(8 * (y - 66) / 15)))
    a = shear(a, (26, 67, 48, 81), lambda y: int(round(4 * (y - 67) / 14)))
    a = drop_rows(a, (26, 70, 48, 81), {73, 76})
    a = droop_tail(a, 3)
    T[1] = a
    # ---- F5 : K4 legs (front rotates back, rear lifts off) + body half-way to K6 --------------------------------
    a = K[4].copy()
    a = tilt_muzzle(a, 2)
    a = warp_up(a, -2, -2)
    a = shear(a, (50, 66, 77, 81), lambda y: -int(round(8 * (y - 65) / 16)))
    a = shear(a, (22, 66, 48, 81), lambda y: int(round(5 * (y - 66) / 15)))
    a = drop_rows(a, (22, 68, 48, 81), {72, 76})
    a = droop_tail(a, 2)
    T[5] = a
    # ---- F3 : K4 legs (front leg reaches in the air, rear leg pushes off) + body half-way to K2 -------------------
    a = K[4].copy()
    a = tilt_muzzle(a, 2)
    a = warp_up(a, -3, -3)
    a = shear(a, (50, 66, 77, 81), lambda y: -int(round(9 * (y - 65) / 16)))
    a = drop_rows(a, (46, 70, 77, 81), {73, 76, 79})                       # reaching foot 3 px above the ground
    a = shear(a, (22, 66, 48, 81), lambda y: int(round(12 * (y - 66) / 15)))   # rear leg rotates forward (foot +12)
    a = droop_tail(a, 3)
    T[3] = a
    # ---- F7 : K0 legs (front leg reaches in the air, rear leg pushes off) + body half-way to K6 ------------------
    a = K[0].copy()
    a = tilt_muzzle(a, 2)
    a = warp_up(a, -3, -3)
    a = shear(a, (50, 67, 77, 81), lambda y: -int(round(8 * (y - 66) / 15)))
    a = drop_rows(a, (46, 70, 77, 81), {73, 76, 79})
    a = shear(a, (26, 66, 48, 81), lambda y: int(round(8 * (y - 66) / 15)))
    a = droop_tail(a, 3)
    T[7] = a
    return T


# ============================================================================= STAGE 02 target: all eight BASES (transform kind)
def build_bases(K):
    """K: cleaned key frames {0,2,4,6} as exported from the draft after the cleanup step.  Returns (T, notes)."""
    T, notes = {}, {}
    # ---- F0 = K0 with the head 1 px lower on the neck (neck squash): K0's head sat 2 px higher over the chest than the other keys
    a = warp_up(K[0], +1, 0, neck=42, waist=56)
    T[0] = a
    notes[0] = 'K0 anchor; head block 1 px lower on the neck (neck squashes 1 row) so the head/chest distance matches the other contact key'
    # ---- F1 : half-way contact -> passing
    a = K[0].copy()
    a = tilt_muzzle(a, 2)
    a = warp_up(a, 0, -1, neck=42, waist=56)
    a = shear(a, (50, 67, 77, 81), lambda y: -int(round(8 * (y - 66) / 15)))
    a = shear(a, (26, 67, 48, 81), lambda y: int(round(4 * (y - 67) / 14)))
    a = drop_rows(a, (26, 70, 48, 81), {73, 76})
    a = droop_tail(a, 3)
    T[1] = a
    notes[1] = ('from K0: muzzle tilted up 2 (column shear), chest block 1 up, front leg rotated back below the knee (foot -8, row shear), '
                'rear foot trails +4 and lifts 2 (2 shin rows dropped), tail tip bent down 3 (column shear)')
    # ---- F2 = K2 lowered 2 px (torso compress)
    a = warp_up(K[2], +2, +2, neck=42, waist=56)
    T[2] = a
    notes[2] = 'K2 passing key; head+chest block 2 px lower, waist squashes 2 rows (stable body: keeps the bob within ~3 px)'
    # ---- F3 : reach / push-off, built from the wide-stance contact key K4
    a = K[4].copy()
    a = tilt_muzzle(a, 2)
    a = warp_up(a, -2, -2, neck=44, waist=56)
    a = dup_rows(a, (22, 70, 40, 81), {74})                                 # ground the rear toes first (K4 toes sit at y80)
    a = shear(a, (50, 66, 77, 81), lambda y: -int(round(9 * (y - 65) / 16)))
    a = drop_rows(a, (46, 70, 77, 81), {73, 76, 79})
    a = shear(a, (22, 66, 48, 81), lambda y: int(round(12 * (y - 66) / 15)))
    a = droop_tail(a, 3)
    T[3] = a
    notes[3] = ('from K4: muzzle tilted up 2, head+chest 2 up, front leg pulled back below the knee (foot -9) and lifted 3 (3 shin rows dropped) = '
                'swing leg reaching, rear leg rotated forward (foot +12) = push-off, tail tip bent down 3')
    # ---- F4 = K4 with the rear leg 5 px more forward (stride matches K0) and its toes grounded; head 1 px higher on the neck
    a = K[4].copy()
    a = shear(a, (22, 62, 48, 81), lambda y: int(round(5 * (y - 64) / 17)))
    a = dup_rows(a, (22, 70, 40, 81), {74})
    a = warp_up(a, -1, 0, neck=44, waist=56)
    T[4] = a
    notes[4] = 'K4 contact; rear leg rotated forward (+5 at the foot) so both contacts have the same stride, toes dropped to the ground (1 shin row repeated), head 1 px higher'
    # ---- F5 : mirror of F1 from K4 (rear foot starts from the F4 position)
    a = K[4].copy()
    a = tilt_muzzle(a, 2)
    a = warp_up(a, -2, -1, neck=44, waist=56)
    a = dup_rows(a, (22, 70, 40, 81), {74})                                 # ground the rear toes first, then lift
    a = shear(a, (50, 66, 77, 81), lambda y: -int(round(8 * (y - 65) / 16)))
    a = shear(a, (22, 66, 48, 81), lambda y: int(round(9 * (y - 66) / 15)))
    a = drop_rows(a, (22, 68, 48, 81), {72, 75, 78, 79})
    a = droop_tail(a, 2)
    T[5] = a
    notes[5] = ('from K4: muzzle up 2, chest 1 up, front leg rotated back below the knee (foot -8), rear foot trails +9 and lifts 3 '
                '(3 shin rows dropped), tail tip down 2')
    # ---- F6 = K6 lowered 1 px, support leg rotated forward under the pelvis (foot 38 -> 46)
    a = K[6].copy()
    a = shear(a, (30, 64, 49, 81), lambda y: int(round(8 * (y - 63) / 18)))
    a = warp_up(a, +1, +1, neck=42, waist=56)
    T[6] = a
    notes[6] = 'K7 passing key; plum support leg rotated forward below the hip (foot +8) so its foot track matches the cycle, head+chest 1 px lower'
    # ---- F7 : reach / push-off, built from K0
    a = K[0].copy()
    a = tilt_muzzle(a, 2)
    a = warp_up(a, 0, -1, neck=42, waist=56)
    a = shear(a, (50, 67, 77, 81), lambda y: -int(round(8 * (y - 66) / 15)))
    a = drop_rows(a, (46, 70, 77, 81), {73, 76, 79})
    a = shear(a, (26, 66, 48, 81), lambda y: int(round(8 * (y - 66) / 15)))
    a = droop_tail(a, 3)
    T[7] = a
    notes[7] = ('from K0: muzzle up 2, chest 1 up, front leg pulled back (foot -8) and lifted 3 = reaching swing leg, rear leg rotated forward (foot +8) '
                '= push-off, tail tip down 3')
    return T, notes


# ============================================================================= patch writers
def write_stage02():
    F = w.cur('walk')                      # current draft frames (exported through Aseprite)
    K = {0: F[0], 2: F[2], 4: F[4], 6: F[6]}
    T, notes = build_bases(K)
    txt, tot = '# walk-02-bases: part motion of the key pixels (shift / shear / row-drop / row-repeat). TRANSFORM kind, not hand drawing.\n', 0
    for i in range(8):
        t, n = w.emit_px(f'bases-F{i}', i, 'transform', f'F{i}: {notes[i]}', F[i], T[i])
        txt += t; tot += n
        print(f'F{i}: {n} px differ')
    out = HERE / 'patches' / 'walk' / 'walk-02-bases.patch.txt'
    out.write_text(txt)
    print('wrote', out, tot, 'pixel ops')


if __name__ == '__main__':
    cmd = sys.argv[1] if len(sys.argv) > 1 else ''
    if cmd == 'write02':
        write_stage02()


# ============================================================================= STAGE 03: reaching legs (F3, F7) and pushing feet, re-derived with a proper paw (TRANSFORM)
def reach_leg(src, y_top, x_shear, drop, toe_dy, paw_x0, paw_x1, shin_rect=(50, 66, 77, 81)):
    """rebuild a swing leg below the knee from the planted front leg of `src` (K0/K4 front leg):
       row shear back (foot -x_shear), delete `drop` shin rows (knee bends, shin shorter), rotate the paw toes-down by vshear (heel 0 -> toes toe_dy)."""
    leg = blank()
    stamp(leg, cut(src, shin_rect))
    leg = shear(leg, shin_rect, lambda y: -int(round(x_shear * (y - (y_top - 1)) / float(81 - (y_top - 1)))))
    leg = drop_rows(leg, (46, y_top + 4, 77, 81), set(drop))
    paw_y0 = 81 - len(drop) - 4                                            # top row of the paw after the shin rows were deleted
    leg = vshear(leg, (paw_x0, paw_y0, paw_x1, 81), lambda x: int(round(toe_dy * (x - paw_x0) / float(paw_x1 - paw_x0))))
    return leg


def pushing_foot(a, rect, heel_up, x_heel, x_toe):
    """rotate the planted rear paw heel-up about the toes (vertical shear: heel column -heel_up .. toe column 0)"""
    return vshear(a, rect, lambda x: -int(round(heel_up * (x_toe - x) / float(x_toe - x_heel))) if x < x_toe else 0)


def stage03_targets(F):
    """F = current draft frames.  Returns {frame: new array} and notes."""
    T, notes = {}, {}
    # --- F3: swing (far) leg from F4's planted front leg ---------------------------------------------------------------
    a = F[3].copy()
    erase(a, (49, 66, 77, 82))
    leg = reach_leg(F[4], 66, 9, [70, 72, 74, 76], 2, 52, 66)
    stamp(a, cut(leg, (40, 60, 77, 81)))
    T[3] = a
    notes[3] = 'swing leg below the knee re-derived from the planted front leg of F4: foot -9, 4 shin rows deleted (knee bends, foot 3-4 px up), paw rotated toes-down 2 px (heel 0 -> toes +2); the paw keeps its 4 rows'
    # --- F7: swing (near) leg from F0's planted front leg ------------------------------------------------------------
    a = F[7].copy()
    erase(a, (49, 66, 77, 82))
    leg = reach_leg(F[0], 67, 8, [70, 72, 74, 76], 2, 52, 66, shin_rect=(50, 67, 77, 81))
    stamp(a, cut(leg, (40, 60, 77, 81)))
    T[7] = a
    notes[7] = 'swing leg below the knee re-derived from the planted front leg of F0: foot -8, 4 shin rows deleted, paw rotated toes-down 2 px'
    return T, notes


# ============================================================================= STAGE 05: arm swing (hand blocks), TRANSFORM + touch-ups
def move_block(a, rect, dx, dy):
    """move the opaque pixels of rect by (dx,dy) (overwrites what is there; the vacated rect becomes transparent)"""
    b = a.copy()
    blk = cut(a, rect)
    erase(b, rect)
    stamp(b, blk, dx=dx, dy=dy)
    return b


def write_stage05_far():
    F = w.cur('walk')
    txt, tot = '# walk-05-far-hand: far (forward-held) hand block moved up 2 px in the four in-betweens (TRANSFORM of the key pixels; forearm shortens by 2 rows).\n', 0
    for i in (1, 3, 5, 7):
        T = move_block(F[i], (63, 56, 76, 68), 0, -2)
        t, n = w.emit_px(f'farhand-F{i}', i, 'transform',
                         f'F{i}: far hand block (x63..76,y56..68) up 2 px so the held-forward claws rise smoothly between the contact and passing keys (forearm shortens 2 rows)', F[i], T)
        txt += t; tot += n
    out = HERE / 'patches' / 'walk' / 'walk-05-far-hand.patch.txt'
    out.write_text(txt)
    print('wrote', out, tot, 'pixel ops')


if __name__ == '__main__' and len(sys.argv) > 1 and sys.argv[1] == 'write05far':
    write_stage05_far()


def hand_shift(a, rects, dx, dy, refill=None):
    """move small pixel clusters (rects) by (dx,dy); the vacated pixels become transparent, or `refill` (e.g. 'b' = the dark fur behind the hand)"""
    b = a.copy()
    blks = [cut(a, r) for r in rects]
    for r, blk in zip(rects, blks):
        for (x, y) in blk:
            if refill:
                w.set_ch(b, x, y, refill)
            else:
                b[y, x] = 0
    for blk in blks:
        stamp(b, blk, dx=dx, dy=dy)
    return b


def near_hand_targets(F):
    T, notes = {}, {}
    T[1] = hand_shift(F[1], [(44, 61, 50, 65)], 1, -2, refill='b')
    notes[1] = 'near hand cluster (claws+fingers x44..50,y61..65) moved +1,-2 (F0 claws centre x47,y62 -> F2 x49.5,y58); vacated pixels refilled with the dark hip fur behind it'
    T[7] = hand_shift(F[7], [(44, 61, 50, 65)], -2, -1, refill='b')
    notes[7] = 'near hand cluster moved -2,-1 (F6 claws centre x44 -> F0 x47: halfway); vacated pixels refilled with the dark hip fur'
    T[3] = hand_shift(F[3], [(49, 62, 54, 66), (56, 62, 56, 63)], -2, -3)
    notes[3] = 'near hand cluster (x49..54,y62..66 + the claw tip at x56) moved -2,-3 (F2 claws x49.5,y58 -> F4 x53,y63.5: halfway); the vacated pixels were open space between arm and thigh'
    T[5] = hand_shift(F[5], [(49, 62, 54, 66), (56, 62, 56, 63)], -4, -2)
    notes[5] = 'near hand cluster moved -4,-2 (F4 claws x53 -> F6 x44: halfway) so the near hand swings back smoothly instead of jumping 9 px at F6'
    return T, notes


def write_stage06_nearhand():
    F = w.cur('walk')
    T, notes = near_hand_targets(F)
    txt, tot = '# walk-06-near-hand: near-hand claw clusters moved to the in-between positions of the arm swing (TRANSFORM of key pixels); touch-ups follow in walk-07.\n', 0
    for i in (1, 3, 5, 7):
        t, n = w.emit_px(f'nearhand-F{i}', i, 'transform', f'F{i}: {notes[i]}', F[i], T[i])
        txt += t; tot += n
    out = HERE / 'patches' / 'walk' / 'walk-06-near-hand.patch.txt'
    out.write_text(txt)
    print('wrote', out, tot, 'pixel ops')


if __name__ == '__main__' and len(sys.argv) > 1 and sys.argv[1] == 'write06':
    write_stage06_nearhand()
