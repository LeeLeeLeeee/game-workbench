"""Validate and apply the edits, picks, confirmations and redos saved by the app."""
import json
import re
import shutil
from copy import deepcopy
from pathlib import Path
from tempfile import mkdtemp

import design_markup
from step_state import (
    PICK_LABEL, STEP_RULES, blank_record, changed_inputs, save, sha256, write_json_atomic,
)
from request_check import Stop, read_json


# The step folder never moves entries starting with "_attempt-".
MAP_ARCHIVE_RECORD = "_attempt-map-archive.json"
MAP_ARCHIVE_OUTPUTS = "_attempt-outputs"


def check_archive_targets(dest, targets):
    parents = {dest, *(target.parent for target in targets)}
    for parent in parents:
        if parent.is_symlink() or (parent.exists() and not parent.is_dir()):
            raise Stop(f"맵 보관 폴더 경로가 이미 사용 중입니다: {parent}")
    seen = set()
    for target in targets:
        if target in seen or target.exists() or target.is_symlink():
            raise Stop(f"맵 보관 파일 경로가 이미 사용 중입니다: {target}")
        seen.add(target)


def step_work(out, step):
    keep = {"02-pixel": ("terrain.json",), "05-map": ("placement.json", "pictures")}.get(step, ())
    return [p for p in sorted(out.iterdir()) if p.name not in keep and not p.name.startswith("_attempt-")] if out.is_dir() else []


def plan_archive(d, step, rec, *, discard_placement=False, work=None):
    """Check archive destinations before any move."""
    d, out = Path(d), Path(d) / step
    dest = out / f"_attempt-{rec['attempt']}"
    paint = {"02-pixel": "terrain.json", "05-map": "placement.json"}.get(step)
    placement = out / "placement.json"
    map_attempt = step == "05-map" and rec.get("state") == "done"
    placement_hash = sha256(placement) if map_attempt and placement.is_file() else None
    confirmed_roots = {d / output["file"] for output in rec["outputs"]
                       if output["file"] in ("map.json", "map-preview.png", "map-ground.png")} if map_attempt else set()
    moving = step_work(out, step) if work is None else list(work)
    moving += [d / o["file"] for o in rec["outputs"] if (d / o["file"]).exists() and out not in (d / o["file"]).parents]
    moves = []
    used = set()
    for p in dict.fromkeys(moving):
        target = dest / p.name
        if p in confirmed_roots:
            target = dest / MAP_ARCHIVE_OUTPUTS / p.name
        elif p.parent != out and (target in used or target.exists()):
            target = dest / "outputs" / p.name
        moves.append((p, target))
        used.add(target)
    outputs = [{"source": p.name, "archive": f"{MAP_ARCHIVE_OUTPUTS}/{p.name}", "sha256": sha256(p)}
               for p, _ in moves if p in confirmed_roots]
    record = dest / MAP_ARCHIVE_RECORD
    marker = dest / "_attempt-placement-discarded"
    targets = [target for _, target in moves]
    targets.extend(path for path in (record if outputs else None, marker if discard_placement else None) if path)
    if step == "05-map" and paint:
        paint_target = dest / paint
        # An archived placement from an interrupted retry stays available for merging.
        if paint_target.is_symlink() or (paint_target.exists() and not paint_target.is_file()):
            raise Stop(f"맵 배치 보관 경로가 이미 사용 중입니다: {paint_target}")
    check_archive_targets(dest, targets)
    return out, dest, paint, moves, outputs, record, marker, placement_hash


def archive(d, step, rec, spec, *, without_colour=False, discard_placement=False):
    """Archive a completed or interrupted attempt after validating its targets."""
    out, dest, paint, moves, outputs, record, marker, placement_hash = plan_archive(
        d, step, rec, discard_placement=discard_placement)
    note = None
    if discard_placement:
        from map_terrain import locked
        source = out / paint
        with locked(d, paint):
            dest.mkdir(parents=True, exist_ok=True)
            marker.touch(exist_ok=False)
            if source.exists():
                target = dest / paint
                if target.exists():
                    target = Path(mkdtemp(prefix="discarded-", dir=dest)) / paint
                shutil.move(str(source), str(target))
    elif paint:
        from map_terrain import archive_paint
        note = archive_paint(d, out / paint, dest / paint, spec, rec.get("inputs", {}), without_colour=without_colour)
    for p, target in moves:
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(p), str(target))
    if outputs:
        write_json_atomic(record, {
            "version": 1, "attempt": rec["attempt"], "startedAt": rec.get("startedAt"), "endedAt": rec.get("endedAt"),
            "placementSha256": placement_hash, "outputs": outputs,
        })
    return note


def decision_number(dec):
    return int(dec["id"][1:])


def read_map_fix_layout(d, rec):
    draft = d / "map.json"
    if not draft.exists():
        archive = d / "05-map" / f"_attempt-{rec['attempt']}"
        candidates = [archive / MAP_ARCHIVE_OUTPUTS / "map.json"] if (archive / MAP_ARCHIVE_RECORD).exists() else [archive / "outputs/map.json", archive / "map.json"]
        draft = next((p for p in candidates if p.exists()), draft)
    try:
        layout = json.loads(draft.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        layout = None
    return draft, layout


def validate_map_fix(d, spec, edits, rec):
    from map_geometry import valid_settings as valid_map_settings, valid_layout as valid_map_layout, valid_fix as valid_map_fix
    from map_terrain import PlacementReadError

    if not valid_map_settings(spec.get("map")):
        raise Stop("맵의 지형·프롭 수정 위치를 읽을 수 없습니다. 앱에서 다시 요청하세요.")
    draft, layout = read_map_fix_layout(d, rec)
    terrains = layout.get("terrains") if isinstance(layout, dict) else None
    ids = {t["id"] for t in terrains if isinstance(t, dict) and isinstance(t.get("id"), str)} if isinstance(terrains, list) else set()
    if not valid_map_layout(spec["map"], layout, ids):
        raise PlacementReadError(draft, f"{draft.relative_to(d)}에서 배치 초안을 읽을 수 없습니다.")
    if not valid_map_fix(spec["map"], edits, layout):
        raise Stop("맵의 지형·프롭 수정 위치를 읽을 수 없습니다. 앱에서 다시 요청하세요.")


def fix_edits(d, spec, dec, rec):
    if dec["step"] != "05-map":
        raise Stop("수정 요청의 위치나 부위를 읽을 수 없습니다. 앱에서 다시 요청하세요.")
    validate_map_fix(d, spec, dec.get("edits", {}), rec)


def carry_map_paint(d, spec, path, inputs, edits, *, without_colour=False):
    from map_geometry import apply_fix as apply_map_fix
    from map_terrain import merge_paint, migration_note, overwrite_note, placement, update_painted

    def build(snapshot):
        layout, conflicts = snapshot
        if layout is None or edits is None:
            kept = migration_note(layout) if without_colour and layout is not None else None
            note = " · ".join(filter(None, (kept, overwrite_note(len(conflicts)))))
            return layout, note
        cells, overwritten = merge_paint(layout["terrainEdits"], edits["terrain"])
        return {**apply_map_fix(layout, edits), "terrainEdits": cells}, overwrite_note(len(conflicts | overwritten))

    return update_painted(d, path, lambda: placement(d, spec, inputs, without_colour=without_colour), build)


def placement_draft_props(settings, layout, moves):
    from map_geometry import asset_name

    if not isinstance(moves, list) or len(moves) > 1024:
        return []
    originals = layout.get("props") if isinstance(layout, dict) else None
    width, height = settings["size"]

    def point(p):
        return (isinstance(p, dict) and type(p.get("x")) is int and 0 <= p["x"] < width
                and type(p.get("y")) is int and 0 <= p["y"] < height)

    result = []
    seen = set()
    for move in moves:
        if not point(move) or type(index := move.get("index")) is not int or not 0 <= index < 1024 or index in seen:
            return []
        seen.add(index)
        original = originals[index] if isinstance(originals, list) and index < len(originals) else None
        source = ({key: original[key] for key in ("name", "x", "y")}
                  if point(original) and asset_name(original.get("name")) else None)
        result.append({"index": index, "x": move["x"], "y": move["y"], "source": source})
    return result


def redo_map_placement(d, spec, path, old, dec, validation_error):
    from map_terrain import PIXEL, TERRAIN, PlacementReadError, backup_placement_file, cells_valid

    recovery = old.get("placementRecovery")
    edits = dec.get("edits") if dec["kind"] == "fix" and dec["step"] == "05-map" else None
    discard = dec.get("discardPlacement") is True and recovery is not None and recovery["step"] == dec["step"]
    without_colour = dec["step"] == "02-pixel" and not (d / PIXEL).exists() and not (d / TERRAIN).exists()
    try:
        if validation_error is not None:
            raise validation_error
        note = archive(d, "05-map", old, spec, without_colour=without_colour, discard_placement=discard)
        if discard:
            return note, None
        carry = carry_map_paint(d, spec, path, old.get("inputs", {}), edits, without_colour=without_colour)
        return " · ".join(dict.fromkeys(filter(None, (note, carry)))), None
    except PlacementReadError as e:
        message = f"다시 요청을 처리할 수 없습니다. {e}"
        backup = None
        try:
            backup = backup_placement_file(d, old["attempt"], e.path, e.path.read_bytes(), "unreadable")
        except OSError:
            message += " 원본을 보관 위치에 복사할 수 없었습니다."
        if isinstance(edits, dict):
            cells = edits.get("terrain")
            ids = {c["terrain"] for c in cells if isinstance(c, dict) and isinstance(c.get("terrain"), str)} if isinstance(cells, list) else set()
            cells = cells if cells and cells_valid(spec["map"], cells, ids) else []
            props = placement_draft_props(spec["map"], read_map_fix_layout(d, old)[1], edits.get("props"))
            if cells or props:
                old["placementDraft"] = {"decision": dec["id"], "cells": cells}
                if props:
                    old["placementDraft"]["props"] = props
        return None, {"step": dec["step"], "message": message, "backup": backup, "file": e.path.relative_to(d).as_posix()}


def check_confirm(d, steps, dec):
    step = dec["step"]
    rec, rule = steps[step], STEP_RULES[step]
    gates = rule.get("kindGates", {}).get("map", rule.get("gateChecks", ("fits",)))
    if any(not c.get("ok") and (gates == "all" or c.get("id") in gates) for c in rec["checks"]):
        raise Stop(rule.get("gateMessage", "그림이 기준에 맞지 않습니다. 픽셀 그림을 다시 요청하세요."))
    if step == "05-map" and (rec["state"] != "needs_review"
            or any(before["state"] != "done" for sid, before in steps.items() if sid != step)
            or changed_inputs(d, rec)):
        raise Stop("이전 결과는 확정할 수 없습니다. 앱에서 다시 요청하세요.")


def reset_steps(steps, dec):
    """The steps a decision starts again; the placement is archived before the steps it was drawn from."""
    ids = list(steps)
    later = ids[ids.index(dec["step"]) + 1:]
    if dec["kind"] == "pick":
        return later
    return sorted([dec["step"], *later], key=lambda sid: sid != "05-map")


def rejected_pick_allowed(d, steps, dec):
    if dec.get("fromRejected") is not True or dec["step"] != "01-design":
        return False
    design = steps["01-design"]
    choice = dec.get("choice")
    if (design["state"] not in ("failed", "needs_review") or not isinstance(choice, str)
            or not re.fullmatch(r"01-design/design-v[1-9][0-9]*(?:\.main)?\.png", choice)
            or choice in design["candidates"]):
        return False
    if any(rec["state"] != "pending" or rec.get("startedAt") is not None or rec.get("endedAt") is not None
           for step, rec in steps.items() if step != "01-design"):
        return False
    picture = d / choice
    if (picture.is_symlink() or not picture.is_file() or not picture.resolve().is_relative_to(d.resolve())
            or not picture.name.endswith(".main.png") and picture.with_suffix(".main.png").is_file()):
        return False
    from PIL import Image
    try:
        with Image.open(picture) as image:
            if image.format != "PNG":
                return False
            image.load()
        preview = json.loads(picture.with_suffix(".preview.json").read_text(encoding="utf-8"))
        checks = json.loads((d / "01-design" / "checks.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return False
    if (not isinstance(preview, dict) or preview.get("version") != 1 or preview.get("ok") is not True
            or preview.get("fits") is not True or not isinstance(checks, list)):
        return False
    failures = [check for check in checks if isinstance(check, dict) and check.get("candidate") == choice
                and check.get("ok") is False and check.get("severity") != "warning"]
    if len(failures) != 1 or failures[0].get("id") != "visualExclusion":
        return False
    detail = failures[0].get("detail")
    return isinstance(detail, str) and bool(detail.strip()) and detail.strip() == dec.get("reason")


def apply_rejected_pick(rec, choice):
    rec.update(state="done", outputs=[{"file": choice, "label": PICK_LABEL}], message=None)
    rec.pop("cause", None)
    rec.pop("diagnosis", None)


def plan_decisions(d, steps, pending, spec, map_errors):
    """Validate pending decisions and all archive destinations before the first mutation."""
    steps = deepcopy(steps)
    work_by_step = {}
    plan = []
    for dec, skip in pending:
        sid = dec["step"]
        rec = steps[sid]
        marked = design_markup.pending(d, dec, rec, spec.get("kind", "character")) if "markup" in dec else None
        if skip:
            plan.append((dec, "skip", marked))
            continue
        if dec["kind"] == "confirm":
            check_confirm(d, steps, dec)
            rec["state"] = "done"
            plan.append((dec, "apply", marked))
            continue
        if dec["kind"] == "pick" and "fromRejected" in dec:
            allowed = rejected_pick_allowed(d, steps, dec)
            if allowed:
                apply_rejected_pick(rec, dec["choice"])
            plan.append((dec, "apply" if allowed else "stale_rejected_pick", marked))
            continue
        plan.append((dec, "apply", marked))
        if dec["id"] in map_errors:
            # The execution phase records placement recovery and leaves the following decisions pending.
            break
        for step in reset_steps(steps, dec):
            old = steps[step]
            work = work_by_step.setdefault(step, step_work(d / step, step))
            if step != sid and old["state"] == "pending" and not work:
                continue
            recovery = old.get("placementRecovery")
            discard = step == "05-map" and dec.get("discardPlacement") is True and recovery and recovery["step"] == sid
            kept = set()
            if step == sid and marked is not None:
                _, seed = marked
                kept.add(design_markup.location(d, sid=step))
                kept.update(d / step / name for name in seed)
            plan_archive(d, step, old, discard_placement=discard, work=work)
            work_by_step[step] = sorted(kept)
            steps[step] = blank_record(old["attempt"] + 1, old["handled"])
        if dec["kind"] == "pick":
            rec.update(state="done", outputs=[{"file": dec["choice"], "label": PICK_LABEL}])
    return plan


def apply_decisions(d, status, decisions, notes=None, live_confirmation=None, now=None):
    """confirm/pick -> done; redo/fix -> a new pending attempt, archiving results and carrying the placement.
    Returns the ids applied, in id order."""
    from map_terrain import PlacementReadError, linked_redo, retire_confirmation

    steps = status["steps"]
    handled = {i for rec in steps.values() for i in rec["handled"]}
    pending = sorted((x for x in decisions if x["id"] not in handled), key=decision_number)
    d = Path(d)
    spec = read_json(d / "spec.json")
    map_errors = {}
    for dec in pending:
        if dec["step"] not in steps or dec["kind"] not in ("confirm", "pick", "redo", "fix"):
            raise Stop("저장한 결정의 단계를 읽을 수 없습니다.")
        if dec["kind"] == "fix":
            try:
                fix_edits(d, spec, dec, steps[dec["step"]])
            except PlacementReadError as e:
                map_errors[dec["id"]] = e
    applied = retire_confirmation(d, spec, status, pending, live_confirmation)
    pending = [(dec, dec.get("reason") == "칸 색상표에서 0칸 고침"
                and any(prev["step"] == "02-pixel" and prev["kind"] == "confirm" and linked_redo(prev, dec)
                        for prev in decisions))
               for dec in pending if dec["id"] not in applied]
    plan = plan_decisions(d, steps, pending, spec, map_errors)
    if applied:
        save(d, status, now)
    for dec, action, marked in plan:
        rec = steps[dec["step"]]
        rejected_pick = dec["kind"] == "pick" and "fromRejected" in dec
        if rejected_pick and action == "apply" and not rejected_pick_allowed(d, steps, dec):
            action = "stale_rejected_pick"
        if action != "apply":
            if action == "stale_rejected_pick" and notes is not None:
                notes.append("후보나 미리보기, 이후 단계가 바뀌어 고르지 못했습니다. 앱에서 후보를 다시 확인하세요.")
            rec["handled"].append(dec["id"])
            applied.append(dec["id"])
            save(d, status, now)
            continue
        if dec["kind"] == "confirm":
            if dec["step"] == "02-pixel":
                from map_terrain import apply_confirmation
                try:
                    apply_confirmation(Path(d), spec, status, dec)
                except (ValueError, OSError, KeyError, TypeError) as e:
                    raise Stop(f"칸 색상표를 확정할 수 없습니다: {e}") from e
            rec["state"] = "done"
            if dec["step"] == "05-map":
                rec.pop("placementDraft", None)
        elif rejected_pick:
            apply_rejected_pick(rec, dec["choice"])
        elif dec["kind"] == "pick":
            # A pick after later steps ran (another candidate after a failed 02) starts them again from the new
            # choice; their results go to _attempt-<n> as a redo leaves them.
            for sid in reset_steps(steps, dec):
                if steps[sid]["state"] == "pending" and not step_work(d / sid, sid):
                    continue
                old = steps[sid]
                note = archive(d, sid, old, spec)
                steps[sid] = blank_record(old["attempt"] + 1, old["handled"])
                if note:
                    steps[sid]["message"] = note
                    if notes is not None:
                        notes.append(note)
                if sid == "02-pixel" and "terrainRecovery" in old:
                    steps[sid]["terrainRecovery"] = old["terrainRecovery"]
                if sid == "05-map" and "placementDraft" in old:
                    steps[sid]["placementDraft"] = old["placementDraft"]
            rec["outputs"] = [{"file": dec["choice"], "label": PICK_LABEL}]
            rec["state"] = "done"
        else:
            for sid in reset_steps(steps, dec):
                old = steps[sid]
                if sid != dec["step"] and old["state"] == "pending" and not step_work(d / sid, sid):
                    continue
                retrying_failure = sid == dec["step"] and dec["kind"] == "redo" and old["state"] == "failed"
                if sid == "05-map":
                    maps_note, recovery = redo_map_placement(d, spec, d / "05-map/placement.json", old, dec, map_errors.get(dec["id"]))
                    if recovery:
                        old["placementRecovery"] = recovery
                        rec["handled"].append(dec["id"])
                        save(d, status, now)
                        return [*applied, dec["id"]]
                else:
                    maps_note = archive(d, sid, old, spec)
                if sid == dec["step"] and marked is not None:
                    files, seed = marked
                    design_markup.carry(d, files, sid, seed)
                steps[sid] = blank_record(old["attempt"] + 1, old["handled"])
                if retrying_failure:
                    steps[sid]["failureCount"] = old.get("failureCount", 1)
                if sid == "02-pixel" and "terrainRecovery" in old:
                    steps[sid]["terrainRecovery"] = old["terrainRecovery"]
                if sid == "05-map" and "placementDraft" in old and (dec["step"], dec["kind"]) != ("05-map", "fix"):
                    steps[sid]["placementDraft"] = old["placementDraft"]
                if maps_note:
                    steps[sid]["message"] = maps_note
                    if notes is not None:
                        notes.append(maps_note)
            rec = steps[dec["step"]]
        rec["handled"].append(dec["id"])
        applied.append(dec["id"])
        save(d, status, now)
    return applied
