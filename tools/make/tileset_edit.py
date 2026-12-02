"""Read or repaint pixels of the tiles marked in a Workbench finishing retry."""
import argparse
from base64 import b64encode
from contextlib import ExitStack, contextmanager
import fcntl
from hashlib import sha256
from io import BytesIO
import json
import os
import sys
from pathlib import Path
from tempfile import NamedTemporaryFile

import numpy as np
from PIL import Image

import status
import tileset
from pixel import load_rgba
from tileset_geometry import neighbour_pairs, tile_mask, tile_size, valid_fix
from touch import colour


@contextmanager
def lock_asset(d):
    # The asset directory survives retry archival of the step's files.
    fd = os.open(d, os.O_RDONLY)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
        yield
    finally:
        os.close(fd)


def repaint(targets, patches, mask, palette):
    touched = set()
    changed = set()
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
        changed.add(tile)
    return changed


DIRECTIONS = ("right", "bottom")


def work_images(d, settings, folder):
    files = [folder / "tiles.png", *([folder / "lower.png"] if settings["layout"] == 47 else [])]
    if any(not path.resolve().is_relative_to(d) or path.is_symlink() for path in files):
        raise status.Stop("타일 작업 PNG는 이번 에셋 폴더 안에 있어야 합니다.")
    return {path: path.read_bytes() for path in files}


def decode(images, settings, colors):
    atlas, *bottom = [load_rgba(BytesIO(content)) for content in images.values()]
    w, h = tile_size(settings)
    lower = bottom[0] if bottom else atlas[:h, :w]
    if not all(c["ok"] for c in tileset.atlas_checks(atlas, lower, settings, colors)):
        raise status.Stop("작업 타일 모음의 크기·색·투명도 검사를 통과하지 못했습니다.")
    return atlas, lower


def image_hashes(images):
    return {path.name: sha256(content).hexdigest() for path, content in images.items()}


def inspect(d, tile=None):
    _, spec, _, _, _ = status.load(d)
    if spec.get("kind") != "tileset":
        raise status.Stop("타일셋에서만 검사 위치를 볼 수 있습니다.")
    settings = spec["tileset"]
    if tile is not None and tile not in range(-int(settings["layout"] == 47), settings["layout"]):
        raise status.Stop("확인할 타일 번호를 읽을 수 없습니다.")
    work = d / tileset.STEP
    with lock_asset(d):
        try:
            images = work_images(d, settings, work)
            editable = True
        except FileNotFoundError:
            images = work_images(d, settings, d)
            editable = False
        atlas, lower = decode(images, settings, spec["criteria"]["palette"]["colors"])
        tiles = tileset.split(atlas, settings)
        masks = []
        previews = {}
        mask_check = tileset.masks_check(tiles, lower, settings, d, failures=masks, preview_tile=tile, previews=previews)
        unknown = not mask_check["ok"] and not masks
        mismatches, _ = tileset.check_neighbours(tiles, lower, settings)
    width, _ = tile_size(settings)
    edges = {}
    for direction in DIRECTIONS:
        ay, ax, by, bx = tileset.edge_pairs(settings, direction)
        edges[direction] = np.stack((ay * width + ax, by * width + bx), axis=1).tolist()
    urls = {p.name: "data:image/png;base64," + b64encode(content).decode("ascii") for p, content in images.items()}
    hashes = image_hashes(images)
    return {"atlas": urls["tiles.png"], "atlasSha256": hashes["tiles.png"], "editable": editable,
            **({"lower": urls["lower.png"], "lowerSha256": hashes["lower.png"]} if "lower.png" in urls else {}),
            "mismatches": mismatches, "masksOk": mask_check["ok"], "maskFailures": masks, "edges": edges,
            **({"maskProblem": tileset.MASK_COLOURS_UNKNOWN} if unknown else {}),
            **({"maskTransforms": previews} if previews else {}),
            "pairs": {direction: neighbour_pairs(settings["layout"], direction) for direction in DIRECTIONS}}


def transform_once(d, out, settings, colors, latest, step):
    edits = latest["edits"]
    images = work_images(d, settings, out)
    before = {"tiles.png": edits["atlasSha256"]}
    if settings["layout"] == 47:
        before["lower.png"] = edits["lowerSha256"]
    hashes = image_hashes(images)
    receipt_file = out / "applied-tile-transform.json"
    receipt = None
    if receipt_file.exists():
        receipt = json.loads(receipt_file.read_text(encoding="utf-8"))
        if (not isinstance(receipt, dict) or receipt.get("version") != 1
                or not isinstance(receipt.get("afterSha256"), dict) or receipt.get("decision") != latest["id"]
                or receipt.get("beforeSha256") != before or set(receipt["afterSha256"]) != set(before)):
            raise status.Stop("이 보정의 적용 기록을 읽을 수 없습니다.")
        if hashes == receipt.get("afterSha256"):
            if step["state"] == "needs_review" and step["checks"] and all(
                    c["ok"] or c["id"] != "aseprite" for c in step["checks"]):
                return 0 if all(c["ok"] for c in step["checks"]) else 1
            return tileset.run(d, expected_work=hashes, tile_transform_decision=latest["id"])
    if hashes != before or step["state"] == "needs_review":
        raise status.Stop("미리 보기 뒤 작업 PNG가 바뀌었습니다. 마무리를 다시 검사한 뒤 보정할 타일을 여세요.")
    t = edits["transforms"][0]
    atlas, lower = decode(images, settings, colors)
    w, h = tile_size(settings)
    tile = t["tile"]
    image = lower if tile == -1 else atlas
    target = lower if tile == -1 else atlas[tile // 8 * h:(tile // 8 + 1) * h, tile % 8 * w:(tile % 8 + 1) * w]
    target[:] = tileset.oriented_tile(target, t["rotate"], t["flipX"], t["flipY"]).copy()
    path = out / ("lower.png" if tile == -1 else "tiles.png")
    with ExitStack() as cleanup:
        with NamedTemporaryFile(dir=out, suffix=".png", delete=False) as temp:
            staged = Path(temp.name)
        cleanup.callback(staged.unlink, missing_ok=True)
        Image.fromarray(image).save(staged)
        # Save the intended hash before swapping the PNG so a crash on either side can resume.
        after = {**before, path.name: sha256(staged.read_bytes()).hexdigest()}
        journal = {"version": 1, "decision": latest["id"], "beforeSha256": before, "afterSha256": after}
        if receipt is not None and receipt != journal:
            raise status.Stop("이 보정의 적용 기록이 작업 PNG와 맞지 않습니다.")
        if receipt is None:
            status.write_json_atomic(receipt_file, journal)
        if work_images(d, settings, out) != images:
            raise status.Stop("미리 보기 뒤 작업 PNG가 바뀌었습니다. 마무리를 다시 검사한 뒤 보정할 타일을 여세요.")
        staged.replace(path)
    return tileset.run(d, expected_work=after, tile_transform_decision=latest["id"])


def run(d, read=None, prepare=False):
    d = Path(d).resolve()
    with lock_asset(d):
        if prepare:
            prepared = status.prepare(d)
            if prepared["next"] != tileset.STEP:
                raise status.Stop(prepared["stop"] or "타일셋 마무리 차례가 아닙니다.")
        return edit(d, read)


def recheck(d):
    with lock_asset(d):
        _, spec, _, job, decisions = status.load(d)
        if spec.get("kind") != "tileset":
            raise status.Stop("타일셋에서만 작업 PNG를 다시 검사할 수 있습니다.")
        step = job["steps"][tileset.STEP]
        if step["state"] != "needs_review" or any(
                record["state"] != "done" for sid, record in job["steps"].items() if sid != tileset.STEP):
            raise status.Stop("작업이 끝난 뒤 타일셋을 다시 열어 확인하세요.")
        handled = {i for record in job["steps"].values() for i in record["handled"]}
        if any(dec["id"] not in handled for dec in decisions):
            raise status.Stop("먼저 status.py prepare로 앱의 결정을 읽으세요.")
        if status.changed_inputs(d, step) or status.changed_inputs(d, job["steps"]["04-touch"]) or status.aseprite_edited(d):
            raise status.Stop("확정한 픽셀 그림이 바뀌었습니다. 픽셀 그림을 다시 요청하세요.")
        hashes = image_hashes(work_images(d, spec["tileset"], d / tileset.STEP))
        try:
            return tileset.run(d, expected_work=hashes)
        except (OSError, ValueError, status.Stop) as error:
            status.finish(d, tileset.STEP, "failed", cause="tool", message=str(error))
            raise


def edit(d, read):
    _, spec, _, job, decisions = status.load(d)
    if spec.get("kind") != "tileset":
        raise status.Stop("타일셋에서만 타일을 손질할 수 있습니다.")
    step = job["steps"][tileset.STEP]
    if job["steps"]["04-touch"]["state"] != "done":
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
    if "transforms" in latest["edits"]:
        if read is not None:
            raise status.Stop("회전·반전 요청은 타일을 다시 그리지 않고 그대로 적용하세요.")
        if step["state"] not in ("pending", "running", "needs_review", "failed"):
            raise status.Stop("마무리에서 타일을 다시 요청하세요.")
        try:
            return transform_once(d, out, settings, colors, latest, step)
        except (OSError, ValueError, status.Stop) as error:
            if status.read_status(d)["steps"][tileset.STEP]["state"] != "needs_review":
                status.finish(d, tileset.STEP, "failed", cause="tool", message=str(error))
            raise
    if step["state"] not in ("pending", "running", "needs_review"):
        raise status.Stop("마무리에서 타일을 표시해 다시 요청하세요.")
    if read is None:
        patch_file = out / "tile-patches.json"
        receipt_file = out / "applied-tile-patches.json"
        document = json.loads(patch_file.read_text(encoding="utf-8")) if patch_file.exists() else None
        patches = document.get("patches") if isinstance(document, dict) else None
        digest = sha256(json.dumps(patches, sort_keys=True).encode()).hexdigest()
        receipt = {"version": 1, "decision": latest["id"], "patchesSha256": digest}
        if step["state"] == "needs_review":
            if not receipt_file.exists() or status.read_json(receipt_file) != receipt or not step["checks"]:
                raise status.Stop("검토 중인 타일을 고치려면 앱에서 다시 요청하세요.")
            print(json.dumps(step["checks"], ensure_ascii=False))
            return 0 if all(check["ok"] for check in step["checks"]) else 1
        if not isinstance(patches, list) or not patches:
            raise status.Stop("05-tileset/tile-patches.json에 고칠 칸을 적으세요.")
    w, h = tile_size(settings)
    working, lower_file = out / "tiles.png", out / "lower.png"
    originals = {path: path.read_bytes() for path in ((working,) if settings["layout"] == 16 else (working, lower_file))}
    atlas = load_rgba(BytesIO(originals[working]))
    lower = atlas[:h, :w] if settings["layout"] == 16 else load_rgba(BytesIO(originals[lower_file]))
    if not all(c["ok"] for c in tileset.atlas_checks(atlas, lower, settings, colors)):
        raise status.Stop("작업 타일 모음의 크기·색·투명도 검사를 통과하지 못했습니다.")
    targets = {tile: lower if tile == -1 else atlas[tile // 8 * h:(tile // 8 + 1) * h, tile % 8 * w:(tile % 8 + 1) * w]
               for tile in marks["tiles"]}
    if read is not None:
        if read not in targets:
            raise status.Stop(f"타일 {read}은 이번 요청에서 표시하지 않았습니다.")
        print(json.dumps({"tile": read, "rows": [[colour(px) for px in row] for row in targets[read]]}))
        return 0
    changed = repaint(targets, patches, tile_mask(settings), {c.lower() for c in colors})
    with ExitStack() as cleanup:
        staged = {}
        for needs_save, path, image in ((bool(changed - {-1}), working, atlas), (-1 in changed, lower_file, lower)):
            if not needs_save:
                continue
            with NamedTemporaryFile(dir=out, suffix=".png", delete=False) as temp:
                source = Path(temp.name)
            cleanup.callback(source.unlink, missing_ok=True)
            Image.fromarray(image).save(source)
            staged[path] = source
        if any(not path.exists() or path.read_bytes() != content for path, content in originals.items()):
            raise status.Stop("작업 PNG가 읽은 뒤 바뀌었습니다. 타일을 다시 읽고 패치를 확인하세요.")
        for path, source in staged.items():
            source.replace(path)
    status.write_json_atomic(receipt_file, receipt)
    return tileset.run(d)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("asset_dir", type=Path)
    modes = ap.add_mutually_exclusive_group()
    modes.add_argument("--read", type=int, metavar="TILE")
    modes.add_argument("--inspect", action="store_true")
    modes.add_argument("--prepare", action="store_true")
    modes.add_argument("--recheck", action="store_true")
    ap.add_argument("--tile", type=int)
    args = ap.parse_args()
    try:
        if args.inspect:
            print(json.dumps(inspect(args.asset_dir.resolve(), args.tile), ensure_ascii=False, separators=(",", ":")))
        elif args.recheck:
            sys.exit(recheck(args.asset_dir.resolve()))
        else:
            sys.exit(run(args.asset_dir, args.read, args.prepare))
    except (OSError, ValueError, status.Stop) as error:
        ap.exit(2, f"{error}\n")
