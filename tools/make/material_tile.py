"""05-material: seam scores, edge-preserving variants, tiles.png and material.json.

  python3 tools/make/material_tile.py <asset_dir>

Edit 05-material/tiles.png to refine the result, then run again. The confirmed 04 picture is read only.
"""
import argparse
import json
import sys
from functools import lru_cache
from hashlib import sha256
from heapq import nsmallest
from io import BytesIO
from pathlib import Path

import numpy as np
from PIL import Image

import status
from _common.files import png_bytes, replace_bytes
from kinds import finalize
from material_geometry import (CONFIRMED, SWATCH, contrast, edges, fits_check, mixed_label, mixed_seams,
                               seam_bond, seam_profiles, seam_scores, uses_swatch, variant_difference, variant_minimum)
from pixel import load_rgba, to_palette

STEP = "05-material"


def make_variants(tile, count, colors):
    """Deterministic clustered interior motifs, scaled to the tile; the boundary stays untouched.

    These are drafts for deliberate Aseprite edits, not finished texture variations.
    """
    tiles = [tile.copy()]
    palette = np.array([tuple(int(c[i:i + 2], 16) for i in (1, 3, 5)) for c in colors], dtype=np.uint8)
    size = tile.shape[0]
    span = max(2, (size + 7) // 8)
    positions = ((1, 1), (size - span - 1, 1), (1, size - span - 1))
    for i in range(1, count):
        variant = tile.copy()
        x, y = positions[i - 1]
        for dy in range(span):
            for dx in range(span):
                # Two small clusters per variant, away from every edge.
                for xx, yy in ((x + dx, y + dy), (size - 2 - dx, size - 2 - dy)):
                    source = tile[yy, xx, :3].astype(float)
                    distances = ((palette.astype(float) - source) ** 2).sum(1)
                    choices = np.flatnonzero(distances >= 24 ** 2)
                    if len(choices):
                        variant[yy, xx, :3] = palette[choices[np.argmin(distances[choices])]]
        tiles.append(variant)
    return np.concatenate(tiles, axis=1)


def identical_edges(tiles, repeat="both"):
    first = tiles[0]
    boundary = {"left": lambda t: t[:, 0], "right": lambda t: t[:, -1], "top": lambda t: t[0], "bottom": lambda t: t[-1]}
    return all(np.array_equal(boundary[edge](tile), boundary[edge](first)) for tile in tiles[1:] for edge in edges(repeat))


def variants_check(tiles):
    minimum = variant_minimum((tiles[0].shape[0] - 2) ** 2)
    differences = [variant_difference(a[1:-1, 1:-1, :3], b[1:-1, 1:-1, :3])
                   for i, a in enumerate(tiles) for b in tiles[i + 1:]]
    ok = not differences or min(differences) >= minimum
    return {"id": "variants", "ok": ok, "severity": "pass" if ok else "warning",
            "detail": f"변형 {len(tiles)}종, 내부 차이 최소 {min(differences)}칸 (기준 {minimum}칸)" if ok and differences
            else f"변형이 거의 같습니다. 내부 무늬를 {minimum}칸 이상 다르게 그려 주세요." if not ok else "변형 한 종"}


def picture_checks(img, settings, colors):
    empty = int((img[..., 3] != 255).sum())
    return [fits_check(img, settings), finalize.palette_check(colors, img),
            {"id": "alpha", "ok": empty == 0, "detail": f"빈 칸이나 반투명한 칸 {empty}개"}]


def working_bytes(path):
    try:
        return path.read_bytes()
    except FileNotFoundError:
        return None


def pinned_swatch(d, steps, confirmed_png):
    record = steps["02-pixel"]
    source = steps["01-design"]["outputs"][0]["file"] if steps["01-design"]["outputs"] else None
    pins = record.get("inputs", {})
    data = working_bytes(d / SWATCH)
    if (record["state"] == "done" and steps["04-touch"]["state"] == "done" and source and
            pins.get(source) and (d / source).is_file() and status.sha256(d / source) == pins[source] and
            data is not None and sha256(data).hexdigest() == pins.get(SWATCH) and
            sha256(confirmed_png).hexdigest() == steps["04-touch"].get("inputs", {}).get(CONFIRMED)):
        return load_rgba(BytesIO(data)), pins[SWATCH]
    return None


def pick_swatch_tiles(swatch, anchor, settings, anchor_crop):
    size, count, repeat = settings["tileSize"], settings["variants"], settings["repeat"]
    height, width = swatch.shape[:2]
    minimum = variant_minimum((size - 2) ** 2)
    contrast_floor = contrast(swatch) / 2
    anchor_profile = seam_profiles(anchor, repeat)
    anchor_score, axis = max((seam_bond(p, p), axis) for axis, p in anchor_profile.items())
    if anchor_score > 1:
        return [], [], True, (anchor_score, axis, "1번", "1번")

    points, tiles, profiles, own_scores = [anchor_crop], [anchor], [anchor_profile], [anchor_score]
    worst_rejected = None
    for y in range(height - size + 1):
        for x in range(width - size + 1):
            tile = swatch[y:y + size, x:x + size]
            if (tile[..., 3] != 255).any() or contrast(tile) < contrast_floor:
                continue
            profile = seam_profiles(tile, repeat)
            score, axis = max((seam_bond(p, p), axis) for axis, p in profile.items())
            if score > 1:
                if worst_rejected is None or score > worst_rejected[0]:
                    worst_rejected = score, axis, "견본 후보", "같은 후보"
                continue
            points.append((x, y))
            tiles.append(tile)
            profiles.append(profile)
            own_scores.append(score)

    @lru_cache(maxsize=32768)
    def compare(i, j):
        joins = [(seam_bond(left[axis], right[axis]), axis, forward)
                 for left, right, forward in ((profiles[i], profiles[j], True), (profiles[j], profiles[i], False))
                 for axis in left]
        # Keep the order internally so a diagnostic can name the offending sides.
        score, axis, forward = max(joins)
        first_point, second_point = points[i], points[j]
        distance, far_enough = 0, True
        if first_point is not None and second_point is not None:
            dx, dy = abs(first_point[0] - second_point[0]), abs(first_point[1] - second_point[1])
            distance = dx ** 2 + dy ** 2
            far_enough = 2 * max(dx, dy) >= size
        diff = variant_difference(tiles[i][1:-1, 1:-1, :3], tiles[j][1:-1, 1:-1, :3]) if score <= 1 and far_enough else 0
        return score, axis, forward, diff, distance

    # Keep exact combinations for ordinary swatches. Bound the wider search without
    # discarding an already found smaller set, and disclose pruning in the record.
    limit = None if len(tiles) <= 96 or (count <= 3 and len(tiles) <= 384) else 256
    complete = True
    best = (round(anchor_score, 2), 0, 0, (0,))
    states = [best]

    def extensions(previous):
        nonlocal worst_rejected
        for score, negative_spread, negative_diff, chosen in previous:
            for j in range(chosen[-1] + 1, len(tiles)):
                bonds = [compare(i, j) for i in chosen]
                rejected = [(s, axis, pos if forward else len(chosen) + 1, len(chosen) + 1 if forward else pos)
                            for pos, (s, axis, forward, _, _) in enumerate(bonds, 1) if s > 1]
                if rejected:
                    s, axis, first, second = max(rejected)
                    if worst_rejected is None or s > worst_rejected[0]:
                        worst_rejected = s, axis, f"{first}번", f"{second}번"
                    continue
                if any(diff < minimum for _, _, _, diff, _ in bonds):
                    continue
                yield (round(max(score, own_scores[j], *(join[0] for join in bonds)), 2),
                       negative_spread - sum(join[4] for join in bonds),
                       negative_diff - sum(join[3] for join in bonds), (*chosen, j))

    for target in range(2, count + 1):
        if not states:
            break
        next_states = extensions(states)
        if target == count:
            found = min(next_states, default=None)
            if found is not None:
                best = found
            break
        states = list(next_states) if limit is None else nsmallest(limit + 1, next_states)
        if not states:
            break
        if limit is not None and len(states) > limit:
            complete = False
            states.pop()
        best = min(states)
    chosen = best[-1]
    return [tiles[i] for i in chosen], [points[i] for i in chosen[1:]], complete, worst_rejected


def seam_check(id, scores, success):
    severity = max((edge["severity"] for edge in scores), key=("pass", "warning", "fail").index)
    details = list(dict.fromkeys(edge["detail"] for edge in scores if edge["severity"] == severity))
    return {"id": id, "ok": severity != "fail", "severity": severity,
            "detail": success if severity == "pass" else " · ".join(details)}


def run(d):
    d = Path(d)
    spec = finalize.begin(d, "material", STEP, "재질 요청에서만 마무리할 수 있습니다.")
    settings, colors = spec["material"], spec["criteria"]["palette"]["colors"]
    size, count = settings["tileSize"], settings["variants"]
    out = d / STEP
    working = out / "tiles.png"
    confirmed_png = (d / CONFIRMED).read_bytes()
    confirmed_img = load_rgba(BytesIO(confirmed_png))
    confirmed = picture_checks(confirmed_img, settings, colors)
    input_check = finalize.confirmed_picture_check(confirmed, "확정한 픽셀 그림의 크기·색·빈 칸 검사")
    if not input_check["ok"]:
        detail = " · ".join(check["detail"] for check in confirmed if not check["ok"])
        finalize.record_checks(d, STEP, "failed", [input_check, *confirmed], message=f"확정한 그림: {detail}. 픽셀 그림을 다시 요청하세요.")
        return 1
    original = working_bytes(working)
    base = load_rgba(BytesIO(original)) if original is not None else confirmed_img
    picture = picture_checks(base, settings, colors)
    if not all(c["ok"] for c in picture):
        detail = " · ".join(check["detail"] for check in picture if not check["ok"])
        finalize.record_checks(d, STEP, "failed", [input_check, *picture], message=f"작업 중인 재질: {detail}. 마무리를 다시 요청하세요.")
        return 1
    steps = status.read_status(d)["steps"]
    record = out / "swatch.json"
    from_swatch = uses_swatch(settings) and (record.is_file() or
        (original is None and confirmed_img.shape[1] == size and SWATCH in steps["02-pixel"].get("inputs", {})))
    provenance = None

    def stop(id, message):
        finalize.record_checks(d, STEP, "failed", [input_check, *picture, {"id": id, "ok": False, "detail": message}],
                               message=message)
        print(message, file=sys.stderr)
        return 1

    if from_swatch and original is None:
        source = pinned_swatch(d, steps, confirmed_png)
        if source is None or min(source[0].shape[:2]) < size * 2:
            return stop("swatchSource", "현재 시도의 견본이나 확정 그림이 검사 기록과 다릅니다. 픽셀 그림을 다시 요청하세요.")
        recovered, source_hash = source
        swatch = to_palette(recovered, colors)
        first = load_rgba(d / "02-pixel/pixel.png")
        anchor_crop = next(((x, y) for y in range(swatch.shape[0] - size + 1)
                            for x in range(swatch.shape[1] - size + 1)
                            if np.array_equal(swatch[y:y + size, x:x + size], first)), None)
        chosen, crops, complete, rejected = pick_swatch_tiles(swatch, base, settings, anchor_crop)
        if len(chosen) < count:
            match = f"요청 {count}장 중 함께 쓸 수 있는 타일 {len(chosen)}장"
            if not complete:
                match += " (일부 조합 검사)"
            worst = (f"{mixed_label(*rejected[1:])} {rejected[0]:.2f} / 1.00"
                     if rejected else "이음새를 비교할 만큼 무늬가 다른 후보가 부족합니다")
            return stop("swatchVariants", f"{match} · {worst}. 장수를 줄여 다시 요청하거나 그림을 고치세요.")
        row = np.concatenate(chosen, axis=1)
        provenance = {"source": {"file": SWATCH, "sha256": source_hash},
                      "crops": [{"x": x, "y": y} for x, y in crops], "completeSearch": complete}
    elif from_swatch:
        if base.shape[1] != size * count:
            return stop("swatchSheet", f"작업 중인 재질이 {size * count}×{size}px가 아닙니다. 작업 그림을 고친 뒤 다시 검사하세요.")
        row = base
    else:
        row = make_variants(base, count, colors) if base.shape[1] == size else base
    tiles = [row[:, i * size:(i + 1) * size] for i in range(count)]
    seams = [seam_scores(tile, settings["repeat"]) for tile in tiles]
    meta = {"version": 1, **{k: settings[k] for k in ("tileSize", "repeat", "variants")},
            "view": settings.get("view", "side"), "seams": seams}
    checks = [input_check, *picture_checks(row, settings, colors), variants_check(tiles)]
    scores = [edge for scores in seams for edge in scores]
    seam = seam_check("selfSeams" if from_swatch else "seams", scores, "반복 방향의 이음새 점수 1 이하")
    if from_swatch:
        mixed = mixed_seams([seam_profiles(tile, settings["repeat"]) for tile in tiles])
        meta["mixedSeams"] = mixed
        pair_checks = [{**join, "detail": f"{mixed_label(join['axis'], str(join['from']) + '번', str(join['to']) + '번')} {join['score']:.2f} / 1.00"}
                       for join in mixed]
        checks.extend((seam, seam_check("mixedSeams", pair_checks, "섞어 붙인 모든 이음새 점수 1 이하")))
    else:
        # Preserve the old review text, including any warnings alongside a failure.
        details = list(dict.fromkeys(edge["detail"] for edge in scores if edge["severity"] != "pass"))
        checks.extend(({"id": "edges", "ok": identical_edges(tiles, settings["repeat"]), "detail": "반복 방향의 가장자리가 모든 변형에서 같음"},
                       {**seam, "detail": " · ".join(details) if details else seam["detail"]}))
    def changed():
        message = "검사하는 동안 작업 중인 재질 그림이 바뀌었습니다. 저장을 마치고 다시 검사하세요."
        finalize.record_checks(d, STEP, "failed", [*checks, {"id": "workingChanged", "ok": False, "detail": message}], message=message)
        return 1

    if working_bytes(working) != original:
        return changed()
    published = original
    if original is None or base.shape != row.shape:
        published = png_bytes(Image.fromarray(row))
        if original is None:
            # A retry must see the swatch route as soon as the working sheet exists.
            if provenance is not None:
                status.write_json_atomic(record, provenance)
            try:
                with working.open("xb") as stream:
                    stream.write(published)
            except FileExistsError:
                return changed()
        else:
            if working_bytes(working) != original:
                return changed()
            replace_bytes(working, published)
    if working_bytes(working) != published:
        return changed()
    replace_bytes(d / "tiles.png", published)
    status.write_json_atomic(d / "material.json", meta)
    tiled = np.tile(tiles[0], (3, 3, 1))
    Image.fromarray(tiled).resize((size * 12, size * 12), Image.Resampling.NEAREST).save(out / "review" / "tiled-3x3-4x.png")
    for i, tile in enumerate(tiles[1:], 2):
        Image.fromarray(np.tile(tile, (3, 3, 1))).resize((size * 12, size * 12), Image.Resampling.NEAREST).save(out / "review" / f"tiled-{i}-3x3-4x.png")
    outputs = [{"file": "tiles.png", "label": "재질 타일"}, {"file": "material.json", "label": "재질 정보"}]
    pins = {f"{STEP}/tiles.png": sha256(published).hexdigest()} if from_swatch else None
    if from_swatch and record.is_file():
        pins[f"{STEP}/swatch.json"] = status.sha256(record)
    finalize.record_checks(d, STEP, "needs_review", checks, outputs, input_hashes=pins)
    print(json.dumps({"checks": checks, "seams": seams}, ensure_ascii=False, indent=1))
    return 0


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("asset_dir", type=Path)
    sys.exit(run(ap.parse_args().asset_dir))
