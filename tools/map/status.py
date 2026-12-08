"""status.json for make agents (docs/character-maker-architecture.md §4-2, §5-2). The agent writes only status.json and the
step folders; spec.json, skeleton.json, skeleton-ref.png, requests/, decisions.json and _presets/ belong to the app.

  python3 tools/make/status.py prepare <char_dir>
      read manifest -> spec, skeleton -> status -> decisions, apply the decisions not handled yet and print
      {"next", "attempt", "reasons", "stop", "handled", optional "fixes", "guide"} (JSON). "stop" set = do nothing and tell the
      user. With a next step, "guide" is its instructions, tools/make/steps/<step>.md (03 is in 02's), also printed on stderr
      as "지침: …".
  python3 tools/make/status.py start <char_dir> <step>
  python3 tools/make/status.py heartbeat <char_dir>
      refresh updatedAt during long work, without applying decisions or changing step records.
  python3 tools/make/status.py finish <char_dir> <step> done|needs_review|failed
      [--output FILE LABEL]... [--candidate FILE]... [--checks FILE.json] [--check ID ok|fail DETAIL]... [--message TEXT]
      [--cause design|size|tool] [--diagnosis FILE.md]      (failed only: why, and the agent's diagnosis to show)
      Finishing an already failed step as failed again annotates it: outputs, checks, message and cause not given stay.

Every write is a temp file + os.replace. Paths in status.json are relative to the character folder.
finish records the sha256 of the step's input files (STEP_INPUTS; 02 reads the design picked in 01) in the record's
"inputs"; prepare stops when the input of a done or waiting step changed since, and marks that step's "inputs" check.
A failed step's cause picks what to request again: design -> the design, size or tool -> the same step with the same
picked design (02 again). Without a cause the step's failureTarget stays.
The manifest supplies the step order: characters end at 04 or go on to 05-joints and 06-parts (spec "parts"); a
manifest naming the retired 05-split is refused. A joint redo/fix also resets parts, carrying fit.json/edits.json;
earlier and old redos reset all later steps, and so does a new pick after later steps ran. prepare applies fixes.
A redo of the first step with "skeletonChange" (뼈대 고치기) makes the requests the app saved again after the start the
job's while it is not handled (skeleton_changed()); like any first-step redo it starts again from the design.
04-touch/base.aseprite counts as an input of 05 and 06 too: if its hash differs from 04-touch/touch.json after
confirmation, new characters must request the pixel stage again instead of changing the locked base in 05/06.
"""
import argparse
import json
import sys
from pathlib import Path

# The old command still serves legacy character requests during the transition.
if __name__ == "__main__" and Path(sys.argv[0]).parent.name == "make":
    sys.path.append(str(Path(__file__).resolve().parents[1] / "make"))

import design_markup
import human_check

from agy_design_run import STEP as AGY_DESIGN_STEP, require_collected
from material_geometry import valid_settings as valid_material_settings
from prop_geometry import valid_settings as valid_prop_settings
from tileset_geometry import valid_settings as valid_tileset_settings
from step_state import (
    CAMERA_KINDS, CAUSES, DIRECTION_STEP, END_STATES, KIND_STEPS, PICK_LABEL,
    PICTURE_CHECKS, RETIRED_MESSAGE, RETIRED_STEPS, RULES, STEP_INPUTS,
    STEP_RULES, SUPPORTED_STEPS, aseprite_edited, blank_record, changed_inputs,
    direction_base, direction_ids, direction_pictures, now_iso, save, sha256,
    step_label, write_json_atomic,
)
from decisions import apply_decisions
from request_check import (
    Stop, read_json, require_supported_map, spec_matches, verified_room_doodle, verified_sketch,
)


def load(d):
    """(manifest, spec, skeleton, status, decisions) in the agreed read order. status is new when the file is missing."""
    d = Path(d)
    if not (d / "requests" / "manifest.json").exists():
        raise Stop("저장한 요청이 없습니다. 앱에서 '요청 저장'을 누릅니다.")
    manifest = read_json(d / "requests" / "manifest.json")
    step_ids = [s["id"] for s in manifest["steps"]]
    if any(s in RETIRED_STEPS for s in step_ids):
        raise Stop(RETIRED_MESSAGE)
    spec = read_json(d / "spec.json")
    if not spec_matches(d, spec, manifest):
        raise Stop("저장한 뒤 기준이 바뀌었습니다. 앱에서 요청을 다시 저장합니다.")
    kind = spec.get("kind", "character")
    if kind == "prop" and not valid_prop_settings(spec.get("prop")):
        raise Stop("프롭 크기를 읽을 수 없습니다. 앱에서 크기를 다시 정하세요.")
    if kind == "material" and not valid_material_settings(spec.get("material")):
        raise Stop("재질 크기를 읽을 수 없습니다. 앱에서 크기를 다시 정하세요.")
    if kind == "tileset" and not valid_tileset_settings(spec.get("tileset")):
        if spec.get("tileset", {}).get("view") == "quarter" and isinstance(spec.get("tileset", {}).get("tileSize"), int) and spec["tileset"]["tileSize"] % 2:
            raise Stop("쿼터뷰 타일셋은 반 칸씩 맞물려 짝수 크기가 필요합니다. 게임 시점 옆의 한 칸 크기를 짝수로 바꿔 새로 만드세요.")
        raise Stop("타일셋 크기를 읽을 수 없습니다. 앱에서 크기를 다시 정하세요.")
    # gen.sh uses the reference commands with a bare Python. Load image dependencies only for wall or map work.
    if kind == "wall":
        from wall_geometry import valid_settings as valid_wall_settings

        if not valid_wall_settings(spec.get("wall")):
            raise Stop("벽 높이·조각 구성과 쿼터뷰의 짝수 한 칸 크기를 확인하세요.")
    if kind == "map":
        from map_geometry import valid_settings as valid_map_settings

        if not valid_map_settings(spec.get("map")):
            raise Stop("맵은 가로·세로 8–128칸이며 쿼터뷰 한 칸 크기는 짝수여야 합니다. 앱에서 구성을 다시 정하세요.")
    if kind == "item":
        item = spec.get("item", {})
        made_for = item.get("madeFor")
        if "madeFor" in item and (item.get("held") is not True or not isinstance(made_for, str)
                                  or not 0 < len(made_for) <= 128 or made_for in (".", "..")
                                  or any(c in made_for for c in ("/", "\\", "\0"))):
            raise Stop("무기를 들 캐릭터를 앱에서 다시 정하세요.")
        if bool(made_for) != ("06-poses" in step_ids):
            raise Stop("무기 자세가 포함된 요청을 앱에서 다시 저장하세요.")
    if tuple(step_ids) not in KIND_STEPS.get(kind, ()):
        raise Stop("저장한 요청의 단계 목록을 읽을 수 없습니다.")
    has_directions = DIRECTION_STEP in step_ids
    if has_directions or kind == "character" and "directions" in spec:
        if (not has_directions or not direction_ids(spec)
                or ("06-parts" in step_ids) != (spec.get("parts") is not False)
                or (manifest.get("view") == "quarter") != (spec["directions"]["set"] == "quarter")
                or spec["directions"]["set"] == "quarter" and "06-parts" in step_ids):
            raise Stop("방향 세트와 단계 목록이 맞지 않습니다. 앱에서 요청을 다시 저장하세요.")
    if kind in CAMERA_KINDS and not (d / "status.json").exists():
        game_file = d.parent / "_game.json"
        game = read_json(game_file) if game_file.exists() else {"view": "side"}
        view = game["view"]
        if has_directions and spec["directions"]["set"] != view:
            raise Stop("게임 시점에 맞는 방향 세트로 요청을 다시 저장하세요.")
        if kind in ("prop", "material", "tileset", "wall", "map"):
            view = spec[kind].get("view", view)
        if kind == "character" and view != "quarter":
            view = "side"
        if manifest.get("view", "side") != view:
            raise Stop("시점이 바뀌었습니다. 앱에서 요청을 다시 저장합니다.")
        if kind == "character" and view == "quarter" and manifest.get("tileSize") != game.get("tileSize", 16):
            raise Stop("한 칸 크기가 바뀌었습니다. 앱에서 요청을 다시 저장합니다.")
    skeleton = read_json(d / "skeleton.json") if kind == "character" else None
    manifest_sha = sha256(d / "requests" / "manifest.json")
    decisions = read_json(d / "decisions.json")["decisions"] if (d / "decisions.json").exists() else []
    if (d / "status.json").exists():
        status = read_json(d / "status.json")
        if status["manifestSha256"] != manifest_sha:
            if not (skeleton_changed(status, decisions, manifest) or
                    (kind == "map" and room_doodle_changed(status, decisions, manifest, manifest_sha))):
                raise Stop("진행 기록(status.json)이 지금과 다른 요청으로 만들어졌습니다. 처음부터 다시 할지 사용자에게 묻습니다.")
            status["manifestSha256"] = manifest_sha
        if set(status["steps"]) != set(step_ids):
            raise Stop("진행 기록과 저장한 요청의 단계가 다릅니다.")
        status["steps"] = {s: status["steps"][s] for s in step_ids}
    else:
        status = {"version": 1, "char": manifest["char"], "manifestSha256": manifest_sha, "updatedAt": "",
                  "steps": {s: blank_record() for s in step_ids}}
    return manifest, spec, skeleton, status, decisions


def skeleton_changed(status, decisions, manifest):
    """뼈대 고치기 (2026-11-22): after the start the app saved spec.json, skeleton.json and the requests again with a new
    skeleton, and a redo of the first step that names the new spec.json's hash (skeletonChange.specSha256). Such a
    decision, not handled yet, makes the new requests the job's: the redo starts again from the design."""
    handled = {i for rec in status["steps"].values() for i in rec.get("handled", [])}
    first = manifest["steps"][0]["id"]
    return any(x.get("kind") == "redo" and x.get("step") == first and x["id"] not in handled
               and isinstance(x.get("skeletonChange"), dict)
               and x["skeletonChange"].get("specSha256") == manifest["specSha256"] for x in decisions)


def room_doodle_changed(status, decisions, manifest, digest):
    if manifest.get("roomDoodleEditable") is not True:
        return False
    design, pixel = status["steps"].get("01-design", {}), status["steps"].get("02-pixel", {})
    if design.get("state") != "needs_review" or pixel.get("state") != "pending":
        return False
    if any(x.get("kind") == "pick" and x.get("step") == "01-design" for x in decisions):
        return False
    return any(x.get("kind") == "redo" and x.get("step") == "01-design" and x["id"] not in design["handled"]
               and x.get("roomDoodleManifestSha256") == digest for x in decisions)




def next_step(status, kind="character"):
    """(first pending step after done ones, None) or (None, why the run stops)."""
    for sid in status["steps"]:
        rec = status["steps"][sid]
        if rec["state"] == "pending":
            return sid, None
        if rec["state"] == "needs_review":
            if sid == "06-poses" and any(not c["ok"] for c in rec["checks"]):
                return sid, None  # The agent can repair the four poses and check them in the same attempt.
            if kind == "map" and sid == "02-pixel":
                return None, "칸 색상표 단계가 확인을 기다립니다. 앱에서 지형을 확인하고 칸 색상표를 확정하세요."
            if sid == "05-tileset" and {c["id"] for c in rec["checks"] if not c["ok"]} == {"aseprite"}:
                return None, "편집 파일을 저장하지 못했습니다. 편집 도구를 확인하고 앱에서 마무리를 다시 요청하세요."
            if STEP_RULES[sid].get("reviewMessage") and any(not c["ok"] or c.get("severity") == "warning" for c in rec["checks"]):
                return None, STEP_RULES[sid]["reviewMessage"]
            if sid == "05-wall":
                return None, "벽 세트 저장 단계가 확인을 기다립니다. 앱에서 견본 방과 이음을 확인하세요. 마지막 확인 지점이라 확정하면 앱이 게임에 넣습니다."
            if sid == list(status["steps"])[-1]:
                return None, (f"{step_label(sid, kind)} 단계가 확인을 기다립니다. 앱에서 확정하거나 다시 요청하세요. "
                              "마지막 확인 지점이라 확정하면 앱이 게임에 넣습니다.")
            return None, (f"{step_label(sid, kind)} 단계가 확인을 기다립니다. 앱에서 확정하거나 후보를 고르세요. "
                          "그다음은 앱 설정에 따라 저절로 이어지거나 '실행'을 눌러 이어집니다.")
        if rec["state"] == "failed":
            target = STEP_RULES[sid].get("failureTarget", step_label(sid, kind))
            if rec.get("cause") in ("size", "tool"):
                target = step_label(sid, kind)
            picture_checks = STEP_RULES[sid].get("pictureChecks", ())
            if picture_checks == "picture":
                picture_checks = PICTURE_CHECKS
            if any(c["id"] in picture_checks and not c["ok"] for c in rec["checks"]):
                target = "픽셀 그림"
            message = f"{step_label(sid, kind)} 제작이 실패했습니다. 앱에서 이유를 확인하고 {target}의 '다시 요청'에 이유를 적으세요."
            if sid == "02-pixel" and target != "디자인":
                message += " 같은 디자인으로 다시 만듭니다."
            if sid == "02-pixel" and status["steps"]["01-design"]["candidates"]:
                message += " 다른 디자인 후보를 골라도 됩니다."
            return None, message
    return None, "모든 단계가 끝났습니다."


def input_files(status, step, d=None):
    if step == "05-map" and tuple(status["steps"]) == tuple(RULES["roomSteps"]):
        return []
    if step == DIRECTION_STEP and d is not None:
        spec = read_json(Path(d) / "spec.json")
        return [direction_base(status["steps"]), "requests/directions.json",
                *(f"{DIRECTION_STEP}/ref-{direction}.png" for direction in direction_ids(spec))]
    selected = [o["file"] for o in status["steps"]["01-design"]["outputs"][:1]]
    guides = []
    if d is not None and selected and step in ("02-pixel", "04-touch"):
        from design_sheet import references
        guides = references(d, selected[0])
    if step == "02-pixel":
        return selected + guides
    return list(STEP_INPUTS.get(step, ())) + guides


def can_revisit_review(steps, step, decisions):
    """The step is still in review and no step or unhandled decision supersedes it."""
    return (steps.get(step, {}).get("state") == "needs_review" and
            all(record["state"] == "done" for key, record in steps.items() if key != step) and
            not any(dec["id"] not in steps[dec["step"]]["handled"] for dec in decisions))


def prepare(d, now=None, live_confirmation=None):
    try:
        loaded = load(d)
        if loaded[1].get("kind") == "map":
            from map_terrain import locked
            with locked(d, "map-decisions"):
                return prepare_loaded(d, now, load(d), live_confirmation)
        return prepare_loaded(d, now, loaded)
    except (Stop, design_markup.MarkupError) as e:
        return {"next": None, "attempt": None, "reasons": [], "stop": str(e), "handled": []}


def prepare_loaded(d, now, loaded, live_confirmation=None):
    manifest, spec, _, status, decisions = loaded
    fresh = not (Path(d) / "status.json").exists()
    interrupted = [s for s, rec in status["steps"].items() if rec["state"] == "running"]
    for sid in interrupted:
        status["steps"][sid]["state"] = "pending"
    notes = []
    kind = spec.get("kind", "character")
    try:
        if kind == "map":
            require_supported_map(d)
        if kind in ("character", "map") and "01-design" in status["steps"]:
            design = status["steps"]["01-design"]
            redo = any(dec.get("step") == "01-design" and dec.get("kind") == "redo"
                       and dec["id"] not in design["handled"] for dec in decisions)
            if design["state"] == "pending" or redo:
                if kind == "map":
                    verified_room_doodle(d, manifest)
                else:
                    verified_sketch(d, manifest, spec)
        applied = apply_decisions(d, status, decisions, notes, live_confirmation, now)
    except (Stop, design_markup.MarkupError) as e:
        return {"next": None, "attempt": None, "reasons": [], "stop": str(e), "handled": []}
    if (fresh or interrupted) and not applied:
        save(d, status, now)
    if kind == "map" and (recovery := status["steps"]["05-map"].get("placementRecovery")):
        message = recovery["message"]
        if recovery["backup"]:
            message += f" 원본 보관 위치 {recovery['backup']}"
        return {"next": None, "attempt": None, "reasons": [], "stop": message, "handled": applied}
    for index, sid in enumerate(status["steps"]):
        rec = status["steps"][sid]
        if any(status["steps"][prev]["state"] != "done" for prev in list(status["steps"])[:index]):
            break
        changed = changed_inputs(d, rec) if rec["state"] in ("done", "needs_review") else []
        uses_base = "04-touch/base.png" in STEP_INPUTS.get(sid, ())
        if uses_base and rec["state"] in ("done", "needs_review") and aseprite_edited(d):
            changed.append("04-touch/base.aseprite")
        if not changed:
            continue
        check = {"id": "inputs", "ok": False, "detail": f"끝난 뒤 바뀐 입력: {', '.join(changed)}"}
        if check not in rec["checks"]:
            rec["checks"] = [c for c in rec["checks"] if c["id"] != "inputs"] + [check]
            save(d, status, now)
        return {"next": None, "attempt": None, "reasons": [],
                "stop": f"{step_label(sid, kind)} 제작 뒤 입력이 바뀌었습니다. "
                        f"앱에서 {'픽셀 그림' if STEP_RULES[sid].get('local') and any(f.startswith('04-touch/base.') for f in changed) else step_label(sid, kind)}의 '다시 요청'에 이유를 적으세요.", "handled": applied}
    colour = status["steps"].get("02-pixel") if kind == "map" else None
    if colour is not None:
        if colour["state"] in ("done", "needs_review") and "terrainRecovery" in colour:
            return {"next": None, "attempt": None, "reasons": [], "stop": colour["terrainRecovery"]["message"], "handled": applied}
    nxt, stop = next_step(status, kind)
    by_id = {x["id"]: x for x in decisions}
    reasons = [] if nxt is None else [by_id[i]["reason"] for i in status["steps"][nxt]["handled"]
                                      if i in by_id and by_id[i]["kind"] == "redo" and "markup" not in by_id[i]]
    result = {"next": nxt, "attempt": None if nxt is None else status["steps"][nxt]["attempt"], "reasons": reasons,
              "stop": stop, "handled": applied}
    fixes = [] if nxt is None else [by_id[i] for i in applied if by_id[i]["step"] == nxt and by_id[i]["kind"] == "fix"]
    if nxt in (design_markup.STEP, design_markup.TOUCH):
        try:
            markup = design_markup.current(Path(d), status["steps"][nxt], decisions, nxt)
        except design_markup.MarkupError as error:
            return {"next": None, "attempt": None, "reasons": [], "stop": str(error), "handled": applied}
        if markup is not None:
            result["markup"] = markup
    if fixes:
        result["fixes"] = fixes
    if nxt == "05-map":
        from map_terrain import migration_note
        path = Path(d) / nxt / "placement.json"
        if path.is_file():
            try:
                layout = json.loads(path.read_text(encoding="utf-8"))
                note = migration_note(layout) if isinstance(layout, dict) else None
                if note:
                    notes.append(note)
            except (OSError, ValueError):
                pass
    if notes:
        result["notes"] = notes
    return result


def guide(step, tool="make"):
    """The step's instructions (package D's tools/make/steps/); 03 runs inside 02, so its file is 02's."""
    return f"tools/{tool}/steps/{'02-pixel' if step == '03-clean' else step}.md"


def read_status(d):
    return read_json(Path(d) / "status.json")


def heartbeat(d, now=None):
    """Keep a long review alive; never reset steps or consume app decisions."""
    save(d, read_status(d), now)


def require_step(progress, step):
    if progress["steps"][step]["state"] == "done":
        raise Stop(f"{step} 단계는 이미 확정했습니다. 앱에서 다시 요청하세요.")
    for sid, rec in progress["steps"].items():
        if sid == step:
            return
        if rec["state"] != "done":
            raise Stop(f"{sid} 단계가 먼저 끝나야 {step}을 시작할 수 있습니다.")


def start(d, step, now=None):
    status = read_status(d)
    require_step(status, step)
    rec = status["steps"][step]
    now = now or now_iso()
    rec.update(state="running", startedAt=now, endedAt=None, outputs=[], candidates=[], checks=[], message=None)
    for key in ("inputs", "cause", "diagnosis", "terrainConfirmedAttempt", "workPngSha256", "tileTransformDecision"):
        rec.pop(key, None)
    save(d, status, now)


def _check_human_list(d, step, state, candidates):
    if state != "needs_review" or step not in human_check.MAKER_STAGES:
        return
    spec_path = Path(d) / "spec.json"
    spec = read_json(spec_path) if spec_path.is_file() else {}
    if spec.get("kind", "character") != "character":
        return
    check = Path(d) / step / human_check.FILE
    if not check.exists():
        print(f"주의: {step}/{human_check.FILE}이 없습니다.", file=sys.stderr)
        return
    problems = human_check.validate(check, stage=step, candidates=candidates)
    if problems:
        raise Stop(f"{human_check.FILE}: " + " ".join(problems))


def finish(d, step, state, outputs=(), candidates=(), checks=(), message=None, now=None, extra_inputs=(),
           cause=None, diagnosis=None, input_hashes=None, work_png_hashes=None, tile_transform_decision=None):
    """Last write of a step: its files must already exist. cause and diagnosis (a .md in the folder) are for failed."""
    if state not in END_STATES:
        raise ValueError(f"state must be one of {END_STATES}")
    if (cause or diagnosis) and state != "failed":
        raise ValueError("cause and diagnosis belong to a failed step")
    if cause is not None and cause not in CAUSES:
        raise ValueError(f"cause must be one of {CAUSES}")
    if diagnosis is not None and (Path(diagnosis).is_absolute() or ".." in Path(diagnosis).parts
                                  or Path(diagnosis).suffix != ".md"):
        raise ValueError("diagnosis is a .md file, relative to the asset folder")
    missing = [f for f in [o["file"] for o in outputs] + list(candidates) + ([diagnosis] if diagnosis else [])
               if not (Path(d) / f).exists()]
    if missing:
        raise FileNotFoundError(f"write the step's files before its status: {missing}")
    _check_human_list(d, step, state, candidates)
    status = read_status(d)
    now = now or now_iso()
    rec = status["steps"][step]
    if step == AGY_DESIGN_STEP:
        require_collected(d, rec)
    if step == "02-pixel" and state == "done" and "05-map" in status["steps"]:
        if rec.get("terrainConfirmedAttempt") == rec["attempt"] or (
                rec["state"] == "done" and not (Path(d) / "02-pixel/terrain.json").exists()):
            return
        raise Stop("맵의 칸 색상표는 앱에서 확정하세요.")
    if step == DIRECTION_STEP and state == "done":
        raise Stop("방향 그림은 앱에서 확정하세요.")
    if state == "failed":
        previous = rec.get("failureCount", 0)
        rec["failureCount"] = max(previous, 1) if rec["state"] == "failed" else previous + 1
    else:
        rec.pop("failureCount", None)
    if state == "failed" and rec["state"] == "failed":
        # The agent annotating a failure a tool recorded (e.g. pixel.py's 02): what it does not give again stays.
        outputs, candidates, checks = outputs or rec["outputs"], candidates or rec["candidates"], checks or rec["checks"]
        message, cause, diagnosis = message or rec["message"], cause or rec.get("cause"), diagnosis or rec.get("diagnosis")
    rec.update(state=state, endedAt=now, outputs=list(outputs), candidates=list(candidates), checks=list(checks),
               message=message)
    for key, value in (("cause", cause), ("diagnosis", diagnosis), ("tileTransformDecision", tile_transform_decision)):
        rec.pop(key, None)
        if value is not None:
            rec[key] = value
    inputs = {f: sha256(Path(d) / f) for f in [*input_files(status, step, d), *extra_inputs] if (Path(d) / f).exists()}
    inputs.update(input_hashes or {})
    if inputs:
        rec["inputs"] = inputs
    if work_png_hashes is not None:
        rec["workPngSha256"] = work_png_hashes
    save(d, status, now)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("prepare").add_argument("char_dir", type=Path)
    sub.add_parser("sketch-ref").add_argument("char_dir", type=Path)
    sub.add_parser("room-doodle-ref").add_argument("char_dir", type=Path)
    m = sub.add_parser("markup-ref")
    m.add_argument("char_dir", type=Path)
    m.add_argument("--paths", action="store_true")
    sub.add_parser("heartbeat").add_argument("char_dir", type=Path)
    s = sub.add_parser("start")
    s.add_argument("char_dir", type=Path)
    s.add_argument("step", choices=SUPPORTED_STEPS)
    f = sub.add_parser("finish")
    f.add_argument("char_dir", type=Path)
    f.add_argument("step", choices=SUPPORTED_STEPS)
    f.add_argument("state", choices=END_STATES)
    f.add_argument("--output", nargs=2, action="append", default=[], metavar=("FILE", "LABEL"))
    f.add_argument("--candidate", action="append", default=[])
    f.add_argument("--checks", type=Path, help="JSON list of {id, ok, detail}, e.g. 04-touch/checks.json")
    f.add_argument("--check", nargs=3, action="append", default=[], metavar=("ID", "ok|fail", "DETAIL"))
    f.add_argument("--message")
    f.add_argument("--cause", choices=CAUSES, help="failed only: design = request the design again, size/tool = run this step again")
    f.add_argument("--diagnosis", help="failed only: the agent's diagnosis, a .md relative to the asset folder")
    a = ap.parse_args(argv)
    if a.cmd == "prepare":
        out = prepare(a.char_dir)
        # stdout stays one JSON object (the app reads it); the step's instructions are also a line on stderr for people.
        if out["next"]:
            out["guide"] = guide(out["next"], "map" if Path(sys.argv[0]).parent.name == "map" else "make")
        print(json.dumps(out, ensure_ascii=False, indent=1))
        if out["next"]:
            print(f"지침: {out['guide']}", file=sys.stderr)
        return 0
    if a.cmd == "markup-ref":
        try:
            d = a.char_dir
            if not (d / "status.json").is_file() or not (d / "decisions.json").is_file():
                return 0
            step = read_status(d)["steps"].get(design_markup.STEP)
            markup = design_markup.current(d, step, read_json(d / "decisions.json")["decisions"])
        except (Stop, design_markup.MarkupError, OSError, ValueError, KeyError) as e:
            print(str(e), file=sys.stderr)
            return 1
        if markup is not None:
            if a.paths:
                print(markup["source"])
                print(markup["mask"])
            else:
                print(json.dumps(markup, ensure_ascii=False, indent=2))
        return 0
    if a.cmd == "room-doodle-ref":
        try:
            manifest = read_json(a.char_dir / "requests" / "manifest.json")
            path = verified_room_doodle(a.char_dir, manifest)
        except (Stop, OSError, ValueError) as error:
            print(str(error), file=sys.stderr)
            return 1
        if path is not None:
            print(path)
        return 0
    if a.cmd == "sketch-ref":
        try:
            def optional_json(name):
                path = a.char_dir / name
                return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
            path = verified_sketch(a.char_dir, optional_json("requests/manifest.json"), optional_json("spec.json"))
        except (Stop, OSError, ValueError) as e:
            print(str(e), file=sys.stderr)
            return 1
        if path is not None:
            print(path.resolve())
        return 0
    if a.cmd == "start":
        start(a.char_dir, a.step)
        return 0
    if a.cmd == "heartbeat":
        heartbeat(a.char_dir)
        return 0
    checks = json.loads(a.checks.read_text(encoding="utf-8")) if a.checks else []
    checks += [{"id": i, "ok": ok == "ok", "detail": detail} for i, ok, detail in a.check]
    try:
        finish(a.char_dir, a.step, a.state, [{"file": p, "label": label} for p, label in a.output], a.candidate, checks,
               a.message, cause=a.cause, diagnosis=a.diagnosis)
    except Stop as e:
        print(str(e), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
