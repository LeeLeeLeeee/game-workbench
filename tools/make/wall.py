"""05-wall: cut the confirmed wall sheet and inspect its assembled sample room."""
import argparse
import fcntl
import os
import sys
from hashlib import sha256
from io import BytesIO
from pathlib import Path

import numpy as np
from PIL import Image

import status
from kinds import finalize, wall

STEP = "05-wall"
SOURCE = "04-touch/base.png"


def finish(d, state, checks, source_hash, outputs=(), message=None):
    status.write_json_atomic(d / STEP / "checks.json", checks)
    status.finish(d, STEP, state, outputs, checks=checks, message=message, input_hashes={SOURCE: source_hash})


def run(d):
    d = Path(d).resolve()
    spec = finalize.begin(d, "wall", STEP, "벽 세트 요청에서만 마무리할 수 있습니다.")
    settings, colors = spec["wall"], spec["criteria"]["palette"]["colors"]
    size = settings["tileSize"]
    source_bytes = (d / SOURCE).read_bytes()
    source_hash = sha256(source_bytes).hexdigest()
    with Image.open(BytesIO(source_bytes)) as picture:
        source = np.array(picture.convert("RGBA"))
    checks = [*wall.picture_checks(source, settings), finalize.palette_check(colors, source)]
    if not all(check["ok"] for check in checks):
        finish(d, "failed", checks, source_hash, message="확정한 그림의 크기, 색 또는 투명 칸을 확인하세요.")
        return 1

    low = size // 2
    high = wall.extract(source, settings)
    lows = [wall.low_piece(piece, size, low) for piece in high]
    walls = wall.room_layout(settings["layout"])
    issues, pairs = wall.seam_issues(high, lows, walls, size)
    bad_pairs = len({tuple(map(tuple, issue["cells"])) for issue in issues if "cells" in issue})
    rectangles = sum(issue["type"] == "dark-cap-rectangle" for issue in issues)
    checks.append({"id": "seams", "ok": not issues, "detail": f"이음 {pairs}곳 중 {bad_pairs}곳 색 차이 · 모서리 윗면 어두운 네모 {rectangles}곳"})
    status.write_json_atomic(d / STEP / "seams.json", {"pairs": pairs, "issues": issues})

    review = f"{STEP}/review/room.png"
    wall.render_room(high, lows, walls, size, wall.registered_actor(d.parents[2])).save(d / review)
    metadata = wall.manifest(settings, low)
    outputs = [{"file": review, "label": "인물을 세운 견본 방"}, {"file": f"{STEP}/seams.json", "label": "이음 검사 상세"}]
    for key, label, pieces in (("high", "높은 벽 조각", high), ("low", "낮은 벽 조각", lows)):
        name = metadata[key]["file"]
        Image.fromarray(np.concatenate(pieces, axis=1)).save(d / name)
        outputs.append({"file": name, "label": label})
    status.write_json_atomic(d / "wall.json", metadata)
    outputs.append({"file": "wall.json", "label": "벽 조각 정보"})
    checks.append(finalize.aseprite_check(d / "walls.aseprite", np.concatenate(high, axis=1), colors, outputs))
    message = ("견본 방에서 이음과 인물 가림을 확인하세요." if not issues
               else "견본 방에서 이음 검사에 표시된 곳을 확인하고 픽셀 그림을 다시 요청하세요.")
    finish(d, "needs_review", checks, source_hash, outputs, message=message)
    return 0 if all(check["ok"] for check in checks) else 1


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("asset_dir", type=Path)
    asset_dir = parser.parse_args().asset_dir
    directory = os.open(asset_dir, os.O_RDONLY)
    try:
        fcntl.flock(directory, fcntl.LOCK_EX)
        result = run(asset_dir)
    except status.Stop as error:
        print(str(error), file=sys.stderr)
        result = 1
    finally:
        os.close(directory)
    sys.exit(result)
