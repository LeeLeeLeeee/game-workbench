"""03 자동 정리: 02-pixel/pixel.png -> 03-clean/clean.png.

  python3 tools/make/clean.py <char_dir>      writes 03-clean/clean.png (+ clean-4x.png to look at) and the 03 status

In order, each counted in the checks:
1. floating dots: an opaque pixel with no opaque 8-neighbour is removed.
2. 2 px outline -> 1 px (outline rule 'darkest' only): an outline-colour pixel that does not touch transparency,
   touches the outer outline and touches the fill takes the fill colour around it. The outer line stays.
3. stair-step doubles: an outer outline pixel that only bridges two 1 px steps of a staircase is removed.
4. specks: a same-colour patch of <= 4 px (8-connected: a diagonal touch is one patch) takes the most common colour
   around it of the same material (material.py), when that is within SPECK_DE (OKLab), never the outline.
5. fragments (2026-11-18): a same-colour piece of <= FRAGMENT_PX (8-connected, so a diagonal stroke is one piece)
   takes the most common colour of its own material around it when at least FRAGMENT_SHARE of its 4-neighbours have
   it, whatever the colour distance: the design is a draft, and the cells it breaks into when shrunk are noise. The
   outline, 꼭 남길 colours and rare accent colours are never changed or used.
6. accents: pixels of rare colours (<= ACCENT_SHARE of the figure, e.g. eyes, buckle) that steps 2-5 changed get
   their colour back.
7. outer line (outline rule 'darkest' only): an edge pixel clearly lighter than the outline (pixel.outline_gaps) gets
   its transparent 4-neighbours painted outline; where that would raise the top, lower the soles, leave the 1 px
   ring or join two pieces (close the gap between the legs), the edge pixel itself becomes outline.
Doubles, dots and gaps left after these passes do not fail 03: running it again gives the same picture. They are
listed for 04, whose checks must reach 0 (touch.py).
"""
import sys
from collections import Counter
from pathlib import Path

import numpy as np
from PIL import Image

import material
import quality
import status
from pixel import N4, N8, darkest, load_rgba, off_palette, oklab, outline_gaps, to_palette

STEP = "03-clean"
SPECK_PX = 4
FRAGMENT_PX = 2
FRAGMENT_SHARE = 0.5  # of the piece's opaque 4-neighbours outside it
SPECK_DE = 0.17       # one ramp step is about 0.08-0.16 in OKLab, two steps 0.22 or more
ACCENT_SHARE = 0.03


def key(px):
    return tuple(int(v) for v in px[:3]) if px[3] else None


def neighbours(img, y, x, offsets):
    h, w = img.shape[:2]
    return [key(img[y + dy, x + dx]) if 0 <= y + dy < h and 0 <= x + dx < w else None for dy, dx in offsets]


def floating_dots(img):
    return [(y, x) for y, x in zip(*np.nonzero(img[..., 3])) if all(n is None for n in neighbours(img, y, x, N8))]


def is_outer(img, y, x, line):
    return key(img[y, x]) == line and None in neighbours(img, y, x, N8)


def inner_doubles(img, line):
    """(y, x, fill colour) of outline pixels lying between the outer line and the fill (outer line on one side, fill on
    the opposite side). A line running inward from the outer line, such as the gap between two feet, is not a double."""
    out = []
    for y, x in zip(*np.nonzero(img[..., 3])):
        if key(img[y, x]) != line or None in neighbours(img, y, x, N8):
            continue
        outer = [(dy, dx) for dy, dx in N4 if is_outer(img, y + dy, x + dx, line)]
        if not any(key(img[y - dy, x - dx]) not in (None, line) for dy, dx in outer):
            continue
        fill = [n for n in neighbours(img, y, x, N8) if n not in (None, line)]
        out.append((y, x, Counter(fill).most_common(1)[0][0]))
    return out


def stair_double(img, y, x, line):
    """Outer corner of an L of 1 px steps: two perpendicular outline neighbours whose lines stop there, transparent on
    the two other sides, the diagonal between the neighbours not outline."""
    h, w = img.shape[:2]

    def at(yy, xx):
        return key(img[yy, xx]) if 0 <= yy < h and 0 <= xx < w else None

    if at(y, x) != line:
        return False
    for vy in (-1, 1):
        for hx in (-1, 1):
            arms = at(y + vy, x) == line and at(y, x + hx) == line
            if not arms or at(y + vy, x + hx) == line:
                continue
            open_sides = at(y - vy, x) is None and at(y, x - hx) is None
            short = at(y + 2 * vy, x) != line and at(y, x + 2 * hx) != line
            if open_sides and short:
                return True
    return False


def specks(img, line, mats):
    """(pixels, new colour) for same-colour 8-connected patches of <= SPECK_PX close to the colour of the same material
    around them (mats: {(r, g, b): material})."""
    h, w = img.shape[:2]
    seen = np.zeros((h, w), bool)
    out = []
    for y0, x0 in zip(*np.nonzero(img[..., 3])):
        c = key(img[y0, x0])
        if seen[y0, x0] or c == line:
            continue
        stack, patch = [(y0, x0)], []
        seen[y0, x0] = True
        while stack:
            y, x = stack.pop()
            patch.append((y, x))
            for dy, dx in N8:
                yy, xx = y + dy, x + dx
                if 0 <= yy < h and 0 <= xx < w and not seen[yy, xx] and key(img[yy, xx]) == c:
                    seen[yy, xx] = True
                    stack.append((yy, xx))
        if len(patch) > SPECK_PX:
            continue
        # never the outline colour: a speck painted as outline makes a 2 px outline
        around = Counter(n for y, x in patch for n in neighbours(img, y, x, N4)
                         if n not in (None, c, line) and mats.get(n) == mats.get(c))
        if not around:
            continue
        sur = around.most_common(1)[0][0]
        if np.linalg.norm(oklab(np.array(c, float)) - oklab(np.array(sur, float))) <= SPECK_DE:
            out.append((patch, sur))
    return out


def fragments(img, keep, mats):
    """(pixels, new colour) for same-colour pieces of <= FRAGMENT_PX (8-connected) whose 4-neighbours mostly share one
    colour of the same material (mats: {(r, g, b): material}). keep: colours never changed nor painted."""
    h, w = img.shape[:2]
    seen = np.zeros((h, w), bool)
    out = []
    for y0, x0 in zip(*np.nonzero(img[..., 3])):
        c = key(img[y0, x0])
        if seen[y0, x0] or c in keep:
            continue
        stack, piece = [(y0, x0)], []
        seen[y0, x0] = True
        while stack:
            y, x = stack.pop()
            piece.append((y, x))
            for dy, dx in N8:
                yy, xx = y + dy, x + dx
                if 0 <= yy < h and 0 <= xx < w and not seen[yy, xx] and key(img[yy, xx]) == c:
                    seen[yy, xx] = True
                    stack.append((yy, xx))
        if len(piece) > FRAGMENT_PX:
            continue
        around = Counter(n for y, x in piece for n in neighbours(img, y, x, N4) if n not in (None, c))
        same = Counter({n: k for n, k in around.items() if n not in keep and mats.get(n) == mats.get(c)})
        if not same:
            continue
        sur, k = same.most_common(1)[0]
        if k >= FRAGMENT_SHARE * sum(around.values()):
            out.append((piece, sur))
    return out


def joins(img, y, x):
    """Painting (y, x) would join two pieces or fill a 1 px channel (the gap between the legs): opaque on two opposite
    sides, or its opaque 8-neighbours fall into more than one 8-connected group."""
    h, w = img.shape[:2]
    cells = {(dy, dx) for dy, dx in N8 if 0 <= y + dy < h and 0 <= x + dx < w and img[y + dy, x + dx, 3]}
    if {(-1, 0), (1, 0)} <= cells or {(0, -1), (0, 1)} <= cells:
        return True
    groups = 0
    while cells:
        groups += 1
        stack = [cells.pop()]
        while stack:
            cy, cx = stack.pop()
            near = {c for c in cells if abs(c[0] - cy) <= 1 and abs(c[1] - cx) <= 1}
            cells -= near
            stack += near
    return groups > 1


def close_outline(img, line, protected_cells=None):
    """(image, cells painted outside, cells painted inside): every gap in the outer line closed (rule 6)."""
    img = img.copy()
    h, w = img.shape[:2]
    rows = np.nonzero(img[..., 3].any(1))[0]
    outside = inside = 0
    for y, x in outline_gaps(img, line):
        out = [(y + dy, x + dx) for dy, dx in N4 if not (0 <= y + dy < h and 0 <= x + dx < w) or not img[y + dy, x + dx, 3]]
        if not out:
            continue
        if all(1 <= yy < h - 1 and 1 <= xx < w - 1 and rows[0] <= yy <= rows[-1] and not joins(img, yy, xx) for yy, xx in out):
            for yy, xx in out:
                if protected_cells is not None and protected_cells[yy, xx]:
                    continue
                img[yy, xx] = (*line, 255)
                outside += 1
            continue
        if protected_cells is not None and protected_cells[y, x]:
            continue
        img[y, x] = (*line, 255)
        inside += 1
    return img, outside, inside


def clean(img, colors, outline, mats=None, texture=False, keep=(), protected_cells=None):
    """(cleaned image, counts). mats: {(r, g, b): material}, by default from the palette's hues (material.py).
    keep: (r, g, b) colours the fragment pass never changes (꼭 남길 디테일).
    protected_cells: mask of touched cells to leave in place during sprite clean-up."""
    n = {"dots": 0, "outline": 0, "stairs": 0, "specks": 0, "fragments": 0, "accents": 0, "closed": 0, "closedInside": 0}
    if texture:
        return to_palette(img, colors), n
    mats = mats or material.by_colour(colors)
    src = img.copy()
    img = img.copy()
    if protected_cells is None:
        protected_cells = np.zeros(img.shape[:2], dtype=bool)
    for y, x in floating_dots(img):
        if protected_cells[y, x]:
            continue
        img[y, x] = 0
        n["dots"] += 1
    line = darkest(colors) if outline == "darkest" else None
    if line is not None:
        for _ in range(3):
            found = [(y, x, fill) for y, x, fill in inner_doubles(img, line) if not protected_cells[y, x]]
            for y, x, fill in found:
                img[y, x] = (*fill, 255)
            n["outline"] += len(found)
            if not found:
                break
        for y, x in zip(*np.nonzero(img[..., 3])):
            if not protected_cells[y, x] and stair_double(img, y, x, line):
                img[y, x] = 0
                n["stairs"] += 1
    for patch, sur in specks(img, line, mats):
        for y, x in patch:
            if protected_cells[y, x]:
                continue
            img[y, x] = (*sur, 255)
            n["specks"] += 1
    used = Counter(key(p) for p in src[src[..., 3] > 0])
    rare = {c for c, k in used.items() if k <= ACCENT_SHARE * sum(used.values())}
    protected = {tuple(c) for c in keep} | rare | ({line} if line is not None else set())
    for _ in range(2):
        found = fragments(img, protected, mats)
        for piece, sur in found:
            for y, x in piece:
                if protected_cells[y, x]:
                    continue
                img[y, x] = (*sur, 255)
                n["fragments"] += 1
        if not found:
            break
    changed = (img != src).any(-1) & (img[..., 3] > 0) & (src[..., 3] > 0)
    for y, x in zip(*np.nonzero(changed)):
        if key(src[y, x]) in rare:
            img[y, x] = src[y, x]
            n["accents"] += 1
    if line is not None:
        img, n["closed"], n["closedInside"] = close_outline(img, line, protected_cells)
    return img, n


def left(cells):
    """' → 04 (x,y) …' for leftover cells, the first few."""
    if not cells:
        return ""
    xy = " ".join(f"({c[1]},{c[0]})" for c in cells[:5])
    return f", 04에서 고침: {xy}" + (" …" if len(cells) > 5 else "")


def run(d):
    d = Path(d)
    _, spec, _, _, _ = status.load(d)
    if spec.get("kind") == "map":
        print("맵의 칸 색상표는 정리하지 않습니다. 배치 초안을 만드세요.")
        return 1
    status.start(d, STEP)
    colors = spec["criteria"]["palette"]["colors"]
    outline = "none" if spec.get("kind") in ("material", "tileset") else spec["criteria"]["outline"]
    keep = [tuple(int(c[i:i + 2], 16) for i in (1, 3, 5)) for _, c in quality.keep_colours(spec["criteria"].get("mustKeep", []))]
    img, n = clean(load_rgba(d / "02-pixel" / "pixel.png"), colors, outline, material.load(d, spec), texture=spec.get("kind") in ("material", "tileset"), keep=keep)
    out = d / STEP
    out.mkdir(exist_ok=True)
    Image.fromarray(img).save(out / "clean.png")
    Image.fromarray(img).resize((img.shape[1] * 4, img.shape[0] * 4), Image.NEAREST).save(out / "clean-4x.png")
    saved = load_rgba(out / "clean.png")
    line = darkest(colors) if outline == "darkest" else None
    doubles = inner_doubles(saved, line) if line else []
    dots, bad = floating_dots(saved), off_palette(saved, colors)
    gaps = outline_gaps(saved, line) if line else []
    checks = [
        {"id": "outline2px", "ok": True,
         "detail": f"2px 외곽선 {len(doubles)}곳 남음{left(doubles)} (고친 칸 {n['outline']}, 계단 {n['stairs']})" if line
         else "외곽선이 가장 어두운 색 규칙이 아니라 검사하지 않음"},
        {"id": "orphans", "ok": True, "detail": f"외톨이 점 {len(dots)}개 남음{left(dots)} (지운 점 {n['dots']})"},
        {"id": "specks", "ok": True, "detail": "재질의 작은 무늬를 그대로 유지" if spec.get("kind") in ("material", "tileset")
         else f"잡티 {n['specks']}칸 정리, 작은 조각 {n['fragments']}칸 흡수, 강조색 {n['accents']}칸 되살림"},
        {"id": "outlineGaps", "ok": True,
         "detail": f"외곽선 빈 곳 {len(gaps)}칸 남음{left(gaps)} (바깥에 칠한 칸 {n['closed']}, 안쪽을 칠한 칸 {n['closedInside']})" if line
         else "외곽선이 가장 어두운 색 규칙이 아니라 검사하지 않음"},
        {"id": "palette", "ok": bad == 0, "detail": f"팔레트 밖 색 {bad}개"},
    ]
    ok = all(c["ok"] for c in checks)
    status.finish(d, STEP, "done" if ok else "failed", [{"file": f"{STEP}/clean.png", "label": "정리한 그림"}], [], checks,
                  None if ok else "검사를 통과하지 못했습니다.")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(run(sys.argv[1]))
