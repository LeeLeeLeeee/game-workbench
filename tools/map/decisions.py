"""Validate and apply the edits, picks, confirmations and redos saved by the app."""
import json
import re
import shutil
from copy import deepcopy
from pathlib import Path
from tempfile import mkdtemp

import design_markup
from step_state import (
    DIRECTION_STEP, PICK_LABEL, STEP_RULES, WEAPON_POSE_ANGLES,
    aseprite_edited, blank_record, changed_inputs, direction_ids, direction_pictures,
    replace_bytes, save, sha256, tileset_work_matches, write_json_atomic,
)
from request_check import Stop, read_json
from prop_geometry import (
    finished_settings as finished_prop_settings, valid_settings as valid_prop_settings,
    valid_fix as valid_prop_fix, retry_light as prop_retry_light,
)
from material_geometry import valid_settings as valid_material_settings, valid_fix as valid_material_fix
from material_geometry import CONFIRMED, SWATCH
from tileset_geometry import valid_settings as valid_tileset_settings, valid_fix as valid_tileset_fix


# The step folder never moves entries starting with "_attempt-".
MAP_ARCHIVE_RECORD = "_attempt-map-archive.json"
MAP_ARCHIVE_OUTPUTS = "_attempt-outputs"


def check_archive_targets(dest, targets, label):
    parents = {dest, *(target.parent for target in targets)}
    for parent in parents:
        if parent.is_symlink() or (parent.exists() and not parent.is_dir()):
            raise Stop(f"{label} 보관 폴더 경로가 이미 사용 중입니다: {parent}")
    seen = set()
    for target in targets:
        if target in seen or target.exists() or target.is_symlink():
            raise Stop(f"{label} 보관 파일 경로가 이미 사용 중입니다: {target}")
        seen.add(target)


def step_work(out, step, spec):
    keep = set()
    if step == DIRECTION_STEP:
        keep.update(f"ref-{direction}.png" for direction in direction_ids(spec))
    if spec.get("kind") == "map":
        keep.update({"02-pixel": ("terrain.json",), "05-map": ("placement.json", "pictures")}.get(step, ()))
    return [p for p in sorted(out.iterdir()) if p.name not in keep and not p.name.startswith("_attempt-")] if out.is_dir() else []


def plan_archive(d, step, rec, spec, *, discard_placement=False, work=None):
    """Check archive destinations before any move."""
    d, out = Path(d), Path(d) / step
    dest = out / f"_attempt-{rec['attempt']}"
    paint = {"02-pixel": "terrain.json", "05-map": "placement.json"}.get(step) if spec.get("kind") == "map" else None
    placement = out / "placement.json"
    map_attempt = step == "05-map" and spec.get("kind") == "map" and rec.get("state") == "done"
    placement_hash = sha256(placement) if map_attempt and placement.is_file() else None
    confirmed_roots = {d / output["file"] for output in rec["outputs"]
                       if output["file"] in ("map.json", "map-preview.png", "map-ground.png")} if map_attempt else set()
    moving = step_work(out, step, spec) if work is None else list(work)
    if STEP_RULES[step].get("fix") not in ("joints", "cells"):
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
    character_attempt = spec.get("kind", "character") == "character" and step in ("04-touch", "06-parts")
    inputs_record = dest / "_attempt-character-inputs.json" if character_attempt and moves and rec.get("inputs") else None
    targets = [target for _, target in moves]
    targets.extend(path for path in (inputs_record, record if outputs else None, marker if discard_placement else None) if path)
    if step == "05-map" and paint:
        paint_target = dest / paint
        # An archived placement from an interrupted retry stays available for merging.
        if paint_target.is_symlink() or (paint_target.exists() and not paint_target.is_file()):
            raise Stop(f"맵 배치 보관 경로가 이미 사용 중입니다: {paint_target}")
    label = "맵" if spec.get("kind") == "map" else "캐릭터" if character_attempt else "단계"
    check_archive_targets(dest, targets, label)
    return out, dest, paint, moves, outputs, record, marker, inputs_record, placement_hash


def archive(d, step, rec, spec, *, without_colour=False, discard_placement=False, keep_tileset_pngs=()):
    """Archive a completed or interrupted attempt after validating its targets."""
    out, dest, paint, moves, outputs, record, marker, inputs_record, placement_hash = plan_archive(
        d, step, rec, spec, discard_placement=discard_placement)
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
    if inputs_record:
        dest.mkdir(parents=True, exist_ok=True)
        write_json_atomic(inputs_record, {"version": 1, "inputs": rec["inputs"]})
    for p, target in moves:
        target.parent.mkdir(parents=True, exist_ok=True)
        if p.parent == out and p.name in keep_tileset_pngs:
            shutil.copyfile(p, target)
        else:
            shutil.move(str(p), str(target))
    if outputs:
        write_json_atomic(record, {
            "version": 1, "attempt": rec["attempt"], "startedAt": rec.get("startedAt"), "endedAt": rec.get("endedAt"),
            "placementSha256": placement_hash, "outputs": outputs,
        })
    return note


def decision_number(dec):
    return int(dec["id"][1:])


def item_point(p, size):
    return isinstance(p, list) and len(p) == 2 and all(type(v) is int and 0 <= v < size for v in p)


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

    if spec.get("kind") != "map" or not valid_map_settings(spec.get("map")):
        raise Stop("맵의 지형·프롭 수정 위치를 읽을 수 없습니다. 앱에서 다시 요청하세요.")
    draft, layout = read_map_fix_layout(d, rec)
    terrains = layout.get("terrains") if isinstance(layout, dict) else None
    ids = {t["id"] for t in terrains if isinstance(t, dict) and isinstance(t.get("id"), str)} if isinstance(terrains, list) else set()
    if not valid_map_layout(spec["map"], layout, ids):
        raise PlacementReadError(draft, f"{draft.relative_to(d)}에서 배치 초안을 읽을 수 없습니다.")
    if valid_map_fix(spec["map"], edits, layout):
        return edits
    raise Stop("맵의 지형·프롭 수정 위치를 읽을 수 없습니다. 앱에서 다시 요청하세요.")


def validate_tileset_fix(d, spec, edits, rec):
    if spec.get("kind") == "tileset" and valid_tileset_settings(spec.get("tileset")) and valid_tileset_fix(spec["tileset"], edits):
        return edits
    raise Stop("고칠 타일을 읽을 수 없습니다. 앱에서 다시 요청하세요.")


def validate_material_fix(d, spec, edits, rec):
    if spec.get("kind") == "material" and valid_material_settings(spec.get("material")) and valid_material_fix(spec["material"], edits):
        return edits
    raise Stop("고칠 이음새를 읽을 수 없습니다. 앱에서 다시 요청하세요.")


def validate_prop_fix(d, spec, edits, rec):
    if spec.get("kind") == "prop" and valid_prop_settings(spec.get("prop")) and valid_prop_fix(finished_prop_settings(d, spec["prop"]), edits):
        return edits
    raise Stop("기준점이나 부딪히는 영역을 읽을 수 없습니다. 앱에서 다시 요청하세요.")


def validate_poses_fix(d, spec, edits, rec):
    item = spec.get("item", {})
    poses = edits.get("poses") if isinstance(edits, dict) else None
    if (spec.get("kind") == "item" and item.get("madeFor") and set(edits) == {"poses"}
            and isinstance(poses, dict) and poses and poses.keys() <= WEAPON_POSE_ANGLES.keys()
            and all(item_point(p, item["size"]) for p in poses.values())):
        return edits
    raise Stop("자세별 잡는 점을 읽을 수 없습니다. 앱에서 다시 요청하세요.")


def validate_grip_fix(d, spec, edits, rec):
    item = spec.get("item", {})
    p = edits.get("grip") if isinstance(edits, dict) else None
    if (spec.get("kind") == "item" and item.get("held") and isinstance(edits, dict) and set(edits) == {"grip"}
            and item_point(p, item["size"])):
        return edits
    raise Stop("잡는 점의 위치를 읽을 수 없습니다. 앱에서 다시 요청하세요.")


def skeleton_points(d):
    sk = read_json(d / "skeleton.json")
    w, h = sk["canvas"]
    def point(p):
        return (isinstance(p, list) and len(p) == 2 and all(type(v) is int for v in p)
                and 0 <= p[0] < w and 0 <= p[1] < h)
    return sk, point


def validate_joints_fix(d, spec, edits, rec):
    if not isinstance(edits, dict):
        raise Stop("수정 요청의 위치나 부위를 읽을 수 없습니다. 앱에서 다시 요청하세요.")
    sk, point = skeleton_points(d)
    joints = edits.get("joints")
    bones = edits.get("bones")
    names = {b["name"] for b in sk["bones"]} | {f"{n}.end" for n in sk["ik"]}
    names |= {f"{b['name']}.tip" for b in sk["bones"] if not any(c["parent"] == b["name"] for c in sk["bones"])
              and not any(c["bones"][1] == b["name"] for c in sk["ik"].values())}
    if bones is not None and not (isinstance(bones, list) and bones and all(bone_op(o, point) for o in bones)):
        raise Stop("추가·삭제한 관절이나 합친 조각을 읽을 수 없습니다. 앱에서 다시 요청하세요.")
    if bones is not None and not bones_written(sk, bones):
        raise Stop("추가·삭제한 관절이나 합친 조각이 뼈대(skeleton.json)에 없습니다. 앱에서 다시 요청하세요.")
    if (isinstance(joints, dict) and (joints or bones) and set(edits) <= {"joints", "bones"}
            and all(n in names and point(p) for n, p in joints.items())):
        return edits
    raise Stop("수정 요청의 위치나 부위를 읽을 수 없습니다. 앱에서 다시 요청하세요.")


def validate_cells_fix(d, spec, edits, rec):
    if not isinstance(edits, dict):
        raise Stop("수정 요청의 위치나 부위를 읽을 수 없습니다. 앱에서 다시 요청하세요.")
    sk, point = skeleton_points(d)
    rig_path = d / "06-parts" / "rig.json"
    rig = json.loads(rig_path.read_text(encoding="utf-8")) if rig_path.exists() else sk
    parts = {s["part"] for s in rig["slots"] if s["part"]}
    def move(m, wrapped=False):
        if not isinstance(m, dict) or not isinstance(m.get("part"), str) or m["part"] not in parts:
            return False
        cells = m.get("cells")
        if not isinstance(cells, list) or not cells or not all(point(p) for p in cells):
            return False
        if not wrapped:
            return set(m) == {"cells", "part"}
        if set(m) - {"cells", "part", "eraseHidden", "clearHidden"} or m.get("eraseHidden", True) is not True:
            return False
        if "clearHidden" not in m:
            return True
        cleared = m["clearHidden"]
        return (isinstance(cleared, list) and bool(cleared)
                and all(isinstance(entry, dict) and set(entry) == {"part", "cells"}
                        and isinstance(entry["part"], str) and entry["part"] in parts and entry["part"] != m["part"]
                        and isinstance(entry["cells"], list) and entry["cells"]
                        and all(point(p) and p in cells for p in entry["cells"]) for entry in cleared))
    # A single legacy move or a list of moves from the parts screen.
    moves = edits.get("moves")
    if (move(edits) or set(edits) == {"moves"} and isinstance(moves, list) and moves and all(move(m, True) for m in moves)):
        return edits
    raise Stop("수정 요청의 위치나 부위를 읽을 수 없습니다. 앱에서 다시 요청하세요.")


def carry_joints(d, carry, edits):
    return moved_fit(read_json(d / "skeleton.json"), carry or {}, edits["joints"])


def carry_poses(d, carry, edits):
    return {"source": "app", "poses": {**(carry or {}).get("poses", {}), **edits["poses"]}}


def carry_edits(d, carry, edits):
    return {**edits, "source": "app"}


def carry_prop(d, carry, edits):
    source = {**(carry or {}).get("source", {}), **{key: "app" for key in edits}}
    return {**(carry or {}), **edits, "source": source}


def carry_cells(d, carry, edits):
    return [*(carry or []), *edits.get("moves", [edits])]


FIXES = {
    "map": (validate_map_fix, None),
    "tileset": (validate_tileset_fix, carry_edits),
    "material": (validate_material_fix, carry_edits),
    "prop": (validate_prop_fix, carry_prop),
    "poses": (validate_poses_fix, carry_poses),
    "grip": (validate_grip_fix, carry_edits),
    "joints": (validate_joints_fix, carry_joints),
    "cells": (validate_cells_fix, carry_cells),
}


def fix_edits(d, spec, dec, rec):
    fix = STEP_RULES[dec["step"]].get("fix")
    if fix not in FIXES:
        raise Stop("수정 요청의 위치나 부위를 읽을 수 없습니다. 앱에서 다시 요청하세요.")
    validate, _ = FIXES[fix]
    validate(d, spec, dec.get("edits", {}), rec)


BONE_NAME = re.compile(r"[a-z][a-z0-9_]{0,31}")


def bone_op(op, point):
    """One joint the app added ({op: add, name, parent, pivot, end}) or removed ({op: remove, name}) on the 관절 stage, or a
    part joined to the part next to it ({op: join, name, into}; into null = the bone gets its own part again)."""
    if not isinstance(op, dict) or not isinstance(op.get("name"), str) or not BONE_NAME.fullmatch(op["name"]):
        return False
    if op.get("op") == "remove":
        return set(op) == {"op", "name"}
    if op.get("op") == "join":
        into = op.get("into")
        return set(op) == {"op", "name", "into"} and (into is None or isinstance(into, str) and BONE_NAME.fullmatch(into) is not None)
    return (op.get("op") == "add" and set(op) == {"op", "name", "parent", "pivot", "end"} and isinstance(op["parent"], str)
            and point(op["pivot"]) and point(op["end"]))


def bones_written(sk, ops):
    """The app rewrites skeleton.json with the joints it added or removed and the parts it joined; each one's last word
    must be there (a bone last joined into a part is not its own part; one last split off is)."""
    present, own = {}, {}
    for op in ops:
        if op["op"] == "join":
            own[op["name"]] = op["into"] is None
            continue
        present[op["name"]] = op["op"] == "add"
    bones = {b["name"] for b in sk["bones"]}
    part = {n: slot["part"] for slot in sk["slots"] for n in slot.get("bones", [slot["bone"]])}
    return (all((name in bones) == there for name, there in present.items())
            and all(name not in bones or (part.get(name) == name) == alone for name, alone in own.items()))


def moved_fit(sk, fit, moves):
    """Keep coincident girdles/children and IK ends together; accept old bone-only fix keys. Joints no longer in the
    skeleton (removed on the 관절 stage, or a tip whose bone now has a child) leave the fit, as split.py's fitted() wants."""
    fit = {**fit, **{k: dict(fit.get(k, {})) for k in ("pivots", "ends", "tips")}}
    links = []
    for b in sk["bones"]:
        kids = [c for c in sk["bones"] if c["parent"] == b["name"]]
        if len(kids) == 1 and b["pivot"] == kids[0]["pivot"]:
            links.append((b["name"], kids[0]["name"]))
        for name, chain in sk["ik"].items():
            if b["parent"] == chain["bones"][1] and b["pivot"] == chain["end"]:
                links.append((b["name"], f"{name}.end"))
    for name, point in moves.items():
        linked = [name]
        for key in linked:
            for a, b in links:
                other = b if key == a else a if key == b else None
                if other is not None and other not in linked:
                    linked.append(other)
        for key in linked:
            field = "ends" if key.endswith(".end") else "tips" if key.endswith(".tip") else "pivots"
            fit[field][key[:-4] if field != "pivots" else key] = point
    kids = {b["name"]: [c for c in sk["bones"] if c["parent"] == b["name"]] for b in sk["bones"]}
    lower = {c["bones"][1] for c in sk["ik"].values()}
    fit["pivots"] = {n: p for n, p in fit["pivots"].items() if n in kids}
    fit["ends"] = {n: p for n, p in fit["ends"].items() if n in sk["ik"]}
    fit["tips"] = {n: p for n, p in fit["tips"].items() if n in kids and not kids[n] and n not in lower}
    return fit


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


def prepare_prop_carry(d, sid, old, dec, spec, carry):
    edits = dec["edits"] if dec["kind"] == "fix" else {}
    meta = d / "prop.json"
    if not meta.is_file():
        meta = d / sid / f"_attempt-{old['attempt']}" / "prop.json"
    try:
        current = json.loads(meta.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        current = None
    try:
        return prop_retry_light(spec["prop"], carry, current, old["state"], edits if sid == dec["step"] else None)
    except ValueError as e:
        raise Stop(str(e)) from e


def confirm_allowed(d, steps, dec, spec):
    step = dec["step"]
    rec, rule = steps[step], STEP_RULES[step]
    kind = spec.get("kind", "character")
    if step == "05-tileset" and not tileset_work_matches(d, rec):
        return False
    gates = rule.get("kindGates", {}).get(kind, rule.get("gateChecks", ("fits",)))
    if any(not c.get("ok") and c.get("id") != rule.get("reasonCheck")
           and (gates == "all" or c.get("id") in gates) for c in rec["checks"]):
        raise Stop(rule.get("gateMessage", "그림이 기준에 맞지 않습니다. 픽셀 그림을 다시 요청하세요."))
    if step == DIRECTION_STEP and not set(direction_pictures(spec) + [f"{DIRECTION_STEP}/review/directions.png"]).issubset(rec.get("inputs", {})):
        raise Stop("방향 그림의 검사 기록이 없습니다. 방향 그림을 다시 검사하세요.")
    needs_reason = any(c.get("id") == rule.get("reasonCheck") and (c.get("severity") == "fail"
                       or rule.get("reasonLegacyFail") and not c.get("ok")) for c in rec["checks"])
    if needs_reason and not (dec.get("reason") or "").strip():
        raise Stop(rule["reasonMessage"])
    if rule.get("local") and (rec["state"] != "needs_review"
            or any(steps[s]["state"] != "done" for s in list(steps)[:list(steps).index(step)])
            or changed_inputs(d, rec) or aseprite_edited(d)):
        raise Stop("이전 결과는 확정할 수 없습니다. 앱에서 다시 요청하세요.")
    return True


def reset_steps(steps, dec):
    step, kind = dec["step"], dec["kind"]
    rule = STEP_RULES[step]
    ids = list(steps)
    later = ids[ids.index(step) + 1:]
    local = kind == "fix" or rule.get("local", False)
    if kind == "pick":
        return False, later
    if local:
        later = [sid for sid in rule.get("reset", ()) if sid in steps]
    reset = [step, *later]
    if "05-map" in later:
        reset.remove("05-map")
        reset.insert(0, "05-map")
    return local, reset


def resume_touch(sid, old, dec, marked):
    return (sid == dec["step"] == "04-touch" and dec["kind"] == "redo" and dec.get("resumeTouch") is True
            and marked is None and old["state"] == "failed" and old.get("cause") == "tool")


def carry_path_for(d, sid, local):
    rule = STEP_RULES[sid]
    name = rule.get("carry") if local or rule.get("fix") == "map" else None
    return d / sid / name if name else None


def retry_images(sid, local, dec):
    rule = STEP_RULES[sid]
    if not local or rule.get("fix") == "poses" and sid != dec["step"]:
        return ()
    return tuple(name for name in rule.get("carryImages", (rule.get("carryImage"),)) if name)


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
            allowed = confirm_allowed(d, steps, dec, spec)
            if allowed:
                rec["state"] = "done"
            plan.append((dec, "apply" if allowed else "stale", marked))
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
        local, resets = reset_steps(steps, dec)
        for step in resets:
            old = steps[step]
            work = work_by_step.setdefault(step, step_work(d / step, step, spec))
            if step != sid and old["state"] == "pending" and not work:
                continue
            if resume_touch(step, old, dec, marked):
                steps[step] = blank_record(old["attempt"], old["handled"])
                continue
            recovery = old.get("placementRecovery")
            discard = step == "05-map" and dec.get("discardPlacement") is True and recovery and recovery["step"] == sid
            kept = set()
            if dec["kind"] != "pick":
                fix = STEP_RULES[step].get("fix")
                path = carry_path_for(d, step, local)
                carry = json.loads(path.read_text(encoding="utf-8")) if fix != "map" and path in work and path.is_file() else None
                if fix == "prop":
                    carry = prepare_prop_carry(d, step, old, dec, spec, carry)
                fixes_this_step = dec["kind"] == "fix" and step == sid
                if fixes_this_step and fix == "poses":
                    kept.update(p for p in work if p.name in ("sources", "patches", "poses.json"))
                if path and fix != "map" and (fixes_this_step or carry is not None and fix not in ("grip", "poses", "tileset")):
                    kept.add(path)
                kept.update(p for p in work if p.name in retry_images(step, local, dec))
                if step == sid and marked is not None:
                    _, seed = marked
                    kept.add(design_markup.location(d, sid=step))
                    kept.update(d / step / name for name in seed)
            plan_archive(d, step, old, spec, discard_placement=discard, work=work)
            work_by_step[step] = sorted(kept)
            steps[step] = blank_record(old["attempt"] + 1, old["handled"])
        if dec["kind"] == "pick":
            rec.update(state="done", outputs=[{"file": dec["choice"], "label": PICK_LABEL}])
    return plan


def apply_decisions(d, status, decisions, notes=None, live_confirmation=None, now=None):
    """confirm/pick -> done; redo/fix -> a new pending attempt, archiving results and carrying new fit/edits.
    Joint redos also reset parts. Returns the ids applied, in id order."""
    from map_terrain import PlacementReadError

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
    applied = []
    kind = spec.get("kind", "character")
    if kind == "map":
        from map_terrain import linked_redo, retire_confirmation
        applied = retire_confirmation(d, spec, status, pending, live_confirmation)
    pending = [(dec, kind == "map" and dec.get("reason") == "칸 색상표에서 0칸 고침"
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
            if action == "stale":
                rec["message"] = "검사 뒤 작업 PNG가 바뀌었거나 검사 기록이 없습니다. 앱에서 다시 검사한 뒤 확정하세요."
            if action == "stale_rejected_pick" and notes is not None:
                notes.append("후보나 미리보기, 이후 단계가 바뀌어 고르지 못했습니다. 앱에서 후보를 다시 확인하세요.")
            rec["handled"].append(dec["id"])
            applied.append(dec["id"])
            save(d, status, now)
            continue
        if dec["kind"] == "confirm":
            if kind == "map" and dec["step"] == "02-pixel":
                from map_terrain import apply_confirmation
                try:
                    apply_confirmation(Path(d), spec, status, dec)
                except (ValueError, OSError, KeyError, TypeError) as e:
                    raise Stop(f"칸 색상표를 확정할 수 없습니다: {e}") from e
            if kind == "material" and dec["step"] == "04-touch":
                if SWATCH in steps["02-pixel"].get("inputs", {}):
                    rec.setdefault("inputs", {})[CONFIRMED] = sha256(Path(d) / CONFIRMED)
            rec["state"] = "done"
            if dec["step"] == "05-map":
                rec.pop("placementDraft", None)
        elif rejected_pick:
            apply_rejected_pick(rec, dec["choice"])
        elif dec["kind"] == "pick":
            # A pick after later steps ran (another candidate after a failed 02) starts them again from the new
            # choice; their results go to _attempt-<n> as a redo leaves them.
            _, resets = reset_steps(steps, dec)
            for sid in resets:
                if steps[sid]["state"] == "pending" and not step_work(Path(d) / sid, sid, spec):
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
            local, reset = reset_steps(steps, dec)
            for sid in reset:
                old = steps[sid]
                if sid != dec["step"] and old["state"] == "pending" and not step_work(d / sid, sid, spec):
                    continue
                retrying_failure = sid == dec["step"] and dec["kind"] == "redo" and old["state"] == "failed"
                if resume_touch(sid, old, dec, marked):
                    steps[sid] = blank_record(old["attempt"], old["handled"])
                    steps[sid]["failureCount"] = old.get("failureCount", 1)
                    continue
                fix = STEP_RULES[sid].get("fix")
                carry_path = carry_path_for(d, sid, local)
                carry = json.loads(carry_path.read_text(encoding="utf-8")) if fix != "map" and carry_path and carry_path.exists() else None
                keep_tileset_pngs = ()
                if fix == "tileset" and "transforms" in dec.get("edits", {}):
                    keep_tileset_pngs = ("tiles.png", "lower.png")
                images = {name: (Path(d) / sid / name).read_bytes() for name in retry_images(sid, local, dec) if name not in keep_tileset_pngs and (Path(d) / sid / name).exists()}
                if sid == "06-parts" and dec["step"] == "05-joints" and isinstance(carry, list):
                    # A part whose joint was removed on the 관절 stage is gone; its claimed cells cannot be carried.
                    parts = {s["part"] for s in read_json(Path(d) / "skeleton.json")["slots"] if s["part"]}
                    carry = [e for e in carry if isinstance(e, dict) and e.get("part") in parts and e.get("from", e.get("part")) in parts]
                    for edit in carry:
                        cleared = [entry for entry in edit.pop("clearHidden", []) if entry["part"] in parts]
                        if cleared:
                            edit["clearHidden"] = cleared
                if fix in ("grip", "poses") and (dec["kind"] != "fix" or sid != dec["step"]):
                    carry = None
                if fix == "tileset" and dec["kind"] != "fix":
                    carry = None
                if fix == "prop":
                    carry = prepare_prop_carry(Path(d), sid, old, dec, spec, carry)
                if fix == "map":
                    maps_note, recovery = redo_map_placement(Path(d), spec, carry_path, old, dec, map_errors.get(dec["id"]))
                    if recovery:
                        old["placementRecovery"] = recovery
                        rec["handled"].append(dec["id"])
                        save(d, status, now)
                        return [*applied, dec["id"]]
                else:
                    maps_note = archive(d, sid, old, spec, keep_tileset_pngs=keep_tileset_pngs)
                if sid == dec["step"] and marked is not None:
                    files, seed = marked
                    design_markup.carry(Path(d), files, sid, seed)
                if fix != "map" and dec["kind"] == "fix" and sid == dec["step"]:
                    if fix == "poses":
                        folder = Path(d) / sid
                        archive_dir = folder / f"_attempt-{old['attempt']}"
                        for name in ("sources", "patches", "poses.json"):
                            source = archive_dir / name
                            if source.is_dir():
                                shutil.copytree(source, folder / name)
                            elif source.is_file():
                                shutil.copyfile(source, folder / name)
                    _, transform = FIXES[fix]
                    carry = transform(d, carry, dec["edits"])
                if carry is not None:
                    carry_path.parent.mkdir(parents=True, exist_ok=True)
                    write_json_atomic(carry_path, carry)
                for name, image in images.items():
                    image_path = Path(d) / sid / name
                    image_path.parent.mkdir(parents=True, exist_ok=True)
                    replace_bytes(image_path, image)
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
