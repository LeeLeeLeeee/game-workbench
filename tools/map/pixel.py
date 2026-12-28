"""Turn the selected room design into one colour per map cell."""
import argparse
import hashlib
import json
from io import BytesIO
from pathlib import Path

import numpy as np
from PIL import Image

import status
from step_state import replace_bytes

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



def run(d, box=None, recovery=None):
    d = Path(d)
    _, spec, _, st, _ = status.load(d)
    design = st["steps"]["01-design"]["outputs"]
    from map_geometry import colour_map
    adjusted = None
    if recovery:
        file, expected_hash = recovery
        if (box is None or spec["map"]["view"] != "quarter" or st["steps"][STEP]["state"] != "failed"
                or not design or design[0]["file"] != file):
            raise status.Stop("현재 칸 색상표에서 조절할 원본을 찾을 수 없습니다.")
        source, source_hash = load_design(d / file)
        if source_hash != expected_hash:
            raise status.Stop("원본 그림이 바뀌었습니다. 다시 열어 주세요.")
        try:
            adjusted = colour_map(source, spec["map"], spec["criteria"]["palette"]["colors"], box)
        except ValueError:
            raise status.Stop("마름모를 그림의 바닥 안에 맞춰 주세요.") from None
    status.start(d, STEP)
    if not design:
        status.finish(d, STEP, "failed", message="고른 디자인이 없습니다. 디자인을 다시 요청하세요.", cause="design")
        return 1
    colors = spec["criteria"]["palette"]["colors"]
    path = Path(design[0]["file"])
    from map_terrain import (TERRAIN, classified, colour_edits, overwrite_note, painted,
                             retain_terrains, saved_classification, update_painted)
    tile_hashes = {}
    previous_message = st["steps"][STEP]["message"] or ""
    previous_notice = previous_message if previous_message.startswith("먼저 저장한 지형을 덮어쓴 ") else None
    try:
        if adjusted is None:
            source, source_hash = load_design(d / path)
        saved = saved_classification(d, st["manifestSha256"])
        saved_box = preview_map_box(d, path, source_hash, spec["map"]["size"]) if box is None and spec["map"]["view"] == "quarter" else None
        if saved_box is not None:
            try:
                image, boundary = colour_map(source, spec["map"], colors, saved_box, expand=False)
            except ValueError:
                saved_box = None
        if saved_box is None:
            image, boundary = adjusted if adjusted is not None else colour_map(source, spec["map"], colors, box)
        active_spec = spec
        if saved:
            active_spec = {**spec, "map": {**spec["map"], "tilesets": [saved["classifiedTileset"]]}}
        data = classified(d, active_spec, image=image, tile_hashes=tile_hashes, source=source, design=path,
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
    try:
        image.save(out / "pixel.png")
        image.resize((image.width * 4, image.height * 4), Image.Resampling.NEAREST).save(out / "pixel-4x.png")
        if recovery:
            write_preview(d, path, spec["map"]["size"], source_hash, boundary)
    except OSError as e:
        status.finish(d, STEP, "failed", message=str(e), cause="tool")
        return 1
    status.finish(d, STEP, "needs_review", outputs=[{"file": "02-pixel/pixel.png", "label": "칸 색상표"},
                  {"file": "02-pixel/pixel-4x.png", "label": "칸 색상표 4배"}, {"file": TERRAIN, "label": "지형 칸"}],
                  message=" · ".join(dict.fromkeys(filter(None, ("고른 디자인과 지형 칸을 비교하고 칸 색상표를 확정하세요.", previous_notice, notice)))),
                  input_hashes={str(path): source_hash, **tile_hashes},
                  checks=[{"id": "fits", "ok": True, "detail": f"{image.width}×{image.height} · 타일 한 칸당 색 하나"},
                          {"id": "palette", "ok": True, "detail": "팔레트 색으로 변환 · 빈 칸 없음"}])
    return 0


def preview(d, candidate, box=None, expected_hash=None, restore_candidate=False):
    """Dry run of 02, optionally returning a repaired picture to design review."""
    d = Path(d)
    path = Path(candidate)
    if path.is_absolute() or ".." in path.parts or path.suffix != ".png" or not (d / path).is_file():
        print(f"후보는 에셋 폴더 안의 PNG를 상대 경로로 적습니다: {candidate}")
        return 1
    _, spec, _, st, decisions = status.load(d)
    report_path = d / path.with_suffix(".preview.json")
    previous = None
    if restore_candidate:
        design = st["steps"]["01-design"]
        later = (rec for key, rec in st["steps"].items() if key != "01-design")
        handled = {decision for rec in st["steps"].values() for decision in rec["handled"]}
        if (expected_hash is None or path.parent != Path("01-design") or candidate in design["candidates"]
                or design["state"] not in ("failed", "needs_review")
                or any(rec["state"] != "pending" or rec["startedAt"] or rec["endedAt"] for rec in later)
                or any(decision["id"] not in handled for decision in decisions)):
            raise status.Stop("지금은 바닥 경계를 조절한 후보를 되돌릴 수 없습니다.")
        if report_path.is_file():
            previous = report_path.read_bytes()
    report = preview_report(d, path, spec, box, expected_hash)
    if restore_candidate:
        try:
            status.finish(d, "01-design", "needs_review", outputs=design["outputs"],
                          candidates=[*design["candidates"], candidate], checks=design["checks"],
                          message="바닥 경계를 맞춘 후보를 확인하세요.")
        except (OSError, status.Stop):
            if previous is None:
                report_path.unlink(missing_ok=True)
            else:
                replace_bytes(report_path, previous)
            raise
    print(json.dumps(report, ensure_ascii=False))
    return 0



def preview_report(d, path, spec, box=None, expected_hash=None):
    source, source_hash = load_design(d / path)
    if expected_hash is not None:
        if source_hash != expected_hash:
            raise status.Stop("원본 그림이 바뀌었습니다. 다시 열어 주세요.")
        if box is None or spec["map"]["view"] != "quarter":
            raise status.Stop("쿼터뷰 바닥 경계를 지정해 주세요.")
    from map_geometry import colour_map
    try:
        _, boundary = colour_map(source, spec["map"], spec["criteria"]["palette"]["colors"], box)
    except ValueError as e:
        if expected_hash is not None:
            raise status.Stop("마름모를 그림의 바닥 안에 맞춰 주세요.") from None
        return write_preview(d, path, spec["map"]["size"], source_hash, problem=str(e))
    return write_preview(d, path, spec["map"]["size"], source_hash, boundary)


def write_preview(d, path, size, source_hash, boundary=None, problem=None):
    report = {"version": 1, "ok": problem is None, "height": None, "targetHeight": None, "block": None,
              "fits": problem is None, "problems": [problem] if problem else [], "density": None, "clusters": None}
    if boundary is not None:
        report["mapBoundary"] = {**boundary, "size": size, "source": {"file": path.as_posix(), "sha256": source_hash}}
    status.write_json_atomic(d / path.with_suffix(".preview.json"), report)
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("asset", type=Path)
    parser.add_argument("--box", type=int, nargs=4, metavar=("X", "Y", "W", "H"))
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--preview", metavar="PNG")
    mode.add_argument("--recover", metavar="PNG")
    mode.add_argument("--projection", action="store_true")
    parser.add_argument("--source-sha256")
    parser.add_argument("--restore-candidate", action="store_true")
    args = parser.parse_args()
    try:
        if args.projection:
            from map_geometry import project_quarter
            _, spec, _, _, _ = status.load(args.asset)
            cols, rows = spec["map"]["size"]
            print(json.dumps([project_quarter(cols, rows, x, y) for x, y in ((0, 0), (cols, 0), (cols, rows), (0, rows))]))
            raise SystemExit(0)
        if args.preview:
            raise SystemExit(preview(args.asset, args.preview, args.box, args.source_sha256, args.restore_candidate))
        if args.recover and not args.source_sha256:
            parser.error("--recover requires --source-sha256")
        recovery = (args.recover, args.source_sha256) if args.recover else None
        raise SystemExit(run(args.asset, args.box, recovery))
    except (OSError, status.Stop) as error:
        raise SystemExit(str(error))
