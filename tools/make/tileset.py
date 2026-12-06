"""05-tileset: extract an ascending-mask atlas and check every realizable neighbour pair.

  python3 tools/make/tileset.py <asset_dir>

Refine 05-tileset/tiles.png (and lower.png for 47 tiles) in Aseprite, export back to PNG, then rerun.
The confirmed 04 picture is never changed. The shared rules table defines both languages' order.
"""
import argparse
import hashlib
from collections import Counter, defaultdict
from io import BytesIO
import json
import math
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image

import status
from _common.files import lock_dir
from kinds import finalize
from material_geometry import variant_difference, variant_minimum
from pixel import load_rgba
from tileset_geometry import RULES, alpha_check, canvas, entries, fits_check, island_size, mask_at, material_id, neighbour_pairs, patch_positions, permits_transparent_sky, position, sky_cell_alpha, tile_mask, tile_size, valid_variants, valid_variant_weights

STEP = "05-tileset"


def extract(sample, settings):
    w, h = tile_size(settings)
    mask = tile_mask(settings)
    def crop(x, y):
        px, py = position(settings, x, y)
        tile = sample[py:py + h, px:px + w].copy()
        tile[~mask] = 0
        return tile
    tiles = [crop(*entry["source"]) for entry in entries(settings)]
    cols, rows = island_size(settings)
    lower = next((crop(x, y) for y in range(rows) for x in range(cols) if mask_at(settings["layout"], x, y) is None), tiles[0].copy())
    return tiles, lower


def sheet(tiles):
    h, w = tiles[0].shape[:2]
    result = np.zeros((math.ceil(len(tiles) / 8) * h, 8 * w, 4), dtype=np.uint8)
    for i, tile in enumerate(tiles):
        result[i // 8 * h:(i // 8 + 1) * h, i % 8 * w:(i % 8 + 1) * w] = tile
    return result


def split(atlas, settings):
    w, h = tile_size(settings)
    return [atlas[i // 8 * h:(i // 8 + 1) * h, i % 8 * w:(i % 8 + 1) * w].copy() for i in range(settings["layout"])]


def shared_pixels(settings, direction):
    """Pixel pairs that touch across a seam, including stair steps and odd-size overlaps."""
    w, h = tile_size(settings)
    mask = tile_mask(settings)
    nx, ny = (1, 0) if direction == "right" else (0, 1)
    pairs = set()
    for x, y in ((0, 0), (1, 0), (0, 1), (1, 1)):
        ax, ay = position(settings, x, y)
        bx, by = position(settings, x + nx, y + ny)
        for py, px in np.argwhere(mask):
            for dx, dy in ((0, 0), (1, 0), (-1, 0), (0, 1), (0, -1)):
                qx, qy = px + ax - bx + dx, py + ay - by + dy
                if 0 <= qx < w and 0 <= qy < h and mask[qy, qx]:
                    pairs.add((int(py), int(px), int(qy), int(qx)))
    return np.array(sorted(pairs)).T


def check_neighbours(tiles, lower, settings):
    mismatches, count = [], 0
    for direction in ("right", "bottom"):
        if settings["view"] == "quarter":
            ay, ax, by, bx = shared_pixels(settings, direction)
        elif direction == "right":
            ay = by = np.arange(tiles[0].shape[0])
            ax, bx = -1, 0
        else:
            ax = bx = np.arange(tiles[0].shape[1])
            ay, by = -1, 0
        boundary = {i: tile[ay, ax] for i, tile in enumerate(tiles)}
        other = {i: tile[by, bx] for i, tile in enumerate(tiles)}
        boundary[-1], other[-1] = lower[ay, ax], lower[by, bx]
        for a, b in neighbour_pairs(settings["layout"], direction):
            count += 1
            pixels = int(np.any(boundary[a] != other[b], axis=1).sum())
            if pixels:
                mismatches.append({"a": a, "b": b, "direction": direction, "pixels": pixels})
    return mismatches, count


def edge_pairs(settings, direction):
    if settings["view"] == "quarter":
        return shared_pixels(settings, direction)
    w, h = tile_size(settings)
    if direction == "right":
        return np.arange(h), np.full(h, w - 1), np.arange(h), np.zeros(h, int)
    return np.full(w, h - 1), np.arange(w), np.zeros(w, int), np.arange(w)


def tile_interior(settings):
    interior = tile_mask(settings)
    for direction in ("right", "bottom"):
        ay, ax, by, bx = edge_pairs(settings, direction)
        interior[ay, ax] = False
        interior[by, bx] = False
    return interior


def extra_tiles(sample, tiles, lower, settings, out, colors):
    if settings["layout"] == 47 and not settings.get("variantPatch"):
        return {}, None
    w, h = tile_size(settings)
    cols, rows = island_size(settings)
    layout = settings["layout"]
    positions = {side: [] for side in ("upper", "lower")}
    for y in range(rows):
        for x in range(cols):
            mask = mask_at(layout, x, y)
            if layout == 16 and mask == 15:
                positions["upper"].append(position(settings, x, y))
            elif mask == (0 if layout == 16 else None):
                positions["lower"].append(position(settings, x, y))
    size = RULES["variants"]["patchSize"]
    positions["upper"].extend(px for i, px in enumerate(patch_positions(settings))
                              if 0 < i % size < size - 1 and 0 < i // size < size - 1)
    interior = tile_interior(settings)
    minimum = variant_minimum(int(interior.sum()))
    limit = RULES["variants"]["limit"]
    variants = {}
    for side, base in (("upper", tiles[-1]), ("lower", lower)):
        if side == "lower" and permits_transparent_sky(settings) and (lower[..., 3] == 0).all():
            continue
        candidates = [sample[y:y + h, x:x + w] for x, y in positions[side]]
        manual = out / f"{side}-variants.png"
        if manual.is_file():
            try:
                strip = load_rgba(manual)
            except (OSError, ValueError):
                return {}, f"{manual.name} 그림을 읽을 수 없습니다."
            count = strip.shape[1] // w
            if (not 1 <= count <= limit or strip.shape != (h, count * w, 4)
                    or not np.array_equal(strip[..., 3], np.tile(tile_mask(settings), (1, count)) * 255)
                    or not finalize.palette_check(colors, strip)["ok"]):
                return {}, f"{manual.name}의 칸 크기·투명 영역·팔레트를 확인하세요."
            candidates = [strip[:, i * w:(i + 1) * w] for i in range(count)] + candidates
        base_colors = base[interior, :3]
        accepted = []
        for candidate in candidates:
            candidate_colors = candidate[interior, :3]
            if variant_difference(candidate_colors, base_colors) < minimum:
                continue
            if any(variant_difference(candidate_colors, old[interior, :3]) < minimum for old in accepted):
                continue
            tile = base.copy()
            tile[interior] = candidate[interior]
            accepted.append(tile)
            if len(accepted) == limit:
                break
        variants[side] = accepted
    return variants, None


def default_variant_weights(count):
    # The base receives three fifths of the weight. Double the units for odd counts.
    variant_weight = 1 if count % 2 == 0 else 2
    return [max(1, 3 * count * variant_weight // 2)] + [variant_weight] * count


def variant_metadata(out, variants, strip):
    counts = {side: len(tiles) for side, tiles in variants.items()}
    saved = out / "variant-weights.json"
    current = status.read_json(saved) if saved.exists() else {}
    digest = hashlib.sha256(strip.tobytes()).hexdigest()
    weights = {side: current.get("weights", {}).get(side) if current.get("strip") == digest else None for side in counts}
    return {"file": "variants.png", **counts,
            "weights": {side: weights[side] if valid_variant_weights(weights[side], count) else default_variant_weights(count)
                        for side, count in counts.items()}}


def save_weights(d, edit):
    _, spec, _, state, _ = status.load(d)
    step = state["steps"].get(STEP)
    if spec.get("kind") != "tileset" or not step or step["state"] != "needs_review" or step["attempt"] != edit.get("attempt"):
        raise status.Stop("마무리 결과가 바뀌었습니다. 다시 열어 비율을 확인하세요.")
    meta_path = d / "tileset.json"
    meta = status.read_json(meta_path)
    variants = meta.get("variants")
    strip = load_rgba(d / "variants.png")
    expected = edit.get("expected")
    weights = edit.get("weights")
    if not valid_variants(variants) or variants["weights"] != expected:
        raise status.Stop("저장된 비율이 바뀌었습니다. 마무리 결과를 다시 열어 확인하세요.")
    w, h = tile_size(spec["tileset"])
    if strip.shape != (h, (variants["upper"] + variants["lower"]) * w, 4):
        raise status.Stop("바닥 변형 그림의 크기가 맞지 않습니다. 마무리를 다시 요청하세요.")
    if not isinstance(weights, dict) or set(weights) != {"upper", "lower"} or not valid_variants({**variants, "weights": weights}):
        raise status.Stop("재질마다 하나 이상의 타일에 1 이상을 입력하세요. 비율의 합은 4,294,967,295 이하여야 합니다.")
    status.write_json_atomic(d / STEP / "variant-weights.json", {
        "version": 1, "strip": hashlib.sha256(strip.tobytes()).hexdigest(), "weights": weights,
    })
    status.write_json_atomic(meta_path, {**meta, "variants": {**variants, "weights": weights}})


def harmonize(tiles, lower, settings):
    """Union touching edge pixels; keep the most frequent existing palette colour in each class."""
    arrays = {**dict(enumerate(tiles)), -1: lower}
    parent = {}
    def find(node):
        parent.setdefault(node, node)
        while parent[node] != node:
            parent[node] = parent[parent[node]]
            node = parent[node]
        return node
    for direction in ("right", "bottom"):
        coords = edge_pairs(settings, direction)
        for a, b in neighbour_pairs(settings["layout"], direction):
            for ay, ax, by, bx in zip(*coords):
                first = find((a, int(ay), int(ax)))
                second = find((b, int(by), int(bx)))
                parent[first] = second
    groups = defaultdict(list)
    for node in parent:
        groups[find(node)].append(node)
    changed = []
    for nodes in groups.values():
        colour = Counter(tuple(arrays[i][y, x]) for i, y, x in nodes).most_common(1)[0][0]
        for i, y, x in nodes:
            before = arrays[i][y, x].tolist()
            if before == list(colour):
                continue
            arrays[i][y, x] = colour
            changed.append({"tile": i, "x": x, "y": y, "before": before, "after": [int(c) for c in colour]})
    return {"version": 1, "changedPixels": len(changed), "pixels": changed}


def material_colours(tiles, lower, settings, d, interior):
    def colours(pixels):
        return Counter(map(tuple, pixels[pixels[..., 3] == 255, :3].tolist()))

    def registered(part):
        choice = settings[part]
        path = d.parent / choice.get("name", "") / "tiles.png"
        size = settings["tileSize"]
        return set(colours(load_rgba(path)[:size, :size])) if choice["source"] == "asset" and path.exists() else set()

    confirmed = d / "04-touch/base.png"
    if confirmed.exists():
        image = load_rgba(confirmed)
        w, h = tile_size(settings)
        cols, rows = island_size(settings)
        layout = settings["layout"]
        full, empty = RULES["layouts"][str(layout)][-1], 0 if layout == 16 else None
        pure = {full: Counter(), empty: Counter()}
        for y in range(rows):
            for x in range(cols):
                mask = mask_at(layout, x, y)
                if mask not in pure:
                    continue
                px, py = position(settings, x, y)
                pure[mask].update(colours(image[py:py + h, px:px + w][interior]))
        upper, bottom = pure[full], pure[empty]
    else:
        upper, bottom = colours(tiles[-1][interior]), colours(lower[interior])
    ref_upper, ref_bottom = registered("upper"), registered("lower")
    seen = upper.keys() | bottom.keys()
    # Compare shares because the sample can contain very different numbers of pixels of each material.
    upper_colours = (upper.keys() - bottom.keys()) | (ref_upper - ref_bottom - seen)
    lower_colours = (bottom.keys() - upper.keys()) | (ref_bottom - ref_upper - seen)
    shared = upper.keys() & bottom.keys()
    upper_total, lower_total = sum(upper.values()), sum(bottom.values())
    return (upper_colours | {c for c in shared if upper[c] * lower_total > bottom[c] * upper_total},
            lower_colours | {c for c in shared if bottom[c] * upper_total > upper[c] * lower_total})


MASK_COLOURS_UNKNOWN = "위·아래 재질의 색을 구별할 수 없어 판정할 수 없습니다"


def oriented_tile(tile, rotate, flip_x, flip_y):
    rotated = np.rot90(tile, -(rotate // 90))
    return rotated[::(-1 if flip_y else 1), ::(-1 if flip_x else 1)]


def mask_spans(pixels):
    spans = []
    for y, row in enumerate(pixels):
        boundaries = np.flatnonzero(np.diff(np.r_[False, row, False]))
        spans.extend([y, int(x1), int(x2)] for x1, x2 in zip(boundaries[::2], boundaries[1::2]))
    return spans


def masks_check(tiles, lower, settings, d, failures=None, *, preview_tile=None, previews=None):
    """Classify by the two materials' colours, then inspect confident corner/side regions."""
    w, h = tile_size(settings)
    yy, xx = np.mgrid[:h, :w]
    u = (xx + .5) / w + (yy + .5) / h - .5 if settings["view"] == "quarter" else (xx + .5) / w
    v = (yy + .5) / h - (xx + .5) / w + .5 if settings["view"] == "quarter" else (yy + .5) / h
    interior = tile_interior(settings)
    upper, bottom = material_colours(tiles, lower, settings, d, interior)
    sky = permits_transparent_sky(settings) and (lower[..., 3] == 0).all()
    if not sky and (not upper or not bottom):
        return {"id": "masks", "ok": False, "detail": MASK_COLOURS_UNKNOWN + ". 위·아래 재질을 다른 색으로 그리세요."}
    upper_rgb, lower_rgb = np.array(sorted(upper), float), np.array(sorted(bottom), float)
    region_x = np.clip((u * 3).astype(int), 0, 2)
    region_y = np.clip((v * 3).astype(int), 0, 2)

    def classify(tile):
        if sky:
            return tile[..., 3] == 255
        rgb = tile[..., :3].astype(float)
        up = ((rgb[..., None, :] - upper_rgb) ** 2).sum(axis=-1).min(axis=-1)
        down = ((rgb[..., None, :] - lower_rgb) ** 2).sum(axis=-1).min(axis=-1)
        return up < down

    def failed_pixels(classified_upper, expected, regions):
        wrong = classified_upper != expected
        wrong_pixels = np.zeros((h, w), bool)
        # Test regions separately so the majority material cannot hide a wrong corner or side.
        for region in regions:
            if region.any() and wrong[region].mean() > .4:
                wrong_pixels |= region & wrong
        return wrong_pixels

    bad, issues = [], []
    samples = [(entry["index"], entry["bitmask"], tile) for entry, tile in zip(entries(settings), tiles)]
    if settings["layout"] == 47:
        samples.append((-1, None, lower))
    for index, mask, tile in samples:
        if mask is None:
            expected, confident = np.zeros((h, w), bool), np.ones((h, w), bool)
        elif settings["layout"] == 16:
            weight = sum(weight for bit, weight in ((1, (1-u)*(1-v)), (2, u*(1-v)), (4, u*v), (8, (1-u)*v)) if mask & bit)
            expected = np.broadcast_to(np.asarray(weight) >= .5, (h, w))
            confident = np.broadcast_to(np.abs(np.asarray(weight) - .5) >= .12, (h, w))
        else:
            dx, dy = np.where(u < .25, -1, np.where(u > .75, 1, 0)), np.where(v < .25, -1, np.where(v > .75, 1, 0))
            expected = (dx == 0) & (dy == 0)
            for bit in RULES["neighbors"]:
                if mask & bit["bit"]:
                    expected |= (dx == bit["dx"]) & (dy == bit["dy"])
            confident = (np.minimum(abs(u - .25), abs(u - .75)) >= .04) & (np.minimum(abs(v - .25), abs(v - .75)) >= .04)
        regions = [interior & confident & (region_x == cx) & (region_y == cy) for cy in range(3) for cx in range(3)]
        classified_upper = classify(tile)
        wrong_pixels = failed_pixels(classified_upper, expected, regions)
        if index == preview_tile and previews is not None:
            # Only the classified pixels move. The expected regions and confidence stay in atlas coordinates.
            for rotate in ((0,) if settings["view"] == "quarter" else (0, 90, 180, 270)):
                for flip_x, flip_y in ((False, False), (True, False), (False, True), (True, True)):
                    key = f"{rotate}:{int(flip_x)}:{int(flip_y)}"
                    moved = oriented_tile(classified_upper, rotate, flip_x, flip_y)
                    previews[key] = mask_spans(failed_pixels(moved, expected, regions))
        if not wrong_pixels.any():
            continue
        if failures is not None:
            failures.append({"tile": index, "spans": mask_spans(wrong_pixels)})
        bad.append("아래 바탕" if index == -1 else str(index + 1))
        for material, pixels in (("upper", wrong_pixels & classified_upper), ("lower", wrong_pixels & ~classified_upper)):
            for red, green, blue in np.unique(tile[pixels, :3], axis=0):
                issues.append({"tile": index, "color": f"#{red:02x}{green:02x}{blue:02x}", "material": material})
    if bad:
        return {"id": "masks", "ok": False, "detail": f"모서리·변의 재질이 연결값과 다른 타일 {', '.join(bad)}", "issues": issues}
    return {"id": "masks", "ok": True, "detail": "타일의 모서리·변 재질이 연결값과 맞음"}


def harmonized_picture(tiles, lower, settings, audit):
    marked = [tile.copy() for tile in tiles]
    bottom = lower.copy()
    for pixel in audit["pixels"]:
        tile = bottom if pixel["tile"] == -1 else marked[pixel["tile"]]
        tile[pixel["y"], pixel["x"]] = (255, 0, 255, 255)
    return assemble(marked, bottom, settings)


def assemble(tiles, lower, settings):
    result = Image.new("RGBA", canvas(settings))
    lookup = {entry["bitmask"]: tiles[entry["index"]] for entry in entries(settings)}
    cols, rows = island_size(settings)
    for y in range(rows):
        for x in range(cols):
            mask = mask_at(settings["layout"], x, y)
            result.alpha_composite(Image.fromarray(lower if mask is None else lookup[mask]), position(settings, x, y))
    return np.array(result)


def sample_checks(img, settings, colors):
    return [fits_check(img, settings), alpha_check(img, settings), finalize.palette_check(colors, img)]


def atlas_checks(atlas, lower, settings, colors):
    w, h = tile_size(settings)
    fits = atlas.shape == (math.ceil(settings["layout"] / 8) * h, 8 * w, 4) and lower.shape == (h, w, 4)
    alpha = False
    if fits:
        expected = sheet([np.repeat((tile_mask(settings).astype(np.uint8) * 255)[..., None], 4, axis=2)] * settings["layout"])[..., 3]
        alpha = np.array_equal(atlas[..., 3], expected) and np.array_equal(lower[..., 3], tile_mask(settings).astype(np.uint8) * 255)
        if not alpha and permits_transparent_sky(settings) and (lower[..., 3] == 0).all():
            alpha = (atlas[..., 3][expected == 0] == 0).all() and all(
                sky_cell_alpha(tile[..., 3], entry["bitmask"], settings)
                for entry, tile in zip(entries(settings), split(atlas, settings)))
    return [{"id": "fits", "ok": fits, "detail": "타일 모음과 아래 재질의 크기"},
            {"id": "alpha", "ok": bool(alpha), "detail": "면은 불투명, 타일 밖은 투명"},
            finalize.palette_check(colors, atlas, lower)]


def working_bytes(path):
    try:
        return path.read_bytes()
    except FileNotFoundError:
        return None


def run(d, expected_work=None, tile_transform_decision=None):
    d = Path(d)
    spec = finalize.begin(d, "tileset", STEP, "타일셋 요청에서만 마무리할 수 있습니다.")
    settings, colors = spec["tileset"], spec["criteria"]["palette"]["colors"]
    out = d / STEP
    sample = finalize.load_confirmed_picture(d)
    confirmed = sample_checks(sample, settings, colors)
    input_check = finalize.confirmed_picture_check(confirmed, "확정한 견본의 크기·색·빈 칸 검사")
    if not input_check["ok"]:
        status.finish(d, STEP, "failed", checks=[input_check, *confirmed], message="확정한 견본의 검사를 통과하지 못했습니다. 픽셀 그림을 다시 요청하세요.")
        return 1
    working, lower_file = out / "tiles.png", out / "lower.png"
    saved_atlas, saved_lower = working_bytes(working), working_bytes(lower_file)
    if expected_work is not None:
        originals = {"tiles.png": saved_atlas, "lower.png": saved_lower}
        if any(originals[name] is None or hashlib.sha256(originals[name]).hexdigest() != digest for name, digest in expected_work.items()):
            raise status.Stop("보정 뒤 작업 PNG가 바뀌었습니다. 마무리를 다시 검사하세요.")
    extracted, lower = extract(sample, settings)
    fresh = saved_atlas is None
    atlas = sheet(extracted) if fresh else load_rgba(BytesIO(saved_atlas))
    if settings["layout"] == 16:
        lower = split(atlas, settings)[0]
    elif saved_lower is not None:
        lower = load_rgba(BytesIO(saved_lower))
    picture = atlas_checks(atlas, lower, settings, colors)
    if not all(c["ok"] for c in picture):
        status.finish(d, STEP, "failed", checks=[input_check, *picture], message="작업 중인 타일의 크기·색·빈 칸을 고쳐 마무리를 다시 요청하세요.")
        return 1
    tiles = split(atlas, settings)
    audit_file = out / "harmonize.json"
    audit = harmonize(tiles, lower, settings) if fresh else json.loads(audit_file.read_text()) if audit_file.exists() else {"version": 1, "changedPixels": 0, "pixels": []}
    if settings["layout"] == 16:
        lower = tiles[0].copy()
    atlas = sheet(tiles)
    mismatches, pairs = check_neighbours(tiles, lower, settings)
    masks = masks_check(tiles, lower, settings, d)
    bits = RULES["corners" if settings["layout"] == 16 else "neighbors"]
    meta = {"version": 1, **{k: settings[k] for k in ("layout", "tileSize", "view")}, "tileWidth": tile_size(settings)[0],
            "materials": {part: material_id(settings[part]) for part in ("upper", "lower")},
            "tileHeight": tile_size(settings)[1], "columns": 8, "tiles": entries(settings), "pairs": pairs, "mismatches": mismatches, "harmonized": audit,
            "godot": {"mode": "MATCH_CORNERS" if settings["layout"] == 16 else "MATCH_CORNERS_AND_SIDES",
                      "usage": "dual-grid" if settings["layout"] == 16 else "per-cell-terrain",
                      "layerOffset": [-tile_size(settings)[0] / 2, -tile_size(settings)[1] / 2] if settings["layout"] == 16 else [0, 0],
                      "shape": "ISOMETRIC" if settings["view"] == "quarter" else "SQUARE", "layout": "DIAMOND_DOWN" if settings["view"] == "quarter" else "STACKED",
                      "terrain": 0, "emptyTerrain": -1, "peeringBits": [{"bit": b["bit"], "name": b["godotQuarter" if settings["view"] == "quarter" else "godot"]} for b in bits]},
            "lower": "lower.png" if settings["layout"] == 47 else None}
    variants, variant_problem = extra_tiles(sample, tiles, lower, settings, out, colors)
    if variant_problem:
        checks = [input_check, *picture, {"id": "variants", "ok": False, "detail": variant_problem}]
        finalize.record_checks(d, STEP, "failed", checks, message=variant_problem)
        return 1
    extra = [tile for side in ("upper", "lower") for tile in variants.get(side, [])]
    exports = [(d / "tiles.png", atlas), (d / "lower.png", lower),
               (out / "review/island.png", assemble(tiles, lower, settings)),
               (out / "review/harmonized.png", harmonized_picture(tiles, lower, settings, audit))]
    if extra:
        strip = np.concatenate(extra, axis=1)
        meta["variants"] = variant_metadata(out, variants, strip)
        exports.append((d / "variants.png", strip))
    originals = {working: saved_atlas, lower_file: saved_lower}

    def png_bytes(image):
        with BytesIO() as png:
            Image.fromarray(image).save(png, format="PNG")
            return png.getvalue()

    checked = {
        working: saved_atlas if saved_atlas is not None else png_bytes(atlas),
        lower_file: saved_lower if saved_lower is not None and settings["layout"] == 47 else png_bytes(lower),
    }

    def changed(path):
        message = f"검사 중 작업 파일 {path.name}이 바뀌었습니다. 편집을 마친 뒤 마무리를 다시 요청하세요."
        if expected_work is not None:
            raise status.Stop(message)
        status.finish(d, STEP, "failed", checks=[input_check, *picture], cause="tool",
                      message=message)
        return 1

    for path, original in originals.items():
        if working_bytes(path) != original:
            return changed(path)
    # Existing editable PNGs are inputs. Only create missing files and refresh the derived 16-tile lower image.
    for path, original in originals.items():
        if original is None:
            try:
                with path.open("xb") as png:
                    png.write(checked[path])
            except FileExistsError:
                return changed(path)
        elif original != checked[path]:
            if working_bytes(path) != original:
                return changed(path)
            path.write_bytes(checked[path])
    status.write_json_atomic(audit_file, audit)
    for path, img in exports:
        Image.fromarray(img).save(path)
    if not extra:
        (d / "variants.png").unlink(missing_ok=True)
    status.write_json_atomic(d / "tileset.json", meta)
    aseprite = d / "tiles.aseprite"
    try:
        ase_ok = np.array_equal(finalize.roundtrip_aseprite(aseprite, atlas, colors), atlas)
    except (OSError, subprocess.SubprocessError):
        ase_ok = False
    for path, content in checked.items():
        if working_bytes(path) != content:
            return changed(path)
    work_hashes = {p.name: hashlib.sha256(content).hexdigest() for p, content in checked.items()}
    checks = [input_check, *picture, masks,
              {"id": "neighbours", "ok": not mismatches, "detail": f"이웃 {pairs}쌍 중 경계가 다른 {len(mismatches)}쌍"},
              {"id": "aseprite", "ok": ase_ok, "detail": "편집 파일과 타일 그림이 같음" if ase_ok else "편집 파일을 저장하거나 그림과 맞추지 못했습니다. 편집 도구를 확인하고 마무리를 다시 요청하세요."}]
    outputs = [{"file": "tiles.png", "label": "타일 모음"}, {"file": "lower.png", "label": "아래 재질"},
               {"file": "tileset.json", "label": "타일 연결 정보"}, {"file": f"{STEP}/review/island.png", "label": "이어 붙인 섬"},
               {"file": f"{STEP}/review/harmonized.png", "label": "맞춘 경계 표시"}]
    if aseprite.exists():
        outputs.append({"file": "tiles.aseprite", "label": "타일 편집 파일"})
    if extra:
        outputs.append({"file": "variants.png", "label": "바닥 타일 변형"})
    ase_only = not ase_ok and all(c["ok"] for c in checks if c["id"] != "aseprite")
    finalize.record_checks(d, STEP, "needs_review", checks, outputs, work_png_hashes=work_hashes,
                           tile_transform_decision=tile_transform_decision,
                           message="편집 파일을 저장하지 못했습니다. 편집 도구를 확인하고 마무리를 다시 요청하세요." if ase_only else None)
    print(f"타일 {len(tiles)}장, 이웃 {pairs}쌍, 다른 경계 {len(mismatches)}쌍")
    return 0 if all(c["ok"] for c in checks) else 1


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("asset_dir", type=Path)
    ap.add_argument("--save-weights", action="store_true", help="Read the weight edit from stdin.")
    args = ap.parse_args()
    asset_dir = args.asset_dir
    # The patch tool takes the same directory lock before calling run().
    try:
        with lock_dir(asset_dir):
            if args.save_weights:
                edit = json.load(sys.stdin)
                if not isinstance(edit, dict):
                    raise status.Stop("바닥 변형 비율을 읽을 수 없습니다.")
                save_weights(asset_dir, edit)
                result = 0
            else:
                result = run(asset_dir)
    except (status.Stop, OSError, ValueError) as error:
        print(str(error), file=sys.stderr)
        result = 1
    sys.exit(result)
