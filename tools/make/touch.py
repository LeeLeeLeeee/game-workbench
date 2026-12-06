"""04 손질: 03-clean/clean.png + 04-touch/patches.json -> 04-touch/base.aseprite, base.png, hints, review sheets, checks.

  python3 tools/make/touch.py <char_dir> [--with other.png ...]
  python3 tools/make/touch.py <char_dir> --read X,Y [X,Y ...]      read only: each cell's colour now
  python3 tools/make/touch.py <char_dir> --box X Y W H              read only: a rectangle as letters + legend
  python3 tools/make/touch.py <char_dir> --replace OLD NEW [--replace OLD NEW ...]
      [--region X Y W H] --reason TEXT                            append colour replacements to patches.json
  python3 tools/make/touch.py <char_dir> --undo-replace              undo the last colour replacement
  python3 tools/make/touch.py <char_dir> --outline                  outline tidy-up candidates (2026-11-22): 2x2 outline
      clumps to 1 cell, short outer-line gaps closed, non-outline strays -> 04-touch/outline-patches.json and
      review/outline-4x.png (now | proposed | changed cells, magenta); keep-list and rare accent colours untouched
  python3 tools/make/touch.py <char_dir> --outline-accept [--skip X,Y ...]   those candidates appended to patches.json
      "now" = 03-clean/clean.png with patches.json applied, the picture a new patch's before must match
      (--from base reads 04-touch/base.png as last exported instead). A headless app run has no partrig to read cells
      with (2026-11-22 spider: the agent read colours one cell at a time from before-mismatch errors).

patches.json: {"patches": [{"x", "y", "before", "after", "reason"}]}, colours "#rrggbb" or "." (transparent), applied
in order. A colour replacement stores a region [x, y, w, h], its count and a base64-encoded row-major bit mask
instead of individual coordinates. A before that does not match the image stops the run (docs/asset-rules.md §2-4).
base.aseprite (RGB, one layer "base") is the touch-up surface: each run builds it from 03 + patches and exports
base.png from it with the Aseprite CLI. Its sha256 at the export goes to 04-touch/touch.json; a file that changed since
then was edited in Aseprite: the cells where it differs from 03 + patches are appended to patches.json (reason
EDITED) before the rebuild, so its pixels win. Aseprite must be available through Workbench or the CLI.
04-touch/hints.json, written before the agent looks: gaps in the outer line, specks of a material none of their
neighbours has (material.py), keep-list colours the palette has nothing of.
Review sheets put this character next to the game's other characters (art/make/*/04-touch/base.png) and --with images,
bottoms aligned, at 1x and 4x on light and dark: 04-touch/review/. Characters, items and props also get
review/silhouette-4x.png (opaque cells dark on light) and review/gray-4x.png (brightness only). Checks ->
04-touch/checks.json (the agent adds the review check), including the 2 px outlines and dots 03 left and gaps in the
outer line (darkest outline rule), and for characters, items and props quality.py's warnings (never failures).
The agent records the review status. Repeated Aseprite I/O errors are recorded here as a tool failure.
"""
import argparse
import base64
import json
import re
from collections import Counter
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

import material
import aseprite_io
import quality
import status
from clean import darkest, floating_dots, inner_doubles, key, neighbours
from pixel import N4, N8, components, colour_pieces, fits_check, load_rgba, off_palette, oklab, outline_gaps, prop_fits_check, rgbs, to_palette
from item_preview import grip_sheet
from prop_geometry import default_placement
from prop_preview import collision_hint, tile_sheet

STEP = "04-touch"
LIGHT, DARK = (232, 232, 232, 255), (52, 56, 64, 255)
EDITED = "Aseprite에서 손질"
FOREIGN_PX = 2        # a same-colour piece this small whose material no neighbour has is a hint
# colour words of the keep list -> OKLab hue from, to (degrees, may wrap) and least chroma of a palette colour that counts
COLOUR_WORDS = {
    "red": (350, 42, 0.08), "orange": (42, 80, 0.1), "yellow": (80, 115, 0.08), "gold": (70, 100, 0.08),
    "brass": (70, 100, 0.08), "green": (115, 180, 0.05), "blue": (220, 290, 0.05), "purple": (290, 340, 0.05),
    "빨간": (350, 42, 0.08), "빨강": (350, 42, 0.08), "주황": (42, 80, 0.1), "노란": (80, 115, 0.08),
    "노랑": (80, 115, 0.08), "금색": (70, 100, 0.08), "황동": (70, 100, 0.08), "초록": (115, 180, 0.05),
    "녹색": (115, 180, 0.05), "파란": (220, 290, 0.05), "파랑": (220, 290, 0.05), "보라": (290, 340, 0.05),
}


def colour(px):
    return f"#{px[0]:02x}{px[1]:02x}{px[2]:02x}" if px[3] else "."


def replacement_mask(p):
    _, _, w, h = p["region"]
    bits = np.frombuffer(base64.b64decode(p["mask"], validate=True), dtype=np.uint8)
    return np.unpackbits(bits)[:w * h].reshape(h, w).astype(bool)


def patch_count(patches):
    return sum(p["count"] if "mask" in p else 1 for p in patches)


def apply_patches(img, patches):
    img = img.copy()
    for i, p in enumerate(patches):
        if "mask" in p:
            x, y, w, h = p["region"]
            cells = img[y:y + h, x:x + w]
            mask = replacement_mask(p)
            before = tuple(bytes.fromhex(p["before"][1:]))
            selected = cells[mask]
            if (selected[:, 3] == 0).any() or (selected[:, :3] != before).any():
                sys.exit(f"patches.json #{i}: expects {p['before']} at the replacement cells. Re-check the patch.")
            cells[mask] = (*bytes.fromhex(p["after"][1:]), 255)
            continue
        now = colour(img[p["y"], p["x"]])
        if now != p["before"]:
            sys.exit(f"patches.json #{i} ({p['x']}, {p['y']}): expects {p['before']}, the image has {now}. Re-check the patch.")
        a = p["after"]
        img[p["y"], p["x"]] = (0, 0, 0, 0) if a == "." else (int(a[1:3], 16), int(a[3:5], 16), int(a[5:7], 16), 255)
    return img


def quality_sheets(img, folder):
    """review/silhouette-4x.png (opaque cells one dark colour) and review/gray-4x.png (brightness only), on light."""
    op = img[..., 3] > 0
    v = np.round(img[..., :3] / 255.0 @ quality.LUMA * 255).astype(np.uint8)
    for name, cells in (("silhouette", np.array(DARK)), ("gray", np.stack([v, v, v, np.full_like(v, 255)], -1))):
        out = np.where(op[..., None], cells, np.array(LIGHT)).astype(np.uint8)
        Image.fromarray(out).resize((img.shape[1] * 4, img.shape[0] * 4), Image.NEAREST).save(folder / f"{name}-4x.png")


def sheet(images, scale, bg):
    """Images side by side, bottoms aligned, 4 px apart (before scaling)."""
    h = max(i.shape[0] for i in images)
    w = sum(i.shape[1] for i in images) + 4 * (len(images) - 1)
    out = Image.new("RGBA", (w, h), bg)
    x = 0
    for i in images:
        out.alpha_composite(Image.fromarray(i), (x, h - i.shape[0]))
        x += i.shape[1] + 4
    return out.resize((w * scale, h * scale), Image.NEAREST)


# ------------------------------------------- Aseprite ---

def export(file):
    """The flattened .aseprite as RGBA, transparent pixels zeroed."""
    return aseprite_io.export(file)


def build(file, img, colors):
    """base.aseprite from img: RGB, one layer "base", the spec palette (parts.lua)."""
    aseprite_io.build(file, img, colors)


def edits(drawn, base, reason=EDITED):
    """Patches turning base into drawn, row by row (alpha above 0 counts as opaque)."""
    if drawn.shape != base.shape:
        sys.exit(f"base.aseprite is {drawn.shape[1]}x{drawn.shape[0]}, the picture {base.shape[1]}x{base.shape[0]}: "
                 "undo the canvas change in Aseprite.")
    od, ob = drawn[..., 3] > 0, base[..., 3] > 0
    diff = (od != ob) | (od & ob & (drawn[..., :3] != base[..., :3]).any(-1))
    return [{"x": int(x), "y": int(y), "before": colour(base[y, x]), "after": colour(drawn[y, x]), "reason": reason}
            for y, x in zip(*np.nonzero(diff))]


def palette_patches(base, colors):
    off = base[..., 3] == 255
    for rgb in rgbs(colors):
        off &= (base[..., :3] != rgb).any(-1)
    if not off.any():
        return []
    corrected = base.copy()
    corrected[off] = to_palette(base[off].reshape(1, -1, 4), colors).reshape(-1, 4)
    return edits(corrected, base, "가까운 제작 팔레트 색으로 자동 보정")


# ------------------------------------------- hints ---

def foreign_specks(img, line, mats):
    """(cells, material, neighbour materials) of same-colour pieces of <= FOREIGN_PX (8-connected) whose material none of
    their 8-neighbours has (outline and transparency aside): a brown dot in a green foot, a tan rivet on steel."""
    out = []
    for piece in colour_pieces(img, N8):
        c = key(img[piece[0]])
        if len(piece) > FOREIGN_PX or c == line:
            continue
        around = {mats.get(n) for y, x in piece for n in neighbours(img, y, x, N8) if n not in (None, line, c)}
        if around and mats.get(c) not in around:
            out.append((piece, mats.get(c), sorted(str(m) for m in around)))
    return out


def missing_colours(keep, colors):
    """(keep-list item, colour word) for every colour word of the keep list that no palette colour is."""
    lab = oklab(rgbs(colors))
    chroma = np.hypot(lab[:, 1], lab[:, 2])
    hue = np.degrees(np.arctan2(lab[:, 2], lab[:, 1])) % 360
    out = []
    for item in keep:
        for word, (lo, hi, least) in COLOUR_WORDS.items():
            said = re.search(rf"\b{word}\b", item, re.I) if word.isascii() else word in item
            inside = (hue >= lo) & (hue <= hi) if lo < hi else (hue >= lo) | (hue <= hi)
            if said and not (inside & (chroma >= least)).any():
                out.append((item, word))
    return out


def xy(cells):
    return [[int(x), int(y)] for y, x in cells]


def hints(img, line, mats, spec):
    """04-touch/hints.json's list: places for the agent to look at first."""
    out = []
    if line is not None:
        gap = np.zeros(img.shape[:2], bool)
        for y, x in outline_gaps(img, line):
            gap[y, x] = True
        out += [{"kind": "outlineGap", "cells": xy(p), "detail": "몸 색이 배경에 바로 닿음: 외곽선으로 닫음"}
                for p in components(gap)]
    out += [{"kind": "foreignSpeck", "cells": xy(p), "detail": f"{m} 칸 둘레에 {', '.join(a)}만 있음: 잡티인지, 남길 디테일인지 봄"}
            for p, m, a in foreign_specks(img, line, mats)]
    out += [{"kind": "missingColour", "cells": [], "detail": f"'{item}'의 {word} 색이 팔레트에 없음: 가까운 제작 팔레트 색으로 다시 칠해 검사"}
            for item, word in missing_colours(quality.keep_texts(spec["criteria"]["mustKeep"]), spec["criteria"]["palette"]["colors"])]
    return out


COMPARISON_KEYS = {"character": lambda spec: ("character",),
                   "item": lambda spec: ("item", spec.get("item", {}).get("size")),
                   "prop": lambda spec: ("prop", spec.get("prop", {}).get("footprint"), spec.get("prop", {}).get("tileSize"),
                                         spec.get("prop", {}).get("heightAllowance"), spec.get("prop", {}).get("view")),
                   "material": lambda spec: ("material", spec["material"]["tileSize"], spec["material"]["repeat"],
                                             spec["material"]["variants"], spec["material"].get("view")),
                   "tileset": lambda spec: ("tileset", spec["tileset"]), "wall": lambda spec: ("wall", spec["wall"])}


def item_review(out, saved, spec):
    if spec["item"]["held"]:
        grip_sheet(saved).save(out / "review" / "grip.png")
    return [fits_check(saved, spec["item"]["size"])]


def prop_review(out, saved, spec):
    placement = default_placement(spec["prop"])
    tile_sheet(saved, spec["prop"], placement["anchor"], placement["collision"]).save(out / "review" / "placement.png")
    print(collision_hint(saved, spec["prop"]))
    return [prop_fits_check(saved, spec["prop"]),
            {"id": "alpha", "ok": bool(((saved[..., 3] == 0) | (saved[..., 3] == 255)).all()), "detail": "알파 0 또는 255"}]


def material_review(out, saved, spec):
    from material_geometry import fits_check
    return [fits_check(saved, spec["material"]),
            {"id": "alpha", "ok": bool((saved[..., 3] == 255).all()), "detail": "빈 곳 없이 불투명하게 채움"}]


def tileset_review(out, saved, spec):
    from tileset_geometry import fits_check, alpha_check
    return [fits_check(saved, spec["tileset"]), alpha_check(saved, spec["tileset"])]


def wall_review(out, saved, spec):
    from kinds import wall
    settings = spec["wall"]
    checks = wall.picture_checks(saved, settings)
    room = out / "review" / "room.png"
    if not checks[0]["ok"]:
        room.unlink(missing_ok=True)
        return checks
    high, lows = wall.room_pieces(saved, settings)
    wall.render_room(high, lows, wall.room_layout(settings["layout"]), settings["tileSize"],
                     wall.registered_actor(out.parents[3])).save(room)
    return checks


KIND_REVIEWS = {"character": lambda out, saved, spec: [], "item": item_review, "prop": prop_review, "material": material_review, "tileset": tileset_review, "wall": wall_review}


def comparison_items(d, spec):
    """Same game, kind and canvas settings."""
    for p in sorted(d.parent.glob("*/04-touch/base.png")):
        if p.parent.parent == d:
            continue
        sf = p.parent.parent / "spec.json"
        other = json.loads(sf.read_text(encoding="utf-8")) if sf.exists() else {}
        kind, other_kind = spec.get("kind", "character"), other.get("kind", "character")
        if other_kind != kind or COMPARISON_KEYS[kind](other) != COMPARISON_KEYS[kind](spec):
            continue
        yield p


LETTERS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
BOX_MAX = 64      # cells a side: a bigger box is read in pieces


def picture_now(d, source="now"):
    """(name, RGBA) the cells are read from: 03 + patches.json, or base.png with source "base"."""
    if source == "base":
        return f"{STEP}/base.png", load_rgba(d / STEP / "base.png")
    pf = d / STEP / "patches.json"
    patches = json.loads(pf.read_text(encoding="utf-8"))["patches"] if pf.exists() else []
    return f"03-clean/clean.png + {STEP}/patches.json ({patch_count(patches)}칸)", apply_patches(load_rgba(d / "03-clean" / "clean.png"), patches)


def require_recorded_aseprite(out, progress):
    status.require_step(progress, STEP)
    ase, rec = out / "base.aseprite", out / "touch.json"
    if ase.exists() and (not rec.exists() or status.sha256(ase) != json.loads(rec.read_text(encoding="utf-8"))["aseprite"]):
        raise ValueError("Aseprite 손질이 남아 있습니다. 먼저 옵션 없이 touch.py를 실행해 기록합니다.")


def replacement_inputs(d):
    _, spec, _, job, _ = status.load(d)
    if spec.get("kind") == "map":
        raise ValueError("맵의 칸 색상표는 손질하지 않습니다.")
    if job["steps"][STEP]["state"] not in ("pending", "running"):
        raise ValueError("색을 고치려면 앱에서 픽셀 그림 손질을 다시 요청하세요.")
    out = d / STEP
    require_recorded_aseprite(out, job)
    pf = out / "patches.json"
    patches = json.loads(pf.read_text(encoding="utf-8"))["patches"] if pf.exists() else []
    return spec, pf, patches


def replace_colours(d, replacements, region, reason):
    spec, pf, patches = replacement_inputs(d)
    colors = {c.lower() for c in spec["criteria"]["palette"]["colors"]}
    pairs = [(before.lower(), after.lower()) for before, after in replacements]
    for before, after in pairs:
        if before not in colors or after not in colors:
            raise ValueError(f"바꿀 색과 새 색은 모두 제작 팔레트에 있어야 합니다: {before} → {after}")
    if len(dict(pairs)) != len(pairs):
        raise ValueError("같은 색을 바꾸는 요청은 한 번만 적습니다.")
    if not reason.strip():
        raise ValueError("고친 이유를 --reason에 적습니다.")

    now = apply_patches(load_rgba(d / "03-clean" / "clean.png"), patches)
    h, w = now.shape[:2]
    x, y, rw, rh = region if region is not None else (0, 0, w, h)
    if not (0 <= x < x + rw <= w and 0 <= y < y + rh <= h):
        raise ValueError("치환 영역은 캔버스 안에 있어야 합니다.")
    cells = now[y:y + rh, x:x + rw]
    counts = []
    for before, after in pairs:
        rgb = tuple(bytes.fromhex(before[1:]))
        match = (cells[..., 3] > 0) & (cells[..., :3] == rgb).all(-1)
        count = int(match.sum()) if before != after else 0
        change = {"before": before, "after": after, "count": count}
        if count:
            mask = base64.b64encode(np.packbits(match).tobytes()).decode("ascii")
            patches.append({**change, "region": [x, y, rw, rh], "mask": mask, "reason": reason.strip()})
        counts.append(change)
    if any(c["count"] for c in counts):
        pf.parent.mkdir(parents=True, exist_ok=True)
        status.write_json_atomic(pf, {"patches": patches})
    return counts


def undo_replace(d):
    _, pf, patches = replacement_inputs(d)
    index = next((i for i in range(len(patches) - 1, -1, -1) if "mask" in patches[i]), None)
    if index is None:
        raise ValueError("되돌릴 색 치환 기록이 없습니다.")
    apply_patches(load_rgba(d / "03-clean" / "clean.png"), patches)
    removed = patches.pop(index)
    x, y, w, h = removed["region"]
    mask = replacement_mask(removed)
    # Keep later hand edits. Only the first later patch at each changed cell needs a new before colour.
    for patch in patches[index:]:
        dx, dy = patch["x"] - x, patch["y"] - y
        if 0 <= dx < w and 0 <= dy < h and mask[dy, dx]:
            patch["before"] = removed["before"]
            mask[dy, dx] = False
    status.write_json_atomic(pf, {"patches": patches})
    return {k: removed[k] for k in ("before", "after", "count", "reason")}


def read_cells(d, cells=(), box=None, source="now"):
    """Lines of text: "x,y #rrggbb" (or "." transparent) per cell, or the box's rows as letters with a legend."""
    name, img = picture_now(Path(d), source)
    return format_cells(name, img, cells, box)


def format_cells(name, img, cells=(), box=None):
    h, w = img.shape[:2]
    out = [f"{name}, {w}×{h}"]
    for x, y in cells:
        out.append(f"{x},{y} {colour(img[y, x]) if 0 <= x < w and 0 <= y < h else '캔버스 밖'}")
    if box:
        x0, y0, bw, bh = box
        if not (0 < bw <= BOX_MAX and 0 < bh <= BOX_MAX):
            raise ValueError(f"상자는 한 변 1–{BOX_MAX}칸입니다. 나눠서 읽습니다.")
        legend, rows = {}, []
        for y in range(y0, y0 + bh):
            row = ""
            for x in range(x0, x0 + bw):
                c = colour(img[y, x]) if 0 <= x < w and 0 <= y < h else " "
                if c not in (".", " ") and c not in legend:
                    legend[c] = LETTERS[len(legend) % len(LETTERS)]
                row += legend.get(c, c)
            rows.append(f"y{y:<4}{row}")
        out += [f"상자 x {x0}–{x0 + bw - 1}, y {y0}–{y0 + bh - 1} (한 글자 = 한 칸, . 투명, 빈칸 캔버스 밖)",
                f"     {''.join(str((x0 + i) % 10) for i in range(bw))}  (x 끝자리)", *rows,
                *(f"{v} {c}" for c, v in legend.items())]
    return out


def cell_coordinates(value):
    try:
        x, y = (int(v) for v in value.split(","))
    except ValueError as error:
        raise ValueError("칸은 X,Y로 적습니다(예: --read 30,41 31,41).") from error
    return x, y


# ------------------------------------------- outline tidy-up (--outline) ---

OUTLINE_FILE = "outline-patches.json"
GAP_MAX = 2          # an outer-line gap this short (8-connected cells) is closed; a longer light edge may be meant
REASON_CLUMP = "외곽선 2칸 → 1칸"
REASON_GAP = "끊긴 외곽선 메움"
REASON_STRAY = "튄 칸 정리"


def luma(c):
    return 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]


def outline_protected(img, spec):
    """Colours never changed nor used: the keep list's and rare accents (<= clean.ACCENT_SHARE of the figure: eyes, a
    core), as 03 protects them."""
    from clean import ACCENT_SHARE
    op = img[..., 3] > 0
    keys, counts = np.unique(img[op][:, :3], axis=0, return_counts=True)
    rare = {tuple(int(v) for v in k) for k, n in zip(keys, counts) if n <= ACCENT_SHARE * op.sum()}
    keep = {tuple(int(c[i:i + 2], 16) for i in (1, 3, 5)) for _, c in quality.keep_colours(spec["criteria"]["mustKeep"])}
    return keep | rare


def outline_tidy(img, line, protected):
    """(after, [(y, x, reason)]) on a copy of img: 2x2 outline clumps thinned (an inner cell, no transparent or protected
    8-neighbour, takes its darkest fill neighbour), outer-line gaps of <= GAP_MAX cells closed with the outline colour
    (opaque cells only: the silhouette stays), then non-outline strays (8 neighbours all other colours) off the edge
    take their most common fill neighbour. Protected colours are neither changed nor used; transparency never changes."""
    img = img.copy()
    h, w = img.shape[:2]
    done = []

    def around(y, x):
        return [n for n in neighbours(img, y, x, N8)]

    def inner(y, x):
        return 0 < y < h - 1 and 0 < x < w - 1 and None not in around(y, x) and not any(n in protected for n in around(y, x))

    def fills(y, x):
        return [n for n in around(y, x) if n is not None and n != line and n not in protected]

    def paint(y, x, c, reason):
        img[y, x] = (*c, 255)
        done.append((y, x, reason))

    # 1. clumps: one inner cell per block and pass, so a block is thinned once and the line stays joined
    for _ in range(8):
        changed = False
        for by, bx in zip(*np.nonzero(quality.clump_cells(img, line))):
            for y, x in ((by, bx), (by, bx + 1), (by + 1, bx), (by + 1, bx + 1)):
                if key(img[y, x]) != line or not inner(y, x) or not fills(y, x):
                    continue
                # still in a 2x2 block of the outline colour (an earlier cell of this pass may have broken it)
                if not quality.clump_cells(img[y - 1:y + 2, x - 1:x + 2], line).any():
                    continue
                paint(y, x, min(fills(y, x), key=luma), REASON_CLUMP)
                changed = True
                break
        if not changed:
            break
    # 2. short gaps in the outer line
    gap = np.zeros((h, w), bool)
    for y, x in outline_gaps(img, line):
        gap[y, x] = key(img[y, x]) not in protected
    for piece in components(gap):
        if len(piece) <= GAP_MAX:
            for y, x in piece:
                paint(y, x, line, REASON_GAP)
    # 3. strays that are not outline, inside the silhouette (an edge cell turned to a lighter fill would open the line)
    for y, x in zip(*np.nonzero(quality.stray_cells(img, line))):
        if key(img[y, x]) in protected or None in neighbours(img, y, x, N4):
            continue
        options = fills(y, x)
        if options:
            paint(y, x, Counter(options).most_common(1)[0][0], REASON_STRAY)
    return img, done


def outline_pixel_checks(img, line):
    doubles, gaps = (len(inner_doubles(img, line)), len(outline_gaps(img, line))) if line is not None else (0, 0)
    return [
        {"id": "outline2px", "ok": doubles == 0, "detail": f"2px 외곽선 {doubles}곳"},
        {"id": "outlineGaps", "ok": gaps == 0, "detail": f"외곽선 빠진 곳 {gaps}칸"},
    ]


def outline_measure(img, line):
    op = img[..., 3] > 0
    rows = np.nonzero(op.any(1))[0]
    return {"outlineClumps": quality.outline_clumps(img, line), "strayPixels": quality.stray_pixels(img, line),
            "outlineGaps": len(outline_gaps(img, line)), "height": int(rows[-1] - rows[0] + 1) if len(rows) else 0}


def outline_propose(d):
    """--outline: 04-touch/outline-patches.json (candidate patches against the picture now, with counts before and
    after) and review/outline-4x.png (now | proposed | changed cells). Nothing else changes: the agent looks and accepts
    them (--outline-accept), some left out with --skip."""
    d = Path(d)
    _, spec, _, progress, _ = status.load(d)
    if spec.get("kind") in ("material", "tileset", "map") or spec["criteria"]["outline"] != "darkest":
        raise ValueError("외곽선 자동 다듬기는 외곽선 규칙이 '외곽선 1px'(가장 어두운 색)인 캐릭터·아이템·프롭에만 씁니다.")
    out = d / STEP
    require_recorded_aseprite(out, progress)
    line = darkest(spec["criteria"]["palette"]["colors"])
    name, now = picture_now(d)
    after, done = outline_tidy(now, line, outline_protected(now, spec))
    patches = [{"x": int(x), "y": int(y), "before": colour(now[y, x]), "after": colour(after[y, x]), "reason": r} for y, x, r in done]
    (out / "review").mkdir(parents=True, exist_ok=True)
    marks = after.copy()
    for y, x, _ in done:
        marks[y, x] = (255, 0, 200, 255)
    sheet([now, after, marks], 4, LIGHT).save(out / "review" / "outline-4x.png")
    result = {"from": name, "patches": patches, "before": outline_measure(now, line), "after": outline_measure(after, line),
              "counts": dict(Counter(r for _, _, r in done)), "review": f"{STEP}/review/outline-4x.png"}
    status.write_json_atomic(out / OUTLINE_FILE, result)
    return result


def outline_accept(d, skip=()):
    """--outline-accept: the candidates of outline-patches.json appended to patches.json, the --skip cells left out;
    each before must still match the picture now (else it stops, like any patch)."""
    d = Path(d)
    out = d / STEP
    require_recorded_aseprite(out, status.read_status(d))
    cand = out / OUTLINE_FILE
    if not cand.exists():
        raise ValueError("먼저 --outline으로 후보를 만듭니다.")
    _, now = picture_now(d)
    left = set(skip)
    every = json.loads(cand.read_text(encoding="utf-8"))["patches"]
    take = [p for p in every if (p["x"], p["y"]) not in left]
    for p in take:
        if colour(now[p["y"], p["x"]]) != p["before"]:
            raise ValueError(f"({p['x']}, {p['y']})의 지금 색이 {colour(now[p['y'], p['x']])}라 후보({p['before']})와 다릅니다. --outline을 다시 돌립니다.")
    pf = out / "patches.json"
    patches = json.loads(pf.read_text(encoding="utf-8"))["patches"] if pf.exists() else []
    status.write_json_atomic(pf, {"patches": patches + take})
    cand.unlink()
    return {"added": len(take), "skipped": len(every) - len(take), "patches": patch_count(patches) + len(take), "next": "touch.py를 다시 돌립니다"}


def reflection_basis(d, progress, decisions, attempt):
    """Only refresh the live review and only from its last consistent export."""
    step = progress["steps"][STEP]
    handled = {i for record in progress["steps"].values() for i in record["handled"]}
    if (step["state"] != "needs_review" or step["attempt"] != attempt
            or not any(output["file"] == f"{STEP}/base.png" for output in step["outputs"])
            or any(decision["id"] not in handled for decision in decisions)
            or any(record["state"] == "running" for record in progress["steps"].values())):
        raise ValueError("현재 손질 검토에서만 Aseprite 저장을 반영할 수 있습니다.")
    root = d.resolve()
    files = {"clean": "03-clean/clean.png", "patches": f"{STEP}/patches.json",
             "aseprite": f"{STEP}/base.aseprite", "record": f"{STEP}/touch.json", "base": f"{STEP}/base.png"}
    hashes = {}
    for key, name in files.items():
        path = root / name
        if path.resolve() != path:
            raise ValueError(f"{name} 바로가기를 사용할 수 없습니다.")
        hashes[key] = status.sha256(path)
    record = json.loads((d / files["record"]).read_text(encoding="utf-8"))
    if (step.get("inputs", {}).get(files["clean"]) != hashes["clean"]
            or any(key in record and record[key] != hashes[key] for key in ("clean", "base", "patches"))):
        raise ValueError("03 입력이나 04 손질 파일이 바뀌었습니다. 손질 그림을 다시 확인하세요.")
    if record["aseprite"] == hashes["aseprite"]:
        raise ValueError("이미 Aseprite 저장이 반영되었습니다. 원본을 다시 여세요.")
    return hashes


def run(d, others=(), reflect_attempt=None):
    d = Path(d)
    _, spec, _, progress, decisions = status.load(d)
    if spec.get("kind") == "map":
        print("맵의 칸 색상표는 손질하지 않습니다. 배치 초안을 만드세요.")
        return 1
    if reflect_attempt is None:
        status.require_step(progress, STEP)
    out = d / STEP
    basis = reflection_basis(d, progress, decisions, reflect_attempt) if reflect_attempt is not None else None
    out.mkdir(parents=True, exist_ok=True)
    pf, ase, rec = out / "patches.json", out / "base.aseprite", out / "touch.json"
    patches = json.loads(pf.read_text(encoding="utf-8"))["patches"] if pf.exists() else []
    colors = spec["criteria"]["palette"]["colors"]
    clean = d / "03-clean" / "clean.png"
    cleaned = load_rgba(clean)
    base = apply_patches(cleaned, patches)
    if basis is not None:
        base[base[..., 3] == 0] = 0
        if not np.array_equal(base, load_rgba(out / "base.png")):
            raise ValueError("03 입력과 패치가 마지막으로 내보낸 base.png와 다릅니다.")
    edited = []
    palette_fixes = []
    error = out / "aseprite-error.json"
    try:
        if not aseprite_io.available(ase):
            raise OSError("Aseprite가 없습니다. Workbench와 Aseprite 설치를 확인하세요.")
        original = status.sha256(ase) if ase.exists() else None
        last = json.loads(rec.read_text(encoding="utf-8"))["aseprite"] if rec.exists() else None
        if basis is not None and (original != basis["aseprite"] or original == last):
            raise ValueError("내보내기 전에 손질 파일이 바뀌었습니다. 원본을 다시 여세요.")
        drawn = None
        if original is not None and original != last:
            drawn = aseprite_io.retry_aseprite(export, ase)
            edited = edits(drawn, base)
            patches += edited
            base = apply_patches(cleaned, patches)
        base[base[..., 3] == 0] = 0
        if basis is not None:
            flat = drawn
            if flat is None or not np.array_equal(flat, base):
                raise ValueError("Aseprite에서 내보낸 픽셀을 03 + 패치로 표현할 수 없습니다.")
            _, _, _, current, latest = status.load(d)
            if reflection_basis(d, current, latest, reflect_attempt) != basis:
                raise ValueError("내보내는 동안 손질 파일이 바뀌었습니다. 원본을 다시 여세요.")
            if edited:
                status.write_json_atomic(pf, {"patches": patches})
            exported_ase = basis["aseprite"]
        else:
            if drawn is None and not any(p["reason"] == EDITED for p in patches):
                palette_fixes = palette_patches(base, colors)
                if palette_fixes:
                    base = apply_patches(base, palette_fixes)
                    patches += palette_fixes
            # Keep the editable file until the staged file has passed the round-trip check.
            with tempfile.TemporaryDirectory(prefix=".aseprite-", dir=out) as tmp:
                staged = Path(tmp) / ase.name
                aseprite_io.retry_aseprite(build, staged, base, colors)
                flat = aseprite_io.retry_aseprite(export, staged)
                if flat.shape != base.shape:
                    raise OSError("Aseprite에서 내보낸 그림의 캔버스가 다릅니다.")
                if not np.array_equal(flat, base):
                    raise OSError("Aseprite에서 내보낸 그림의 픽셀이 03 + 패치와 다릅니다.")
                if original != (status.sha256(ase) if ase.exists() else None):
                    raise OSError("내보내는 동안 base.aseprite가 바뀌었습니다. 편집을 마친 뒤 손질을 다시 실행하세요.")
                if edited or palette_fixes:
                    status.write_json_atomic(pf, {"patches": patches})
                exported_ase = status.sha256(staged)
                staged.replace(ase)
    except OSError as exc:
        if basis is not None:
            raise
        detail = str(exc)
        message = "Aseprite 저장 또는 내보내기에 실패했습니다. Workbench와 Aseprite를 확인하세요. 자세한 내용은 04-touch/aseprite-error.json에 있습니다."
        checks = [{"id": "aseprite", "ok": False, "detail": detail}]
        status.write_json_atomic(error, {"error": detail, "retry": STEP, "preserved": ["02-pixel", "03-clean"]})
        status.write_json_atomic(out / "checks.json", checks)
        if not (d / "status.json").exists():
            status.save(d, progress)
        status.finish(d, STEP, "failed", checks=checks, message=message, cause="tool")
        print(f"{message}\n{detail}", file=sys.stderr)
        return 1
    (out / "review").mkdir(exist_ok=True)
    from design_sheet import references
    selected = progress["steps"]["01-design"]["outputs"]
    guide_files = references(d, selected[0]["file"]) if selected else []
    if guide_files:
        status.write_json_atomic(out / "references.json", {"main": selected[0]["file"], "files": guide_files})
    if not pf.exists():
        status.write_json_atomic(pf, {"patches": patches})
    error.unlink(missing_ok=True)
    base_path = out / "base.png"
    with tempfile.TemporaryDirectory(prefix=".export-", dir=out) as tmp:
        png = Path(tmp) / base_path.name
        Image.fromarray(flat).save(png)
        png.replace(base_path)
    status.write_json_atomic(rec, {
        "aseprite": exported_ase,
        "base": status.sha256(base_path), "clean": status.sha256(clean), "patches": status.sha256(pf),
    })
    saved = load_rgba(base_path)
    line = darkest(colors) if spec.get("kind") not in ("material", "tileset", "wall") and spec["criteria"]["outline"] == "darkest" else None
    found = hints(saved, line, material.load(d, spec), spec)
    status.write_json_atomic(out / "hints.json", {"hints": found})
    squad = [load_rgba(p) for p in comparison_items(d, spec)]
    squad += [load_rgba(p) for p in others]
    for scale in (1, 4):
        for name, bg in (("light", LIGHT), ("dark", DARK)):
            sheet([saved, *squad], scale, bg).save(out / "review" / f"base-{scale}x-{name}.png")
    kind = spec.get("kind", "character")
    if kind in quality.QUALITY_KINDS:
        quality_sheets(saved, out / "review")
    bad, dots = off_palette(saved, colors), len(floating_dots(saved))
    doubles_check, gaps_check = outline_pixel_checks(saved, line)
    checks = [
        {"id": "palette", "ok": bad == 0,
         "detail": f"팔레트 밖 색 {bad}개" + (f" · 가까운 색으로 {len(palette_fixes)}칸 보정" if palette_fixes else "")},
        doubles_check,
        {"id": "orphans", "ok": dots == 0, "detail": f"외톨이 점 {dots}개"},
        gaps_check,
        {"id": "patches", "ok": True,
         "detail": f"고친 칸 {patch_count(patches)}개" + (f" (이번에 Aseprite에서 {len(edited)}개)" if edited else "")},
        {"id": "hints", "ok": True, "detail": f"살펴볼 곳 {len(found)}곳 (04-touch/hints.json)"},
        {"id": "aseprite", "ok": True, "detail": "base.aseprite에서 base.png를 내보냄, 03 + 패치와 차이 0px"},
    ]
    checks += KIND_REVIEWS[kind](out, saved, spec)
    if kind in quality.QUALITY_KINDS:
        checks += quality.touch_checks(saved, line, spec)
    status.write_json_atomic(out / "checks.json", checks)
    if basis is not None:
        step = current["steps"][STEP]
        step.update(checks=checks, endedAt=status.now_iso())
        status.save(d, current)
    print(json.dumps({"checks": checks, "hints": len(found), "review": sorted(str(p) for p in (out / "review").glob("*.png"))},
                     ensure_ascii=False, indent=1))
    return 0


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("char_dir", type=Path)
    ap.add_argument("--with", dest="others", nargs="*", default=[], type=Path)
    ap.add_argument("--read", nargs="+", metavar="X,Y", help="이 칸들의 지금 색만 읽음(그림·상태는 그대로)")
    ap.add_argument("--box", nargs=4, type=int, metavar=("X", "Y", "W", "H"), help="이 사각형의 색을 글자 격자로 읽음(그림·상태는 그대로)")
    ap.add_argument("--outline", action="store_true",
                    help="외곽선 자동 다듬기 후보: 04-touch/outline-patches.json과 review/outline-4x.png만 씀(patches.json은 그대로)")
    ap.add_argument("--outline-accept", action="store_true", help="outline-patches.json의 후보를 patches.json에 덧붙임")
    ap.add_argument("--skip", nargs="+", default=[], metavar="X,Y", help="--outline-accept에서 뺄 칸")
    ap.add_argument("--from", dest="source", choices=("now", "base"), default="now",
                    help="now: 03 + patches.json(새 패치의 before가 맞아야 하는 그림), base: 마지막으로 내보낸 base.png")
    replace = ap.add_mutually_exclusive_group()
    replace.add_argument("--replace", nargs=2, action="append", metavar=("OLD", "NEW"), help="제작 팔레트의 두 색을 치환해 patches.json에 기록")
    replace.add_argument("--undo-replace", action="store_true", help="마지막 색 치환 한 건을 되돌림")
    ap.add_argument("--region", nargs=4, type=int, metavar=("X", "Y", "W", "H"), help="--replace의 영역 (생략하면 그림 전체)")
    ap.add_argument("--reason", help="--replace로 고친 이유")
    ap.add_argument("--reflect-aseprite", type=int, metavar="ATTEMPT", help="현재 04 검토에 Aseprite 저장을 반영")
    a = ap.parse_args()
    if a.reflect_aseprite is not None:
        if a.replace or a.undo_replace or a.outline or a.outline_accept or a.read or a.box or a.others or a.skip or a.region or a.reason or a.source != "now":
            ap.error("Aseprite 저장 반영은 단독으로 실행하세요.")
        try:
            sys.exit(run(a.char_dir, reflect_attempt=a.reflect_aseprite))
        except (OSError, ValueError, KeyError, status.Stop) as e:
            sys.exit(str(e))
    if not a.replace and (a.region is not None or a.reason is not None):
        ap.error("--region과 --reason은 --replace와 함께 씁니다.")
    if a.replace or a.undo_replace:
        if a.read or a.box or a.outline or a.outline_accept or a.others or a.skip or a.source != "now":
            ap.error("색 치환·되돌리기와 다른 작업은 한 번에 실행할 수 없습니다.")
        try:
            result = undo_replace(a.char_dir) if a.undo_replace else replace_colours(a.char_dir, a.replace, a.region, a.reason or "")
            print(json.dumps(result, ensure_ascii=False))
        except (ValueError, OSError, status.Stop) as e:
            sys.exit(str(e))
        sys.exit(0)
    if a.outline or a.outline_accept:
        try:
            skip = [tuple(int(v) for v in c.split(",")) for c in a.skip]
            assert all(len(c) == 2 for c in skip)
        except (ValueError, AssertionError):
            sys.exit("칸은 X,Y로 적습니다(예: --skip 30,41 31,41).")
        try:
            got = outline_accept(a.char_dir, skip) if a.outline_accept else outline_propose(a.char_dir)
        except (ValueError, OSError, status.Stop) as e:
            sys.exit(str(e))
        if a.outline:
            got = {k: v for k, v in got.items() if k != "patches"} | {"candidates": len(got["patches"])}
        print(json.dumps(got, ensure_ascii=False, indent=1))
        sys.exit(0)
    if a.read or a.box:
        try:
            cells = [cell_coordinates(c) for c in a.read or []]
            print("\n".join(read_cells(a.char_dir, cells, a.box, a.source)))
        except (ValueError, OSError) as e:
            sys.exit(str(e))
        sys.exit(0)
    try:
        sys.exit(run(a.char_dir, a.others))
    except status.Stop as e:
        sys.exit(str(e))
