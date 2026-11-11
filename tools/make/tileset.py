"""05-tileset: extract an ascending-mask atlas and check every realizable neighbour pair.

  python3 tools/make/tileset.py <asset_dir>

Refine 05-tileset/tiles.png (and lower.png for 47 tiles) in Aseprite, export back to PNG, then rerun.
The confirmed 04 picture is never changed. The shared rules table defines both languages' order.
"""
import argparse
from collections import Counter, defaultdict
import json
import math
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image

import status
from pixel import load_rgba, off_palette
from tileset_geometry import RULES, alpha_check, canvas, entries, fits_check, island_size, mask_at, neighbour_pairs, position, tile_mask, tile_size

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


def masks_check(tiles, lower, settings, d):
    """Classify by the two materials' colours, then inspect confident corner/side regions."""
    confirmed = d / "04-touch/base.png"
    reference, reference_lower = extract(load_rgba(confirmed), settings) if confirmed.exists() else (tiles, lower)
    def colours(part, fallback):
        choice = settings[part]
        path = d.parent / choice.get("name", "") / "tiles.png"
        img = load_rgba(path)[:settings["tileSize"], :settings["tileSize"]] if choice["source"] == "asset" and path.exists() else fallback
        return np.unique(img[img[..., 3] == 255, :3], axis=0).astype(float)
    upper_rgb, lower_rgb = colours("upper", reference[-1]), colours("lower", reference_lower)
    if not len(upper_rgb) or not len(lower_rgb) or np.array_equal(upper_rgb, lower_rgb):
        return {"id": "masks", "ok": False, "detail": "두 재질의 색을 구별할 수 없습니다. 위·아래 재질을 다른 색으로 그리세요."}
    w, h = tile_size(settings)
    yy, xx = np.mgrid[:h, :w]
    u = (xx + .5) / w + (yy + .5) / h - .5 if settings["view"] == "quarter" else (xx + .5) / w
    v = (yy + .5) / h - (xx + .5) / w + .5 if settings["view"] == "quarter" else (yy + .5) / h
    interior = tile_mask(settings).copy()
    for direction in ("right", "bottom"):
        ay, ax, by, bx = edge_pairs(settings, direction)
        interior[ay, ax] = False
        interior[by, bx] = False
    bad = []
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
        rgb = tile[..., :3].astype(float)
        up = ((rgb[..., None, :] - upper_rgb) ** 2).sum(axis=-1).min(axis=-1)
        down = ((rgb[..., None, :] - lower_rgb) ** 2).sum(axis=-1).min(axis=-1)
        # Test each corner/side separately so a small wrong region cannot hide in the tile's majority.
        wrong = False
        for cy in range(3):
            for cx in range(3):
                region = interior & confident & (np.clip((u * 3).astype(int), 0, 2) == cx) & (np.clip((v * 3).astype(int), 0, 2) == cy)
                if region.any() and float(((up < down) != expected)[region].mean()) > .4:
                    wrong = True
        if wrong:
            bad.append("아래 바탕" if index == -1 else str(index + 1))
    return {"id": "masks", "ok": not bad, "detail": f"모서리·변의 재질이 연결값과 다른 타일 {', '.join(bad)}" if bad else "타일의 모서리·변 재질이 연결값과 맞음"}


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
    bad = off_palette(img, colors)
    return [fits_check(img, settings), alpha_check(img, settings), {"id": "palette", "ok": bad == 0, "detail": f"팔레트 밖 색 {bad}개"}]


def atlas_checks(atlas, lower, settings, colors):
    w, h = tile_size(settings)
    fits = atlas.shape == (math.ceil(settings["layout"] / 8) * h, 8 * w, 4) and lower.shape == (h, w, 4)
    alpha = False
    if fits:
        expected = sheet([np.repeat((tile_mask(settings).astype(np.uint8) * 255)[..., None], 4, axis=2)] * settings["layout"])[..., 3]
        alpha = np.array_equal(atlas[..., 3], expected) and np.array_equal(lower[..., 3], tile_mask(settings).astype(np.uint8) * 255)
    bad = off_palette(atlas, colors) + off_palette(lower, colors)
    return [{"id": "fits", "ok": fits, "detail": "타일 모음과 아래 재질의 크기"},
            {"id": "alpha", "ok": bool(alpha), "detail": "면은 불투명, 타일 밖은 투명"},
            {"id": "palette", "ok": bad == 0, "detail": f"팔레트 밖 색 {bad}개"}]


def run(d):
    d = Path(d)
    _, spec, _, _, _ = status.load(d)
    if spec.get("kind") != "tileset":
        raise status.Stop("타일셋 요청에서만 마무리할 수 있습니다.")
    status.start(d, STEP)
    settings, colors = spec["tileset"], spec["criteria"]["palette"]["colors"]
    out = d / STEP
    (out / "review").mkdir(parents=True, exist_ok=True)
    sample = load_rgba(d / "04-touch/base.png")
    confirmed = sample_checks(sample, settings, colors)
    input_check = {"id": "confirmedPicture", "ok": all(c["ok"] for c in confirmed), "detail": "확정한 견본의 크기·색·빈 칸 검사"}
    if not input_check["ok"]:
        status.finish(d, STEP, "failed", checks=[input_check, *confirmed], message="확정한 견본의 검사를 통과하지 못했습니다. 픽셀 그림을 다시 요청하세요.")
        return 1
    working, lower_file = out / "tiles.png", out / "lower.png"
    extracted, lower = extract(sample, settings)
    fresh = not working.exists()
    atlas = load_rgba(working) if not fresh else sheet(extracted)
    lower = split(atlas, settings)[0] if settings["layout"] == 16 else load_rgba(lower_file) if lower_file.exists() else lower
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
    status.write_json_atomic(audit_file, audit)
    mismatches, pairs = check_neighbours(tiles, lower, settings)
    bits = RULES["corners" if settings["layout"] == 16 else "neighbors"]
    meta = {"version": 1, **{k: settings[k] for k in ("layout", "tileSize", "view")}, "tileWidth": tile_size(settings)[0],
            "tileHeight": tile_size(settings)[1], "columns": 8, "tiles": entries(settings), "pairs": pairs, "mismatches": mismatches, "harmonized": audit,
            "godot": {"mode": "MATCH_CORNERS" if settings["layout"] == 16 else "MATCH_CORNERS_AND_SIDES",
                      "usage": "dual-grid" if settings["layout"] == 16 else "per-cell-terrain",
                      "layerOffset": [-tile_size(settings)[0] / 2, -tile_size(settings)[1] / 2] if settings["layout"] == 16 else [0, 0],
                      "shape": "ISOMETRIC" if settings["view"] == "quarter" else "SQUARE", "layout": "DIAMOND_DOWN" if settings["view"] == "quarter" else "STACKED",
                      "terrain": 0, "emptyTerrain": -1, "peeringBits": [{"bit": b["bit"], "name": b["godotQuarter" if settings["view"] == "quarter" else "godot"]} for b in bits]},
            "lower": "lower.png" if settings["layout"] == 47 else None}
    for path, img in ((working, atlas), (lower_file, lower), (d / "tiles.png", atlas), (d / "lower.png", lower),
                      (out / "review/island.png", assemble(tiles, lower, settings)),
                      (out / "review/harmonized.png", harmonized_picture(tiles, lower, settings, audit))):
        Image.fromarray(img).save(path)
    status.write_json_atomic(d / "tileset.json", meta)
    from touch import build, export
    aseprite = d / "tiles.aseprite"
    try:
        build(aseprite, atlas, colors)
        ase_ok = np.array_equal(export(aseprite), atlas)
    except (OSError, subprocess.SubprocessError):
        ase_ok = False
    checks = [input_check, *picture, masks_check(tiles, lower, settings, d),
              {"id": "neighbours", "ok": not mismatches, "detail": f"이웃 {pairs}쌍 중 경계가 다른 {len(mismatches)}쌍"},
              {"id": "aseprite", "ok": ase_ok, "detail": "편집 파일과 타일 그림이 같음" if ase_ok else "편집 파일을 저장하거나 그림과 맞추지 못했습니다. 편집 도구를 확인하고 마무리를 다시 요청하세요."}]
    status.write_json_atomic(out / "checks.json", checks)
    outputs = [{"file": "tiles.png", "label": "타일 모음"}, {"file": "lower.png", "label": "아래 재질"},
               {"file": "tileset.json", "label": "타일 연결 정보"}, {"file": f"{STEP}/review/island.png", "label": "이어 붙인 섬"},
               {"file": f"{STEP}/review/harmonized.png", "label": "맞춘 경계 표시"}]
    if aseprite.exists():
        outputs.append({"file": "tiles.aseprite", "label": "타일 편집 파일"})
    ase_only = not ase_ok and all(c["ok"] for c in checks if c["id"] != "aseprite")
    status.finish(d, STEP, "needs_review", outputs, checks=checks,
                  message="편집 파일을 저장하지 못했습니다. 편집 도구를 확인하고 마무리를 다시 요청하세요." if ase_only else None)
    print(f"타일 {len(tiles)}장, 이웃 {pairs}쌍, 다른 경계 {len(mismatches)}쌍")
    return 0 if all(c["ok"] for c in checks) else 1


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("asset_dir", type=Path)
    sys.exit(run(ap.parse_args().asset_dir))
