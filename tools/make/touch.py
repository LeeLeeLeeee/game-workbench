"""04 손질: 03-clean/clean.png + 04-touch/patches.json -> 04-touch/base.aseprite, base.png, hints, review sheets, checks.

  python3 tools/make/touch.py <char_dir> [--with other.png ...]

patches.json: {"patches": [{"x", "y", "before", "after", "reason"}]}, colours "#rrggbb" or "." (transparent), applied
in order. A before that does not match the image stops the run (docs/asset-rules.md §2-4).
base.aseprite (RGB, one layer "base") is the touch-up surface: each run builds it from 03 + patches and exports
base.png from it with the Aseprite CLI. Its sha256 at the export goes to 04-touch/touch.json; a file that changed since
then was edited in Aseprite: the cells where it differs from 03 + patches are appended to patches.json (reason
EDITED) before the rebuild, so its pixels win. Without the CLI base.png is 03 + patches and the aseprite check says so.
04-touch/hints.json, written before the agent looks: gaps in the outer line, specks of a material none of their
neighbours has (material.py), keep-list colours the palette has nothing of.
Review sheets put this character next to the game's other characters (art/make/*/04-touch/base.png) and --with images,
bottoms aligned, at 1x and 4x on light and dark: 04-touch/review/. Characters, items and props also get
review/silhouette-4x.png (opaque cells dark on light) and review/gray-4x.png (brightness only). Checks ->
04-touch/checks.json (the agent adds the review check), including the 2 px outlines and dots 03 left and gaps in the
outer line (darkest outline rule), and for characters, items and props quality.py's warnings (never failures).
The status is the agent's: 04 is a gate.
"""
import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image

import material
import aseprite_io
import quality
import status
from clean import darkest, floating_dots, inner_doubles, key, neighbours
from pixel import N8, components, colour_pieces, fits_check, load_rgba, off_palette, oklab, outline_gaps, prop_fits_check, rgbs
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


def apply_patches(img, patches):
    img = img.copy()
    for i, p in enumerate(patches):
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


def edits(drawn, base):
    """Patches turning base into drawn, row by row (alpha above 0 counts as opaque)."""
    if drawn.shape != base.shape:
        sys.exit(f"base.aseprite is {drawn.shape[1]}x{drawn.shape[0]}, the picture {base.shape[1]}x{base.shape[0]}: "
                 "undo the canvas change in Aseprite.")
    od, ob = drawn[..., 3] > 0, base[..., 3] > 0
    diff = (od != ob) | (od & ob & (drawn[..., :3] != base[..., :3]).any(-1))
    return [{"x": int(x), "y": int(y), "before": colour(base[y, x]), "after": colour(drawn[y, x]), "reason": EDITED}
            for y, x in zip(*np.nonzero(diff))]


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
    out += [{"kind": "missingColour", "cells": [], "detail": f"'{item}'의 {word} 색이 팔레트에 없음: 가까운 색을 쓰고 사용자에게 알림"}
            for item, word in missing_colours(quality.keep_texts(spec["criteria"]["mustKeep"]), spec["criteria"]["palette"]["colors"])]
    return out


COMPARISON_KEYS = {"character": lambda spec: ("character",),
                   "item": lambda spec: ("item", spec.get("item", {}).get("size")),
                   "prop": lambda spec: ("prop", spec.get("prop", {}).get("footprint"), spec.get("prop", {}).get("tileSize"),
                                         spec.get("prop", {}).get("heightAllowance"), spec.get("prop", {}).get("view")),
                   "material": lambda spec: ("material", spec["material"]["tileSize"], spec["material"]["repeat"],
                                             spec["material"]["variants"], spec["material"].get("view")),
                   "tileset": lambda spec: ("tileset", spec["tileset"])}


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


KIND_REVIEWS = {"character": lambda out, saved, spec: [], "item": item_review, "prop": prop_review, "material": material_review, "tileset": tileset_review}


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


def run(d, others=()):
    d = Path(d)
    _, spec, _, progress, _ = status.load(d)
    if spec.get("kind") == "map":
        print("맵의 칸 색상표는 손질하지 않습니다. 배치 초안을 만드세요.")
        return 1
    out = d / STEP
    (out / "review").mkdir(parents=True, exist_ok=True)
    from design_sheet import references
    selected = progress["steps"]["01-design"]["outputs"]
    guide_files = references(d, selected[0]["file"]) if selected else []
    if guide_files:
        status.write_json_atomic(out / "references.json", {"main": selected[0]["file"], "files": guide_files})
    pf, ase, rec = out / "patches.json", out / "base.aseprite", out / "touch.json"
    if not pf.exists():
        status.write_json_atomic(pf, {"patches": []})
    patches = json.loads(pf.read_text(encoding="utf-8"))["patches"]
    colors = spec["criteria"]["palette"]["colors"]
    cleaned = load_rgba(d / "03-clean" / "clean.png")
    base = apply_patches(cleaned, patches)
    cli, edited, err, off = aseprite_io.available(ase), [], None, 0
    last = json.loads(rec.read_text(encoding="utf-8"))["aseprite"] if rec.exists() else None
    try:
        if cli and ase.exists() and status.sha256(ase) != last:
            edited = edits(export(ase), base)
            patches += edited
            status.write_json_atomic(pf, {"patches": patches})
            base = apply_patches(cleaned, patches)
        if cli:
            build(ase, base, colors)
            flat = export(ase)
            off, base = len(edits(flat, base)), flat
            status.write_json_atomic(rec, {"aseprite": status.sha256(ase)})
    except (OSError, subprocess.SubprocessError) as e:
        err = str(e)
        status.write_json_atomic(out / "aseprite-error.json", {"error": err, "retry": "04-touch", "preserved": ["02-pixel", "03-clean"]})
    if err is None:
        (out / "aseprite-error.json").unlink(missing_ok=True)
    Image.fromarray(base).save(out / "base.png")
    saved = load_rgba(out / "base.png")
    line = darkest(colors) if spec.get("kind") not in ("material", "tileset") and spec["criteria"]["outline"] == "darkest" else None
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
    doubles, gaps = (len(inner_doubles(saved, line)), len(outline_gaps(saved, line))) if line else (0, 0)
    checks = [
        {"id": "palette", "ok": bad == 0, "detail": f"팔레트 밖 색 {bad}개"},
        {"id": "outline2px", "ok": doubles == 0, "detail": f"2px 외곽선 {doubles}곳"},
        {"id": "orphans", "ok": dots == 0, "detail": f"외톨이 점 {dots}개"},
        {"id": "outlineGaps", "ok": gaps == 0, "detail": f"외곽선 빠진 곳 {gaps}칸"},
        {"id": "patches", "ok": True,
         "detail": f"고친 칸 {len(patches)}개" + (f" (이번에 Aseprite에서 {len(edited)}개)" if edited else "")},
        {"id": "hints", "ok": True, "detail": f"살펴볼 곳 {len(found)}곳 (04-touch/hints.json)"},
        {"id": "aseprite", "ok": err is None and off == 0,
         "detail": f"Aseprite 실패, base.png만 만듦: {err}" if err
         else f"base.aseprite에서 base.png를 내보냄, 03 + 패치와 차이 {off}px" if cli
         else "Aseprite CLI가 없어 base.png만 만듦 (Aseprite에서 손질 못 함)"},
    ]
    checks += KIND_REVIEWS[kind](out, saved, spec)
    if kind in quality.QUALITY_KINDS:
        checks += quality.touch_checks(saved, line, spec)
    status.write_json_atomic(out / "checks.json", checks)
    print(json.dumps({"checks": checks, "hints": len(found), "review": sorted(str(p) for p in (out / "review").glob("*.png"))},
                     ensure_ascii=False, indent=1))
    return 0


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("char_dir", type=Path)
    ap.add_argument("--with", dest="others", nargs="*", default=[], type=Path)
    a = ap.parse_args()
    sys.exit(run(a.char_dir, a.others))
