"""Turn the selected room design into one colour per map cell."""
import argparse
import hashlib
import json
from io import BytesIO
from pathlib import Path

import numpy as np
from PIL import Image

import status

STEP = "02-pixel"


def load_rgba(path):
    return np.array(Image.open(path).convert("RGBA"))



def load_design(path):
    data = path.read_bytes()
    return load_rgba(BytesIO(data)), hashlib.sha256(data).hexdigest()


def sample_foreground(source):
    """Ignore transparent margins or a flat border colour."""
    foreground = source[..., 3] > 127
    if not foreground.all():
        return foreground, True
    ring = np.concatenate((source[0], source[-1], source[:, 0], source[:, -1]))
    colours, counts = np.unique(ring, axis=0, return_counts=True)
    background = colours[counts.argmax()]
    foreground = np.max(np.abs(source.astype(int) - background.astype(int)), axis=2) > 12
    flat = (np.max(np.abs(ring.astype(int) - background.astype(int)), axis=1) <= 12).mean() >= .7
    return foreground, bool(flat)



def preview_map_box(d, path, source_hash, size):
    try:
        report = json.loads((d / path.with_suffix(".preview.json")).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    if not isinstance(report, dict) or report.get("version") != 1 or report.get("ok") is not True or report.get("fits") is not True:
        return None
    boundary = report.get("mapBoundary")
    if (not isinstance(boundary, dict) or boundary.get("size") != size
            or boundary.get("source") != {"file": path.as_posix(), "sha256": source_hash}
            or boundary.get("method") not in ("rim", "front", "manual")):
        return None
    return boundary.get("box")



def run(d, box=None):
    d = Path(d)
    _, spec, _, st, _ = status.load(d)
    status.start(d, STEP)
    design = st["steps"]["01-design"]["outputs"]
    if not design:
        status.finish(d, STEP, "failed", message="고른 디자인이 없습니다. 디자인을 다시 요청하세요.", cause="design")
        return 1
    colors = spec["criteria"]["palette"]["colors"]
    path = Path(design[0]["file"])
    from map_geometry import colour_map
    from map_terrain import (TERRAIN, classified, colour_edits, overwrite_note, painted,
                             retain_terrains, saved_classification, update_painted)
    tile_hashes = {}
    previous_message = st["steps"][STEP]["message"] or ""
    previous_notice = previous_message if previous_message.startswith("먼저 저장한 지형을 덮어쓴 ") else None
    try:
        source, source_hash = load_design(d / path)
        saved = saved_classification(d, st["manifestSha256"])
        saved_box = preview_map_box(d, path, source_hash, spec["map"]["size"]) if box is None and spec["map"]["view"] == "quarter" else None
        if saved_box is not None:
            try:
                image, boundary = colour_map(source, spec["map"], colors, saved_box)
            except ValueError:
                saved_box = None
        if saved_box is None:
            image, boundary = colour_map(source, spec["map"], colors, box)
        active_spec = spec
        if saved:
            active_spec = {**spec, "map": {**spec["map"], "tilesets": [saved["classifiedTileset"]]}}
        data = classified(d, active_spec, image=image, tile_hashes=tile_hashes, source=source,
                          box=boundary["box"] if boundary else None)
        if saved:
            data["terrains"] = retain_terrains(data["terrains"], saved["terrains"])
            for key in ("classifiedTileset", "classifiedRequest", "terrainReviewSettings", "designBackground"):
                if key in saved:
                    data[key] = saved[key]
        if boundary is not None:
            data["designBox"] = [*boundary["box"], source.shape[1], source.shape[0]]
    except status.Stop as e:
        status.finish(d, STEP, "failed", message=str(e), cause="tool")
        return 1
    except (ValueError, OSError) as e:
        status.finish(d, STEP, "failed", checks=[{"id": "grid", "ok": False, "detail": str(e)}], message=str(e), cause="design")
        return 1
    out = d / STEP
    out.mkdir(exist_ok=True)

    def build(snapshot):
        edits, overwritten = snapshot
        return {**painted(data, edits), "edits": edits}, overwrite_note(len(overwritten))

    try:
        notice = update_painted(d, d / TERRAIN, lambda: colour_edits(d, spec, data["terrains"]), build)
    except (OSError, status.Stop) as e:
        status.finish(d, STEP, "failed", message=str(e), cause="tool")
        return 1
    image.save(out / "pixel.png")
    image.resize((image.width * 4, image.height * 4), Image.Resampling.NEAREST).save(out / "pixel-4x.png")
    status.finish(d, STEP, "needs_review", outputs=[{"file": "02-pixel/pixel.png", "label": "칸 색상표"},
                  {"file": "02-pixel/pixel-4x.png", "label": "칸 색상표 4배"}, {"file": TERRAIN, "label": "지형 칸"}],
                  message=" · ".join(dict.fromkeys(filter(None, ("고른 디자인과 지형 칸을 비교하고 칸 색상표를 확정하세요.", previous_notice, notice)))),
                  input_hashes={str(path): source_hash, **tile_hashes},
                  checks=[{"id": "fits", "ok": True, "detail": f"{image.width}×{image.height} · 타일 한 칸당 색 하나"},
                          {"id": "palette", "ok": True, "detail": "팔레트 색으로 변환 · 빈 칸 없음"}])
    return 0


def preview(d, candidate, box=None):
    """Dry run of 02 on one design candidate, without advancing status."""
    d = Path(d)
    path = Path(candidate)
    if path.is_absolute() or ".." in path.parts or path.suffix != ".png" or not (d / path).is_file():
        print(f"후보는 에셋 폴더 안의 PNG를 상대 경로로 적습니다: {candidate}")
        return 1
    try:
        _, spec, _, _, _ = status.load(d)
        report = preview_report(d, path, spec, box)
    except (OSError, status.Stop) as e:
        print(e)
        return 1
    print(json.dumps(report, ensure_ascii=False))
    return 0



def preview_report(d, path, spec, box=None):
    source, source_hash = load_design(d / path)
    report = {"version": 1, "ok": False, "height": None, "targetHeight": None, "block": None, "fits": False,
              "problems": [], "density": None, "clusters": None}
    from map_geometry import colour_map
    try:
        _, boundary = colour_map(source, spec["map"], spec["criteria"]["palette"]["colors"], box)
        report.update(ok=True, fits=True)
        if boundary is not None:
            report["mapBoundary"] = {**boundary, "size": spec["map"]["size"],
                                     "source": {"file": path.as_posix(), "sha256": source_hash}}
    except ValueError as e:
        report["problems"] = [str(e)]
    status.write_json_atomic(d / path.with_suffix(".preview.json"), report)
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("asset", type=Path)
    parser.add_argument("--box", type=int, nargs=4, metavar=("X", "Y", "W", "H"))
    parser.add_argument("--preview", metavar="PNG")
    args = parser.parse_args()
    try:
        raise SystemExit(preview(args.asset, args.preview, args.box) if args.preview else run(args.asset, args.box))
    except status.Stop as error:
        raise SystemExit(str(error))
