"""07-directions: fit candidates to the confirmed sprite and prepare them for review in the app."""
import argparse
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image

import status
from clean import inner_doubles, stair_double
from aseprite_io import AsepriteError
from kinds.finalize import roundtrip_aseprite
from pixel import ALPHA, darkest, detect_grid, fits, load_rgba, off_palette, place, resize_character, to_palette
from touch import apply_patches, edits, outline_measure, sheet

STEP = status.DIRECTION_STEP
LOOK_CHECK = "directionLook"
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
        outline = outline_measure(img, line)
        doubles = len(inner_doubles(img, line))
        stairs = sum(stair_double(img, y, x, line) for y, x in np.argwhere(img[..., 3]))
        checks += [
            {"id": "outlineThickness", "ok": doubles == 0, "detail": f"두꺼운 외곽선 {doubles}칸"},
            {"id": "outlineStairs", "ok": stairs == 0, "detail": f"겹친 계단 {stairs}곳"},
            {"id": "outlineGaps", "ok": outline["outlineGaps"] == 0, "detail": f"외곽선 빠짐 {outline['outlineGaps']}칸"},
            {"id": "outlineClumps", "ok": outline["outlineClumps"] == 0, "detail": f"2×2 외곽선 {outline['outlineClumps']}곳"},
        ]
    return checks


def read_templates(d, spec, base_path):
    base = load_rgba(d / base_path)
    _, top, _, bottom = bounds(base)
    colors = palette(base)
    templates = json.loads((d / "requests/directions.json").read_text(encoding="utf-8"))
    prepared = {}
    for direction in status.direction_ids(spec):
        ref = f"{STEP}/ref-{direction}.png"
        if not (d / ref).is_file():
            raise ValueError(f"방향 참고 그림이 없습니다. 앱에서 요청을 다시 저장하세요. {ref}")
        entry = templates[direction]
        prompt = "\n".join([
            entry["prompt"],
            f"Author on the approved sprite's {base.shape[1]}×{base.shape[0]} logical pixel grid. "
            f"The figure should be {bottom - top} pixels tall and its lowest pixel on row {bottom - 1} (zero-indexed). "
            "Use flat square pixels at an integer nearest-neighbor magnification.",
            "Use only the colors actually present in the approved sprite: " + ", ".join(colors) + ".",
        ])
        prepared[direction] = {**entry, "prompt": prompt, "references": [ref, base_path]}
    return base, colors, prepared


def look_check(d, direction, template):
    file = f"{STEP}/{direction}.png"
    row = {"id": LOOK_CHECK, "candidate": file, "ok": True, "severity": "warning", "detail": "다른 모델 검사 안 함"}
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
    details = ["같은 캐릭터" if same else "다른 캐릭터", "방향 맞음" if matches else "방향 다름"]
    if side:
        details.append(WEAPON_SIDE[weapon])
    if notes.strip():
        details.append(notes.strip())
    fine = same and matches and (not side or weapon == "matches")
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


def check_all(d, base, colors, templates, line):
    folder = d / STEP
    missing = [direction for direction in templates if not (folder / "work" / f"{direction}.png").is_file()]
    if missing:
        print("후보가 필요한 방향: " + ", ".join(missing))
        return 0
    frames = {}
    for direction in templates:
        img = load_rgba(folder / "work" / f"{direction}.png")
        patch = folder / "patches" / direction / "patches.json"
        if patch.is_file():
            try:
                img = apply_patches(img, json.loads(patch.read_text(encoding="utf-8"))["patches"])
            except SystemExit as error:
                raise ValueError(f"{direction}: {error}") from error
        frames[direction] = img

    status.start(d, STEP)
    checks, outputs = [], []
    for direction, img in frames.items():
        label = templates[direction]["label"]
        measured = picture_checks(img, base, colors, line)
        Image.fromarray(img).save(folder / f"{direction}.png")
        outputs.append({"file": f"{STEP}/{direction}.png", "label": label})
        if all(c["ok"] for c in measured):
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
    checks.extend(look_check(d, direction, template) for direction, template in templates.items())
    status.write_json_atomic(folder / "checks.json", checks)
    status.finish(d, STEP, "needs_review", outputs, checks=checks,
                  message=None if ok else "후보나 손질을 고친 뒤 방향 그림을 다시 검사하세요.",
                  extra_inputs=[o["file"] for o in outputs] if ok else ())
    print(json.dumps({"checks": checks}, ensure_ascii=False, indent=1))
    return 0 if ok else 1


def run(d, direction=None, source=None, *, prepare=False, review_by=None):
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
    if source is not None:
        if direction not in templates:
            raise ValueError("이번 요청에서 그리는 방향: " + ", ".join(templates))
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
    mode.add_argument("--look", choices=("codex", "claude"))
    args = parser.parse_args()
    if (args.source is None) != (args.direction is None):
        parser.error("--from <후보>와 <방향>을 함께 적으세요.")
    try:
        sys.exit(run(args.asset, args.direction, args.source, prepare=args.prepare, review_by=args.look))
    except (status.Stop, IndexError, KeyError, TypeError, OSError, ValueError, subprocess.TimeoutExpired) as error:
        sys.exit(str(error))
