"""02 픽셀로 옮기기: the design picked in 01 -> logical pixels on a character or item canvas.

  python3 tools/make/pixel.py <char_dir>      writes 02-pixel/pixel.png (+ pixel-4x.png) and the 02 status; after a
                                              successful 02 it runs the 03 clean (clean.py) and records 03 too
  python3 tools/make/pixel.py <char_dir> --preview 01-design/<candidate>.png
      dry run on one design candidate: writes <candidate>.preview.json next to it, plus checks and any
      postprocess record for tilesets; nothing in 02-pixel/, no status change
A failed 02 records its cause: design (blank picture, opaque background, no grid, bad ratio), size (the figure
against the canvas or the asked height) or tool.

0. Material and tileset designs: alpha becomes 0/255 at ALPHA first (image_gen leaves 252-253 on opaque pixels).
1. Grid: edge-profile spectrum + comb offset + block mode (from examples/sprite-lab/art/pipeline.py). image_gen grids
   are irregular, so when the x and y block sizes disagree, square block sizes are searched instead.
2. Palette: every opaque logical pixel becomes the nearest spec palette colour in OKLab. Colours are never merged.
   Grey guard: a near-grey source (chroma < GUARD_C, e.g. steel) pays for every palette colour more colourful than
   itself, so a grey crossguard does not turn leather tan. Coloured sources map as without it.
3. Height: the 01 prompt asks for skeleton.json's height, but image_gen keeps the block size it is told and fills
   its ~1.57 MP picture, so it often draws more rows. Size and detail are fixed here and in Aseprite (04), never by
   asking image_gen again. A figure more than HEIGHT_TOL taller loses rows, then columns in the same ratio, chosen
   by a DP (choose_lines): the lines whose loss costs least (line_costs: cells no other line repeats, small colour
   pieces such as an eye or a rivet, gaps opened in the outer line), never two side by side, spread within
   THIN_SLACK of an even schedule. Larger reductions use area mode; small sources use nearest-neighbour scaling.
   Both resampling candidates and the grid diagnostics remain available for visual review in 04.
4. Character placement: the figure (specks of 1-2 px dropped) goes on the skeleton canvas, soles on ground_y,
   legs centred under the root joint. It must keep a 1 px transparent ring. When that leaves the canvas (a
   four-legged skeleton's root is its rear hip), the legs are centred under the middle of the skeleton's joints
   instead (then the whole figure), before any shrinking. Bipeds, whose root is their middle, fit the first way.
   Quarter-view characters use the saved projection's bounding box to place the body on the reference canvas.
5. Items have no skeleton or height test. Drop specks first, remove least-cost lines on the longer axis until
   the figure fits (transpose wide figures), then centre it with a 1 px ring. Small figures are never enlarged.
6. Quality warnings (quality.py, characters, items and props): density (recovered against asked height, characters)
   and the recovered grid's clusters, before resampling, go to the preview. 02's checks get density, the placed
   picture's clusters (the recovered grid's in the detail) and mustKeep colour cells. They never fail 02.
"""
import argparse
import fcntl
import hashlib
import json
import math
import re
import shlex
import sys
from collections.abc import Sequence
from dataclasses import dataclass
from io import BytesIO
from itertools import count
from pathlib import Path

# The old command still serves legacy character requests during the transition.
if __name__ == "__main__" and Path(sys.argv[0]).parent.name == "make":
    sys.path.append(str(Path(__file__).resolve().parents[1] / "make"))

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageOps

import status
from _common.files import lock_dir
from material_geometry import SWATCH, contrast, uses_swatch
from pixel_components import N4, N8, colour_keys, colour_pieces, components

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "partrig"))
from colour.colormath import oklab, rgbs  # noqa: E402

STEP = "02-pixel"
ALPHA = 128
FIT_TOL = 16
SQUARE_TOL = 0.05     # x and y block sizes further apart than this are not one square grid
SPECK_PX = 2          # 8-connected pieces this small are dropped before placement
HEIGHT_TOL = 2        # px the figure may be taller than asked (soles to the top of the head)
FIT_MAX = 0.6         # larger reductions use area sampling instead of deleting rows
SHORT_MAX = 0.15      # shorter figures are enlarged when outside this tolerance
COARSE_SHARE = 0.5    # a recovered figure under this share of the asked height: the grid was found too coarse (grid fails)
FINE_LO = 3.0         # px: the smallest block searched (image_gen draws 3.3 px blocks on a 208-cell-wide character)
THIN_SLACK = 2        # lines removed so far may run this far ahead of or behind an even schedule
SMALL_PIECE = 6       # a same-colour piece this small (eye, rivet, tusk) is detail the thinning keeps
GUARD_C = 0.045       # OKLab chroma below which a source colour is grey
GUARD_K, GUARD_MARGIN = 4.0, 0.02
GAP_DE = 0.1          # OKLab distance from the outline colour beyond which an edge pixel leaves the outer line open
MISFIT_CELLS = 2  # a one-cell edge difference is the diagonal's raster staircase, not a misplaced picture
MISFIT_ACTION = "다시 요청 글로는 잘 고쳐지지 않으니, 후보 그림 파일을 참조 틀에 맞게 손본 뒤 「현재 후보 다시 검사」를 누르세요."


def load_rgba(path):
    return np.array(Image.open(path).convert("RGBA"))


def load_design(path, kind):
    if kind not in ("tileset", "map", "wall", "material"):
        return load_rgba(path), None
    data = path.read_bytes()
    return load_rgba(BytesIO(data)), hashlib.sha256(data).hexdigest()


# ------------------------------------------- grid (from sprite-lab/art/pipeline.py) ---

def edge_profile(a, axis):
    """Summed |colour+alpha| step between neighbours; index i = boundary between i and i+1."""
    op = a[..., 3] >= ALPHA
    c = np.concatenate([a[..., :3].astype(np.int32) * op[..., None], (op * 255)[..., None]], -1)
    d = np.abs(np.diff(c, axis=axis)).sum(-1)
    return d.sum(0 if axis == 1 else 1).astype(np.float64)


def spectral_periods(E, k=3, lo=4.0, hi=64.0):
    e = (E - E.mean()) * np.hanning(len(E))
    n = 1 << 16
    p = np.abs(np.fft.rfft(e, n)) ** 2
    f = np.fft.rfftfreq(n)
    idx = np.nonzero((f >= 1 / hi) & (f <= 1 / lo))[0]
    peaks = [i for i in idx if 0 < i < len(p) - 1 and p[i] >= p[i - 1] and p[i] >= p[i + 1]]
    peaks.sort(key=lambda i: (-p[i], i))
    out = []
    for i in peaks:
        s = 1 / f[i]
        if all(abs(s - t) / t > 0.03 for t in out):
            out.append(float(s))
        if len(out) == k:
            break
    # Sharp block boundaries have strong harmonics. Keep the longest strong peak too,
    # otherwise e.g. a 48px grid can contribute only its 3rd/6th/9th harmonics.
    strong = [i for i in peaks if p[i] >= p[peaks[0]] * .5] if peaks else []
    if strong:
        s = float(1 / f[min(strong)])
        if all(abs(s - t) / t > .03 for t in out):
            out.append(s)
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
    """Mode colour per block -> (logical rgba, fit score)."""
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


def trial(a, ex, ey, sx, sy):
    """Grid contrast of block sizes (sx, sy): fit on the comb offsets minus fit half a block off."""
    ox, oy = comb_offset(ex, sx), comb_offset(ey, sy)
    fit = block_mode(a, sx, ox, sy, oy)[1]
    half = block_mode(a, sx, (ox + sx / 2) % sx, sy, (oy + sy / 2) % sy)[1]
    return {"sx": sx, "sy": sy, "ox": ox, "oy": oy, "contrast": fit - half, "fit": fit}


def detect_grid(a, target_height=None):
    ex, ey = edge_profile(a, 1), edge_profile(a, 0)
    # Blocks of 3-4 px are searched apart and added: in the same search their peaks would push a real 4+ px grid out of
    # the top k (2026-11-22 spider on a 208-cell canvas: 3.3 px blocks were never tried and an 11.1 px grid won).
    cx = spectral_periods(ex) + [s for s in spectral_periods(ex, 2, FINE_LO, 4.0) if s < 4.0]
    cy = spectral_periods(ey) + [s for s in spectral_periods(ey, 2, FINE_LO, 4.0) if s < 4.0]
    # Integer periods also matter: FFT estimates drift on large blocks and transparent margins.
    sizes = {(sx, sy) for sx in cx for sy in cy
             if abs(sx - sy) <= SQUARE_TOL * min(sx, sy)}
    sizes |= {(s, s) for s in cx + cy}
    sizes |= {(float(round(s)), float(round(s))) for s in cx + cy if abs(s - round(s)) < .15}
    if not sizes:
        return a.copy(), {"blockSize": [1, 1], "squareSearch": False, "fitScore": 0,
                          "gridContrast": 0, "logicalSize": list(a.shape[1::-1]), "candidates": []}
    trials = [trial(a, ex, ey, sx, sy) for sx, sy in sorted(sizes)]
    for t in trials:
        # A half-period can fit almost as well as the real grid. Height is only a weak tie-breaker;
        # a strong regular grid still wins even when it needs substantial resizing afterwards.
        height = int(np.count_nonzero((a[..., 3] >= ALPHA).any(1)) / t["sy"] + .5)
        penalty = .025 * abs(np.log2(max(height, 1) / target_height)) if target_height else 0
        t["score"] = t["contrast"] - penalty
        t["height"] = height
    trials.sort(key=lambda t: (-round(t["score"], 9),
                               abs(t["sx"] - round(t["sx"])) + abs(t["sy"] - round(t["sy"])),
                               -t["sx"] - t["sy"]))
    best = trials[0]
    sx, sy = best["sx"], best["sy"]
    ref = []
    for dx in np.arange(-1, 1.01, 0.25):
        for dy in np.arange(-1, 1.01, 0.25):
            ox, oy = (best["ox"] + dx) % sx, (best["oy"] + dy) % sy
            ref.append((block_mode(a, sx, ox, sy, oy)[1], -abs(dx) - abs(dy), ox, oy))
    _, _, ox, oy = max(ref)
    logical, fit = block_mode(a, sx, ox, sy, oy)
    half = block_mode(a, sx, (ox + sx / 2) % sx, sy, (oy + sy / 2) % sy)[1]
    return logical, {"blockSize": [round(sx, 3), round(sy, 3)], "offset": [ox, oy], "squareSearch": sx == sy,
                     "fitScore": round(fit, 4), "gridContrast": round(fit - half, 4),
                     "logicalSize": [int(logical.shape[1]), int(logical.shape[0])],
                     "candidates": [{k: round(float(t[k]), 4) for k in ("sx", "sy", "ox", "oy", "contrast", "fit", "score", "height")}
                                    for t in trials[:5]]}


# ------------------------------------------- palette and placement ---

def to_palette(img, colors):
    """Each opaque pixel -> nearest palette colour (OKLab), with the grey guard. Alpha becomes 0/255."""
    pal = rgbs(colors)
    lab = oklab(pal)
    chroma = np.hypot(lab[:, 1], lab[:, 2])
    op = img[..., 3] >= ALPHA
    src = oklab(img[op][:, :3].astype(np.float64))
    grey = np.hypot(src[:, 1], src[:, 2])[:, None]
    d = ((src[:, None] - lab[None]) ** 2).sum(-1)
    d += GUARD_K * np.maximum(0, chroma[None] - grey - GUARD_MARGIN) ** 2 * (grey < GUARD_C)
    out = np.zeros_like(img)
    out[op, :3] = pal[np.argmin(d, 1)].astype(np.uint8)
    out[op, 3] = 255
    return out


def darkest(colors):
    rgb = rgbs(colors)
    return tuple(int(v) for v in rgb[np.argmin(rgb @ [0.299, 0.587, 0.114])])


def outline_gaps(img, line):
    """(y, x) of opaque pixels touching transparency or the image edge (4 sides) in a colour clearly lighter than the
    outline: the outer line is open there. The next-darkest colour (one ramp step) counts as outline, as in the
    approved squad goblins."""
    op = img[..., 3] > 0
    p = np.pad(op, 1)
    edge = op & ~(p[:-2, 1:-1] & p[2:, 1:-1] & p[1:-1, :-2] & p[1:-1, 2:])
    far = np.linalg.norm(oklab(img[..., :3].astype(np.float64)) - oklab(np.array(line, np.float64)), axis=-1) > GAP_DE
    ys, xs = np.nonzero(edge & far)
    return list(zip(ys.tolist(), xs.tolist()))


def drop_specks(fig):
    fig = fig.copy()
    for piece in components(fig[..., 3] > 0):
        if len(piece) <= SPECK_PX:
            for y, x in piece:
                fig[y, x] = 0
    return fig


def figure_height(fig):
    """Opaque rows from the top of the head to the soles, specks dropped."""
    rows = np.nonzero(drop_specks(fig)[..., 3].any(1))[0]
    return int(rows[-1] - rows[0] + 1) if len(rows) else 0


def line_costs(a, line):
    """Cost of deleting each row of a: 3 per cell that differs from the rows above and below (lost), 4 per cell of a
    small colour piece, 6 per outer-line gap the deletion opens (line = outline colour, None = no outline rule). The
    first and last rows are the silhouette and never chosen."""
    k = colour_keys(a)
    n, w = k.shape
    up = np.vstack([np.full((1, w), -1), k[:-1]])
    down = np.vstack([k[1:], np.full((1, w), -1)])
    lost = ((k != up) & (k != down) & (k >= 0)).sum(1)
    small = np.zeros(k.shape, int)
    for piece in colour_pieces(a, N4):
        if len(piece) <= SMALL_PIECE:
            small[tuple(np.array(piece).T)] = 1
    gaps = np.zeros(n)
    for i in range(n if line is not None else 0):
        lo, hi = max(0, i - 3), min(n, i + 4)
        win = a[lo:hi]
        gaps[i] = max(0, len(outline_gaps(np.delete(win, i - lo, 0), line)) - len(outline_gaps(win, line)))
    cost = 3.0 * lost + 4.0 * small.sum(1) + 6.0 * gaps
    cost[[0, -1]] = 1e9
    return cost


def choose_lines(cost, n, slack=THIN_SLACK):
    """The n lines to delete with the least total cost: never two side by side, and after every line the count deleted
    so far within slack of n spread evenly."""
    best = {(0, False): (0.0, ())}
    for i, c in enumerate(cost):
        ideal = (i + 1) * n / len(cost)
        nxt = {}
        for (r, prev), (total, path) in best.items():
            for cut in (False, True):
                if (cut and prev) or abs(r + cut - ideal) > slack or r + cut > n:
                    continue
                state, value = (r + cut, cut), (total + c * cut, path + (i,) if cut else path)
                if state not in nxt or value[0] < nxt[state][0]:
                    nxt[state] = value
        best = nxt
    return list(min(v for (r, _), v in best.items() if r == n)[1])


def shrink(fig, want, line, keep_width=False):
    """The figure cropped and thinned to want rows tall, columns in the same ratio."""
    fig = drop_specks(fig)
    ys, xs = np.nonzero(fig[..., 3])
    crop = fig[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    fh, fw = crop.shape[:2]
    crop = np.delete(crop, choose_lines(line_costs(crop, line), fh - want), 0).transpose(1, 0, 2)
    width = max(1 if keep_width else 0, round(fw * want / fh))
    return np.delete(crop, choose_lines(line_costs(crop, line), fw - width), 0).transpose(1, 0, 2)


def place(fig, canvas, ground_y, root_x, centre_x=None, *, center_bounds=False):
    """Figure on a transparent canvas: lowest row on ground_y, lower half's mean x on root_x. When that does not fit
    inside the 1 px transparent ring and centre_x is given: the lower half's mean x on centre_x, then the figure's
    middle on centre_x. Quarter bounds use the closest horizontal position inside the ring. None if none fits."""
    w, h = canvas
    fig = drop_specks(fig)
    ys, xs = np.nonzero(fig[..., 3])
    if len(ys) == 0:
        return None
    crop = fig[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    fh, fw = crop.shape[:2]
    y0 = ground_y - fh + 1
    if y0 < 1 or ground_y > h - 2:
        return None
    if center_bounds:
        starts = [max(1, min(w - fw - 1, round(root_x - fw / 2)))]
    else:
        low = np.nonzero(crop[fh // 2:, :, 3])[1]
        starts = [root_x - low.mean()] + ([centre_x - low.mean(), centre_x - fw / 2] if centre_x is not None else [])
    starts = [int(round(x)) for x in starts]
    x0 = next((x for x in starts if 1 <= x and x + fw <= w - 1), None)
    if x0 is None:
        return None
    out = np.zeros((h, w, 4), np.uint8)
    out[y0:y0 + fh, x0:x0 + fw] = crop
    return out


def skeleton_centre(skeleton):
    """Middle of the joints' x range (pivots and IK ends): a quadruped's body middle, near the root of a biped."""
    xs = [b["pivot"][0] for b in skeleton["bones"]] + [c["end"][0] for c in skeleton.get("ik", {}).values()]
    return (min(xs) + max(xs)) / 2


def off_palette(img, colors):
    pal = {tuple(int(c[i:i + 2], 16) for i in (1, 3, 5)) for c in colors}
    return sum(1 for p in img[img[..., 3] > 0][:, :3] if tuple(int(v) for v in p) not in pal)


def fits(img):
    """Nonempty drawing inside a 1 px transparent ring."""
    return bool(img[..., 3].any() and not (img[0, :, 3].any() or img[-1, :, 3].any()
                                         or img[:, 0, 3].any() or img[:, -1, 3].any()))


def fits_check(img, size):
    """One item-frame rule for 02, the 04 confirmation and the final export."""
    detail = f"{size}×{size}, 1px 여백 안에 들어감"
    if img.shape[:2] != (size, size):
        detail = f"{size}×{size}가 아님: {img.shape[1]}×{img.shape[0]}"
    elif not img[..., 3].any():
        detail = "빈 그림"
    else:
        edges = [("위", img[0, :, 3]), ("아래", img[-1, :, 3]), ("왼쪽", img[:, 0, 3]), ("오른쪽", img[:, -1, 3])]
        touched = [name for name, edge in edges if edge.any()]
        if touched:
            detail = f"가장자리에 닿음: {', '.join(touched)}"
    return {"id": "fits", "ok": img.shape[:2] == (size, size) and fits(img), "detail": detail}


WEAPON_LENGTH_FILE = "01-design/weapon-length.json"


def weapon_target_length(d, spec, manifest):
    if spec.get("kind") != "item" or not spec["item"].get("madeFor"):
        return None
    max_length = spec["item"]["size"] - 5
    chosen = d / WEAPON_LENGTH_FILE
    try:
        length = json.loads(chosen.read_text(encoding="utf-8")).get("length")
    except (OSError, ValueError, AttributeError):
        length = None
    if type(length) is int and 2 <= length <= max_length:
        return length
    suggested = manifest.get("weaponTargetLength")
    return suggested if type(suggested) is int and 2 <= suggested <= max_length else None


def projected_span(fig, angle):
    ys, xs = np.nonzero(fig[..., 3])
    radians = math.radians(angle)
    return float(np.ptp(xs * math.cos(radians) - ys * math.sin(radians)))


def place_item(fig, size, line=None, target_length=None, pose_angle=None):
    """Drop specks, remove low-cost lines on the long axis, then center without enlarging."""
    fig = drop_specks(fig)
    ys, xs = np.nonzero(fig[..., 3])
    if len(ys) == 0:
        return None
    crop = fig[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    # The handle can extend a few pixels behind the grip. The exact grip-to-tip
    # distance is measured in 05, once there is a grip.
    limit = size - 2 if target_length is None else int(target_length) + 3
    if pose_angle is not None and target_length is not None:
        span = projected_span(crop, pose_angle)
        longest = max(crop.shape[:2])
        # Scale along the pose direction before thinning rows and columns in the same ratio.
        want = 1 + round((longest - 1) * target_length / span) if span > target_length + 1 else longest
        limit = min(size - 2, max(2, want))
    while max(crop.shape[:2]) > limit:
        landscape = crop.shape[1] > crop.shape[0]
        upright = crop.transpose(1, 0, 2) if landscape else crop
        # choose_lines never removes neighbours: reduce very large designs in several passes.
        want = max(limit, (upright.shape[0] + 1) // 2 + 1)
        thinned = shrink(upright, want, line, keep_width=True)
        crop = thinned.transpose(1, 0, 2) if landscape else thinned
    crop = drop_specks(crop)
    if not crop[..., 3].any():
        return None
    ys, xs = np.nonzero(crop[..., 3])
    crop = crop[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    h, w = crop.shape[:2]
    out = np.zeros((size, size, 4), np.uint8)
    x, y = (size - w) // 2, (size - h) // 2
    out[y:y + h, x:x + w] = crop
    return out


def resize_character(fig, want, line, method="area", *, exact=False):
    """Small corrections remove repeated lines; large ones resample without a DP deletion limit."""
    fig = drop_specks(fig)
    ys, xs = np.nonzero(fig[..., 3])
    if not len(ys):
        return fig, "empty"
    crop = fig[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    h, w = crop.shape[:2]
    if h == want or (not exact and want * (1 - SHORT_MAX) <= h <= want + HEIGHT_TOL):
        return fig, "unchanged"
    if want < h <= want * (1 + FIT_MAX):
        return shrink(fig, want, line, keep_width=exact), "line-removal"
    width = max(1, round(w * want / h))
    if h < want or method == "nearest":
        return np.array(Image.fromarray(crop).resize((width, want), Image.Resampling.NEAREST)), "nearest"
    return block_mode(crop, w / width, 0, h / want, 0)[0], "area"


@dataclass(frozen=True)
class PlacementContext:
    figure: np.ndarray
    spec: dict
    skeleton: dict | None
    line: tuple[int, int, int] | None
    offset: Sequence[int] | None = None
    weapon_length: float | None = None
    pose_angle: float | None = None


def character_height(skeleton):
    quarter = skeleton.get("quarter")
    return quarter["bounds"][3] if quarter else skeleton["height"]


def character_pixels(ctx: PlacementContext):
    drawn, want = figure_height(ctx.figure), character_height(ctx.skeleton)
    canvas = (ctx.skeleton.get("quarter") or ctx.skeleton)["canvas"]
    if drawn == 0:
        return None, canvas, None, "변환한 그림이 비었습니다. 투명도와 격자 진단을 확인하세요."
    placed, method = character_candidate(ctx.figure, ctx.spec, ctx.skeleton, ctx.line)
    tall = figure_height(placed) if placed is not None else 0
    check = {"id": "height", "ok": want * (1 - SHORT_MAX) <= tall <= want + HEIGHT_TOL,
             "detail": f"키 {tall}px (기준 {want}px), 변환 전 {drawn}칸 · {method}. 눈·발톱·윤곽은 손질에서 확인"}
    return placed, canvas, check, None


def character_candidate(fig, spec, skeleton, line, method="area"):
    """Preserve proportions. A canvas-limited candidate still has to pass the original height check."""
    colors = spec["criteria"]["palette"]["colors"]
    quarter = skeleton.get("quarter")
    if quarter:
        left, top, width, height = quarter["bounds"]
        canvas = quarter["canvas"]
        ground, center = top + height - 1, left + width / 2
        resized, used = resize_character(fig, height, line, method, exact=True)
        resized = to_palette(resized, colors)
        placed = place(resized, canvas, ground, center, center_bounds=True)
        if placed is not None:
            return placed, used
        usable_width = canvas[0] - 2
        xs = np.nonzero(drop_specks(resized)[..., 3])[1]
        if not len(xs) or xs.max() - xs.min() + 1 <= usable_width:
            return None, used
        ys, xs = np.nonzero(drop_specks(fig)[..., 3])
        h, w = int(ys.max() - ys.min() + 1), int(xs.max() - xs.min() + 1)
        # A scaled width rounds to whole pixels. Try the largest height whose width can round down to fit.
        fit_height = min(height - 1, h * (2 * usable_width + 1) // (2 * w))
        while fit_height > 0:
            resized, used = resize_character(fig, fit_height, line, method, exact=True)
            placed = place(to_palette(resized, colors), canvas, ground, center, center_bounds=True)
            if placed is not None:
                return placed, used + " / canvas-fit"
            fit_height -= 1
        return None, used + " / canvas-fit"
    root_x, centre_x = skeleton["bones"][0]["pivot"][0], skeleton_centre(skeleton)
    resized, used = resize_character(fig, skeleton["height"], line, method)
    placed = place(to_palette(resized, colors), skeleton["canvas"], skeleton["ground_y"], root_x, centre_x)
    if placed is not None or not fig[..., 3].any():
        return placed, used
    ys, xs = np.nonzero(drop_specks(fig)[..., 3])
    if not len(ys):
        return None, used
    h, w = int(ys.max() - ys.min() + 1), int(xs.max() - xs.min() + 1)
    height = min(skeleton["height"] - 1, skeleton["ground_y"],
                 int(h * (skeleton["canvas"][0] - 2) / w))
    # Root alignment and pixel rounding can leave less room than the total canvas width.
    while height > 0:
        resized, used = resize_character(fig, height, line, method)
        placed = place(to_palette(resized, colors), skeleton["canvas"], skeleton["ground_y"], root_x, centre_x)
        if placed is not None:
            return placed, used + " / canvas-fit"
        height -= 1
    return None, used + " / canvas-fit"


def item_pixels(ctx: PlacementContext):
    size = ctx.spec["item"]["size"]
    placed = place_item(ctx.figure, size, ctx.line, ctx.weapon_length, ctx.pose_angle)
    return placed, (size, size), fits_check(placed, size) if placed is not None else None, None


def prop_fits_check(img, prop):
    from prop_geometry import canvas
    w, h = canvas(prop)
    if img.shape[:2] != (h, w):
        return {"id": "fits", "ok": False, "detail": f"그림 크기 {img.shape[1]}×{img.shape[0]}px, 기준 {w}×{h}px로 맞추세요."}
    alpha = img[..., 3]
    if not alpha.any():
        return {"id": "fits", "ok": False, "detail": "그림이 비어 있습니다."}
    edges = [name for name, edge in (("위", alpha[0]), ("왼쪽", alpha[:, 0]), ("오른쪽", alpha[:, -1])) if edge.any()]
    problems = ([f"{'·'.join(edges)} 가장자리 1px를 비우세요."] if edges else [])
    if not alpha[-1].any():
        problems.append("그림의 맨 아래를 바닥선에 놓으세요.")
    return {"id": "fits", "ok": not problems, "detail": " ".join(problems) if problems else f"{w}×{h}, 바닥선에 놓임, 위·양옆 1px 여백"}


def place_prop(fig, prop, line=None):
    """Fit without enlarging, preserve the pixel clusters, then ground the prop inside its tile width."""
    from prop_geometry import canvas
    w, h = canvas(prop)
    crop = drop_specks(fig)
    while crop[..., 3].any():
        ys, xs = np.nonzero(crop[..., 3])
        crop = crop[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
        fh, fw = crop.shape[:2]
        if fw <= w - 2 and fh <= h - 1:
            out = np.zeros((h, w, 4), np.uint8)
            x = (w - fw) // 2
            out[h - fh:h, x:x + fw] = crop
            return out
        sideways = fw / (w - 2) >= fh / (h - 1)
        upright = crop.transpose(1, 0, 2) if sideways else crop
        want = max(w - 2 if sideways else h - 1, (upright.shape[0] + 1) // 2 + 1)
        thinned = shrink(upright, want, line, keep_width=True)
        crop = drop_specks(thinned.transpose(1, 0, 2) if sideways else thinned)
    return None


def prop_pixels(ctx: PlacementContext):
    from prop_geometry import canvas
    settings = ctx.spec["prop"]
    placed = place_prop(ctx.figure, settings, ctx.line)
    return placed, canvas(settings), prop_fits_check(placed, settings) if placed is not None else None, None


def material_pixels(ctx: PlacementContext):
    from material_geometry import fits_check, seam_scores
    fig, offset = ctx.figure, ctx.offset
    settings = ctx.spec["material"]
    size = settings["tileSize"]
    h, w = fig.shape[:2]
    if offset is None and h == size and w in (size, size * settings["variants"]):
        return fig, (w, h), fits_check(fig, settings), None
    if h < size or w < size:
        return None, (size, size), None, "재질 무늬가 한 칸보다 작습니다. 디자인을 다시 요청하세요."
    if offset is not None:
        x, y = offset
        if not (0 <= x <= w - size and 0 <= y <= h - size):
            return None, (size, size), None, f"잘라낼 위치는 가로 0–{w - size}, 세로 0–{h - size} 안에 정하세요."
        tile = fig[y:y + size, x:x + size].copy()
        return tile, (size, size), fits_check(tile, settings), None
    target = contrast(fig)
    candidates = [fig[y:y + size, x:x + size] for y in range(h - size + 1) for x in range(w - size + 1)]
    # A blank corner is not representative of a textured swatch, even with a perfect wrap score.
    detailed = [tile for tile in candidates if contrast(tile) >= target * 0.5]
    def score(tile):
        seam = max(edge["score"] for edge in seam_scores(tile, settings["repeat"]))
        return round(seam, 6), abs(contrast(tile) - target)
    tile = min(detailed or candidates, key=score).copy()
    return tile, (size, size), fits_check(tile, settings), None


def tileset_pixels(ctx: PlacementContext):
    from tileset_geometry import sample_canvas, fits_check
    settings = ctx.spec["tileset"]
    return ctx.figure, sample_canvas(settings), fits_check(ctx.figure, settings), None


KIND_PIXELS = {"character": character_pixels, "item": item_pixels, "prop": prop_pixels, "material": material_pixels, "tileset": tileset_pixels}


def material_grid(source, settings):
    """Prefer the requested grid, then look for an aligned, sharply defined swatch."""
    size = settings["tileSize"]
    h, w = source.shape[:2]
    requested = size * 2
    exact = (h, w) in ((size, size), (requested, requested), (size, size * settings["variants"]))
    if exact:
        logical, fit, sx, sy = source, 1.0, 1.0, 1.0
    else:
        sx, sy = w / requested, h / requested
        logical, fit = block_mode(source, sx, 0, sy, 0)
    problem = None
    notice = None
    best_attempt = None
    grid_contrast = 0.0
    expected = f"{size}px 타일용 {requested}×{requested}칸 격자"
    if sx < 1 or sy < 1:
        problem = f"{expected}를 담기에는 견본({w}×{h}px)이 작습니다. 견본을 더 크게 그려 다시 요청하세요."
    elif abs(sx - sy) > min(sx, sy) * SQUARE_TOL:
        problem = f"{expected}의 가로세로 비율에 맞지 않습니다. 정사각형 견본으로 다시 요청하세요."
    elif fit < 0.85:
        best_n, best_fit = requested, fit
        matches = []
        for n in range(size, min(size * 4, min(w, h) // 4) + 1):
            if n == requested:
                continue
            bx, by = w / n, h / n
            sample, score = block_mode(source, bx, 0, by, 0)
            if score > best_fit:
                best_n, best_fit = n, score
            if score >= 0.85:
                _, shifted = block_mode(source, bx, bx / 2, by, by / 2)
                if score - shifted >= 0.03:
                    matches.append((n, score, score - shifted, sample))
        if matches:
            cutoff = max(score for _, score, _, _ in matches) - 0.03
            n, fit, grid_contrast, logical = next(match for match in matches if match[1] >= cutoff)
            sx, sy = w / n, h / n
            notice = f"견본이 {n}×{n}칸으로 그려져 그 격자로 읽었습니다."
        else:
            best_attempt = {"logicalSize": [best_n, best_n], "fitScore": round(best_fit, 4)}
            problem = (f"가장 잘 맞은 격자는 {best_n}×{best_n}칸이고 칸 안 색 일치는 {best_fit:.2%}입니다. "
                       "픽셀 칸이 또렷하지 않습니다. 칸이 또렷한 견본으로 다시 요청하세요.")
    grid = {"blockSize": [sx, sy], "squareSearch": notice is not None, "fitScore": round(fit, 4),
            "gridContrast": round(grid_contrast, 4), "logicalSize": [logical.shape[1], logical.shape[0]],
            "ok": problem is None, "problem": problem}
    if notice:
        grid["notice"] = notice
    if best_attempt:
        grid["bestAttempt"] = best_attempt
    return logical, grid


def reduce_material_sample(figure, size):
    """Use the palette colour covering most of each output cell, then the largest single overlap."""
    drawn = figure.shape[0]
    # On a shared integer grid, input cells are size units wide and output cells are drawn units wide.
    spans = []
    for start in range(0, size * drawn, drawn):
        end = start + drawn
        spans.append([(cell, min(end, (cell + 1) * size) - max(start, cell * size))
                      for cell in range(start // size, (end - 1) // size + 1)])
    reduced = np.empty((size, size, 4), dtype=figure.dtype)
    for y, rows in enumerate(spans):
        for x, columns in enumerate(spans):
            scores = {}
            for row, height in rows:
                for column, width in columns:
                    colour = tuple(figure[row, column])
                    area = height * width
                    total, largest = scores.get(colour, (0, 0))
                    scores[colour] = total + area, max(largest, area)
            reduced[y, x] = max(scores, key=scores.__getitem__)
    return reduced


def sample_foreground(source):
    """Ignore transparent margins or a flat border colour, shared by tileset and map samples."""
    foreground = source[..., 3] > 127
    if not foreground.all():
        return foreground, True
    ring = np.concatenate((source[0], source[-1], source[:, 0], source[:, -1]))
    colours, counts = np.unique(ring, axis=0, return_counts=True)
    background = colours[counts.argmax()]
    foreground = np.max(np.abs(source.astype(int) - background.astype(int)), axis=2) > 12
    flat = (np.max(np.abs(ring.astype(int) - background.astype(int)), axis=1) <= 12).mean() >= .7
    return foreground, bool(flat)


def tileset_grid(source, settings):
    from tileset_geometry import sample_canvas, sample_has_transparent_sky, sample_mask
    w, h = sample_canvas(settings)
    source_h, source_w = source.shape[:2]
    bounds = [0, 0, source_w, source_h]
    problem = None
    foreground = source[..., 3] > 127
    same_ratio = abs(source_w / source_h - w / h) <= (w / h) * SQUARE_TOL
    # A correctly framed sky can be empty even at the edge of the canvas.
    if not same_ratio or (not foreground.all() and (
            not foreground.any() or not sample_has_transparent_sky(source[..., 3], settings))):
        if foreground.all():
            foreground, _ = sample_foreground(source)
            source = source.copy()
            source[~foreground] = 0
        ys, xs = np.nonzero(foreground)
        if not len(xs):
            problem = "견본 영역을 찾지 못했습니다. 참조 섬 전체를 그리고 바깥은 투명하거나 한 가지 배경색으로 비워 다시 요청하세요."
        else:
            # Diamond tips may leave a logical column empty; recover the whole known frame.
            my, mx = np.nonzero(sample_mask(settings))
            scale_x, scale_y = (xs.max() - xs.min() + 1) / (mx.max() - mx.min() + 1), (ys.max() - ys.min() + 1) / (my.max() - my.min() + 1)
            bounds = [max(0, round(xs.min() - mx.min() * scale_x)), max(0, round(ys.min() - my.min() * scale_y)),
                      min(source_w, round(xs.max() + 1 + (w - mx.max() - 1) * scale_x)), min(source_h, round(ys.max() + 1 + (h - my.max() - 1) * scale_y))]
            x1, y1, x2, y2 = bounds
            source = source[y1:y2, x1:x2]
            if abs(source.shape[1] / source.shape[0] - w / h) > (w / h) * .1:
                problem = "찾은 견본 영역의 가로세로 비율이 참조와 다릅니다. 참조 프레임 전체를 빠짐없이 그리고 바깥을 비워 다시 요청하세요."
    sx, sy = source.shape[1] / w, source.shape[0] / h
    if sx == 1 and sy == 1:
        logical, fit = source, 1.0
    else:
        logical, fit = block_mode(source, sx, 0, sy, 0)
    if problem is None and (sx < 1 or sy < 1):
        problem = "견본 영역이 필요한 칸 수보다 작습니다. 더 큰 표준 캔버스에 참조 섬 전체를 그려 다시 요청하세요."
    if problem is None and fit < .85:
        problem = "견본의 칸 안에 색이 섞여 격자를 읽지 못했습니다. 참조의 칸 배치를 지키고 번짐 없는 픽셀로 다시 요청하세요."
    ok = problem is None and logical.shape[:2] == (h, w)
    return logical, {"blockSize": [sx, sy], "squareSearch": False, "fitScore": round(fit, 4), "gridContrast": 0,
                     "logicalSize": [logical.shape[1], logical.shape[0]], "sourceBounds": bounds, "ok": ok, "problem": problem}


def tileset_source_holes(alpha, mask, inner):
    """Find cutouts at source resolution, then map them to logical cells for the tile diagnostics."""
    expected = np.asarray(mask.resize(alpha.size, Image.Resampling.NEAREST)) > 0
    missing = expected & (np.asarray(alpha) == 0)
    if not missing.any():
        return None
    # A cut into the interior is a defect even if the channel reaches the transparent margin.
    interior = np.asarray(inner.resize(alpha.size, Image.Resampling.NEAREST)) > 0
    # Enclosed holes also count in the edge band where an open contour may be adjusted.
    outside = ImageOps.expand(alpha, border=1)
    ImageDraw.floodfill(outside, (0, 0), 128)
    defects = missing & (interior | (np.asarray(outside)[1:-1, 1:-1] == 0))
    if not defects.any():
        return None
    w, h = mask.size
    ys, xs = np.nonzero(defects)
    cells = np.zeros((h, w), dtype=bool)
    cells[block_index(alpha.height, alpha.height / h, 0)[ys], block_index(alpha.width, alpha.width / w, 0)[xs]] = True
    return cells


def fill_tileset_edge(pixels, frame, mask, painted):
    """Fill missing edge cells with opaque samples from their own block or the nearest painted face cell."""
    holes = mask & ~painted
    if not holes.any():
        return holes
    h, w = mask.shape
    rgba = np.asarray(frame)
    by = block_index(frame.height, frame.height / h, 0)
    bx = block_index(frame.width, frame.width / w, 0)
    ys, xs = np.nonzero((rgba[..., 3] == 255) & holes[by[:, None], bx])
    ids = by[ys] * w + bx[xs]
    counts = np.bincount(ids, minlength=h * w).reshape(h, w)
    sampled = counts > 0
    for channel in range(3):
        sums = np.bincount(ids, weights=rgba[ys, xs, channel], minlength=h * w).reshape(h, w)
        pixels[sampled, channel] = np.floor(sums[sampled] / counts[sampled] + 0.5).astype(np.uint8)

    available = painted & mask
    for y, x in zip(*np.nonzero(holes & ~sampled)):
        for radius in range(1, max(w, h)):
            y0, x0 = max(0, y - radius), max(0, x - radius)
            yy, xx = np.nonzero(available[y0:y + radius + 1, x0:x + radius + 1])
            if yy.size:
                nearest = ((yy + y0 - y) ** 2 + (xx + x0 - x) ** 2).argmin()
                pixels[y, x, :3] = pixels[yy[nearest] + y0, xx[nearest] + x0, :3]
                break
    return holes


def inspect_tileset_diamond(source, settings, recovered_bounds, needs_alignment, logical_alpha):
    """Check the quarter-view face, and normalize nonstandard frames with edge-only differences. logical_alpha is the
    sample read on the reference grid, for telling a misplaced picture from a hole."""
    from tileset_geometry import sample_canvas, sample_mask

    w, h = sample_canvas(settings)
    height, width = source.shape[:2]
    if needs_alignment and width % w == height % h == 0 and width // w == height // h:
        return None, None
    foreground, flat = sample_foreground(source)
    if not flat:
        return None, None
    rgba = source.copy()
    rgba[..., 3] = foreground.astype(np.uint8) * 255
    picture = Image.fromarray(rgba)
    bounds = tuple(recovered_bounds)
    full = (0, 0, width, height)
    # A matching canvas aspect already describes the original frame. Square outputs need the recovered crop.
    frames = [bounds]
    if needs_alignment and bounds != full and abs(width / w - height / h) <= min(width / w, height / h) * SQUARE_TOL:
        frames.insert(0, full)
    mask = sample_mask(settings)
    mask_image = Image.fromarray(mask.astype(np.uint8) * 255)
    one_cell_inner = np.asarray(mask_image.filter(ImageFilter.MinFilter(3))) > 0
    one_cell_budget = math.ceil(math.hypot(w / 2, h / 2))
    edges = [(ys, xs) for ys in (slice(None, h // 2), slice(h // 2, None))
             for xs in (slice(None, w // 2), slice(w // 2, None))]
    # A displaced diagonal on a fractional grid can move by two logical pixels including stair steps.
    inner_image = mask_image.filter(ImageFilter.MinFilter(5))
    inner = np.asarray(inner_image) > 0
    outer = np.asarray(mask_image.filter(ImageFilter.MaxFilter(5))) > 0
    for bounds in frames:
        frame = picture.crop(bounds)
        scale = min(frame.width // w, frame.height // h)
        if needs_alignment and (not scale or frame.size == (w * scale, h * scale)):
            continue
        if needs_alignment:
            pixels = np.array(frame.resize((w, h), Image.Resampling.NEAREST))
            painted = pixels[..., 3] == 255
            if np.any(painted & ~outer):
                continue
            missing = mask & ~painted
            # A raster staircase can use more cells while staying within the one-cell band.
            # Check each diagonal separately so a cut on one side cannot use another's allowance.
            excessive = np.zeros_like(mask)
            sides = []
            for edge, side in zip(edges, ("왼쪽 위", "오른쪽 위", "왼쪽 아래", "오른쪽 아래")):
                if missing[edge].sum() > one_cell_budget and np.any(missing[edge] & one_cell_inner[edge]):
                    excessive[edge] = missing[edge]
                    sides.append(side)
            if excessive.any():
                detail = (f"원본 견본의 {', '.join(sides)} 가장자리가 한 칸 넘게 비었습니다(빈 칸 {int(excessive.sum())}개). "
                          "참조의 면을 불투명하게 채워 디자인을 다시 요청하세요.")
                return None, tileset_alpha_failure(excessive, settings, detail)
            if np.any(inner & ~painted):
                continue
        defects = tileset_source_holes(frame.getchannel("A"), mask_image, inner_image)
        if defects is not None:
            # The holes are counted at the source's resolution: a few pixels in a cell vanish on the logical grid.
            detail = quarter_misfit_detail(logical_alpha, settings) or (
                f"원본 견본의 면 안에 빈 곳이 있습니다(빈 곳이 있는 칸 {int(defects.sum())}개). "
                "참조의 면을 불투명하게 채워 디자인을 다시 요청하세요.")
            return None, tileset_alpha_failure(defects, settings, detail)
        if not needs_alignment:
            return None, None
        holes = fill_tileset_edge(pixels, frame, mask, painted)
        pixels[~mask] = 0
        pixels[..., 3] = np.asarray(mask_image)
        normalized = Image.fromarray(pixels).resize((w * scale, h * scale), Image.Resampling.NEAREST)
        return (normalized, {"bounds": list(bounds), "filledCells": int(holes.sum()),
                             "clippedCells": int((painted & ~mask).sum())}), None
    return None, None


def quarter_misfit(alpha, settings):
    """Where the painted island and variant patch sit against the reference, in logical cells, as words; None when both
    match. Medians over rows and columns, so a hole inside a face does not read as a shift (1차 쿼터뷰: a narrower
    island drawn left of the frame failed as empty cells and was taken for an alpha problem)."""
    from tileset_geometry import canvas, sample_mask
    mask, painted = sample_mask(settings), alpha > 0
    split = canvas(settings)[0]

    def span(line):
        return np.argmax(line), len(line) - 1 - np.argmax(line[::-1])

    def long_lines(m, p):
        # Lines near the tips are a few cells long; one cell there would swing a ratio.
        widths = m.sum(1)
        return [i for i in range(m.shape[0]) if widths[i] * 2 >= widths.max() and p[i].any()]

    def shift(m, p):
        """Median offset of the line centres: the move along the lines, whatever the shape did across them."""
        offsets = [(sum(span(p[i])) - sum(span(m[i]))) / 2 for i in long_lines(m, p)]
        return round(np.median(offsets)) if offsets else None

    def size(m, p, across):
        """Painted span against the reference span, scaled to the whole shape. The move across the lines is undone
        first: a diamond moved down has its widest row lower, so rows at one height differ without any size change."""
        back = np.zeros_like(p)
        if across > 0:
            back[:-across] = p[across:]
        elif across < 0:
            back[-across:] = p[:across]
        else:
            back = p
        ratios = [(span(back[i])[1] - span(back[i])[0] + 1) / (span(m[i])[1] - span(m[i])[0] + 1) - 1
                  for i in long_lines(m, back)]
        extent = np.flatnonzero(m.any(0))
        return round(np.median(ratios) * (extent[-1] - extent[0] + 1)) if ratios else 0

    notes = []
    for name, cols in (("섬", slice(0, split)), ("오른쪽 견본", slice(split, None))):
        m, p = mask[:, cols], painted[:, cols]
        across, down = shift(m, p), shift(m.T, p.T)
        if across is None or down is None:
            continue
        wide, tall = size(m, p, down), size(m.T, p.T, across)
        words = [f"{way[move > 0]} {abs(move)}칸 밀림"
                 for move, way in ((across, ("왼쪽으로", "오른쪽으로")), (down, ("위로", "아래로"))) if abs(move) >= MISFIT_CELLS]
        words += [f"{axis} {abs(diff)}칸 {'넓음' if diff > 0 else '좁음'}"
                  for diff, axis in ((wide, "가로"), (tall, "세로")) if abs(diff) >= MISFIT_CELLS]
        if words:
            notes.append(f"{name}이 참조보다 " + ", ".join(words))
    return " · ".join(notes) or None


def quarter_counts(alpha, settings):
    from tileset_geometry import sample_mask
    mask = sample_mask(settings)
    return f"면 안 빈 칸 {int((mask & (alpha == 0)).sum())}개, 마름모 밖 색 {int((~mask & (alpha > 0)).sum())}개"


def quarter_misfit_detail(alpha, settings):
    """The quarter-view face failure as a misplaced picture with what to do instead, or None when it is not one."""
    from tileset_geometry import sample_mask
    # A picture off the frame both leaves face cells empty and paints outside; a trimmed edge or a hole only empties.
    misfit = quarter_misfit(alpha, settings) if (~sample_mask(settings) & (alpha > 0)).any() else None
    if misfit is None:
        return None
    return (f"섬이나 견본이 참조 틀과 어긋났습니다: {misfit} ({quarter_counts(alpha, settings)}). 투명도 문제가 아닙니다. "
            + MISFIT_ACTION)


def tileset_alpha_failure(missing, settings, detail):
    return {"id": "alpha", "ok": False, "detail": detail, "issues": tileset_alpha_issues(missing, settings)}


def tileset_alpha_issues(missing, settings):
    from tileset_geometry import RULES, island_size, mask_at, position, tile_mask, tile_size

    w, h = tile_size(settings)
    cols, rows = island_size(settings)
    tile = tile_mask(settings)
    indexes = {mask: i for i, mask in enumerate(RULES["layouts"][str(settings["layout"])])}
    affected = set()
    for y in range(rows):
        for x in range(cols):
            px, py = position(settings, x, y)
            if np.any(tile & missing[py:py + h, px:px + w]):
                affected.add(indexes.get(mask_at(settings["layout"], x, y), -1))
    return [{"tile": index} for index in sorted(affected)]


def convert(spec, skeleton, source, offset=None, *, weapon_length=None, pose_angle=None):
    """02 on one design picture without writing anything; run and --preview share it. Always "grid", "logical" (the
    diagnostics) and "failure" ({"message", "cause", "checks"} when 02 stops before its checks, else None); characters
    that reach the palette also get "resample" and "candidates" ({method: picture}); characters, items and props that
    reach the palette get "quality" ({"density" (None but for characters), "clusters"} of the recovered grid); without a
    failure "placed", "size", "checks", "ok", "message" and "cause" (None when ok)."""
    import quality  # quality imports this module
    kind = spec.get("kind", "character")
    colors = spec["criteria"]["palette"]["colors"]
    if kind == "wall":
        from kinds.wall import normalize
        return normalize(source, spec["wall"], colors)
    material, tileset, character = kind == "material", kind == "tileset", kind == "character"
    target = character_height(skeleton) if character else None
    line = darkest(colors) if not (material or tileset) and spec["criteria"]["outline"] == "darkest" else None
    if material or tileset:
        # image_gen leaves 252-253 on opaque pixels: the same threshold as the grid, so only real holes stay empty.
        source = source.copy()
        source[..., 3] = np.where(source[..., 3] >= ALPHA, 255, 0)
    logical, grid = (tileset_grid(source, spec["tileset"]) if tileset else
                     material_grid(source, spec["material"]) if material else
                     detect_grid(source, target) if character else detect_grid(source))
    postprocess = alpha_failure = None
    if tileset and spec["tileset"]["view"] == "quarter" and grid["ok"]:
        from tileset_geometry import alpha_check
        needs_alignment = not alpha_check(logical, spec["tileset"])["ok"]
        postprocess, alpha_failure = inspect_tileset_diamond(source, spec["tileset"], grid["sourceBounds"], needs_alignment, logical[..., 3])
        if postprocess:
            logical, grid = tileset_grid(np.asarray(postprocess[0]), spec["tileset"])
    result = {"grid": grid, "logical": logical, "failure": None}
    if postprocess:
        result["postprocess"] = postprocess

    def failed(message, cause, checks=()):
        return {**result, "failure": {"message": message, "cause": cause, "checks": list(checks)}}

    if tileset and not grid["ok"]:
        detail = grid["problem"] or "견본의 칸 수가 참조와 다릅니다. 참조 섬 전체를 그려 디자인을 다시 요청하세요."
        return failed(detail, "design", [{"id": "grid", "ok": False, "detail": detail}])
    if alpha_failure is not None:
        return failed(alpha_failure["detail"], "design", [alpha_failure])
    if material and not grid["ok"]:
        detail = grid["problem"]
        return failed(detail, "design", [{"id": "grid", "ok": False, "detail": detail}])
    ring = np.concatenate([logical[0, :, 3], logical[-1, :, 3], logical[:, 0, 3], logical[:, -1, 3]])
    if not (material or tileset) and (ring > 0).mean() > 0.5:
        return failed("디자인 배경이 투명하지 않습니다. 디자인을 다시 요청하세요.", "design")
    fig = to_palette(logical, colors)
    if material:
        requested = spec["material"]["tileSize"] * 2
        width, height = grid["logicalSize"]
        if width == height and width > requested:
            fig = reduce_material_sample(fig, requested)
            result["logical"] = fig
            grid.update(logicalSize=[requested, requested], drawnSize=[width, height],
                        notice=f"견본이 {width}×{height}칸으로 그려져 {requested}×{requested}칸으로 줄였습니다")
    if kind in quality.QUALITY_KINDS:
        result["quality"] = {"density": quality.density(target, figure_height(fig)) if character else None,
                             "clusters": quality.clusters(drop_specks(fig))}
    if character:
        candidate, method = character_candidate(fig, spec, skeleton, line)
        actual = figure_height(candidate) if candidate is not None else 0
        result["resample"] = {
            "sourceHeight": figure_height(fig), "targetHeight": target,
            "actualHeight": actual,
            "heightOk": target * (1 - SHORT_MAX) <= actual <= target + HEIGHT_TOL,
            "method": method,
            "mustReview": quality.keep_texts(spec["criteria"]["mustKeep"]),
            "note": "수치 검사는 디자인 보존을 보증하지 않습니다. 원본과 후보의 눈·얼굴·팔다리·윤곽을 1배/4배에서 비교하세요."}
        result["candidates"] = {}
        for method in ("area", "nearest"):
            candidate, _ = character_candidate(fig, spec, skeleton, line, method)
            if candidate is not None:
                result["candidates"][method] = candidate
    placement = PlacementContext(fig, spec, skeleton, line, offset, weapon_length, pose_angle)
    placed, (w, h), shape_check, problem = KIND_PIXELS[kind](placement)
    if problem:
        # Only a material --offset outside a large enough swatch is the tool's input; the rest is the picture.
        small = material and min(fig.shape[:2]) < spec["material"]["tileSize"]
        return failed(problem, "tool" if material and offset is not None and not small else "design")
    if placed is None:
        return failed(f"그림({grid['logicalSize'][0]}×{grid['logicalSize'][1]} 격자)이 캔버스 {w}×{h} 안에 들어가지 않습니다. 격자 진단과 그림 비율을 확인하세요.", "size")
    bad, semi = off_palette(placed, colors), int(((placed[..., 3] > 0) & (placed[..., 3] < 255)).sum())
    tile_alpha = True
    alpha_detail = "빈 곳 없이 불투명하게 채움" if material else f"반투명 픽셀 {semi}개"
    if tileset:
        from tileset_geometry import alpha_check
        alpha = alpha_check(placed, spec["tileset"])
        tile_alpha = alpha["ok"]
        alpha_detail = alpha["detail"]
        if not alpha["ok"]:
            alpha_detail = (quarter_misfit_detail(placed[..., 3], spec["tileset"]) or "견본 면에 빈 칸이 있거나 마름모 밖에 색이 있습니다. "
                            f"참조의 면만 불투명하게 채워 주세요. ({quarter_counts(placed[..., 3], spec['tileset'])})"
                            if spec["tileset"]["view"] == "quarter" else "견본 면에 빈 칸이 있습니다. 참조 프레임 전체를 불투명하게 채워 주세요.")
        elif postprocess:
            adjustments = postprocess[1]
            alpha_detail += f" (가장자리 {adjustments['filledCells']}칸 채움, {adjustments['clippedCells']}칸 잘라냄)"
    sb = grid["blockSize"]
    # A grid found far too coarse makes a tiny figure that is then blown up: eyes and crowns vanish (2026-11-22 spider:
    # 11.1 px blocks on a 3.5 px drawing, 23 rows stretched to 74). The real grid is never this far off the asked height.
    coarse = character and figure_height(fig) < COARSE_SHARE * target
    grid_detail = f"격자 {sb[0]}×{sb[1]}px, 맞음 {grid['fitScore']}" + (" (정사각 격자로 다시 찾음)" if grid["squareSearch"] else "")
    if material and "notice" in grid:
        grid_detail = grid["notice"]
    if coarse:
        grid_detail = (f"격자를 너무 크게 잡은 것 같습니다: {sb[0]}px 칸으로 키 {figure_height(fig)}칸이 되어 기준 {target}칸까지 "
                       f"{target / max(1, figure_height(fig)):.1f}배 키워야 합니다(대비 {grid['gridContrast']}). 디자인의 실제 칸 크기를 확인하세요.")
    checks = [
        {"id": "size", "ok": placed.shape[:2] == (h, w), "detail": f"{placed.shape[1]}×{placed.shape[0]}"},
        {"id": "palette", "ok": bad == 0, "detail": f"팔레트 밖 색 {bad}개"},
        {"id": "alpha", "ok": bool((placed[..., 3] == 255).all() and (source[..., 3] == 255).all()) if material else tile_alpha if tileset else semi == 0,
         "detail": alpha_detail},
        shape_check,
        {"id": "grid", "ok": grid["ok"] if material or tileset else bool(fig[..., 3].any()) and not coarse if character else grid["gridContrast"] > 0,
         "detail": grid_detail},
    ]
    if "quality" in result:
        checks += quality.pixel_checks(placed, spec, result["quality"], skeleton if character else None)
    ok = all(c["ok"] for c in checks)
    message = cause = None
    if not ok:
        first = next(c["detail"] for c in checks if not c["ok"]) if tileset else "검사를 통과하지 못했습니다."
        message = (shape_check["detail"] + " 캔버스 안의 비교 후보를 저장했습니다. 크기 기준과 비율을 확인하세요."
                   if character and not shape_check["ok"] else first + ("" if first.endswith(MISFIT_ACTION) else " 디자인을 다시 요청하세요."))
        bad_ids = {c["id"] for c in checks if not c["ok"]}
        # A material or tileset sample has its size from the design's grid: its fits failing is the design's.
        cause = ("design" if bad_ids & {"grid", "alpha"} or (material or tileset) and "fits" in bad_ids else
                 "size" if bad_ids & {"height", "fits"} else "tool")
    return {**result, "placed": placed, "size": (w, h), "checks": checks, "ok": ok, "message": message, "cause": cause}


def save_tileset_postprocess(d, path, source_size, source_hash, postprocess, command_args):
    """Write a new PNG unless the last recorded output still matches the generated bytes."""
    normalized, adjustments = postprocess
    record = path.with_suffix(".postprocess.json")
    try:
        previous = json.loads((d / record).read_text(encoding="utf-8"))
    except (FileNotFoundError, ValueError):
        previous = None
    previous_output = previous.get("output") if isinstance(previous, dict) else None
    png = BytesIO()
    normalized.save(png, format="PNG")
    data = png.getbuffer()
    digest = hashlib.sha256(data).hexdigest()
    for n in count(1):
        output = path.with_suffix(".normalized.png" if n == 1 else f".normalized-{n}.png")
        target = d / output
        try:
            with target.open("xb") as file:
                file.write(data)
        except FileExistsError:
            if (not isinstance(previous_output, dict) or previous_output.get("file") != output.as_posix()
                    or previous_output.get("sha256") != digest or not target.is_file() or status.sha256(target) != digest):
                continue
        break
    metadata = {
        "source": {"file": path.as_posix(), "sha256": source_hash, "size": list(source_size)},
        "output": {"file": output.as_posix(), "sha256": digest, "size": list(normalized.size)},
        "command": shlex.join(["python3", "tools/map/pixel.py" if Path(sys.argv[0]).parent.name == "map" else "tools/make/pixel.py", str(d.resolve()), *command_args]),
        **adjustments,
    }
    status.write_json_atomic(d / record, metadata)
    return record, metadata


def preview_map_box(d, path, source_hash, size):
    try:
        report = json.loads((d / path.with_suffix(".preview.json")).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    if not isinstance(report, dict) or report.get("version") != 1 or report.get("ok") is not True or report.get("fits") is not True:
        return None
    boundary = report.get("mapBoundary")
    if (not isinstance(boundary, dict) or boundary.get("size") != size
            or boundary.get("source") != {"file": path.as_posix(), "sha256": source_hash}
            or boundary.get("method") not in ("rim", "front", "manual")):
        return None
    return boundary.get("box")


def run(d, offset=None, box=None, touch_outline=None):
    d = Path(d)
    manifest, spec, skeleton, st, decisions = status.load(d)
    if touch_outline is not None:
        rec = st["steps"]["02-pixel"]
        pending = {decision["id"] for decision in decisions} - {i for step in st["steps"].values() for i in step["handled"]}
        if (spec.get("kind") != "wall" or rec["state"] != "failed" or rec["attempt"] != touch_outline
                or st["steps"]["01-design"]["state"] != "done" or st["steps"]["03-clean"]["state"] != "pending"
                or not rec.get("inputs") or status.changed_inputs(d, rec) or pending):
            raise status.Stop("지금 결과는 손질로 넘길 수 없습니다. 픽셀 그림을 다시 열어 확인하세요.")
    if box is not None and spec.get("kind") != "map":
        print("--box는 맵의 마름모 영역에만 씁니다.")
        return 1
    if touch_outline is None:
        status.start(d, STEP)
    design = st["steps"]["01-design"]["outputs"]
    if not design:
        if touch_outline is not None:
            raise status.Stop("고른 디자인이 없습니다.")
        status.finish(d, STEP, "failed", message="고른 디자인이 없습니다. 디자인을 다시 요청하세요.", cause="design")
        return 1
    colors = spec["criteria"]["palette"]["colors"]
    path = Path(design[0]["file"])
    source, source_hash = load_design(d / path, spec.get("kind"))
    if spec.get("kind") == "map":
        from map_geometry import colour_map
        from map_terrain import (TERRAIN, classified, colour_edits, overwrite_note, painted,
                                 retain_terrains, saved_classification, update_painted)
        tile_hashes = {}
        previous_message = st["steps"][STEP]["message"] or ""
        previous_notice = previous_message if previous_message.startswith("먼저 저장한 지형을 덮어쓴 ") else None
        try:
            saved = saved_classification(d, st["manifestSha256"])
            saved_box = preview_map_box(d, path, source_hash, spec["map"]["size"]) if box is None and spec["map"]["view"] == "quarter" else None
            if saved_box is not None:
                try:
                    image, boundary = colour_map(source, spec["map"], colors, saved_box)
                except ValueError:
                    saved_box = None
            if saved_box is None:
                image, boundary = colour_map(source, spec["map"], colors, box)
            active_spec = spec
            if saved:
                active_spec = {**spec, "map": {**spec["map"], "tilesets": [saved["classifiedTileset"]]}}
            data = classified(d, active_spec, image=image, tile_hashes=tile_hashes, source=source,
                              box=boundary["box"] if boundary else None)
            if saved:
                data["terrains"] = retain_terrains(data["terrains"], saved["terrains"])
                for key in ("classifiedTileset", "classifiedRequest", "terrainReviewSettings", "designBackground"):
                    if key in saved:
                        data[key] = saved[key]
            if boundary is not None:
                data["designBox"] = [*boundary["box"], source.shape[1], source.shape[0]]
        except status.Stop as e:
            status.finish(d, STEP, "failed", message=str(e), cause="tool")
            return 1
        except (ValueError, OSError) as e:
            status.finish(d, STEP, "failed", checks=[{"id": "grid", "ok": False, "detail": str(e)}], message=str(e), cause="design")
            return 1
        out = d / STEP
        out.mkdir(exist_ok=True)

        def build(snapshot):
            edits, overwritten = snapshot
            return {**painted(data, edits), "edits": edits}, overwrite_note(len(overwritten))

        try:
            notice = update_painted(d, d / TERRAIN, lambda: colour_edits(d, spec, data["terrains"]), build)
        except (OSError, status.Stop) as e:
            status.finish(d, STEP, "failed", message=str(e), cause="tool")
            return 1
        image.save(out / "pixel.png")
        image.resize((image.width * 4, image.height * 4), Image.Resampling.NEAREST).save(out / "pixel-4x.png")
        status.finish(d, STEP, "needs_review", outputs=[{"file": "02-pixel/pixel.png", "label": "칸 색상표"},
                      {"file": "02-pixel/pixel-4x.png", "label": "칸 색상표 4배"}, {"file": TERRAIN, "label": "지형 칸"}],
                      message=" · ".join(dict.fromkeys(filter(None, ("고른 디자인과 지형 칸을 비교하고 칸 색상표를 확정하세요.", previous_notice, notice)))),
                      input_hashes={str(path): source_hash, **tile_hashes},
                      checks=[{"id": "fits", "ok": True, "detail": f"{image.width}×{image.height} · 타일 한 칸당 색 하나"},
                              {"id": "palette", "ok": True, "detail": "팔레트 색으로 변환 · 빈 칸 없음"}])
        return 0
    weapon_length = weapon_target_length(d, spec, manifest)
    r = convert(spec, skeleton, source, offset, weapon_length=weapon_length)
    if touch_outline is not None and not r.get("repairable"):
        raise status.Stop("손질로 넘길 수 없는 문제가 있습니다. 디자인을 다시 요청하세요.")
    out = d / STEP
    out.mkdir(exist_ok=True)
    # Keep diagnostics even when placement fails. These never alter the selected design or skeleton.
    if "postprocess" in r:
        args = ["--offset", *map(str, offset)] if offset is not None else []
        with (d / path.parent / ".preview.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            _, metadata = save_tileset_postprocess(d, path, source.shape[1::-1], source_hash, r["postprocess"], args)
        r["grid"]["postprocess"] = metadata
    if weapon_length is not None:
        r["grid"]["weaponTargetLength"] = weapon_length
    status.write_json_atomic(out / "grid.json", r["grid"])
    Image.fromarray(r["logical"]).save(out / "recovered.png")
    if "resample" in r:
        status.write_json_atomic(out / "resample.json", r["resample"])
        for method, candidate in r["candidates"].items():
            Image.fromarray(candidate).save(out / f"candidate-{method}.png")
            Image.fromarray(candidate).resize((candidate.shape[1] * 4, candidate.shape[0] * 4), Image.Resampling.NEAREST).save(out / f"candidate-{method}-4x.png")
    if r["failure"]:
        f = r["failure"]
        status.finish(d, STEP, "failed", [{"file": f"{STEP}/recovered.png", "label": "검사에 떨어진 픽셀 그림"}],
                      checks=f["checks"], message=f["message"], cause=f["cause"])
        return 1
    placed, (w, h) = r["placed"], r["size"]
    Image.fromarray(placed).save(out / "pixel.png")
    Image.fromarray(placed).resize((w * 4, h * 4), Image.NEAREST).save(out / "pixel-4x.png")
    outputs = [{"file": f"{STEP}/pixel.png", "label": "픽셀 그림"}]
    if r.get("outline") is not None:
        Image.fromarray(r["outline"]).save(out / "wall-outline.png")
        outputs.append({"file": f"{STEP}/wall-outline.png", "label": "윤곽이 다른 칸"})
    checks = r["checks"]
    if r.get("repairable") and touch_outline is None:
        checks = [*checks, {"id": "wallTouch", "ok": True, "detail": "표시된 조각을 손질로 넘길 수 있음"}]
    if touch_outline is not None:
        note = " ".join(check["detail"] for check in checks if check["id"] in ("wallWidth", "wallOutline"))
        checks = [check for check in checks if check["ok"]]
        checks.append({"id": "wallTouch", "ok": True, "detail": note})
    completed = r["ok"] or touch_outline is not None
    input_hashes = {str(path): source_hash} if spec.get("kind") == "wall" else None
    if completed and spec.get("kind") == "material" and uses_swatch(spec["material"]):
        size = spec["material"]["tileSize"]
        if (w, h) == (size, size) and min(r["logical"].shape[:2]) >= size * 2:
            input_hashes = {str(path): source_hash, SWATCH: status.sha256(d / SWATCH)}
    status.finish(d, STEP, "done" if completed else "failed", outputs, [], checks,
                  "사용자가 조각 손질을 선택했습니다. " + note if touch_outline is not None else r["message"],
                  cause=None if completed else r["cause"],
                  extra_inputs=[WEAPON_LENGTH_FILE] if weapon_length is not None else [],
                  input_hashes=input_hashes)
    if not completed:
        return 1
    if "03-clean" not in st["steps"]:
        return 0
    import clean  # 03 runs right after a successful 02 (clean imports this module, so not at the top)
    return clean.run(d)


def preview(d, candidate, box=None):
    """Dry run of 02 on one design candidate, without advancing status."""
    d = Path(d)
    path = Path(candidate)
    if path.is_absolute() or ".." in path.parts or path.suffix != ".png" or not (d / path).is_file():
        print(f"후보는 에셋 폴더 안의 PNG를 상대 경로로 적습니다: {candidate}")
        return 1
    try:
        manifest, spec, skeleton, _, _ = status.load(d)
    except status.Stop as e:
        print(e)
        return 1
    print(json.dumps(preview_report(d, path, manifest, spec, skeleton, box), ensure_ascii=False))
    return 0


def preview_report(d, path, manifest, spec, skeleton, box=None):
    source, source_hash = load_design(d / path, spec.get("kind"))
    target = character_height(skeleton) if skeleton else None
    report = {"version": 1, "ok": False, "height": None, "targetHeight": target, "block": None, "fits": False, "problems": [],
              "density": None, "clusters": None}
    if spec.get("kind") == "map":
        from map_geometry import colour_map
        try:
            _, boundary = colour_map(source, spec["map"], spec["criteria"]["palette"]["colors"], box)
            report.update(ok=True, fits=True)
            if boundary is not None:
                report["mapBoundary"] = {**boundary, "size": spec["map"]["size"],
                                         "source": {"file": path.as_posix(), "sha256": source_hash}}
        except ValueError as e:
            report["problems"] = [str(e)]
    else:
        r = convert(spec, skeleton, source, weapon_length=weapon_target_length(d, spec, manifest))
        report["block"] = [round(float(v), 2) for v in r["grid"]["blockSize"]]
        if spec.get("kind") == "material":
            grid = r["grid"]
            report.update(logicalSize=grid["logicalSize"], fitScore=grid["fitScore"])
            for key in ("drawnSize", "notice", "bestAttempt"):
                if key in grid:
                    report[key] = grid[key]
        if "quality" in r:
            report.update(r["quality"])
        if r["failure"]:
            report["problems"] = [r["failure"]["message"]]
        else:
            size_ids = ("size", "height", "fits")
            feet = next((c for c in r["checks"] if c["id"] == "feet"), None)
            # a design short of feet is shown under the candidate before it is picked (the app lists problems)
            report.update(ok=r["ok"], fits=all(c["ok"] for c in r["checks"] if c["id"] in size_ids),
                          height=figure_height(r["placed"]) if target else None,
                          problems=[c["detail"] for c in r["checks"] if not c["ok"] or c.get("severity") == "warning" and c["id"] == "feet"])
            if feet:
                report["feet"] = {"expected": feet["expected"], "seen": feet["seen"], "warning": feet["severity"] == "warning"}
        if spec.get("kind") == "wall":
            outline = d / path.with_suffix(".outline.png")
            if r.get("outline") is None:
                outline.unlink(missing_ok=True)
                if r.get("repairable"):
                    report["wallOutline"] = {"repairable": True}
            else:
                Image.fromarray(r["outline"]).save(outline)
                report["wallOutline"] = {"file": path.with_suffix(".outline.png").as_posix(), "repairable": r["repairable"]}
        if spec.get("kind") in ("material", "tileset"):
            checks = r["failure"]["checks"] if r["failure"] else r["checks"]
            if spec.get("kind") == "material" and not checks and r["failure"]:
                checks = [{"id": "preview", "ok": False, "detail": r["failure"]["message"]}]
            report["checks"] = [{**check, "candidate": path.as_posix()} for check in checks]
        if spec.get("kind") == "tileset":
            for check in report["checks"]:
                if check["id"] == "alpha" and not check["ok"] and "issues" not in check:
                    issues = tileset_alpha_issues(r["logical"][..., 3] < ALPHA, spec["tileset"])
                    if issues:
                        check["issues"] = issues
    report_file = d / path.with_suffix(".preview.json")
    if spec.get("kind") == "tileset":
        with (d / path.parent / ".preview.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            if "postprocess" in r:
                args = ["--preview", path.as_posix()]
                record, _ = save_tileset_postprocess(d, path, source.shape[1::-1], source_hash, r["postprocess"], args)
                report["postprocess"] = record.as_posix()
            status.write_json_atomic(report_file, report)
            if path.parent == Path("01-design"):
                checks_file = d / path.parent / "checks.json"
                old = json.loads(checks_file.read_text(encoding="utf-8")) if checks_file.exists() else []
                status.write_json_atomic(checks_file, [c for c in old if c.get("candidate") != path.as_posix()] + report["checks"])
    else:
        status.write_json_atomic(report_file, report)
    return report


def checked_preview(d, path, manifest, spec, skeleton):
    """preview_report, or a failed report when the picture cannot be read: one broken file must not stop the others."""
    try:
        return preview_report(d, path, manifest, spec, skeleton)
    except (OSError, ValueError) as error:
        detail = f"그림 파일을 읽을 수 없습니다: {error}"
        return {"ok": False, "fits": False, "problems": [detail],
                "checks": [{"id": "preview", "ok": False, "detail": detail, "candidate": path.as_posix()}]}


def recheck_design(d, attempt):
    """A failed material or tileset design's current candidates against today's checks, without drawing again."""
    with lock_dir(d):
        manifest, spec, skeleton, progress, decisions = status.load(d)
        step = "01-design"
        record = progress["steps"][step]
        handled = {ident for rec in progress["steps"].values() for ident in rec["handled"]}
        kind = spec.get("kind")
        if (kind not in ("material", "tileset") or record["state"] != "failed" or record["attempt"] != attempt
                or any(dec["id"] not in handled for dec in decisions)):
            raise status.Stop("현재 후보를 다시 검사할 수 없습니다. 디자인 화면을 다시 열어 확인하세요.")
        paths = sorted((path.relative_to(d) for path in (d / step).glob("design-v*.png")
                        if re.fullmatch(r"design-v[1-9][0-9]*\.png", path.name) and not path.is_symlink() and path.is_file()),
                       key=lambda path: int(path.stem.removeprefix("design-v")))
        if not paths:
            raise status.Stop("이번 시도에 다시 검사할 후보 그림이 없습니다.")
        # The agent's judgement by eye is not rerun here: its exclusions stay and keep those candidates off the list.
        checks_file = d / step / "checks.json"
        names = {path.as_posix() for path in paths}
        old = json.loads(checks_file.read_text(encoding="utf-8")) if checks_file.exists() else []
        judged = [check for check in old if isinstance(check, dict) and check.get("id") == "visualExclusion"
                  and check.get("candidate") in names]
        excluded = {check["candidate"] for check in judged}
        reports = [checked_preview(d, path, manifest, spec, skeleton) for path in paths]
        checks = [check for report in reports for check in report["checks"]] + judged
        status.write_json_atomic(checks_file, checks)
        automatic = [path.as_posix() for path, report in zip(paths, reports) if report["ok"] and report["fits"]]
        passed = [path for path in automatic if path not in excluded]
        if passed:
            # The agent's tileset finish carries checks.json too (steps/01-design.md).
            status.finish(d, step, "needs_review", candidates=passed, checks=checks if kind == "tileset" else ())
            return f"후보 {len(passed)}장 통과. 계속할 후보를 고르세요."
        if automatic:
            return f"자동 검사를 통과한 후보 {len(automatic)}장은 그림 판단으로 제외돼 있습니다. 후보의 「이대로 쓰기」로 직접 고를 수 있습니다."
        if kind == "tileset":
            return f"통과한 후보가 없습니다. {next(problem for report in reports for problem in report['problems'])}"
        read = [report.get("bestAttempt", report) for report in reports if "fitScore" in report.get("bestAttempt", report)]
        if not read:
            return f"통과한 후보가 없습니다. {reports[0]['problems'][0]}"
        best = max(read, key=lambda match: match["fitScore"])
        width, height = best.get("drawnSize", best["logicalSize"])
        return f"통과한 후보가 없습니다. 가장 잘 맞은 격자 {width}×{height}칸 · 칸 안 색 일치 {best['fitScore']:.2%}."


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("char_dir", type=Path)
    ap.add_argument("--offset", nargs=2, type=int, metavar=("X", "Y"), help="재질의 논리 격자에서 잘라낼 타일의 왼쪽 위 위치")
    ap.add_argument("--box", nargs=4, type=int, metavar=("X", "Y", "W", "H"), help="맵 컨셉에서 마름모를 감싸는 상자 (원본 픽셀)")
    ap.add_argument("--preview", metavar="CANDIDATE", help="디자인 후보 하나로 02를 미리 해 보고 <후보>.preview.json을 씁니다 (상태·02-pixel 그대로)")
    ap.add_argument("--recheck-design", type=int, metavar="ATTEMPT", help="실패한 재질·타일셋 디자인의 현재 후보를 다시 검사합니다.")
    ap.add_argument("--touch-outline", type=int, metavar="ATTEMPT", help="앱에서 고른 벽 윤곽 손질을 진행합니다.")
    args = ap.parse_args()
    if args.touch_outline is not None:
        try:
            with lock_dir(args.char_dir):
                sys.exit(run(args.char_dir, touch_outline=args.touch_outline))
        except (OSError, status.Stop) as error:
            sys.exit(str(error))
    if args.preview:
        sys.exit(preview(args.char_dir, args.preview, args.box))
    if args.recheck_design is not None:
        try:
            print(recheck_design(args.char_dir, args.recheck_design))
        except (OSError, ValueError, status.Stop) as error:
            sys.exit(str(error))
        sys.exit(0)
    sys.exit(run(args.char_dir, args.offset, args.box))
