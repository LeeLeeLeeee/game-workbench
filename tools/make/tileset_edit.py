"""Read or repaint pixels of the tiles marked in a Workbench finishing retry."""
import argparse
import json
import sys
from pathlib import Path
from tempfile import NamedTemporaryFile

from PIL import Image

import status
import tileset
from pixel import load_rgba
from tileset_geometry import tile_mask, tile_size, valid_fix
from touch import colour


def repaint(targets, patches, mask, palette):
    touched = set()
    h, w = mask.shape
    for i, patch in enumerate(patches, 1):
        if not isinstance(patch, dict):
            raise status.Stop(f"패치 {i}의 형식을 확인하세요.")
        tile, x, y = (patch.get(k) for k in ("tile", "x", "y"))
        if type(tile) is not int or tile not in targets:
            raise status.Stop(f"패치 {i}의 타일 {tile}은 이번 요청에서 표시하지 않았습니다.")
        if type(x) is not int or type(y) is not int or not (0 <= x < w and 0 <= y < h and mask[y, x]):
            raise status.Stop(f"패치 {i}의 좌표 ({x}, {y})는 칠할 수 있는 타일 안에 있어야 합니다.")
        key = (tile, x, y)
        if key in touched:
            raise status.Stop(f"패치 {i}에 앞에서 지정한 칸이 다시 나옵니다.")
        touched.add(key)
        before, after = patch.get("before"), patch.get("after")
        if not isinstance(after, str) or after.lower() not in palette:
            raise status.Stop(f"패치 {i}의 새 색을 제작 팔레트에서 고르세요.")
        after = after.lower()
        image = targets[tile]
        current = colour(image[y, x])
        if current == after:
            continue
        if not isinstance(before, str) or current != before.lower():
            raise status.Stop(f"패치 {i}의 현재 색은 {current}입니다. before를 확인하세요.")
        image[y, x] = (*bytes.fromhex(after[1:]), 255)
    return {tile for tile, _, _ in touched}


def run(d, read=None):
    _, spec, _, job, decisions = status.load(d)
    if spec.get("kind") != "tileset":
        raise status.Stop("타일셋에서만 타일을 손질할 수 있습니다.")
    step = job["steps"][tileset.STEP]
    if step["state"] not in ("pending", "running", "needs_review") or job["steps"]["04-touch"]["state"] != "done":
        raise status.Stop("픽셀 그림을 확정한 뒤, 마무리에서 타일을 표시해 다시 요청하세요.")
    handled = {i for record in job["steps"].values() for i in record["handled"]}
    if any(dec["id"] not in handled for dec in decisions):
        raise status.Stop("먼저 status.py prepare로 앱의 결정을 읽으세요.")
    if status.changed_inputs(d, step) or status.changed_inputs(d, job["steps"]["04-touch"]) or status.aseprite_edited(d):
        raise status.Stop("확정한 픽셀 그림이 바뀌었습니다. status.py prepare에서 이유를 확인하세요.")
    settings, colors = spec["tileset"], spec["criteria"]["palette"]["colors"]
    out = d / tileset.STEP
    if not out.resolve().is_relative_to(d):
        raise status.Stop("마무리 작업 폴더는 이번 에셋 안에 있어야 합니다.")
    marks = json.loads((out / "edits.json").read_text(encoding="utf-8")) if (out / "edits.json").exists() else None
    latest = max((dec for dec in decisions if dec["step"] == tileset.STEP), key=status.decision_number, default=None)
    if not latest or latest["kind"] != "fix" or not valid_fix(settings, latest.get("edits")) or marks != {**latest["edits"], "source": "app"}:
        raise status.Stop("앱에서 표시한 타일을 다시 요청하세요.")
    w, h = tile_size(settings)
    working, lower_file = out / "tiles.png", out / "lower.png"
    atlas = load_rgba(working)
    lower = atlas[:h, :w] if settings["layout"] == 16 else load_rgba(lower_file)
    if not all(c["ok"] for c in tileset.atlas_checks(atlas, lower, settings, colors)):
        raise status.Stop("작업 타일 모음의 크기·색·투명도 검사를 통과하지 못했습니다.")
    targets = {tile: lower if tile == -1 else atlas[tile // 8 * h:(tile // 8 + 1) * h, tile % 8 * w:(tile % 8 + 1) * w]
               for tile in marks["tiles"]}
    if read is not None:
        if read not in targets:
            raise status.Stop(f"타일 {read}은 이번 요청에서 표시하지 않았습니다.")
        print(json.dumps({"tile": read, "rows": [[colour(px) for px in row] for row in targets[read]]}))
        return 0
    document = json.loads((out / "tile-patches.json").read_text(encoding="utf-8"))
    patches = document.get("patches") if isinstance(document, dict) else None
    if not isinstance(patches, list) or not patches:
        raise status.Stop("05-tileset/tile-patches.json에 고칠 칸을 적으세요.")
    changed = repaint(targets, patches, tile_mask(settings), {c.lower() for c in colors})
    for needs_save, path, image in ((bool(changed - {-1}), working, atlas), (-1 in changed, lower_file, lower)):
        if not needs_save:
            continue
        with NamedTemporaryFile(dir=out, suffix=".png", delete=False) as temp:
            source = Path(temp.name)
        try:
            Image.fromarray(image).save(source)
            source.replace(path)
        finally:
            source.unlink(missing_ok=True)
    return tileset.run(d)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("asset_dir", type=Path)
    ap.add_argument("--read", type=int, metavar="TILE")
    args = ap.parse_args()
    try:
        sys.exit(run(args.asset_dir.resolve(), args.read))
    except (OSError, ValueError, status.Stop) as error:
        ap.exit(2, f"{error}\n")
