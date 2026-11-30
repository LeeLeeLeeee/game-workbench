"""Fit an isolated wall sheet, cut its pieces, and inspect the assembled room."""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

from pixel import ALPHA, block_mode, sample_foreground, to_palette
from pixel_components import components
from wall_geometry import RULES, block, faces, low_piece, slots


PIECE_NAMES = (
    "X 직선", "Y 직선", "뒤 모서리", "앞 모서리", "X 끝 마감", "Y 끝 마감",
    "왼쪽 모서리", "오른쪽 모서리", "X 시작 마감", "Y 시작 마감",
)


def picture_checks(image, settings):
    size = settings["tileSize"]
    rise = settings["height"] * size
    (w, h), boxes = slots(settings)
    fits = image.shape == (h, w, 4)
    wrong = 0
    if fits:
        _, solid = faces(size, rise)
        expected = np.zeros((h, w), bool)
        for x, y in boxes:
            expected[y:y + len(solid), x:x + size] = solid
        wrong = int(np.count_nonzero(image[..., 3] != expected * 255))
    return [
        {"id": "fits", "ok": fits, "detail": f"조각 {len(boxes)}장 · 틀 {w}×{h}px"},
        {"id": "alpha", "ok": fits and not wrong, "detail": f"윤곽 안팎의 잘못된 투명 칸 {wrong}개" if fits else "틀 크기를 먼저 맞추세요."},
    ]


def checker_band(edge):
    """Return the two grays and square size when an outer edge alternates regularly."""
    rgb = edge[:, :3]
    gray = (np.ptp(rgb, axis=1) <= 8) & (edge[:, 3] >= ALPHA)
    if gray.mean() < .9:
        return None
    shades, counts = np.unique(rgb[gray, 1], return_counts=True)
    if len(shades) < 2:
        return None
    two = shades[np.argsort(counts)[-2:]]
    line = rgb[:, 1].astype(int)
    line[~gray] = -1000
    distances = abs(line[:, None] - two)
    labels = distances.argmin(axis=1)
    if np.count_nonzero(distances.min(axis=1) <= 3) < len(line) * .9:
        return None
    # Ignore the first and last runs, which may be partial squares at the image edge.
    widths = np.diff(np.flatnonzero(labels[1:] != labels[:-1]))
    if len(widths) < 3:
        return None
    period = int(np.median(widths))
    if period < 2 or np.mean(abs(widths - period) <= 1) < .9:
        return None
    return sorted(two.tolist()), period


def painted_checker(source):
    for row, col in ((source[0], source[:, 0]), (source[-1], source[:, -1])):
        horizontal, vertical = checker_band(row), checker_band(col)
        if horizontal and vertical and horizontal[0] == vertical[0] and abs(horizontal[1] - vertical[1]) <= 1:
            return True
    return False


def normalize(source, settings, colors):
    """Apply the shared tileset foreground and block sampling to each reference slot."""
    (w, h), boxes = slots(settings)
    size, cols = settings["tileSize"], settings["layout"] // 2
    _, solid = faces(size, settings["height"] * size)
    ph = len(solid)
    sx, sy = source.shape[1] / w, source.shape[0] / h
    if painted_checker(source):
        message = "배경에 그려진 회색 체커 무늬가 있습니다. 단색 자홍 배경으로 다시 그려 주세요."
        checks = [{"id": "background", "ok": False, "detail": message}]
        return {
            "grid": {"blockSize": [sx, sy], "logicalSize": [w, h], "pieces": [], "ok": False, "problem": message},
            "logical": np.zeros((h, w, 4), np.uint8),
            "failure": {"message": message, "cause": "design", "checks": checks},
        }
    mask, flat = sample_foreground(source)
    if np.all(source[..., 3] > 127) and flat:
        # Let the shared border sampler handle arbitrary solid backgrounds.
        # Strong magenta edges can vary more than its flat-colour tolerance.
        red, green, blue = source[..., :3].transpose(2, 0, 1).astype(int)
        chroma = (red - green > 100) & (blue - green > 100)
        if chroma[0].mean() > .7:
            mask &= ~chroma
    transparent = source.copy()
    transparent[~mask] = 0
    logical = np.zeros((h, w, 4), np.uint8)
    # Accept one logical pixel at a silhouette edge, but keep interior gaps visible to the check.
    padded = np.pad(solid, 1)
    nearby = [padded[dy:dy + ph, dx:dx + size] for dy, dx in ((0, 1), (1, 0), (1, 2), (2, 1))]
    inner = solid & np.logical_and.reduce(nearby)
    outer = solid | np.logical_or.reduce(nearby)
    ylimit = round((boxes[0][1] + ph + boxes[cols][1]) * sy / 2)
    xlimits = [0, *[round((boxes[i - 1][0] + size + boxes[i][0]) * sx / 2) for i in range(1, cols)],
               source.shape[1]]
    problems, details, outline_pieces, wide_pieces = [], [], [], []
    marks = np.zeros((h, w), bool)
    if not flat:
        problems.append("투명하거나 한 가지 색인 배경을 찾지 못했습니다.")
    if sx < 1 or sy < 1:
        problems.append("원본이 조각 틀보다 작습니다.")
    for i, (x, y) in enumerate(boxes):
        row, col = divmod(i, cols)
        top, bottom = (0, ylimit) if row == 0 else (ylimit, source.shape[0])
        left, right = xlimits[col:col + 2]
        sample = transparent[top:bottom, left:right]
        yy, xx = np.nonzero(sample[..., 3] >= ALPHA)
        role = RULES["pieces"][i][0]
        label = f"{i + 1}번 {PIECE_NAMES[i]}"
        if not len(xx):
            problems.append(f"{label} 조각이 비었습니다.")
            continue
        x0, x1, y0, y1 = int(xx.min()), int(xx.max()) + 1, int(yy.min()), int(yy.max()) + 1
        pw, height = x1 - x0, y1 - y0
        xshift = abs((left + (x0 + x1) / 2) / sx - (x + size / 2))
        yshift = abs((top + (y0 + y1) / 2) / sy - (y + ph / 2))
        width_ratio = pw / sx / size
        misplaced = xshift > size / 3 or yshift > size / 3 or abs(height / sy / ph - 1) > .3
        oversized = not misplaced and width_ratio > 1.3 and sx >= 1
        if misplaced or width_ratio < .7:
            problems.append(f"{label} 조각의 자리 또는 크기가 틀과 다릅니다.")
        if oversized:
            # Keep the original scale of the texture inside the reference slot.
            x0, x1 = round(x * sx) - left, round((x + size) * sx) - left
            wide_pieces.append(f"{label} · 틀보다 {width_ratio:.2f}배 넓게 그렸습니다. 틀 가운데만 잘라 넘깁니다. 조각을 다시 칠하세요.")
        crop = sample[y0:y1, x0:x1]
        crop_width = crop.shape[1]
        if crop_width >= size and height >= ph:
            piece, fit = block_mode(crop, crop_width / size, 0, height / ph, 0)
        else:
            piece = np.array(Image.fromarray(crop).resize((size, ph), Image.Resampling.NEAREST))
            fit = 0.0
        seen = piece[..., 3] >= ALPHA
        mismatch = (inner & ~seen) | (seen & ~outer)
        marks[y:y + ph, x:x + size] = mismatch
        bad = int(np.count_nonzero(mismatch))
        if bad and not oversized:
            outline_pieces.append(f"{label} ({bad}칸)")
        details.append({"role": role, "fit": round(fit, 4), "edgePixels": int(np.count_nonzero(seen ^ solid)),
                        "badPixels": bad})
        # Align small silhouette jitter. Diagnostic crops retain any larger interior gaps.
        opaque = np.argwhere(seen)
        if len(opaque):
            for py, px in np.argwhere(solid & ~seen & ~inner):
                yy0, xx0 = opaque[np.argmin(np.square(opaque - [py, px]).sum(axis=1))]
                piece[py, px] = piece[yy0, xx0]
        piece[~solid] = 0
        logical[y:y + ph, x:x + size] = piece
    placed = to_palette(logical, colors)
    checks = picture_checks(placed, settings)
    if problems:
        checks.append({"id": "grid", "ok": False, "detail": " ".join(problems)})
    if wide_pieces:
        checks.append({"id": "wallWidth", "ok": False, "detail": " ".join(wide_pieces)})
    if outline_pieces:
        checks.append({"id": "wallOutline", "ok": False, "detail": "윤곽 손질 · " + ", ".join(outline_pieces)})
    outline = placed.copy()
    outline[marks] = (255, 76, 148, 255)
    ok = all(check["ok"] for check in checks)
    repairable = bool(outline_pieces or wide_pieces) and not problems
    guidance = "표시된 조각을 손질하세요." if repairable else "조각 틀에 맞춰 다시 그려 주세요."
    message = None if ok else guidance + " " + " ".join(check["detail"] for check in checks if not check["ok"])
    return {
        "grid": {"blockSize": [sx, sy], "logicalSize": [w, h], "pieces": details, "ok": ok, "problem": message},
        "logical": logical, "failure": None, "placed": placed, "size": [w, h], "checks": checks,
        "ok": ok, "message": message, "cause": None if ok else "design",
        "repairable": repairable, "outline": outline if marks.any() else None,
    }


def extract(image, settings):
    size = settings["tileSize"]
    height = settings["height"] * size + size // 2
    return [image[y:y + height, x:x + size].copy() for x, y in slots(settings)[1]]


def room_pieces(image, settings):
    size = settings["tileSize"]
    high = extract(image, settings)
    return high, [low_piece(piece, size, size // 2) for piece in high]


def manifest(settings, low):
    size, count = settings["tileSize"], settings["layout"]
    return {
        "version": 1, "tileSize": size, "view": "quarter", "tileWidth": size, "tileHeight": size // 2,
        "columns": count, "high": {"file": "walls.png", "height": settings["height"] * size},
        "low": {"file": "walls-low.png", "height": low},
        "pieces": [{"index": i, "role": role, "mask": mask, "atlas": [i, 0]}
                   for i, (role, mask) in enumerate(RULES["pieces"][:count])],
        "fallback": RULES["fallback"],
    }


def room_layout(count):
    """Keyed by map cell, with (piece index, is low) values."""
    walls = {(1, 1): (2, False), (6, 1): (4, False), (1, 6): (5, False), (6, 6): (3, True),
             (3, 3): (0, False), (4, 3): (4, False)}
    for i in range(2, 6):
        walls.update({(i, 1): (0, False), (1, i): (1, False), (i, 6): (0, True), (6, i): (1, True)})
    if count == 10:
        walls.update({(6, 1): (7, False), (1, 6): (6, False), (3, 3): (8, False),
                      (6, 2): (5, False), (2, 6): (4, False), (6, 3): (9, True), (3, 6): (8, True)})
    return walls


def rgb_difference(a, b):
    return np.abs(a[..., :3].astype(np.int16) - b[..., :3]).max(axis=-1)


def surface_variation(tile, top, last):
    """Measure adjacent opaque pixels within the cap and each exposed face."""
    half = len(last) // 2
    opaque = tile[..., 3] >= ALPHA
    face = opaque & (np.arange(len(tile))[:, None] > last)
    variations = []
    for region, valid in (
        (tile[:half], opaque[:half] & top),
        (tile[:, :half], face[:, :half]),
        (tile[:, half:], face[:, half:]),
    ):
        vertical = rgb_difference(region[1:], region[:-1])[valid[1:] & valid[:-1]]
        horizontal = rgb_difference(region[:, 1:], region[:, :-1])[valid[:, 1:] & valid[:, :-1]]
        differences = np.concatenate((vertical, horizontal))
        variations.append(np.percentile(differences, 90) if differences.size else 0)
    return variations


def mortar_rows(tile, x, last, rise):
    columns = np.arange(max(0, x - 1), min(tile.shape[1], x + 2))
    rows = np.arange(1, rise + 1)
    strip = tile[last[columns] + rows[:, None], columns]
    light = strip[..., :3] @ np.array([.2126, .7152, .0722])
    # A mortar row should be darker than the nearby stone across the narrow edge strip.
    padded = np.pad(light, ((3, 3), (0, 0)), mode="edge")
    ceiling = np.maximum.reduce([padded[offset:offset + rise] for offset in range(7)])
    dark = np.all((ceiling - light >= 32) & (strip[..., 3] >= ALPHA), axis=1)
    runs = np.flatnonzero(np.diff(np.r_[False, dark, False])).reshape(-1, 2)
    starts = runs[(runs[:, 0] > 2) & (runs[:, 1] < rise - 2) & (np.diff(runs, axis=1)[:, 0] <= 3), 0]
    gaps = np.diff(starts)
    if len(gaps) < 2 or np.median(gaps) < 5 or np.mean(abs(gaps - np.median(gaps)) <= 1) < .75:
        return np.array([], dtype=int)
    return starts


def mortar_jumps(a, b, fa, fb, last, rise):
    first, second = mortar_rows(a, fa, last, rise), mortar_rows(b, fb, last, rise)
    jumps = np.zeros(rise, bool)
    if not len(first) or not len(second):
        return jumps
    distances = abs(first[:, None] - second)
    unmatched_a = distances.min(axis=1) > 1
    unmatched_b = distances.min(axis=0) > 1
    if unmatched_a.mean() >= .5 and unmatched_b.mean() >= .5:
        jumps[first[unmatched_a]] = True
        jumps[second[unmatched_b]] = True
    return jumps


def seam_issues(high, lows, walls, size):
    """Compare like-height contacts along the cap and the face exposed in the room."""
    top, _ = faces(size, 0)
    first = top.argmax(axis=0)
    last = len(top) - 1 - top[::-1].argmax(axis=0)
    half, issues, pairs = size // 2, [], 0
    variations = [[surface_variation(tile, top, last) for tile in tiles] for tiles in (high, lows)]
    for (x, y), (index, low) in walls.items():
        tiles = lows if low else high
        for direction, neighbour, xa, xb, fa, fb, face in (
            ("x", (x + 1, y), np.arange(half, size), np.arange(half), half - 1, 0, 1),
            ("y", (x, y + 1), np.arange(half), np.arange(half, size), half, size - 1, 2),
        ):
            other = walls.get(neighbour)
            if other is None or other[1] != low:
                continue
            pairs += 1
            a, b = tiles[index], tiles[other[0]]
            a_y, b_y = last[xa], first[xb]
            rise = len(a) - half
            for surface, region, ay, ax, by, bx in (
                ("cap", 0, a_y, xa, b_y, xb),
                ("face", face, last[fa] + np.arange(1, rise + 1), np.full(rise, fa),
                 last[fb] + np.arange(1, rise + 1), np.full(rise, fb)),
            ):
                a_edge, b_edge = a[ay, ax], b[by, bx]
                opaque = (a_edge[:, 3] >= ALPHA) & (b_edge[:, 3] >= ALPHA)
                limit = max(16, variations[low][index][region], variations[low][other[0]][region])
                jumps = opaque & (rgb_difference(a_edge, b_edge) > limit)
                if not jumps.any() or jumps.sum() < .6 * opaque.sum():
                    jumps = mortar_jumps(a, b, fa, fb, last, rise) & opaque if surface == "face" else np.zeros_like(jumps)
                if jumps.any():
                    issues.append({"type": surface, "height": "low" if low else "high", "direction": direction,
                                   "cells": [[x, y], list(neighbour)], "pieces": [index, other[0]],
                                   "pixels": np.column_stack((ax[jumps], ay[jumps], bx[jumps], by[jumps])).tolist()})
    # A dark rectangle entirely within a corner cap is visible even if the edge colours match.
    for i in (2, 3, 6, 7):
        if i >= len(high):
            continue
        cap = high[i][:half, :, :3]
        light = cap @ np.array([.2126, .7152, .0722])
        dark = top & (light < np.median(light[top]) - 24)
        for component in components(dark):
            points = np.asarray(component)
            y0, x0 = points.min(axis=0)
            y1, x1 = points.max(axis=0)
            area = (y1 - y0 + 1) * (x1 - x0 + 1)
            if x1 <= x0 or y1 <= y0 or len(points) < area * .8:
                continue
            if y0 == 0 or x0 == 0 or y1 + 1 >= half or x1 + 1 >= size or not top[y0 - 1:y1 + 2, x0 - 1:x1 + 2].all():
                continue
            issues.append({"type": "dark-cap-rectangle", "height": "high", "pieces": [i],
                           "pixels": points[:, ::-1].tolist()})
    return issues, pairs


def registered_actor(game):
    for path in sorted((Path(game) / "assets" / "characters").glob("*/기준그림.png")):
        try:
            with Image.open(path) as source:
                actor = source.convert("RGBA")
            bbox = actor.getbbox()
            if bbox:
                return actor.crop(bbox)
        except OSError:
            continue
    return None


def render_room(high, lows, walls, size, actor=None, floor=None):
    half = size // 2
    rise = len(high[0]) - half
    if actor is None:
        actor = Image.new("RGBA", (half, size))
        draw = ImageDraw.Draw(actor)
        draw.ellipse((half // 4, 0, half * 3 // 4, size // 3), fill="#c8ced7")
        draw.polygon([(half // 4, size // 3), (half * 3 // 4, size // 3), (half - 1, size - 1), (0, size - 1)], fill="#8c97a8")
    room = Image.new("RGBA", (size * 10, rise + size * 6), "#242836")
    origin = room.width // 2 - half, rise + size // 2

    def pos(x, y):
        return origin[0] + (x - y) * half, origin[1] + (x + y) * size // 4

    if floor is None:
        tile = block(size, 0)
        base = np.array(tile)
        base[base[..., 3] != 0] = (106, 98, 89, 255)
        floor = Image.fromarray(base)
    for y in range(1, 7):
        for x in range(1, 7):
            room.alpha_composite(floor, pos(x, y))
    draws = [(x, y, Image.fromarray((lows if low else high)[i]), 1) for (x, y), (i, low) in walls.items()]
    draws += [(2, 0, actor, 0), (2, 3, actor, 0), (5, 5, actor, 0)]
    # The Godot room draws walls before actors when their feet share the same depth.
    for x, y, art, wall in sorted(draws, key=lambda entry: (entry[0] + entry[1], -entry[3], entry[0])):
        px, py = pos(x, y)
        room.alpha_composite(art, (px + (size - art.width) // 2, py + (half if wall else half // 2) - art.height))
    return room
