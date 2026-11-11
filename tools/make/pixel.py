"""02 픽셀로 옮기기: the design picked in 01 -> logical pixels on a character or item canvas.

  python3 tools/make/pixel.py <char_dir>      writes 02-pixel/pixel.png (+ pixel-4x.png) and the 02 status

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
   legs centred under the root joint. It must keep a 1 px transparent ring.
5. Items have no skeleton or height test. Drop specks first, remove least-cost lines on the longer axis until
   the figure fits (transpose wide figures), then centre it with a 1 px ring. Small figures are never enlarged.
"""
import argparse
import sys
from pathlib import Path

import numpy as np
from PIL import Image

import status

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
THIN_SLACK = 2        # lines removed so far may run this far ahead of or behind an even schedule
SMALL_PIECE = 6       # a same-colour piece this small (eye, rivet, tusk) is detail the thinning keeps
GUARD_C = 0.045       # OKLab chroma below which a source colour is grey
GUARD_K, GUARD_MARGIN = 4.0, 0.02
GAP_DE = 0.1          # OKLab distance from the outline colour beyond which an edge pixel leaves the outer line open
N4 = ((-1, 0), (1, 0), (0, -1), (0, 1))
N8 = tuple((dy, dx) for dy in (-1, 0, 1) for dx in (-1, 0, 1) if dy or dx)


def load_rgba(path):
    return np.array(Image.open(path).convert("RGBA"))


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


def best_of(trials):
    return max(trials, key=lambda t: (round(t["contrast"], 9), -t["sx"] - t["sy"]))


def detect_grid(a, target_height=None):
    ex, ey = edge_profile(a, 1), edge_profile(a, 0)
    cx, cy = spectral_periods(ex), spectral_periods(ey)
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


def colour_keys(img):
    """One int per pixel for its colour, -1 where transparent."""
    k = (img[..., 0].astype(np.int64) << 16) | (img[..., 1].astype(np.int64) << 8) | img[..., 2]
    return np.where(img[..., 3] > 0, k, -1)


def colour_pieces(img, conn):
    """Same-colour connected pieces of opaque pixels (conn = N4 or N8) as lists of (y, x)."""
    k = colour_keys(img)
    h, w = k.shape
    seen = k < 0
    out = []
    for y0, x0 in zip(*np.nonzero(~seen)):
        if seen[y0, x0]:
            continue
        stack, piece = [(y0, x0)], []
        seen[y0, x0] = True
        while stack:
            y, x = stack.pop()
            piece.append((int(y), int(x)))
            for dy, dx in conn:
                yy, xx = y + dy, x + dx
                if 0 <= yy < h and 0 <= xx < w and not seen[yy, xx] and k[yy, xx] == k[y, x]:
                    seen[yy, xx] = True
                    stack.append((yy, xx))
        out.append(piece)
    return out


def components(mask):
    """8-connected pieces of a boolean mask as lists of (y, x)."""
    h, w = mask.shape
    seen = np.zeros_like(mask)
    out = []
    for y0, x0 in zip(*np.nonzero(mask)):
        if seen[y0, x0]:
            continue
        stack, piece = [(y0, x0)], []
        seen[y0, x0] = True
        while stack:
            y, x = stack.pop()
            piece.append((y, x))
            for yy in (y - 1, y, y + 1):
                for xx in (x - 1, x, x + 1):
                    if 0 <= yy < h and 0 <= xx < w and mask[yy, xx] and not seen[yy, xx]:
                        seen[yy, xx] = True
                        stack.append((yy, xx))
        out.append(piece)
    return out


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


def place(fig, canvas, ground_y, root_x):
    """Figure on a transparent canvas: lowest row on ground_y, lower half's mean x on root_x. None if it does not fit
    inside the 1 px transparent ring."""
    w, h = canvas
    fig = drop_specks(fig)
    ys, xs = np.nonzero(fig[..., 3])
    if len(ys) == 0:
        return None
    crop = fig[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    fh, fw = crop.shape[:2]
    low = np.nonzero(crop[fh // 2:, :, 3])[1]
    x0 = int(round(root_x - low.mean()))
    y0 = ground_y - fh + 1
    if x0 < 1 or y0 < 1 or x0 + fw > w - 1 or ground_y > h - 2:
        return None
    out = np.zeros((h, w, 4), np.uint8)
    out[y0:y0 + fh, x0:x0 + fw] = crop
    return out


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


def place_item(fig, size, line=None):
    """Drop specks, remove low-cost lines on the long axis, then center without enlarging."""
    fig = drop_specks(fig)
    ys, xs = np.nonzero(fig[..., 3])
    if len(ys) == 0:
        return None
    crop = fig[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    while max(crop.shape[:2]) > size - 2:
        landscape = crop.shape[1] > crop.shape[0]
        upright = crop.transpose(1, 0, 2) if landscape else crop
        # choose_lines never removes neighbours: reduce very large designs in several passes.
        want = max(size - 2, (upright.shape[0] + 1) // 2 + 1)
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


def resize_character(fig, want, line, method="area"):
    """Small corrections remove repeated lines; large ones resample without a DP deletion limit."""
    fig = drop_specks(fig)
    ys, xs = np.nonzero(fig[..., 3])
    if not len(ys):
        return fig, "empty"
    crop = fig[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    h, w = crop.shape[:2]
    if want * (1 - SHORT_MAX) <= h <= want + HEIGHT_TOL:
        return fig, "unchanged"
    if want < h <= want * (1 + FIT_MAX):
        return shrink(fig, want, line), "line-removal"
    width = max(1, round(w * want / h))
    if h < want or method == "nearest":
        return np.array(Image.fromarray(crop).resize((width, want), Image.Resampling.NEAREST)), "nearest"
    return block_mode(crop, w / width, 0, h / want, 0)[0], "area"


def character_pixels(fig, spec, skeleton, line):
    drawn, want = figure_height(fig), skeleton["height"]
    canvas = skeleton["canvas"]
    if drawn == 0:
        return None, canvas, None, "변환한 그림이 비었습니다. 투명도와 격자 진단을 확인하세요."
    placed, method = character_candidate(fig, spec, skeleton, line)
    tall = figure_height(placed) if placed is not None else 0
    check = {"id": "height", "ok": want * (1 - SHORT_MAX) <= tall <= want + HEIGHT_TOL,
             "detail": f"키 {tall}px (기준 {want}px), 변환 전 {drawn}칸 · {method}. 눈·발톱·윤곽은 손질에서 확인"}
    return placed, canvas, check, None


def character_candidate(fig, spec, skeleton, line, method="area"):
    """Preserve proportions. A canvas-limited candidate still has to pass the original height check."""
    colors = spec["criteria"]["palette"]["colors"]
    resized, used = resize_character(fig, skeleton["height"], line, method)
    placed = place(to_palette(resized, colors), skeleton["canvas"], skeleton["ground_y"], skeleton["bones"][0]["pivot"][0])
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
        placed = place(to_palette(resized, colors), skeleton["canvas"], skeleton["ground_y"], skeleton["bones"][0]["pivot"][0])
        if placed is not None:
            return placed, used + " / canvas-fit"
        height -= 1
    return None, used + " / canvas-fit"


def item_pixels(fig, spec, skeleton, line):
    size = spec["item"]["size"]
    placed = place_item(fig, size, line)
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


def prop_pixels(fig, spec, skeleton, line):
    from prop_geometry import canvas
    placed = place_prop(fig, spec["prop"], line)
    return placed, canvas(spec["prop"]), prop_fits_check(placed, spec["prop"]) if placed is not None else None, None


def material_pixels(fig, spec, skeleton, line, offset=None):
    from material_geometry import fits_check, seam_scores
    settings = spec["material"]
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
    def contrast(tile):
        rgb = tile[..., :3].astype(float)
        return float((np.abs(np.diff(rgb, axis=0)).mean() + np.abs(np.diff(rgb, axis=1)).mean()) / 2)
    target = contrast(fig)
    candidates = [fig[y:y + size, x:x + size] for y in range(h - size + 1) for x in range(w - size + 1)]
    # A blank corner is not representative of a textured swatch, even with a perfect wrap score.
    detailed = [tile for tile in candidates if contrast(tile) >= target * 0.5]
    def score(tile):
        seam = max(edge["score"] for edge in seam_scores(tile, settings["repeat"]))
        return round(seam, 6), abs(contrast(tile) - target)
    tile = min(detailed or candidates, key=score).copy()
    return tile, (size, size), fits_check(tile, settings), None


def tileset_pixels(fig, spec, skeleton, line):
    from tileset_geometry import canvas, fits_check
    return fig, canvas(spec["tileset"]), fits_check(fig, spec["tileset"]), None


KIND_PIXELS = {"character": character_pixels, "item": item_pixels, "prop": prop_pixels, "material": material_pixels, "tileset": tileset_pixels}


def material_grid(source, settings):
    """The request owns the grid: a two-tile swatch, or an already logical tile/variant row."""
    size = settings["tileSize"]
    h, w = source.shape[:2]
    exact = (h, w) in ((size, size), (size * 2, size * 2), (size, size * settings["variants"]))
    if exact:
        logical, fit, sx, sy = source, 1.0, 1.0, 1.0
    else:
        sx, sy = w / (size * 2), h / (size * 2)
        logical, fit = block_mode(source, sx, 0, sy, 0)
    ok = exact or (sx >= 1 and sy >= 1 and abs(sx - sy) <= min(sx, sy) * SQUARE_TOL and fit >= 0.85)
    grid = {"blockSize": [sx, sy], "squareSearch": False, "fitScore": round(fit, 4), "gridContrast": 0,
            "logicalSize": [logical.shape[1], logical.shape[0]], "ok": ok}
    return logical, grid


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
    from tileset_geometry import canvas, sample_mask
    w, h = canvas(settings)
    source_h, source_w = source.shape[:2]
    bounds = [0, 0, source_w, source_h]
    problem = None
    foreground = source[..., 3] > 127
    if not foreground.all() or abs(source_w / source_h - w / h) > (w / h) * SQUARE_TOL:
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


def run(d, offset=None, box=None):
    d = Path(d)
    _, spec, skeleton, st, _ = status.load(d)
    if box is not None and spec.get("kind") != "map":
        print("--box는 맵의 마름모 영역에만 씁니다.")
        return 1
    status.start(d, STEP)
    design = st["steps"]["01-design"]["outputs"]
    if not design:
        status.finish(d, STEP, "failed", message="고른 디자인이 없습니다. 디자인을 다시 요청하세요.")
        return 1
    colors = spec["criteria"]["palette"]["colors"]
    material = spec.get("kind") == "material"
    tileset = spec.get("kind") == "tileset"
    line = darkest(colors) if not (material or tileset) and spec["criteria"]["outline"] == "darkest" else None
    source = load_rgba(d / design[0]["file"])
    if spec.get("kind") == "map":
        from map_geometry import colour_map
        try:
            image = colour_map(source, spec["map"], colors, box)
        except ValueError as e:
            status.finish(d, STEP, "failed", checks=[{"id": "grid", "ok": False, "detail": str(e)}], message=str(e))
            return 1
        out = d / STEP
        out.mkdir(exist_ok=True)
        image.save(out / "pixel.png")
        image.resize((image.width * 4, image.height * 4), Image.Resampling.NEAREST).save(out / "pixel-4x.png")
        status.finish(d, STEP, "done", outputs=[{"file": "02-pixel/pixel.png", "label": "칸 색상표"}, {"file": "02-pixel/pixel-4x.png", "label": "칸 색상표 4배"}],
                      checks=[{"id": "fits", "ok": True, "detail": f"{image.width}×{image.height} · 타일 한 칸당 색 하나"},
                              {"id": "palette", "ok": True, "detail": "팔레트 색으로 변환 · 빈 칸 없음"}])
        return 0
    character = spec.get("kind", "character") == "character"
    logical, grid = (tileset_grid(source, spec["tileset"]) if tileset else
                     material_grid(source, spec["material"]) if material else
                     detect_grid(source, skeleton["height"]) if character else detect_grid(source))
    out = d / STEP
    out.mkdir(exist_ok=True)
    # Keep diagnostics even when placement fails. These never alter the selected design or skeleton.
    status.write_json_atomic(out / "grid.json", grid)
    Image.fromarray(logical).save(out / "recovered.png")
    if tileset:
        if not grid["ok"]:
            detail = grid["problem"] or "견본의 칸 수가 참조와 다릅니다. 참조 섬 전체를 그려 디자인을 다시 요청하세요."
            status.finish(d, STEP, "failed", checks=[{"id": "grid", "ok": False, "detail": detail}], message=detail)
            return 1
    if material and not grid["ok"]:
        detail = f"정한 {spec['material']['tileSize'] * 2}×{spec['material']['tileSize'] * 2}칸 격자와 맞지 않습니다 (칸 안의 색 일치 {grid['fitScore']:.0%}). 디자인의 칸 크기를 맞춰 다시 요청하세요."
        status.finish(d, STEP, "failed", checks=[{"id": "grid", "ok": False, "detail": detail}], message=detail)
        return 1
    ring = np.concatenate([logical[0, :, 3], logical[-1, :, 3], logical[:, 0, 3], logical[:, -1, 3]])
    if not (material or tileset) and (ring > 0).mean() > 0.5:
        status.finish(d, STEP, "failed", message="디자인 배경이 투명하지 않습니다. 디자인을 다시 요청하세요.")
        return 1
    fig = to_palette(logical, colors)
    if character:
        candidate, method = character_candidate(fig, spec, skeleton, line)
        actual = figure_height(candidate) if candidate is not None else 0
        status.write_json_atomic(out / "resample.json", {
            "sourceHeight": figure_height(fig), "targetHeight": skeleton["height"],
            "actualHeight": actual,
            "heightOk": skeleton["height"] * (1 - SHORT_MAX) <= actual <= skeleton["height"] + HEIGHT_TOL,
            "method": method,
            "mustReview": spec["criteria"]["mustKeep"],
            "note": "수치 검사는 디자인 보존을 보증하지 않습니다. 원본과 후보의 눈·얼굴·팔다리·윤곽을 1배/4배에서 비교하세요."})
        for method in ("area", "nearest"):
            candidate, _ = character_candidate(fig, spec, skeleton, line, method)
            if candidate is not None:
                Image.fromarray(candidate).save(out / f"candidate-{method}.png")
                Image.fromarray(candidate).resize((candidate.shape[1] * 4, candidate.shape[0] * 4), Image.Resampling.NEAREST).save(out / f"candidate-{method}-4x.png")
    placement = KIND_PIXELS[spec.get("kind", "character")]
    placed, (w, h), shape_check, problem = placement(fig, spec, skeleton, line, offset=offset) if material else placement(fig, spec, skeleton, line)
    if problem:
        status.finish(d, STEP, "failed", message=problem)
        return 1
    if placed is None:
        status.finish(d, STEP, "failed",
                      message=f"그림({grid['logicalSize'][0]}×{grid['logicalSize'][1]} 격자)이 캔버스 {w}×{h} 안에 들어가지 않습니다. 격자 진단과 그림 비율을 확인하세요.")
        return 1
    out = d / STEP
    out.mkdir(exist_ok=True)
    Image.fromarray(placed).save(out / "pixel.png")
    Image.fromarray(placed).resize((w * 4, h * 4), Image.NEAREST).save(out / "pixel-4x.png")
    saved = load_rgba(out / "pixel.png")
    bad, semi = off_palette(saved, colors), int(((saved[..., 3] > 0) & (saved[..., 3] < 255)).sum())
    tile_alpha = True
    alpha_detail = "빈 곳 없이 불투명하게 채움" if material else f"반투명 픽셀 {semi}개"
    if tileset:
        from tileset_geometry import alpha_check
        alpha = alpha_check(saved, spec["tileset"])
        source_semi = int(((source[..., 3] > 0) & (source[..., 3] < 255)).sum())
        tile_alpha = alpha["ok"] and source_semi == 0
        alpha_detail = alpha["detail"]
        if not alpha["ok"]:
            alpha_detail = "견본 면에 빈 칸이 있거나 마름모 밖에 색이 있습니다. 참조의 면만 불투명하게 채워 주세요." if spec["tileset"]["view"] == "quarter" else "견본 면에 빈 칸이 있습니다. 참조 프레임 전체를 불투명하게 채워 주세요."
        if source_semi:
            alpha_detail = f"디자인에 반투명 칸이 {source_semi}개 있습니다. 칸마다 완전히 채우거나 투명하게 비워 주세요."
    sb = grid["blockSize"]
    checks = [
        {"id": "size", "ok": saved.shape[:2] == (h, w), "detail": f"{saved.shape[1]}×{saved.shape[0]}"},
        {"id": "palette", "ok": bad == 0, "detail": f"팔레트 밖 색 {bad}개"},
        {"id": "alpha", "ok": bool((saved[..., 3] == 255).all() and (source[..., 3] == 255).all()) if material else tile_alpha if tileset else semi == 0,
         "detail": alpha_detail},
        shape_check,
        {"id": "grid", "ok": grid["ok"] if material or tileset else bool(fig[..., 3].any()) if character else grid["gridContrast"] > 0,
         "detail": f"격자 {sb[0]}×{sb[1]}px, 맞음 {grid['fitScore']}" + (" (정사각 격자로 다시 찾음)" if grid["squareSearch"] else "")},
    ]
    ok = all(c["ok"] for c in checks)
    message = None
    if not ok:
        cause = next(c["detail"] for c in checks if not c["ok"]) if tileset else "검사를 통과하지 못했습니다."
        message = (shape_check["detail"] + " 캔버스 안의 비교 후보를 저장했습니다. 크기 기준과 비율을 확인하세요."
                   if character and not shape_check["ok"] else cause + " 디자인을 다시 요청하세요.")
    status.finish(d, STEP, "done" if ok else "failed", [{"file": f"{STEP}/pixel.png", "label": "픽셀 그림"}], [], checks,
                  message)
    return 0 if ok else 1


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("char_dir", type=Path)
    ap.add_argument("--offset", nargs=2, type=int, metavar=("X", "Y"), help="재질의 논리 격자에서 잘라낼 타일의 왼쪽 위 위치")
    ap.add_argument("--box", nargs=4, type=int, metavar=("X", "Y", "W", "H"), help="맵 컨셉에서 마름모를 감싸는 상자 (원본 픽셀)")
    args = ap.parse_args()
    sys.exit(run(args.char_dir, args.offset, args.box))
