"""05-material: seam scores, edge-preserving variants, tiles.png and material.json.

  python3 tools/make/material_tile.py <asset_dir>

Edit 05-material/tiles.png to refine the result, then run again. The confirmed 04 picture is read only.
"""
import argparse
import json
import sys
from io import BytesIO
from pathlib import Path

import numpy as np
from PIL import Image

import status
from _common.files import png_bytes, replace_bytes
from kinds import finalize
from material_geometry import edges, fits_check, seam_scores, variant_difference, variant_minimum
from pixel import load_rgba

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


def run(d):
    d = Path(d)
    spec = finalize.begin(d, "material", STEP, "재질 요청에서만 마무리할 수 있습니다.")
    settings, colors = spec["material"], spec["criteria"]["palette"]["colors"]
    size, count = settings["tileSize"], settings["variants"]
    out = d / STEP
    working = out / "tiles.png"
    confirmed_img = finalize.load_confirmed_picture(d)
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
    row = make_variants(base, count, colors) if base.shape[1] == size else base
    tiles = [row[:, i * size:(i + 1) * size] for i in range(count)]
    seams = [seam_scores(tile, settings["repeat"]) for tile in tiles]
    meta = {"version": 1, **{k: settings[k] for k in ("tileSize", "repeat", "variants")}, "seams": seams}
    severity = max((edge["severity"] for scores in seams for edge in scores), key=("pass", "warning", "fail").index)
    details = list(dict.fromkeys(edge["detail"] for scores in seams for edge in scores if edge["severity"] != "pass"))
    checks = [input_check, *picture_checks(row, settings, colors), variants_check(tiles),
              {"id": "edges", "ok": identical_edges(tiles, settings["repeat"]), "detail": "반복 방향의 가장자리가 모든 변형에서 같음"},
              {"id": "seams", "ok": severity != "fail", "severity": severity,
               "detail": " · ".join(details) if details else "반복 방향의 이음새 점수 1 이하"}]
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
    finalize.record_checks(d, STEP, "needs_review", checks, outputs)
    print(json.dumps({"checks": checks, "seams": seams}, ensure_ascii=False, indent=1))
    return 0


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("asset_dir", type=Path)
    sys.exit(run(ap.parse_args().asset_dir))
