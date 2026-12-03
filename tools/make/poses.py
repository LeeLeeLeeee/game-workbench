"""06-poses: prepare separate pose pictures, then apply patches, check pixels and export four frames."""
import argparse
import json
import math
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
from PIL import Image

import status
from aseprite_io import AsepriteError, build_animation, export_animation, retry_aseprite
from clean import darkest
from item_preview import grip_sheet
from kinds.finalize import begin, load_confirmed_picture, picture_checks, record_checks
from pixel import convert, fits_check, load_rgba
from touch import apply_patches, edits, outline_measure

STEP = "06-poses"
ANGLES = status.WEAPON_POSE_ANGLES


def icon_length(icon, grip):
    ys, xs = np.where(icon[..., 3] == 255)
    if not len(xs):
        raise ValueError("확정한 아이콘이 비어 있습니다.")
    return float(np.hypot(xs - grip[0], ys - grip[1]).max())


def pose_checks(img, spec, pose, grip, tip, length):
    distance = math.dist(grip, tip)
    angle = math.degrees(math.atan2(grip[1] - tip[1], tip[0] - grip[0]))
    delta = abs((angle - ANGLES[pose] + 180) % 360 - 180)
    checks = [
        fits_check(img, spec["item"]["size"]),
        *picture_checks(img, spec),
        {"id": "points", "ok": all(img[y, x, 3] == 255 for x, y in (grip, tip)), "detail": "잡는 점과 끝점이 불투명한 칸 위"},
        {"id": "length", "ok": abs(distance - length) <= 2, "detail": f"{distance:.2f}px, 아이콘 {length:.2f}px(차이 2px 이내)"},
        {"id": "angle", "ok": delta <= 10, "detail": f"{angle:.1f}°, 기준 {ANGLES[pose]}°(차이 10° 이내)"},
    ]
    if spec["criteria"]["outline"] == "darkest":
        outline = outline_measure(img, darkest(spec["criteria"]["palette"]["colors"]))
        checks.append({"id": "outlineClumps", "ok": outline["outlineClumps"] == 0,
                       "detail": f"2×2 외곽선 {outline['outlineClumps']}곳"})
    return [{**check, "id": f"{pose}.{check['id']}", "detail": f"{pose} · {check['detail']}"} for check in checks]


def converted_pose(folder, spec, pose, version):
    source = folder / "sources" / f"{pose}-v{version}.png"
    result = convert(spec, None, load_rgba(source))
    if result["failure"]:
        raise ValueError(f"{source.name}: {result['failure']['message']}")
    img = result["placed"]
    grid = next(check for check in result["checks"] if check["id"] == "grid")
    if not grid["ok"] or not img[..., 3].any():
        raise ValueError(f"{source.name}: 픽셀 격자를 읽을 수 없습니다. {grid['detail']}")
    return img


def composed_preview(d, made_for, frame, grip):
    try:
        root = status.registered_root(d)
        folder = (root / made_for).resolve()
        folder.relative_to(root)
        meta, png = [(folder / file).resolve() for file in ("asset.json", "기준그림.png")]
        meta.relative_to(folder)
        png.relative_to(folder)
        hand = json.loads(meta.read_text(encoding="utf-8"))["motions"]["기준그림"]["hand"]["frames"][0]["at"]
        with Image.open(png) as image:
            canvas = image.convert("RGBA")
        if not (isinstance(hand, list) and len(hand) == 2 and all(type(v) is int for v in hand)
                and 0 <= hand[0] < canvas.width and 0 <= hand[1] < canvas.height):
            return None
    except (status.Stop, OSError, ValueError, TypeError, KeyError, IndexError):
        return None
    pad = frame.shape[0]
    result = Image.new("RGBA", (canvas.width + pad * 2, canvas.height + pad * 2))
    result.alpha_composite(canvas, (pad, pad))
    result.alpha_composite(Image.fromarray(frame), (pad + hand[0] - grip[0], pad + hand[1] - grip[1]))
    return result


def run(d, version=1, prepare=False, review_by=None):
    d = Path(d)
    queue = status.prepare(d)
    if queue["next"] != STEP:
        raise status.Stop(queue["stop"] or "무기 자세 차례가 아닙니다.")
    spec = begin(d, "item", STEP, "무기 아이템 요청에서만 자세를 만들 수 있습니다.")
    folder = d / STEP
    outputs = []
    try:
        frames = {pose: converted_pose(folder, spec, pose, version) for pose in ANGLES}
        for pose, img in frames.items():
            patches = folder / "patches" / pose / "patches.json"
            if patches.is_file():
                try:
                    img = apply_patches(img, json.loads(patches.read_text(encoding="utf-8"))["patches"])
                except SystemExit as error:
                    raise ValueError(f"{pose}: {error}") from error
            frames[pose] = img
            grid_file = f"{STEP}/review/{pose}-grid.png"
            grip_sheet(img).save(d / grid_file)
            Image.fromarray(img).save(folder / "review" / f"{pose}.png")
            outputs.append({"file": grid_file, "label": f"{pose} 좌표"})
        if prepare:
            print(folder / "review")
            return 0

        settings = spec["item"]
        item = json.loads((d / "item.json").read_text(encoding="utf-8"))
        points = json.loads((folder / "poses.json").read_text(encoding="utf-8"))["poses"]
        fixes = folder / "grips.json"
        override = json.loads(fixes.read_text(encoding="utf-8"))["poses"] if fixes.is_file() else {}
        size = settings["size"]
        if not status.item_point(item["grip"], size):
            raise ValueError("05에서 확정한 아이콘의 잡는 점을 읽을 수 없습니다.")
        length = icon_length(load_confirmed_picture(d), item["grip"])
        checks, cells, lengths = [], {}, []
        for cell, (pose, img) in enumerate(frames.items()):
            grip = override.get(pose, points[pose]["grip"])
            tip = points[pose]["tip"]
            if not all(status.item_point(p, size) for p in (grip, tip)):
                raise ValueError(f"{pose}: 잡는 점과 끝점을 {size}×{size} 칸 안에 적으세요.")
            cells[pose] = {"cell": cell, "grip": grip, "tip": tip, "angle": ANGLES[pose]}
            lengths.append(math.dist(grip, tip))
            checks.extend(pose_checks(img, spec, pose, grip, tip, length))
        spread = max(lengths) - min(lengths)
        checks.append({"id": "lengthSpread", "ok": spread <= 2, "detail": f"자세 사이 길이 차이 {spread:.2f}px(2px 이내)"})

        char, made_for = spec["char"], settings["madeFor"]
        sheet_file = f"{char}.poses.png"
        pixels = np.concatenate(list(frames.values()), axis=1)
        Image.fromarray(pixels).save(folder / sheet_file)
        # 05 owns the input item.json. The final output contract installs this version as item.json.
        status.write_json_atomic(folder / "item.json", {
            **item, "poseSet": {"version": 1, "sheet": sheet_file, "poses": cells, "madeFor": made_for},
        })
        outputs.extend([{"file": f"{STEP}/{sheet_file}", "label": "무기 네 자세"},
                        {"file": f"{STEP}/item.json", "label": "무기 자세 정보"}])
        preview = composed_preview(d, made_for, frames["held"], cells["held"]["grip"])
        if preview is not None:
            preview.save(folder / "review/held-character.png")
            outputs.append({"file": f"{STEP}/review/held-character.png", "label": f"{made_for} 손에 붙인 모습"})

        if all(c["ok"] for c in checks):
            ase = folder / f"{char}-poses.aseprite"
            with TemporaryDirectory(dir=folder) as temp:
                paths = []
                for pose, img in frames.items():
                    path = Path(temp) / f"{pose}.png"
                    Image.fromarray(img).save(path)
                    paths.append(path)
                retry_aseprite(build_animation, ase, paths, spec["criteria"]["palette"]["colors"], [100] * len(paths))
            flat, meta = retry_aseprite(export_animation, ase)
            exported = np.asarray(flat)
            ok = len(meta["frames"]) == len(frames) and exported.shape == pixels.shape and not edits(exported, pixels)
            checks.append({"id": "aseprite", "ok": ok, "detail": "Aseprite 네 프레임과 무기 자세 PNG 일치"})
            if ok:
                outputs.append({"file": f"{STEP}/{ase.name}", "label": "편집할 무기 네 자세"})
        ok = all(c["ok"] for c in checks)
        if ok and review_by:
            try:
                look(d, spec, outputs, review_by)
            except (OSError, ValueError, subprocess.TimeoutExpired) as error:
                status.write_json_atomic(folder / "review/look.json", {"error": str(error)})
                print(error, file=sys.stderr)
            outputs.append({"file": f"{STEP}/review/look.json", "label": "다른 모델의 그림 검토"})
        record_checks(d, STEP, "needs_review", checks, outputs,
                      message=None if ok else "잡는 점 또는 그림을 고친 뒤 네 자세를 다시 검사하세요.")
        print(json.dumps({"checks": checks}, ensure_ascii=False, indent=1))
        return 0 if ok else 1
    except (status.Stop, OSError, ValueError, KeyError, TypeError, IndexError) as error:
        record_checks(d, STEP, "failed", [], outputs, message=str(error),
                      cause="tool" if isinstance(error, AsepriteError) else None)
        print(error, file=sys.stderr)
        return 1


def look(d, spec, outputs, by):
    from _common.vlm_review import ask_review
    from model_review import run_review_command

    folder = (d / STEP / "review").resolve()
    pictures = [(d / STEP / f"{spec['char']}.poses.png").resolve(), (d / "04-touch/base.png").resolve()]
    preview = folder / "held-character.png"
    if any(o['file'] == f'{STEP}/review/held-character.png' for o in outputs):
        pictures.append(preview)
    fields = {"sameItem": {"type": "boolean"}, "directionsMatch": {"type": "boolean"}, "observations": {"type": "string"}}
    schema = {"type": "object", "properties": fields, "required": list(fields), "additionalProperties": False}
    schema_file = folder / "look-schema.json"
    status.write_json_atomic(schema_file, schema)
    prompt = (f"아이템 이름은 {spec['char']}입니다. 첫 그림 왼쪽부터 held(앞 아래), raised(뒤 위), "
              "swing_a(앞 위), swing_b(앞 아래로 내리친 끝)입니다. 두 번째 그림은 아이콘입니다. "
              "네 칸이 아이콘과 같은 물건인지, 이름대로 향하는지 판단하세요. 세 번째 그림이 있으면 손에 붙인 길이도 보세요.")
    answer, model = ask_review(run_review_command, by, folder, pictures, prompt, schema=schema, schema_file=schema_file,
                               answer_file=folder / "look-answer.json", log=folder / "look.log")
    status.write_json_atomic(folder / "look.json", {"model": model, **answer})
    print(json.dumps(answer, ensure_ascii=False, indent=1))
    return 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("asset", type=Path)
    parser.add_argument("--version", type=int, default=1)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--prepare", action="store_true")
    mode.add_argument("--look", choices=("codex", "claude"))
    args = parser.parse_args()
    if args.version < 1:
        parser.error("--version은 1 이상이어야 합니다.")
    try:
        sys.exit(run(args.asset, args.version, args.prepare, args.look))
    except (status.Stop, OSError, ValueError) as error:
        sys.exit(str(error))
