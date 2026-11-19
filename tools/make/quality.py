"""Pixel-art quality measurements for 02 (pixel.py), 04 (touch.py) and animation review (tools/animate/clip.py).

They are warnings, never failures: a check has "ok": true and "severity" "warning" when there is something to look
at, else "pass". Characters, items and props only (QUALITY_KINDS): a material or tileset is texture without a figure or
outline, and a map's colour table has no pixels of its own.

- density: the figure height the grid recovery found against the asked height (skeleton.json), before resampling.
- clusters: share of opaque cells with no same-colour 4-neighbour, and opaque cells per 4-connected same-colour piece.
- outlineMix: outline-colour cells whose 4 neighbours are all opaque, of all outline-colour cells.
- valueRange: 5th-95th percentile brightness of opaque non-outline cells, 0.2126 R + 0.7152 G + 0.0722 B of the
  sRGB values (not linearised; it reproduces the 2026-11-18 review numbers).
- thinParts: opaque cells in no fully opaque 2x2 block (what an opening with a 2x2 square removes: parts 1 cell thick).
- outlineClumps, strayPixels: partrig's B6 and B7 rules (tools/partrig/colour/color_check.py) on the whole picture.
- nearColours: partrig's A2 (dE00 below DUP_WARN) between colours the picture uses. The other A checks need named
  ramps, which a flat spec palette does not have, or hold by definition with the darkest-colour outline.
- mustKeepColors: cells of each criteria.mustKeep colour ({"text", "color"} items; plain strings have none).

Thresholds calibrated on examples/sprite-lab (mouse, bat_cave, slime_lava, draft_cave_rock 04 base, knight idle):
the mouse warns on clusters, the bat on outlineMix and valueRange, the rock on nothing.
"""
import numpy as np

from pixel import N4, colour_keys, colour_pieces
from colour.color_check import DUP_WARN, ISOLATED_WARN, isolated_pixels, outline_blocks
from colour.colormath import de2000, rgbs

QUALITY_KINDS = ("character", "item", "prop")
DENSITY_LOW, DENSITY_HIGH = 0.85, 1.25   # recovered / asked height outside this: drawn too coarse or too fine
ISOLATED_MAX = 0.08                     # clusters: mouse 0.136, knight 0.211; bat 0.043, slime 0.011, rock 0.074
MEAN_MIN = 6                            # clusters: mouse 4.0, knight 2.7; bat 8.7, slime 25.9
MEAN_MIN_CELLS = 400                    # smaller pictures have small pieces anyway (rock: 108 cells, 4.3 per piece)
OUTLINE_MIX_MAX = 0.5                   # bat 0.555, slime 0.517; knight 0.452, mouse 0.216, rock 0
VALUE_SPAN_MIN = 0.4                    # bat 0.14-0.45; mouse 0.13-0.67, slime 0.16-0.82, knight, rock wider
THIN_MAX = 0.03                         # mouse whiskers and tail 0.016; a 1-cell sword blade 0.028
CLUMPS_MAX = ISOLATED_WARN              # B6 warns per part on any block; a whole picture gets B7's budget of 8
STRAYS_MAX = ISOLATED_WARN              # B7
KEEP_MIN = 2                            # a mustKeep colour on fewer cells has nearly vanished
LUMA = np.array([0.2126, 0.7152, 0.0722])


def check(cid, warning, detail, **extra):
    return {"id": cid, "ok": True, "severity": "warning" if warning else "pass", "detail": detail, **extra}


# ------------------------------------------- mustKeep ---

def keep_texts(items):
    """criteria.mustKeep as text: plain strings (old files) or the "text" of {"text", "color"} items."""
    return [i if isinstance(i, str) else i["text"] for i in items]


def keep_colours(items):
    """(text, "#rrggbb") of the mustKeep items that have a colour."""
    return [(i["text"], i["color"].lower()) for i in items if not isinstance(i, str) and i.get("color")]


def colour_counts(img, colours):
    """Cells of exactly each "#rrggbb"."""
    k = colour_keys(img)
    return {c: int((k == int(c[1:], 16)).sum()) for c in colours}


# ------------------------------------------- measurements ---

def line_key(line):
    """The outline colour as colour_keys gives it; -3 (no cell) without an outline rule."""
    return -3 if line is None else (line[0] << 16) | (line[1] << 8) | line[2]


def density(target, recovered):
    ratio = round(recovered / target, 2)
    return {"target": int(target), "recovered": int(recovered), "ratio": ratio,
            "warning": not DENSITY_LOW <= ratio <= DENSITY_HIGH}


def clusters(img):
    """{"isolated", "mean", "warning"} over the opaque cells (4-neighbours, same colour)."""
    k = colour_keys(img)
    op = k >= 0
    n = int(op.sum())
    if not n:
        return {"isolated": 0.0, "mean": 0.0, "warning": False}
    p = np.pad(k, 1, constant_values=-2)
    h, w = k.shape
    same = np.zeros_like(op)
    for dy, dx in N4:
        same |= p[1 + dy:1 + dy + h, 1 + dx:1 + dx + w] == k
    isolated = round(float((op & ~same).sum() / n), 3)
    mean = round(n / len(colour_pieces(img, N4)), 1)
    return {"isolated": isolated, "mean": mean,
            "warning": isolated > ISOLATED_MAX or (n >= MEAN_MIN_CELLS and mean < MEAN_MIN)}


def outline_mix(img, line):
    """(outline-colour cells with all 4 neighbours opaque, all outline-colour cells)."""
    k = colour_keys(img)
    p = np.pad(k >= 0, 1)
    inside = p[:-2, 1:-1] & p[2:, 1:-1] & p[1:-1, :-2] & p[1:-1, 2:]
    o = k == line_key(line)
    return int((o & inside).sum()), int(o.sum())


def value_range(img, line):
    """5th and 95th percentile brightness (0-1) of the opaque non-outline cells, None when there are none."""
    k = colour_keys(img)
    cells = img[(k >= 0) & (k != line_key(line))][:, :3] / 255.0 @ LUMA
    if not len(cells):
        return None
    return round(float(np.percentile(cells, 5)), 2), round(float(np.percentile(cells, 95)), 2)


def thin_parts(img):
    """Share of opaque cells in no fully opaque 2x2 block."""
    op = img[..., 3] > 0
    if not op.any():
        return 0.0
    block = op[:-1, :-1] & op[1:, :-1] & op[:-1, 1:] & op[1:, 1:]
    kept = np.zeros_like(op)
    kept[:-1, :-1] |= block
    kept[1:, :-1] |= block
    kept[:-1, 1:] |= block
    kept[1:, 1:] |= block
    return round(float((op & ~kept).sum() / op.sum()), 3)


def outline_clumps(img, line):
    """2x2 blocks of the outline colour (B6)."""
    return int(outline_blocks(colour_keys(img) == line_key(line)).sum())


def stray_pixels(img, line):
    """Non-outline cells whose 8 neighbours all have another colour (B7)."""
    k = colour_keys(img)
    return int(isolated_pixels(k, k >= 0, line_key(line)).sum())


def near_colours(img):
    """(hex, hex, dE00) of the used colour pairs closer than DUP_WARN (A2)."""
    k = colour_keys(img)
    used = [f"#{c:06x}" for c in np.unique(k[k >= 0])]
    rgb = rgbs(used)
    de = de2000(rgb[:, None], rgb[None])
    return [(used[i], used[j], round(float(de[i, j]), 1)) for i in range(len(used)) for j in range(i + 1, len(used))
            if de[i, j] < DUP_WARN]


# ------------------------------------------- checks ---

def density_check(d):
    ratio = d["ratio"]
    word = " 촘촘" if ratio > 1 else " 성김" if ratio < 1 else ""
    return check("density", d["warning"], f"기준 키 {d['target']}칸, 그린 키 {d['recovered']}칸 ({ratio:.2f}배{word})",
                 target=d["target"], recovered=d["recovered"], ratio=ratio)


def clusters_check(img, before=None):
    """before: the recovered grid's clusters (02), shown next to the picture's."""
    c = clusters(img)
    detail = f"외톨이 칸 {c['isolated']:.1%}, 덩어리당 {c['mean']}칸"
    if before is not None:
        detail += f" (변환 전 격자 {before['isolated']:.1%}, {before['mean']}칸)"
    return check("clusters", c["warning"], detail, isolated=c["isolated"], mean=c["mean"])


def must_keep_check(img, spec):
    colours = keep_colours(spec["criteria"]["mustKeep"])
    if not colours:
        return check("mustKeepColors", False, "색을 정한 꼭 남길 디테일 없음")
    counts = colour_counts(img, [c for _, c in colours])
    return check("mustKeepColors", any(counts[c] < KEEP_MIN for _, c in colours),
                 ", ".join(f"{text} {c} {counts[c]}칸" for text, c in colours))


def pixel_checks(placed, spec, recovered):
    """02's warnings. recovered: convert's "quality" ({"density", "clusters"} of the recovered grid)."""
    out = [density_check(recovered["density"])] if recovered["density"] else []
    return out + [clusters_check(placed, recovered["clusters"]), must_keep_check(placed, spec)]


def touch_checks(img, line, spec):
    """04's warnings. line: the outline colour (touch.py's rule), None without one."""
    inside, total = outline_mix(img, line)
    mix = inside / total if total else 0.0
    values = value_range(img, line)
    thin, clumps, strays, near = thin_parts(img), outline_clumps(img, line), stray_pixels(img, line), near_colours(img)
    return [
        clusters_check(img),
        check("outlineMix", mix > OUTLINE_MIX_MAX,
              f"외곽선 색 {total}칸 중 안쪽 {mix:.0%}" if line is not None else "외곽선 색 규칙 없음"),
        check("valueRange", values is not None and values[1] - values[0] < VALUE_SPAN_MIN,
              f"밝기 폭 {values[0]:.2f}–{values[1]:.2f}" if values else "외곽선 밖 칸 없음"),
        check("thinParts", thin > THIN_MAX, f"한 칸 두께로 튀어나온 칸 {thin:.1%}"),
        check("outlineClumps", clumps > CLUMPS_MAX,
              f"2×2 외곽선 덩어리 {clumps}곳" if line is not None else "외곽선 색 규칙 없음"),
        check("strayPixels", strays > STRAYS_MAX, f"둘레 8칸과 색이 다른 칸 {strays}개"),
        check("nearColours", bool(near),
              "거의 같은 색 " + (", ".join(f"{a}·{b} (차이 {d})" for a, b, d in near) if near else "없음")),
        must_keep_check(img, spec),
    ]
