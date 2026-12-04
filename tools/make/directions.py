"""07-directions: fit candidates to the confirmed sprite and prepare them for review in the app."""
import argparse
import hashlib
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image

import aseprite_io
import quality
import status
from clean import inner_doubles
from aseprite_io import AsepriteError
from kinds.finalize import roundtrip_aseprite
from pixel import ALPHA, darkest, detect_grid, fits, load_rgba, off_palette, outline_gaps, place, resize_character, to_palette
from reflect import reflected_patches
from touch import (LIGHT, OUTLINE_FILE, apply_patches, cell_coordinates, edits, format_cells,
                   outline_measure, outline_pixel_checks, outline_protected, outline_tidy, sheet)

STEP = status.DIRECTION_STEP
LOOK_CHECK = "directionLook"
SKELETON_POSE = "POSE: Image 1 is the turned skeleton. Follow the posture, limb positions and direction marker."
BASE_POSE = ("POSE: Copy the pose from Image 2 (the approved base sprite), including its stance and limb positions. "
             "Use Image 1 only for the facing direction.")
WEAPON_SIDE = {
    "matches": "무기 든 쪽 맞음",
    "opposite": "무기 든 쪽 반대",
    "occluded": "무기가 가려짐",
    "unclear": "무기 든 쪽 판단 어려움",
}


def bounds(img):
    box = Image.fromarray(img).getchannel("A").getbbox()
    if box is None:
        raise ValueError("그림에 불투명한 칸이 없습니다.")
    return box


def palette(img):
    rgb = np.unique(img[img[..., 3] != 0, :3], axis=0)
    return ["#" + bytes(c).hex() for c in rgb]


def normalize(source, base, colors, line):
    left, top, right, bottom = bounds(base)
    height = bottom - top
    source[source[..., 3] < ALPHA] = 0
    if not fits(source):
        raise ValueError("후보 둘레에 투명한 여백을 두세요.")
    x0, y0, x1, y1 = bounds(source)
    if source.shape != base.shape and abs(y1 - y0 - height) > 1:
        # Limit the grid search to the drawing and its transparent margin.
        margin = 16
        cropped = source[max(0, y0 - margin):y1 + margin, max(0, x0 - margin):x1 + margin]
        source, grid = detect_grid(cropped, height)
        if grid["gridContrast"] <= 0:
            raise ValueError("후보의 픽셀 격자를 읽을 수 없습니다. 칸마다 같은 크기로 다시 그리세요.")
    mapped = to_palette(source, colors)
    _, y0, _, y1 = bounds(mapped)
    if abs(y1 - y0 - height) > 1:
        mapped, _ = resize_character(mapped, height, line, method="nearest", exact=True)
    placed = place(mapped, base.shape[1::-1], bottom - 1, (left + right) / 2, center_bounds=True)
    if placed is None:
        raise ValueError("후보가 기준 그림의 캔버스에 들어가지 않습니다.")
    return placed


def picture_checks(img, base, colors, line):
    _, base_top, _, base_bottom = bounds(base)
    height = base_bottom - base_top
    box = Image.fromarray(img).getchannel("A").getbbox()
    actual = box[3] - box[1] if box else 0
    bad = off_palette(img, colors)
    checks = [
        {"id": "canvas", "ok": img.shape == base.shape and bool(fits(img)), "detail": "기준 그림과 같은 캔버스, 투명 여백"},
        {"id": "height", "ok": bool(box) and abs(actual - height) <= 1, "detail": f"키 {actual}px · 기준 {height}px"},
        {"id": "ground", "ok": bool(box) and box[3] == base_bottom, "detail": f"발 줄 {box[3] - 1 if box else '없음'} · 기준 {base_bottom - 1}"},
        {"id": "palette", "ok": bad == 0, "detail": f"팔레트 밖 {bad}칸"},
        {"id": "alpha", "ok": bool(np.isin(img[..., 3], (0, 255)).all()), "detail": "칸의 알파는 0 또는 255"},
    ]
    if line is not None:
        outline = outline_pixel_checks(img, line) + quality.outline_checks(img, line)
        counts = {"outline2px": len(inner_doubles(img, line)), "outlineGaps": len(outline_gaps(img, line)),
                  "outlineMix": quality.outline_mix(img, line)[0]}
        for check in outline:
            if not check["ok"] or check.get("severity") == "warning":
                count = check["cellCount"] if check["id"] == "outlineClumps" else counts[check["id"]]
                check.update(ok=True, severity="warning", detail=f"남은 흠 {count}칸", count=count)
        checks += outline
    return checks


def read_templates(d, spec, base_path):
    base = load_rgba(d / base_path)
    _, top, _, bottom = bounds(base)
    colors = palette(base)
    templates = json.loads((d / "requests/directions.json").read_text(encoding="utf-8"))
    prepared = {}
    compare_pose = spec.get("parts") is False
    for direction in status.direction_ids(spec):
        ref = f"{STEP}/ref-{direction}.png"
        if not (d / ref).is_file():
            raise ValueError(f"방향 참고 그림이 없습니다. 앱에서 요청을 다시 저장하세요. {ref}")
        entry = templates[direction]
        # Requests saved before picture-only characters got their own pose instruction can still be prepared.
        instruction = entry["prompt"].replace(SKELETON_POSE, BASE_POSE) if compare_pose else entry["prompt"]
        prompt = "\n".join([
            instruction,
            f"Author on the approved sprite's {base.shape[1]}×{base.shape[0]} logical pixel grid. "
            f"The figure should be {bottom - top} pixels tall and its lowest pixel on row {bottom - 1} (zero-indexed). "
            "Use flat square pixels at an integer nearest-neighbor magnification.",
            "Use only the colors actually present in the approved sprite: " + ", ".join(colors) + ".",
        ])
        prepared[direction] = {**entry, "prompt": prompt, "references": [ref, base_path], "comparePose": compare_pose}
    return base, colors, prepared


def look_check(d, direction, template, changed=False):
    file = f"{STEP}/{direction}.png"
    row = {"id": LOOK_CHECK, "candidate": file, "ok": True, "severity": "warning", "detail": "다른 모델 검사 안 함"}
    if changed:
        return row
    try:
        answer = json.loads((d / STEP / "review" / f"{direction}-look.json").read_text(encoding="utf-8"))
        side = template["weaponSide"]
        if (not isinstance(answer, dict) or answer.get("expectedWeaponSide") != side or
                answer.get("baseSha256") != status.sha256(d / template["references"][1]) or
                answer.get("pngSha256") != status.sha256(d / file)):
            return row
    except (OSError, ValueError):
        return row
    same, matches = answer.get("sameCharacter"), answer.get("directionMatches")
    weapon, notes = answer.get("weaponSide"), answer.get("observations")
    if not isinstance(same, bool) or not isinstance(matches, bool) or not isinstance(notes, str):
        return row
    if side and (not isinstance(weapon, str) or weapon not in WEAPON_SIDE):
        return row
    pose = answer.get("samePose")
    if template["comparePose"] and not isinstance(pose, bool):
        return row
    details = ["같은 캐릭터" if same else "다른 캐릭터", "방향 맞음" if matches else "방향 다름"]
    if side:
        details.append(WEAPON_SIDE[weapon])
    if template["comparePose"]:
        details.append("자세 같음" if pose else "자세 다름")
    if notes.strip():
        details.append(notes.strip())
    fine = same and matches and (not side or weapon == "matches") and (not template["comparePose"] or pose)
    return {**row, "severity": "pass" if fine else "warning", "detail": " · ".join(details)}


def update_look_checks(d, templates, checked):
    _, _, _, progress, decisions = status.load(d)
    steps = progress["steps"]
    record = steps[STEP]
    if (record["state"] != "needs_review" or record["attempt"] != checked["attempt"] or
            record.get("inputs") != checked.get("inputs") or status.changed_inputs(d, record) or
            status.aseprite_edited(d) or any(dec["id"] not in steps[dec["step"]]["handled"] for dec in decisions)):
        raise ValueError("검사 도중 요청이나 그림이 바뀌었습니다. 방향 그림을 확인한 뒤 --look을 다시 실행하세요.")
    checks = [c for c in record["checks"] if c["id"] != LOOK_CHECK]
    checks.extend(look_check(d, direction, template) for direction, template in templates.items())
    status.write_json_atomic(d / STEP / "checks.json", checks)
    record["checks"] = checks
    status.save(d, progress)


def look(d, templates, by, checked):
    from _common.vlm_review import ask_review
    from model_review import run_review_command

    folder = d / STEP / "review"
    for direction, template in templates.items():
        result = d / STEP / f"{direction}.png"
        if not result.is_file():
            raise ValueError(f"{direction} 그림을 검사한 뒤 --look을 실행하세요.")
        fields = {"sameCharacter": {"type": "boolean"}, "directionMatches": {"type": "boolean"},
                  "observations": {"type": "string"}}
        prompt = (f"첫 그림은 기준 그림이고 두 번째 그림은 {direction} ({template['facing']}) 후보입니다. "
                  "보이는 얼굴과 눈, 옷, 장비, 키를 보고 같은 캐릭터인지, 후보가 이름대로 향하는지 답하세요. "
                  "시점 때문에 자연스럽게 가려지는 부분을 고려하고, 관찰 내용을 한국어로 짧게 적으세요.")
        side = template["weaponSide"]
        if side:
            fields["weaponSide"] = {"type": "string", "enum": list(WEAPON_SIDE)}
            prompt += (f" 무기가 보이면 쥔 손은 {side}여야 합니다. 무기를 쥔 쪽이 맞는지, 반대인지, "
                       "몸에 가려져 보이지 않는지, 그림만으로 판단하기 어려운지 답하세요.")
        if template["comparePose"]:
            fields["samePose"] = {"type": "boolean"}
            prompt += " 보는 각도가 달라지는 점을 고려해, 서 있는 모양과 팔다리 자세가 기준 그림과 같은 자세인지 답하세요."
        schema = {"type": "object", "properties": fields, "required": list(fields), "additionalProperties": False}
        stem = folder / f"{direction}-look"
        schema_file = stem.with_name(stem.name + "-schema.json")
        status.write_json_atomic(schema_file, schema)
        pictures = [d / template["references"][1], result]
        base_hash, result_hash = (status.sha256(path) for path in pictures)
        answer, model = ask_review(run_review_command, by, folder, pictures, prompt, schema=schema,
                                   schema_file=schema_file, answer_file=stem.with_name(stem.name + "-answer.json"),
                                   log=stem.with_suffix(".log"))
        if [status.sha256(path) for path in pictures] != [base_hash, result_hash]:
            raise ValueError(f"{direction}: 확인 도중 그림이 바뀌었습니다. --look을 다시 실행하세요.")
        status.write_json_atomic(stem.with_suffix(".json"),
                                 {"model": model, "baseSha256": base_hash, "pngSha256": result_hash, "expectedWeaponSide": side, **answer})
        update_look_checks(d, templates, checked)
        print(direction, json.dumps(answer, ensure_ascii=False))


def working_picture(folder, direction):
    path = folder / "work" / f"{direction}.png"
    if not path.is_file():
        raise ValueError(f"{direction}: 먼저 --from으로 후보를 맞춥니다.")
    img = load_rgba(path)
    patch = folder / "patches" / direction / "patches.json"
    patches = json.loads(patch.read_text(encoding="utf-8"))["patches"] if patch.is_file() else []
    try:
        return apply_patches(img, patches), patches
    except SystemExit as error:
        raise ValueError(f"{direction}: {error}") from error


def outline_proposal(img, line, spec):
    protected = outline_protected(img, spec)
    after, done = outline_tidy(img, line, protected)
    reasons = {(y, x): reason for y, x, reason in done}
    for y, x in outline_gaps(after, line):
        if tuple(after[y, x, :3]) not in protected:
            after[y, x] = (*line, 255)
            reasons[y, x] = "밝은 가장자리 칸을 외곽선 색으로"
    for _ in range(3):
        doubles = [(y, x, fill) for y, x, fill in inner_doubles(after, line)
                   if line not in protected and fill not in protected]
        if not doubles:
            break
        for y, x, fill in doubles:
            after[y, x] = (*fill, 255)
            reasons[y, x] = "두꺼운 외곽선의 안쪽 칸을 몸 색으로"
    return after, [{**p, "reason": reasons[p["y"], p["x"]]} for p in edits(after, img)]


def direction_outline(d, direction, line, spec, accept):
    if line is None:
        raise ValueError("외곽선 자동 다듬기는 '외곽선 1px'(가장 어두운 색)에서만 씁니다.")
    folder = d / STEP
    now, patches = working_picture(folder, direction)
    patch_dir = folder / "patches" / direction
    candidate = patch_dir / OUTLINE_FILE
    image_hash = hashlib.sha256(now.tobytes()).hexdigest()
    if accept:
        if not candidate.is_file():
            raise ValueError("먼저 --outline으로 후보를 만듭니다.")
        proposed = json.loads(candidate.read_text(encoding="utf-8"))
        take = proposed["patches"]
        if proposed["imageSha256"] != image_hash:
            raise ValueError("그림이 바뀌었습니다. --outline을 다시 돌립니다.")
        if take:
            # A review of the old pixels must not be confirmed between acceptance and --check.
            status.start(d, STEP)
            status.write_json_atomic(patch_dir / "patches.json", {"patches": patches + take})
        candidate.unlink()
        return {"added": len(take)}

    after, changes = outline_proposal(now, line, spec)
    marks = after.copy()
    for p in changes:
        marks[p["y"], p["x"]] = (255, 0, 200, 255)
    review = f"{STEP}/review/{direction}-outline-4x.png"
    sheet([now, after, marks], 4, LIGHT).save(d / review)

    def measures(img):
        return {**outline_measure(img, line), "outline2px": len(inner_doubles(img, line))}

    result = {"before": measures(now), "after": measures(after), "review": review, "candidates": len(changes)}
    patch_dir.mkdir(parents=True, exist_ok=True)
    status.write_json_atomic(candidate, {**result, "imageSha256": image_hash, "patches": changes})
    return result


def check_all(d, base, colors, templates, line, *, editor_hashes=None, reflected=None):
    folder = d / STEP
    missing = [direction for direction in templates if not (folder / "work" / f"{direction}.png").is_file()]
    if missing:
        print("후보가 필요한 방향: " + ", ".join(missing))
        return 0
    frames = {direction: working_picture(folder, direction)[0] for direction in templates}

    if editor_hashes is None:
        status.start(d, STEP)
    checks, outputs = [], []
    for direction, img in frames.items():
        label = templates[direction]["label"]
        measured = picture_checks(img, base, colors, line)
        if reflected is None or direction in reflected:
            Image.fromarray(img).save(folder / f"{direction}.png")
        outputs.append({"file": f"{STEP}/{direction}.png", "label": label})
        if editor_hashes is not None:
            # reflect already compared the checked pixels with the existing editable files.
            measured.append({"id": "aseprite", "ok": True, "detail": "Aseprite와 PNG가 같은 그림입니다."})
            outputs.append({"file": f"{STEP}/{direction}.aseprite", "label": f"{label} 편집본"})
        elif all(c["ok"] for c in measured):
            ase = folder / f"{direction}.aseprite"
            try:
                flattened = roundtrip_aseprite(ase, img, colors)
                ok = img.shape == flattened.shape and not edits(flattened, img)
                detail = "Aseprite와 PNG가 같은 그림입니다." if ok else "Aseprite와 PNG가 다릅니다."
            except (AsepriteError, OSError) as error:
                ok, detail = False, str(error)
            measured.append({"id": "aseprite", "ok": ok, "detail": detail})
            if ok:
                outputs.append({"file": f"{STEP}/{direction}.aseprite", "label": f"{label} 편집본"})
        checks.extend({**c, "id": f"{direction}.{c['id']}", "detail": f"{label} · {c['detail']}"} for c in measured)
    review = f"{STEP}/review/directions.png"
    sheet([base, *frames.values()], 4, (0, 0, 0, 0)).save(d / review)
    outputs.append({"file": review, "label": "기준 그림과 방향별 그림 · 4배"})
    ok = all(c["ok"] for c in checks)
    checks.extend(look_check(d, direction, template, direction in (reflected or ()))
                  for direction, template in templates.items())
    status.write_json_atomic(folder / "checks.json", checks)
    status.finish(d, STEP, "needs_review", outputs, checks=checks,
                  message=None if ok else "후보나 손질을 고친 뒤 방향 그림을 다시 검사하세요.",
                  extra_inputs=[o["file"] for o in outputs] if ok or editor_hashes is not None else (),
                  input_hashes=editor_hashes)
    print(json.dumps({"checks": checks}, ensure_ascii=False, indent=1))
    return 0 if ok else 1


def reflection_basis(d, attempt):
    _, spec, _, progress, decisions = status.load(d)
    steps = progress["steps"]
    record = steps.get(STEP, {})
    if (record.get("state") != "needs_review" or record.get("attempt") != attempt
            or any(r["state"] != "done" for key, r in steps.items() if key != STEP)
            or any(dec["id"] not in steps[dec["step"]]["handled"] for dec in decisions)):
        raise ValueError("현재 방향 그림 확인에서만 Aseprite 저장을 반영할 수 있습니다.")
    files = {direction: f"{STEP}/{direction}.aseprite" for direction in status.direction_ids(spec)}
    inputs = record.get("inputs", {})
    if not files or any(file not in inputs for file in files.values()):
        raise ValueError("편집본을 검사한 기록이 없습니다. 방향 그림을 다시 요청하세요.")
    if status.aseprite_edited(d) or set(status.changed_inputs(d, record)) - set(files.values()):
        raise ValueError("기준 그림이나 방향 그림의 검사 파일이 바뀌었습니다.")
    for file in files.values():
        if (d / file).resolve() != d / file:
            raise ValueError("방향 편집본의 바로가기를 사용할 수 없습니다.")
    hashes = {file: status.sha256(d / file) for file in files.values()}
    changed = {direction: file for direction, file in files.items() if inputs[file] != hashes[file]}
    if not changed:
        raise ValueError("이미 Aseprite 저장이 반영되었습니다. 원본을 다시 여세요.")
    return spec, status.direction_base(steps), inputs, hashes, changed


def reflect(d, attempt):
    d = d.resolve()
    basis = reflection_basis(d, attempt)
    spec, base_path, _, hashes, changed = basis
    base, colors, templates = read_templates(d, spec, base_path)
    line = darkest(colors) if spec["criteria"]["outline"] == "darkest" else None
    folder = d / STEP
    additions = {}
    for direction in templates:
        img, patches = working_picture(folder, direction)
        if not np.array_equal(img, load_rgba(folder / f"{direction}.png")):
            raise ValueError("작업 그림과 패치가 마지막으로 검사한 방향 그림과 다릅니다.")
        if direction not in changed:
            continue
        file = changed[direction]
        ase = d / file
        if status.sha256(ase) != hashes[file]:
            raise ValueError("내보내기 전에 방향 편집본이 바뀌었습니다. 다시 반영하세요.")
        exported = aseprite_io.retry_aseprite(aseprite_io.export, ase)
        if status.sha256(ase) != hashes[file]:
            raise ValueError("내보내는 동안 방향 편집본이 바뀌었습니다. 다시 반영하세요.")
        added = reflected_patches(img, exported)
        if added:
            additions[direction] = patches + added
    if reflection_basis(d, attempt) != basis:
        raise ValueError("내보내는 동안 방향 그림이 바뀌었습니다. 다시 반영하세요.")
    for direction, patches in additions.items():
        patch_dir = folder / "patches" / direction
        patch_dir.mkdir(parents=True, exist_ok=True)
        status.write_json_atomic(patch_dir / "patches.json", {"patches": patches})
    return check_all(d, base, colors, templates, line, editor_hashes=hashes, reflected=changed)


def run(d, direction=None, source=None, *, prepare=False, review_by=None,
        cells=(), box=None, outline=False, outline_accept=False):
    d = d.resolve()
    queue = status.prepare(d)
    _, spec, _, progress, decisions = status.load(d)
    steps = progress["steps"]
    # --check and --look can revisit the current review before the app confirms it.
    record = steps.get(STEP, {})
    revisiting = (record.get("state") == "needs_review" and
                  all(r["state"] == "done" for key, r in steps.items() if key != STEP) and
                  not any(dec["id"] not in steps[dec["step"]]["handled"] for dec in decisions) and
                  not status.changed_inputs(d, record) and not status.aseprite_edited(d))
    if queue["next"] != STEP and not revisiting:
        raise status.Stop(queue["stop"] or "방향 그림 차례가 아닙니다.")
    base, colors, templates = read_templates(d, spec, status.direction_base(steps))
    folder = d / STEP
    (folder / "review").mkdir(exist_ok=True)
    if prepare:
        status.write_json_atomic(folder / "prompts.json", templates)
        print(folder / "prompts.json")
        return 0
    if review_by:
        if record.get("state") != "needs_review" or not record.get("checks") or any(not c["ok"] for c in record["checks"]):
            raise ValueError("모든 방향이 자동 검사를 통과한 뒤 --look을 실행하세요.")
        look(d, templates, review_by, record)
        return 0
    line = darkest(colors) if spec["criteria"]["outline"] == "darkest" else None
    if direction is not None and direction not in templates:
        raise ValueError("이번 요청에서 그리는 방향: " + ", ".join(templates))
    if outline or outline_accept:
        print(json.dumps(direction_outline(d, direction, line, spec, outline_accept), ensure_ascii=False, indent=1))
        return 0
    if cells or box:
        img, _ = working_picture(folder, direction)
        print("\n".join(format_cells(direction, img, cells, box)))
        return 0
    if source is not None:
        img = normalize(load_rgba(source), base, colors, line)
        work = folder / "work"
        work.mkdir(exist_ok=True)
        Image.fromarray(img).save(work / f"{direction}.png")
    return check_all(d, base, colors, templates, line)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("asset", type=Path)
    parser.add_argument("direction", nargs="?")
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--prepare", action="store_true")
    mode.add_argument("--from", dest="source", type=Path)
    mode.add_argument("--check", action="store_true")
    mode.add_argument("--reflect-aseprite", type=int, metavar="ATTEMPT", help="현재 확인의 Aseprite 저장을 반영하고 검사")
    mode.add_argument("--look", choices=("codex", "claude"))
    mode.add_argument("--read", nargs="+", metavar="X,Y", help="해당 방향의 현재 칸 색")
    mode.add_argument("--box", nargs=4, type=int, metavar=("X", "Y", "W", "H"), help="해당 방향의 현재 색 격자")
    mode.add_argument("--outline", action="store_true", help="해당 방향의 외곽선 손질 후보")
    mode.add_argument("--outline-accept", action="store_true", help="해당 방향의 외곽선 후보 적용")
    args = parser.parse_args()
    if bool(args.direction) != bool(args.source or args.read or args.box or args.outline or args.outline_accept):
        parser.error("<방향>은 --from, --read, --box, --outline, --outline-accept 중 하나와 함께 적으세요.")
    try:
        if args.reflect_aseprite is not None:
            # The app reads the new checks even when some checks fail.
            reflect(args.asset, args.reflect_aseprite)
            sys.exit(0)
        cells = [cell_coordinates(value) for value in args.read or ()]
        sys.exit(run(args.asset, args.direction, args.source, prepare=args.prepare, review_by=args.look,
                     cells=cells, box=args.box, outline=args.outline, outline_accept=args.outline_accept))
    except (status.Stop, IndexError, KeyError, TypeError, OSError, ValueError, subprocess.TimeoutExpired) as error:
        sys.exit(str(error))
