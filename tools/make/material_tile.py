"""05-material: seam scores, edge-preserving variants, tiles.png and material.json.

  python3 tools/make/material_tile.py <asset_dir>

Edit 05-material/tiles.png to refine the result, then run again. The confirmed 04 picture is read only.
"""
import argparse
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

import status
from material_geometry import edges, fits_check, seam_scores
from pixel import load_rgba, off_palette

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
    minimum = max(4, int(np.ceil((tiles[0].shape[0] - 2) ** 2 * 0.015)))
    differences = [int((np.abs(a[1:-1, 1:-1, :3].astype(float) - b[1:-1, 1:-1, :3]).max(-1) >= 8).sum())
                   for i, a in enumerate(tiles) for b in tiles[i + 1:]]
    ok = not differences or min(differences) >= minimum
    return {"id": "variants", "ok": ok, "severity": "pass" if ok else "warning",
            "detail": f"변형 {len(tiles)}종, 내부 차이 최소 {min(differences)}칸 (기준 {minimum}칸)" if ok and differences
            else f"변형이 거의 같습니다. 내부 무늬를 {minimum}칸 이상 다르게 그려 주세요." if not ok else "변형 한 종"}


def picture_checks(img, settings, colors):
    bad = off_palette(img, colors)
    empty = int((img[..., 3] != 255).sum())
    return [fits_check(img, settings), {"id": "palette", "ok": bad == 0, "detail": f"팔레트 밖 색 {bad}개"},
            {"id": "alpha", "ok": empty == 0, "detail": f"빈 칸이나 반투명한 칸 {empty}개"}]


def run(d):
    d = Path(d)
    _, spec, _, _, _ = status.load(d)
    if spec.get("kind") != "material":
        raise status.Stop("재질 요청에서만 마무리할 수 있습니다.")
    status.start(d, STEP)
    settings, colors = spec["material"], spec["criteria"]["palette"]["colors"]
    size, count = settings["tileSize"], settings["variants"]
    out = d / STEP
    (out / "review").mkdir(parents=True, exist_ok=True)
    working = out / "tiles.png"
    confirmed = picture_checks(load_rgba(d / "04-touch" / "base.png"), settings, colors)
    input_check = {"id": "confirmedPicture", "ok": all(c["ok"] for c in confirmed), "detail": "확정한 픽셀 그림의 크기·색·빈 칸 검사"}
    if not input_check["ok"]:
        detail = " · ".join(check["detail"] for check in confirmed if not check["ok"])
        status.write_json_atomic(out / "checks.json", [input_check, *confirmed])
        status.finish(d, STEP, "failed", checks=[input_check, *confirmed], message=f"확정한 그림: {detail}. 픽셀 그림을 다시 요청하세요.")
        return 1
    base = load_rgba(working if working.exists() else d / "04-touch" / "base.png")
    picture = picture_checks(base, settings, colors)
    if not all(c["ok"] for c in picture):
        detail = " · ".join(check["detail"] for check in picture if not check["ok"])
        status.write_json_atomic(out / "checks.json", [input_check, *picture])
        status.finish(d, STEP, "failed", checks=[input_check, *picture], message=f"작업 중인 재질: {detail}. 마무리를 다시 요청하세요.")
        return 1
    row = make_variants(base, count, colors) if base.shape[1] == size else base
    Image.fromarray(row).save(working)
    Image.fromarray(row).save(d / "tiles.png")
    tiles = [row[:, i * size:(i + 1) * size] for i in range(count)]
    seams = [seam_scores(tile, settings["repeat"]) for tile in tiles]
    meta = {"version": 1, **{k: settings[k] for k in ("tileSize", "repeat", "variants")}, "seams": seams}
    status.write_json_atomic(d / "material.json", meta)
    tiled = np.tile(tiles[0], (3, 3, 1))
    Image.fromarray(tiled).resize((size * 12, size * 12), Image.Resampling.NEAREST).save(out / "review" / "tiled-3x3-4x.png")
    for i, tile in enumerate(tiles[1:], 2):
        Image.fromarray(np.tile(tile, (3, 3, 1))).resize((size * 12, size * 12), Image.Resampling.NEAREST).save(out / "review" / f"tiled-{i}-3x3-4x.png")
    severity = max((edge["severity"] for scores in seams for edge in scores), key=("pass", "warning", "fail").index)
    details = list(dict.fromkeys(edge["detail"] for scores in seams for edge in scores if edge["severity"] != "pass"))
    checks = [input_check, *picture_checks(row, settings, colors), variants_check(tiles),
              {"id": "edges", "ok": identical_edges(tiles, settings["repeat"]), "detail": "반복 방향의 가장자리가 모든 변형에서 같음"},
              {"id": "seams", "ok": severity != "fail", "severity": severity,
               "detail": " · ".join(details) if details else "반복 방향의 이음새 점수 1 이하"}]
    status.write_json_atomic(out / "checks.json", checks)
    outputs = [{"file": "tiles.png", "label": "재질 타일"}, {"file": "material.json", "label": "재질 정보"},
               {"file": f"{STEP}/review/tiled-3x3-4x.png", "label": "이어 붙인 재질"}]
    status.finish(d, STEP, "needs_review", outputs, checks=checks)
    print(json.dumps({"checks": checks, "seams": seams}, ensure_ascii=False, indent=1))
    return 0


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("asset_dir", type=Path)
    sys.exit(run(ap.parse_args().asset_dir))
