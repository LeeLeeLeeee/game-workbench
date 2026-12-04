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
from step_state import WEAPON_POSE_ANGLES
from _common.files import write_png_atomic
from aseprite_io import AsepriteError, build_animation, export_animation, retry_aseprite
from clean import darkest
from decisions import item_point
from item_preview import character_basis, grip_sheet, icon_length, icon_tip, save_held_review
from kinds.finalize import begin, load_confirmed_picture, picture_checks, record_checks
from pixel import convert, fits_check, load_rgba, outline_gaps, projected_span
from reflect import animation_cells, reflected_patches
from touch import (LIGHT, OUTLINE_FILE, apply_patches, cell_coordinates, colour, edits, format_cells,
                   outline_measure, outline_protected, outline_tidy, sheet)

STEP = "06-poses"
ANGLES = WEAPON_POSE_ANGLES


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
        for check in checks:
            if check["id"] in ("outlineGaps", "outlineClumps") and not check["ok"]:
                count = outline[check["id"]]
                check.update(ok=True, severity="warning", detail=f"남은 흠 {count}칸", count=count)
    return [{**check, "id": f"{pose}.{check['id']}", "detail": f"{pose} · {check['detail']}"} for check in checks]


def confirmed_item(d, spec):
    item = json.loads((d / "item.json").read_text(encoding="utf-8"))
    grip = item.get("grip")
    if not item_point(grip, spec["item"]["size"]):
        raise ValueError("05에서 확정한 아이콘의 잡는 점을 읽을 수 없습니다.")
    icon = load_confirmed_picture(d)
    length = icon_length(icon, grip)
    x, y = icon_tip(icon, grip)
    angle = math.degrees(math.atan2(grip[1] - y, x - grip[0]))
    # The icon's span includes pixels behind the grip and beyond the marked direction.
    # Allow the same room in a rotated pose while checking the actual grip-to-tip length.
    return item, length, projected_span(icon, angle)


def converted_pose(folder, spec, pose, version, span):
    source = folder / "sources" / f"{pose}-v{version}.png"
    result = convert(spec, None, load_rgba(source), weapon_length=span, pose_angle=ANGLES[pose])
    if result["failure"]:
        raise ValueError(f"{source.name}: {result['failure']['message']}")
    img = result["placed"]
    grid = next(check for check in result["checks"] if check["id"] == "grid")
    if not grid["ok"] or not img[..., 3].any():
        raise ValueError(f"{source.name}: 픽셀 격자를 읽을 수 없습니다. {grid['detail']}")
    return img


def patched_pose(folder, spec, pose, version, span):
    img = converted_pose(folder, spec, pose, version, span)
    patch_file = folder / "patches" / pose / "patches.json"
    patches = json.loads(patch_file.read_text(encoding="utf-8"))["patches"] if patch_file.is_file() else []
    try:
        return apply_patches(img, patches), patches
    except SystemExit as error:
        raise ValueError(f"{pose}: {error}") from error


def require_pose_step(d):
    queue = status.prepare(d)
    folder = d / STEP
    export = folder / "export.json"
    if export.is_file():
        snapshot = json.loads(export.read_text(encoding="utf-8"))
        expected = snapshot.get("asepriteSha256") if isinstance(snapshot, dict) else None
        char = status.read_json(d / "spec.json")["char"]
        editor = folder / f"{char}-poses.aseprite"
        if expected and editor.is_file() and status.sha256(editor) != expected:
            _, _, _, progress, _ = status.load(d)
            if progress["steps"].get(STEP, {}).get("state") == "needs_review":
                raise status.Stop("Aseprite에서 저장한 무기 자세를 먼저 반영하세요.")
            raise status.Stop("무기 자세 편집본이 기록과 다릅니다. 무기 자세를 다시 요청하세요.")
    if queue["next"] != STEP:
        raise status.Stop(queue["stop"] or "무기 자세 차례가 아닙니다.")


def pose_outline(d, pose, version, accept=False):
    require_pose_step(d)
    _, spec, _, _, _ = status.load(d)
    if spec["criteria"]["outline"] != "darkest":
        raise ValueError("외곽선 자동 다듬기는 '외곽선 1px'(가장 어두운 색)에서만 씁니다.")
    folder = d / STEP
    patch_dir = folder / "patches" / pose
    candidate = patch_dir / OUTLINE_FILE
    _, _, span = confirmed_item(d, spec)
    now, patches = patched_pose(folder, spec, pose, version, span)
    if accept:
        if not candidate.is_file():
            raise ValueError("먼저 --outline으로 후보를 만듭니다.")
        proposed = json.loads(candidate.read_text(encoding="utf-8"))
        if proposed["version"] != version:
            raise ValueError("원본 판이 바뀌었습니다. 같은 판으로 --outline을 다시 돌립니다.")
        take = proposed["patches"]
        try:
            apply_patches(now, take)
        except SystemExit as error:
            raise ValueError(f"{error} --outline을 다시 돌립니다.") from error
        status.write_json_atomic(patch_dir / "patches.json", {"patches": patches + take})
        candidate.unlink()
        return {"added": len(take)}

    line = darkest(spec["criteria"]["palette"]["colors"])
    after, done = outline_tidy(now, line, outline_protected(now, spec))
    reasons = {(y, x): reason for y, x, reason in done}
    for y, x in outline_gaps(after, line):
        after[y, x] = (*line, 255)
        reasons[y, x] = "밝은 가장자리 칸을 외곽선 색으로"
    marks = after.copy()
    changes = []
    for (y, x), reason in reasons.items():
        before, colour_after = colour(now[y, x]), colour(after[y, x])
        if before == colour_after:
            continue
        changes.append({"x": int(x), "y": int(y), "before": before, "after": colour_after, "reason": reason})
        marks[y, x] = (255, 0, 200, 255)
    review = f"{STEP}/review/{pose}-outline-4x.png"
    (folder / "review").mkdir(parents=True, exist_ok=True)
    sheet([now, after, marks], 4, LIGHT).save(d / review)
    result = {"version": version, "before": outline_measure(now, line), "after": outline_measure(after, line),
              "review": review, "candidates": len(changes)}
    patch_dir.mkdir(parents=True, exist_ok=True)
    status.write_json_atomic(candidate, {**result, "patches": changes})
    return result


def run(d, version=1, prepare=False, review_by=None):
    d = Path(d)
    require_pose_step(d)
    spec = begin(d, "item", STEP, "무기 아이템 요청에서만 자세를 만들 수 있습니다.")
    folder = d / STEP
    outputs = []
    try:
        item, length, span = confirmed_item(d, spec)
        frames = {pose: patched_pose(folder, spec, pose, version, span)[0] for pose in ANGLES}
        return check_poses(d, spec, version, item, length, frames, outputs, prepare=prepare, review_by=review_by)
    except (status.Stop, OSError, ValueError, KeyError, TypeError, IndexError) as error:
        record_checks(d, STEP, "failed", [], outputs, message=str(error),
                      cause="tool" if isinstance(error, AsepriteError) else None)
        print(error, file=sys.stderr)
        return 1


def check_poses(d, spec, version, item, length, frames, outputs, *, prepare=False, review_by=None, editor_hash=None):
    folder = d / STEP
    for pose, img in frames.items():
        grid_file = f"{STEP}/review/{pose}-grid.png"
        grip_sheet(img).save(d / grid_file)
        Image.fromarray(img).save(folder / "review" / f"{pose}.png")
        outputs.append({"file": grid_file, "label": f"{pose} 좌표"})
    if prepare:
        print(folder / "review")
        return 0

    settings = spec["item"]
    points = json.loads((folder / "poses.json").read_text(encoding="utf-8"))["poses"]
    fixes = folder / "grips.json"
    override = json.loads(fixes.read_text(encoding="utf-8"))["poses"] if fixes.is_file() else {}
    size = settings["size"]
    checks, cells, lengths = [], {}, []
    for cell, (pose, img) in enumerate(frames.items()):
        grip = override.get(pose, points[pose]["grip"])
        tip = points[pose]["tip"]
        if not all(item_point(p, size) for p in (grip, tip)):
            raise ValueError(f"{pose}: 잡는 점과 끝점을 {size}×{size} 칸 안에 적으세요.")
        cells[pose] = {"cell": cell, "grip": grip, "tip": tip, "angle": ANGLES[pose]}
        lengths.append(math.dist(grip, tip))
        checks.extend(pose_checks(img, spec, pose, grip, tip, length))
    spread = max(lengths) - min(lengths)
    checks.append({"id": "lengthSpread", "ok": spread <= 2, "detail": f"자세 사이 길이 차이 {spread:.2f}px(2px 이내)"})

    char, made_for = spec["char"], settings["madeFor"]
    sheet_file = f"{char}.poses.png"
    pixels = np.concatenate(list(frames.values()), axis=1)
    write_png_atomic(folder / sheet_file, Image.fromarray(pixels))
    # 05 owns the input item.json. The final output contract installs this version as item.json.
    status.write_json_atomic(folder / "item.json", {
        **item, "poseSet": {"version": 1, "sheet": sheet_file, "poses": cells, "madeFor": made_for},
    })
    outputs.extend([{"file": f"{STEP}/{sheet_file}", "label": "무기 네 자세"},
                    {"file": f"{STEP}/item.json", "label": "무기 자세 정보"}])
    canvas, hand = character_basis(d, made_for)
    if hand:
        pose = hand["pose"]
        save_held_review(d, STEP, canvas, hand, frames[pose], cells[pose]["grip"], outputs)

    ase = folder / f"{char}-poses.aseprite"
    if editor_hash is None and all(c["ok"] for c in checks):
        with TemporaryDirectory(dir=folder) as temp:
            paths = []
            for pose, img in frames.items():
                path = Path(temp) / f"{pose}.png"
                Image.fromarray(img).save(path)
                paths.append(path)
            retry_aseprite(build_animation, ase, paths, spec["criteria"]["palette"]["colors"], [100] * len(paths))
        editor_hash = status.sha256(ase)
        flat, meta = retry_aseprite(export_animation, ase)
        exported = np.asarray(flat)
        ok = (len(meta["frames"]) == len(frames) and exported.shape == pixels.shape
              and not edits(exported, pixels) and editor_hash == status.sha256(ase))
        checks.append({"id": "aseprite", "ok": ok, "detail": "Aseprite 네 프레임과 무기 자세 PNG 일치"})
        if not ok:
            editor_hash = None
    elif editor_hash is not None:
        checks.append({"id": "aseprite", "ok": True, "detail": "Aseprite 네 프레임과 무기 자세 PNG 일치"})
    if editor_hash is not None:
        status.write_json_atomic(folder / "export.json", {"version": version, "asepriteSha256": editor_hash})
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


def reflection_basis(d, attempt):
    _, spec, _, progress, decisions = status.load(d)
    steps = progress["steps"]
    record = steps.get(STEP, {})
    if (record.get("state") != "needs_review" or record.get("attempt") != attempt
            or not status.can_revisit_review(steps, STEP, decisions)):
        raise ValueError("현재 무기 자세 확인에서만 Aseprite 저장을 반영할 수 있습니다.")
    if status.aseprite_edited(d) or status.changed_inputs(d, record):
        raise ValueError("기준 아이콘이나 무기 자세의 검사 입력이 바뀌었습니다.")
    folder = d / STEP
    try:
        snapshot = json.loads((folder / "export.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        snapshot = None
    if (not isinstance(snapshot, dict) or type(snapshot.get("version")) is not int
            or snapshot["version"] < 1 or not isinstance(snapshot.get("asepriteSha256"), str)):
        raise ValueError("편집본의 원본 판 기록을 읽을 수 없습니다. 무기 자세를 다시 요청하세요.")
    ase = folder / f"{spec['char']}-poses.aseprite"
    if ase.resolve() != ase:
        raise ValueError("무기 자세 편집본의 바로가기를 사용할 수 없습니다.")
    editor_hash = status.sha256(ase)
    if editor_hash == snapshot["asepriteSha256"]:
        raise ValueError("이미 Aseprite 저장이 반영되었습니다. 원본을 다시 여세요.")
    return spec, record.get("inputs", {}), snapshot, ase, editor_hash


def reflect(d, attempt):
    d = d.resolve()
    basis = reflection_basis(d, attempt)
    spec, _, snapshot, ase, editor_hash = basis
    folder = d / STEP
    version = snapshot["version"]
    item, length, span = confirmed_item(d, spec)
    size = spec["item"]["size"]
    checked = load_rgba(folder / f"{spec['char']}.poses.png")
    if checked.shape != (size, size * len(ANGLES), 4):
        raise ValueError("마지막으로 검사한 무기 자세 그림의 크기가 다릅니다.")
    working = {}
    for pose, cell in zip(ANGLES, np.split(checked, len(ANGLES), axis=1)):
        img, patches = patched_pose(folder, spec, pose, version, span)
        if not np.array_equal(img, cell):
            raise ValueError(f"{pose}: 작업 그림과 패치가 마지막으로 검사한 무기 자세와 다릅니다.")
        working[pose] = img, patches
    if status.sha256(ase) != editor_hash:
        raise ValueError("내보내기 전에 무기 자세 편집본이 바뀌었습니다. 다시 반영하세요.")
    picture, metadata = retry_aseprite(export_animation, ase)
    if status.sha256(ase) != editor_hash:
        raise ValueError("내보내는 동안 무기 자세 편집본이 바뀌었습니다. 다시 반영하세요.")
    frames = dict(zip(ANGLES, animation_cells(picture, metadata, size, len(ANGLES))))
    additions = {}
    for pose, exported in frames.items():
        img, patches = working[pose]
        added = reflected_patches(img, exported)
        if added:
            additions[pose] = patches + added
    if reflection_basis(d, attempt) != basis:
        raise ValueError("내보내는 동안 무기 자세가 바뀌었습니다. 다시 반영하세요.")
    for pose, patches in additions.items():
        patch_dir = folder / "patches" / pose
        patch_dir.mkdir(parents=True, exist_ok=True)
        status.write_json_atomic(patch_dir / "patches.json", {"patches": patches})
    return check_poses(d, spec, version, item, length, frames, [], editor_hash=editor_hash)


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
    parser.add_argument("--pose", choices=ANGLES)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--prepare", action="store_true")
    mode.add_argument("--look", choices=("codex", "claude"))
    mode.add_argument("--read", nargs="+", metavar="X,Y", help="선택한 자세의 현재 칸 색")
    mode.add_argument("--box", nargs=4, type=int, metavar=("X", "Y", "W", "H"), help="선택한 자세의 현재 색 격자")
    mode.add_argument("--outline", action="store_true", help="선택한 자세의 외곽선 손질 후보")
    mode.add_argument("--outline-accept", action="store_true", help="선택한 자세의 외곽선 후보 적용")
    mode.add_argument("--reflect-aseprite", type=int, metavar="ATTEMPT", help="현재 시도에서 무기 자세 편집본을 반영하고 다시 검사")
    args = parser.parse_args()
    if args.version < 1:
        parser.error("--version은 1 이상이어야 합니다.")
    if bool(args.pose) != bool(args.read or args.box or args.outline or args.outline_accept):
        parser.error("--pose는 --read, --box, --outline, --outline-accept 중 하나와 함께 씁니다.")
    try:
        if args.read or args.box:
            _, spec, _, _, _ = status.load(args.asset)
            _, _, span = confirmed_item(args.asset, spec)
            now, _ = patched_pose(args.asset / STEP, spec, args.pose, args.version, span)
            cells = [cell_coordinates(c) for c in args.read or []]
            print("\n".join(format_cells(f"{args.pose}-v{args.version} + patches.json", now, cells, args.box)))
        elif args.outline or args.outline_accept:
            result = pose_outline(args.asset, args.pose, args.version, accept=args.outline_accept)
            print(json.dumps(result, ensure_ascii=False, indent=1))
        elif args.reflect_aseprite is not None:
            reflect(args.asset, args.reflect_aseprite)
        else:
            sys.exit(run(args.asset, args.version, args.prepare, args.look))
    except (status.Stop, OSError, ValueError, KeyError, TypeError, IndexError) as error:
        sys.exit(str(error))
