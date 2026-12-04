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
import design_markup
import human_check
from map_height import RULES as HEIGHT_RULES

import argparse
import hashlib
import json
import os
import re
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path
from tempfile import mkdtemp
from prop_geometry import (
    finished_settings as finished_prop_settings, valid_settings as valid_prop_settings,
    valid_fix as valid_prop_fix, valid_light as valid_prop_light,
)
from material_geometry import valid_settings as valid_material_settings, valid_fix as valid_material_fix
from tileset_geometry import valid_settings as valid_tileset_settings, valid_fix as valid_tileset_fix

RULES = json.loads((Path(__file__).resolve().parents[2] / "app/src/shared/rules/workflowRules.json").read_text(encoding="utf-8"))
KIND_STEPS = {kind: (tuple(order),) for kind, order in RULES["kindSteps"].items()}
STEP_IDS = KIND_STEPS["character"][0]
KIND_STEPS["character"] += tuple(tuple(RULES[key]) for key in ("pictureSteps", "partsDirectionSteps", "pictureDirectionSteps"))
DIRECTION_STEP = "07-directions"
KIND_STEPS["item"] += (tuple(RULES["weaponItemSteps"]),)
WEAPON_POSE_ANGLES = {"held": -30, "raised": 110, "swing_a": 20, "swing_b": -70}
KIND_STEPS["map"] += (tuple(RULES["roomSteps"]),)
CAMERA_KINDS = frozenset(RULES["cameraKinds"])
RETIRED_STEPS = tuple(RULES["retiredSteps"])
RETIRED_MESSAGE = ("옛 요청은 더 이상 지원하지 않습니다. 관절과 부위를 한 단계로 만들던 요청입니다. "
                   "앱에서 요청을 다시 저장하면 새 단계로 이어집니다.")
CAUSES = tuple(RULES["causes"])
PICTURE_CHECKS = frozenset(RULES["pictureChecks"])
STEP_RULES = RULES["stepRules"]
SUPPORTED_STEPS = tuple(STEP_RULES)
STEP_LABELS = {sid: rule["label"] for sid, rule in STEP_RULES.items()}


def step_label(sid, kind="character"):
    return "칸 색상표" if kind == "map" and sid == "02-pixel" else STEP_LABELS[sid]


END_STATES = ("done", "needs_review", "failed")
PICK_LABEL = "고른 디자인"
STEP_INPUTS = {"05-map": ("02-pixel/pixel.png", "02-pixel/terrain.json"), "03-clean": ("02-pixel/pixel.png",), "04-touch": ("03-clean/clean.png",),
               "05-joints": ("04-touch/base.png", "skeleton.json"),
               "06-parts": ("04-touch/base.png", "skeleton.json", "05-joints/fit.json"),
               "05-item": ("04-touch/base.png",), "06-poses": ("04-touch/base.png", "item.json"), "05-prop": ("04-touch/base.png",), "05-material": ("04-touch/base.png",), "05-wall": ("04-touch/base.png",), "05-tileset": ("04-touch/base.png",)}


class Stop(Exception):
    """A reason to do nothing this run, in words for the user."""


class UnsupportedMapVersion(Stop):
    """Keep maps produced by a newer tool intact."""


def registered_root(d):
    game = d.resolve().parents[2]
    settings_path = game / ".workbench/settings.json"
    settings = json.loads(settings_path.read_text(encoding="utf-8")) if settings_path.exists() else {}
    character_dir = settings.get("characterDir") if isinstance(settings, dict) else None
    registered = (game / (character_dir.strip() if isinstance(character_dir, str) and character_dir.strip() else "assets/characters")).resolve()
    registered.relative_to(game)
    return registered


def require_supported_map(d):
    d = Path(d)
    paths = [d / "05-map/placement.json", d / "map.json"]
    if d.parent.name == "make" and d.parent.parent.name == "art":
        try:
            registered = registered_root(d)
            folder = (registered / d.name).resolve()
            folder.relative_to(registered)
            installed = (folder / "map.json").resolve()
            installed.relative_to(folder)
        except (OSError, Stop, ValueError, RuntimeError):
            pass
        else:
            paths.append(installed)
    for path in paths:
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        version = data.get("version") if isinstance(data, dict) else None
        if type(version) in (int, float) and version > HEIGHT_RULES["mapVersion"]:
            raise UnsupportedMapVersion(
                f"지원하지 않는 맵 형식({version}판)입니다. 이 Workbench가 읽을 수 있는 형식보다 새롭습니다. "
                "이 방 형식을 지원하는 최신 Workbench로 업데이트한 뒤 방을 다시 여세요."
            )


def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def read_json(path):
    obj = json.loads(Path(path).read_text(encoding="utf-8"))
    if obj.get("version") != 1:
        raise Stop(f"{Path(path).name}: 이 도구가 모르는 형식입니다 (version {obj.get('version')}).")
    return obj


def verified_sketch(d, manifest, spec):
    """The app's 01 reference snapshot, or None for a request without a sketch."""
    if "sketchSha256" not in spec and "sketchRefSha256" not in manifest:
        return None
    digest = manifest.get("sketchRefSha256")
    message = "내 그림 첨부가 없거나 내용이 바뀌었습니다. "
    if (Path(d) / "status.json").exists():
        message += "requests/manifest.json의 sketchRefSha256과 일치하는 PNG를 sketch-ref.png로 복원하세요."
    else:
        message += "앱에서 요청을 다시 저장하세요."
    if not isinstance(digest, str) or not re.fullmatch(r"[0-9a-f]{64}", digest) or digest != spec.get("sketchSha256"):
        raise Stop(message)
    path = Path(d) / "sketch-ref.png"
    try:
        if path.is_symlink() or not path.is_file():
            raise Stop(message)
        with path.open("rb") as image:
            limit = 1024 * 1024
            content = image.read(limit + 1)
    except OSError as e:
        raise Stop(message) from e
    if not content or len(content) > limit or hashlib.sha256(content).hexdigest() != digest:
        raise Stop(message)
    return path


def valid_room_doodle_ref(ref):
    if not isinstance(ref, dict):
        return False
    revision, digest = ref.get("revision"), ref.get("sha256")
    return (type(revision) is int and 0 < revision <= 2**53 - 1 and
            isinstance(digest, str) and re.fullmatch(r"[0-9a-f]{64}", digest) is not None)


def valid_room_doodle_revision(base, path, ref):
    try:
        if path.is_symlink() or not path.resolve().is_relative_to(base) or not path.is_file():
            return False
        content = path.read_bytes()
        if hashlib.sha256(content).hexdigest() != ref["sha256"]:
            return False
        doodle = json.loads(content.decode("utf-8"))
        return (isinstance(doodle, dict) and
                type(doodle.get("version")) is int and doodle["version"] == 1 and
                type(doodle.get("revision")) is int and doodle["revision"] == ref["revision"])
    except (OSError, ValueError, RuntimeError):
        return False


def verified_room_doodle(d, manifest):
    """Verify the frozen JSON and PNG without loading the image pipeline."""
    if not isinstance(manifest, dict):
        raise Stop("requests/manifest.json 형식을 확인하세요.")
    if "roomDoodle" not in manifest:
        return None
    attachment = manifest["roomDoodle"]
    message = "낙서 첨부를 읽을 수 없거나 파일 내용이 바뀌었습니다. requests/manifest.json이 가리키는 두 파일을 확인하세요."
    if not valid_room_doodle_ref(attachment):
        raise Stop(message)
    base = Path(d).resolve()
    folder = f"requests/room-doodle/rev-{attachment['revision']}-{attachment['sha256']}"
    drawing, layout = f"{folder}/doodle.json", f"{folder}/layout-ref.png"
    if attachment.get("path") != drawing or not valid_room_doodle_revision(base, base / drawing, attachment):
        raise Stop(message)
    path = base / layout
    try:
        if attachment.get("layoutPath") != layout or path.is_symlink() or not path.resolve().is_relative_to(base) or not path.is_file():
            raise Stop(message)
        if sha256(path) != attachment.get("layoutSha256"):
            raise Stop(message)
    except (OSError, ValueError, RuntimeError) as error:
        raise Stop(message) from error
    return path


def spec_matches(d, spec, manifest):
    if sha256(d / "spec.json") == manifest["specSha256"]:
        return True
    if not (spec.get("kind") == "map" and manifest.get("roomDoodleEditable") is True and (d / "status.json").exists()):
        return False
    saved = d / "requests" / "map-spec.json"
    if not saved.is_file() or sha256(saved) != manifest["specSha256"]:
        return False
    from_request = read_json(saved)
    # Without a pointer change, only the original bytes can satisfy this request.
    previous, current = from_request.get("roomDoodle"), spec.get("roomDoodle")
    if previous == current:
        return False
    # A cleared draft removes the pointer. Its original revision remains on disk.
    ref = current if "roomDoodle" in spec else previous
    if not valid_room_doodle_ref(ref):
        return False
    base = d.resolve()
    if not valid_room_doodle_revision(base, base / f".room-doodle/rev-{ref['revision']}.json", ref):
        return False
    from_request.pop("roomDoodle", None)
    without_draft = {key: value for key, value in spec.items() if key != "roomDoodle"}
    return json.dumps(from_request, sort_keys=True) == json.dumps(without_draft, sort_keys=True)


def write_json_atomic(path, obj):
    """Same bytes as the app's writeJsonAtomic: 2-space indent, trailing newline."""
    path = Path(path)
    tmp = path.with_name(f".{path.name}.{os.getpid()}.tmp")
    content = (json.dumps(obj, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    tmp.write_bytes(content)
    os.replace(tmp, path)
    return content


def blank_record(attempt=1, handled=()):
    return {"state": "pending", "attempt": attempt, "startedAt": None, "endedAt": None, "handled": list(handled),
            "outputs": [], "candidates": [], "checks": [], "message": None}


def direction_ids(spec):
    options = spec.get("directions")
    view = options.get("set") if isinstance(options, dict) else None
    if view == "quarter":
        return ("ne",)
    if view == "top-down":
        return ("e", "s", "n") if spec.get("parts") is False and spec.get("view") == "three-quarter" else ("s", "n")
    return ()


def direction_pictures(spec):
    return [f"{DIRECTION_STEP}/{direction}.{ext}" for direction in direction_ids(spec) for ext in ("png", "aseprite")]


def direction_base(steps):
    return "06-parts/recompose.png" if "06-parts" in steps else "04-touch/base.png"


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


def save(d, status, now=None):
    status["updatedAt"] = now or now_iso()
    write_json_atomic(Path(d) / "status.json", status)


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


def archive(d, step, rec, spec, *, without_colour=False, discard_placement=False, keep_tileset_pngs=()):
    """Move the step folder's files (and outputs kept elsewhere, e.g. <char>.aseprite) into <step>/_attempt-<n>/."""
    d, out = Path(d), Path(d) / step
    dest = out / f"_attempt-{rec['attempt']}"
    paint = {"02-pixel": "terrain.json", "05-map": "placement.json"}.get(step) if spec.get("kind") == "map" else None
    note = None
    placement = out / "placement.json"
    map_attempt = step == "05-map" and spec.get("kind") == "map" and rec.get("state") == "done"
    placement_hash = sha256(placement) if map_attempt and placement.is_file() else None
    confirmed_roots = {d / output["file"] for output in rec["outputs"]
                       if output["file"] in ("map.json", "map-preview.png", "map-ground.png")} if map_attempt else set()
    keep = {paint}
    if step == DIRECTION_STEP:
        keep.update(f"ref-{direction}.png" for direction in direction_ids(spec))
    if step == "05-map" and paint:
        # Current, archived and confirmed layouts all refer to the same imported PNGs.
        keep.add("pictures")
    moving = [p for p in out.iterdir() if p.name not in keep and not p.name.startswith("_attempt-")] if out.exists() else []
    if STEP_RULES[step].get("fix") not in ("joints", "cells"):
        moving += [d / o["file"] for o in rec["outputs"] if (d / o["file"]).exists() and out not in (d / o["file"]).parents]
    moves = [(p, dest / MAP_ARCHIVE_OUTPUTS / p.name if p in confirmed_roots else dest / p.name) for p in moving]
    outputs = [{"source": p.name, "archive": f"{MAP_ARCHIVE_OUTPUTS}/{p.name}", "sha256": sha256(p)}
               for p, _ in moves if p in confirmed_roots]
    record = dest / MAP_ARCHIVE_RECORD
    marker = dest / "_attempt-placement-discarded"
    character_attempt = spec.get("kind", "character") == "character" and step in ("04-touch", "06-parts")
    inputs_record = dest / "_attempt-character-inputs.json" if character_attempt and moves and rec.get("inputs") else None
    if character_attempt and moves:
        check_archive_targets(dest, [target for _, target in moves] + ([inputs_record] if inputs_record else []), "캐릭터")
    if step == "05-map" and paint:
        targets = [target for _, target in moves]
        if outputs:
            targets.append(record)
        if discard_placement:
            targets.append(marker)
        paint_target = dest / paint
        # An archived placement from an interrupted retry stays available for merging.
        if paint_target.is_symlink() or (paint_target.exists() and not paint_target.is_file()):
            raise Stop(f"맵 배치 보관 경로가 이미 사용 중입니다: {paint_target}")
        check_archive_targets(dest, targets, "맵")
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
        # Preserve the hand-edited atlas and the last exported copy when they share a name.
        if step == "05-tileset" and p.parent != out and target.exists():
            target = dest / "outputs" / p.name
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


def has_pending_work(d, step):
    if step == DIRECTION_STEP:
        return any((Path(d) / step / name).exists() for name in ("sources", "review", "work"))
    if step == "06-poses":
        return (Path(d) / step / "poses-ref.png").exists()
    if step != "05-tileset":
        return False
    rule = STEP_RULES[step]
    return any((Path(d) / step / name).exists() for name in (*rule["carryImages"], rule["carry"]))


def decision_number(dec):
    return int(dec["id"][1:])


def item_point(p, size):
    return isinstance(p, list) and len(p) == 2 and all(type(v) is int and 0 <= v < size for v in p)


def fix_edits(d, dec, rec):
    """Validate before archiving anything. App edits are logical, whole-pixel coordinates."""
    edits = dec.get("edits", {})
    fix = STEP_RULES[dec["step"]].get("fix")
    if fix == "map":
        from map_geometry import valid_settings as valid_map_settings, valid_layout as valid_map_layout, valid_fix as valid_map_fix
        from map_terrain import PlacementReadError

        spec = read_json(Path(d) / "spec.json")
        if spec.get("kind") != "map" or not valid_map_settings(spec.get("map")):
            raise Stop("맵의 지형·프롭 수정 위치를 읽을 수 없습니다. 앱에서 다시 요청하세요.")
        root = Path(d)
        draft = root / "map.json"
        if not draft.exists():
            archive = root / "05-map" / f"_attempt-{rec['attempt']}"
            candidates = [archive / MAP_ARCHIVE_OUTPUTS / "map.json"] if (archive / MAP_ARCHIVE_RECORD).exists() else [archive / "outputs/map.json", archive / "map.json"]
            draft = next((p for p in candidates if p.exists()), draft)
        try:
            layout = json.loads(draft.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            layout = None
        terrains = layout.get("terrains") if isinstance(layout, dict) else None
        ids = {t["id"] for t in terrains if isinstance(t, dict) and isinstance(t.get("id"), str)} if isinstance(terrains, list) else set()
        if not valid_map_layout(spec["map"], layout, ids):
            raise PlacementReadError(draft, f"{draft.relative_to(root)}에서 배치 초안을 읽을 수 없습니다.")
        if valid_map_fix(spec["map"], edits, layout):
            return edits
        raise Stop("맵의 지형·프롭 수정 위치를 읽을 수 없습니다. 앱에서 다시 요청하세요.")
    if fix == "tileset":
        spec = read_json(Path(d) / "spec.json")
        if spec.get("kind") == "tileset" and valid_tileset_settings(spec.get("tileset")) and valid_tileset_fix(spec["tileset"], edits):
            return edits
        raise Stop("고칠 타일을 읽을 수 없습니다. 앱에서 다시 요청하세요.")
    if fix == "material":
        spec = read_json(Path(d) / "spec.json")
        if spec.get("kind") == "material" and valid_material_settings(spec.get("material")) and valid_material_fix(spec["material"], edits):
            return edits
        raise Stop("고칠 이음새를 읽을 수 없습니다. 앱에서 다시 요청하세요.")
    if fix == "prop":
        spec = read_json(Path(d) / "spec.json")
        if spec.get("kind") == "prop" and valid_prop_settings(spec.get("prop")) and valid_prop_fix(finished_prop_settings(Path(d), spec["prop"]), edits):
            return edits
        raise Stop("기준점이나 부딪히는 영역을 읽을 수 없습니다. 앱에서 다시 요청하세요.")
    if fix == "poses":
        spec = read_json(Path(d) / "spec.json")
        item = spec.get("item", {})
        poses = edits.get("poses") if isinstance(edits, dict) else None
        if (spec.get("kind") == "item" and item.get("madeFor") and set(edits) == {"poses"}
                and isinstance(poses, dict) and poses and poses.keys() <= WEAPON_POSE_ANGLES.keys()
                and all(item_point(p, item["size"]) for p in poses.values())):
            return edits
        raise Stop("자세별 잡는 점을 읽을 수 없습니다. 앱에서 다시 요청하세요.")
    if fix == "grip":
        spec = read_json(Path(d) / "spec.json")
        item = spec.get("item", {})
        p = edits.get("grip") if isinstance(edits, dict) else None
        if (spec.get("kind") == "item" and item.get("held") and isinstance(edits, dict) and set(edits) == {"grip"}
                and item_point(p, item["size"])):
            return edits
        raise Stop("잡는 점의 위치를 읽을 수 없습니다. 앱에서 다시 요청하세요.")
    sk = read_json(Path(d) / "skeleton.json")
    w, h = sk["canvas"]
    def point(p):
        return (isinstance(p, list) and len(p) == 2 and all(type(v) is int for v in p)
                and 0 <= p[0] < w and 0 <= p[1] < h)
    if fix == "joints" and isinstance(edits, dict):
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
    if fix == "cells" and isinstance(edits, dict):
        rig_path = Path(d) / "06-parts" / "rig.json"
        rig = json.loads(rig_path.read_text(encoding="utf-8")) if rig_path.exists() else sk
        parts = {s["part"] for s in rig["slots"] if s["part"]}
        def move(m):
            cells = m.get("cells") if isinstance(m, dict) else None
            return (isinstance(cells, list) and cells and set(m) == {"cells", "part"} and all(point(p) for p in cells)
                    and isinstance(m.get("part"), str) and m["part"] in parts)
        # {cells, part} (one part) or {moves: [{part, cells}, ...]} (부위 고치기, several parts in one fix)
        moves = edits.get("moves")
        if (move(edits) or set(edits) == {"moves"} and isinstance(moves, list) and moves and all(move(m) for m in moves)):
            return edits
    raise Stop("수정 요청의 위치나 부위를 읽을 수 없습니다. 앱에서 다시 요청하세요.")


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


def redo_map_placement(d, spec, path, old, dec, validation_error):
    from map_terrain import PIXEL, TERRAIN, PlacementReadError, backup_placement_file, cells_valid

    recovery = old.get("placementRecovery")
    discard = dec.get("discardPlacement") is True and recovery is not None and recovery["step"] == dec["step"]
    without_colour = dec["step"] == "02-pixel" and not (d / PIXEL).exists() and not (d / TERRAIN).exists()
    try:
        if validation_error is not None:
            raise validation_error
        note = archive(d, "05-map", old, spec, without_colour=without_colour, discard_placement=discard)
        if discard:
            return note, None
        edits = dec["edits"] if dec["kind"] == "fix" and dec["step"] == "05-map" else None
        carry = carry_map_paint(d, spec, path, old.get("inputs", {}), edits, without_colour=without_colour)
        return " · ".join(dict.fromkeys(filter(None, (note, carry)))), None
    except PlacementReadError as e:
        message = f"다시 요청을 처리할 수 없습니다. {e}"
        backup = None
        try:
            backup = backup_placement_file(d, old["attempt"], e.path, e.path.read_bytes(), "unreadable")
        except OSError:
            message += " 원본을 보관 위치에 복사할 수 없었습니다."
        if dec["kind"] == "fix" and isinstance(edits := dec.get("edits"), dict):
            cells = edits.get("terrain")
            ids = {c["terrain"] for c in cells if isinstance(c, dict) and isinstance(c.get("terrain"), str)} if isinstance(cells, list) else set()
            if cells and cells_valid(spec["map"], cells, ids):
                old["placementDraft"] = {"decision": dec["id"], "cells": cells}
        return None, {"step": dec["step"], "message": message, "backup": backup}


def apply_decisions(d, status, decisions, notes=None, live_confirmation=None):
    """confirm/pick -> done; redo/fix -> a new pending attempt, archiving results and carrying new fit/edits.
    Joint redos also reset parts. Returns the ids applied, in id order."""
    from map_terrain import PlacementReadError

    steps = status["steps"]
    handled = {i for rec in steps.values() for i in rec["handled"]}
    pending = sorted((x for x in decisions if x["id"] not in handled), key=decision_number)
    map_errors = {}
    for dec in pending:
        if dec["step"] not in steps or dec["kind"] not in ("confirm", "pick", "redo", "fix"):
            raise Stop("저장한 결정의 단계를 읽을 수 없습니다.")
        if dec["kind"] == "fix":
            try:
                fix_edits(d, dec, steps[dec["step"]])
            except PlacementReadError as e:
                map_errors[dec["id"]] = e
    applied = []
    spec = read_json(Path(d) / "spec.json")
    if spec.get("kind") == "map":
        from map_terrain import linked_redo, retire_confirmation
        applied = retire_confirmation(Path(d), spec, status, pending, live_confirmation)
        if applied:
            save(d, status)
        pending = [dec for dec in pending if dec["id"] not in applied]
    for dec in pending:
        rec = steps[dec["step"]]
        rule = STEP_RULES[dec["step"]]
        marked = (design_markup.pending(Path(d), dec, rec, spec.get("kind", "character"))
                         if "markup" in dec else None)
        if (spec.get("kind") == "map" and dec.get("reason") == "칸 색상표에서 0칸 고침"
                and any(prev["step"] == "02-pixel" and prev["kind"] == "confirm" and linked_redo(prev, dec) for prev in decisions)):
            rec["handled"].append(dec["id"])
            applied.append(dec["id"])
            continue
        if dec["kind"] == "confirm":
            kind = spec.get("kind", "character")
            if dec["step"] == "05-tileset" and not tileset_work_matches(d, rec):
                rec["message"] = "검사 뒤 작업 PNG가 바뀌었거나 검사 기록이 없습니다. 앱에서 다시 검사한 뒤 확정하세요."
                rec["handled"].append(dec["id"])
                applied.append(dec["id"])
                continue
            gates = rule.get("kindGates", {}).get(kind, rule.get("gateChecks", ("fits",)))
            if any(not c.get("ok") and c.get("id") != rule.get("reasonCheck")
                   and (gates == "all" or c.get("id") in gates) for c in rec["checks"]):
                raise Stop(rule.get("gateMessage", "그림이 기준에 맞지 않습니다. 픽셀 그림을 다시 요청하세요."))
            if dec["step"] == DIRECTION_STEP and not set(direction_pictures(spec) + [f"{DIRECTION_STEP}/review/directions.png"]).issubset(rec.get("inputs", {})):
                raise Stop("방향 그림의 검사 기록이 없습니다. 방향 그림을 다시 검사하세요.")
            needs_reason = any(c.get("id") == rule.get("reasonCheck") and (c.get("severity") == "fail"
                               or rule.get("reasonLegacyFail") and not c.get("ok")) for c in rec["checks"])
            if needs_reason and not (dec.get("reason") or "").strip():
                raise Stop(rule["reasonMessage"])
            if rule.get("local") and (rec["state"] != "needs_review"
                    or any(steps[s]["state"] != "done" for s in list(steps)[:list(steps).index(dec["step"])])
                    or changed_inputs(d, rec) or aseprite_edited(d)):
                raise Stop("이전 결과는 확정할 수 없습니다. 앱에서 다시 요청하세요.")
            if kind == "map" and dec["step"] == "02-pixel":
                from map_terrain import apply_confirmation
                try:
                    apply_confirmation(Path(d), spec, status, dec)
                except (ValueError, OSError, KeyError, TypeError) as e:
                    raise Stop(f"칸 색상표를 확정할 수 없습니다: {e}") from e
            rec["state"] = "done"
            if dec["step"] == "05-map":
                rec.pop("placementDraft", None)
        elif dec["kind"] == "pick":
            # A pick after later steps ran (another candidate after a failed 02) starts them again from the new
            # choice; their results go to _attempt-<n> as a redo leaves them.
            step_ids = list(steps)
            for sid in step_ids[step_ids.index(dec["step"]) + 1:]:
                if steps[sid]["state"] == "pending" and not has_pending_work(d, sid):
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
            step_ids = list(steps)
            local = dec["kind"] == "fix" or rule.get("local", False)
            later = rule.get("reset", ()) if local else step_ids[step_ids.index(dec["step"]) + 1:]
            reset = (dec["step"], *(sid for sid in later if sid in steps))
            if "05-map" in later:
                reset = ("05-map", *(sid for sid in reset if sid != "05-map"))
            for sid in reset:
                old = steps[sid]
                step_rule = STEP_RULES[sid]
                # A local tileset retry or an interrupted run may leave work for the old sample.
                if sid != dec["step"] and old["state"] == "pending" and not has_pending_work(d, sid):
                    continue
                if (sid == dec["step"] == "04-touch" and dec["kind"] == "redo" and dec.get("resumeTouch") is True
                        and marked is None and old["state"] == "failed" and old.get("cause") == "tool"):
                    steps[sid] = blank_record(old["attempt"], old["handled"])
                    continue
                fix = step_rule.get("fix")
                carry_name = step_rule.get("carry") if local or fix == "map" else None
                carry_path = Path(d) / sid / carry_name if carry_name else None
                carry = json.loads(carry_path.read_text(encoding="utf-8")) if fix != "map" and carry_path and carry_path.exists() else None
                rule_images = step_rule.get("carryImages", (step_rule.get("carryImage"),)) if local else ()
                keep_tileset_pngs = ()
                if fix == "tileset" and "transforms" in dec.get("edits", {}):
                    keep_tileset_pngs = ("tiles.png", "lower.png")
                images = {name: (Path(d) / sid / name).read_bytes() for name in rule_images if name and name not in keep_tileset_pngs and (Path(d) / sid / name).exists()}
                if sid == "06-parts" and dec["step"] == "05-joints" and isinstance(carry, list):
                    # A part whose joint was removed on the 관절 stage is gone; its claimed cells cannot be carried.
                    parts = {s["part"] for s in read_json(Path(d) / "skeleton.json")["slots"] if s["part"]}
                    carry = [e for e in carry if isinstance(e, dict) and e.get("part") in parts and e.get("from", e.get("part")) in parts]
                if fix in ("grip", "poses") and (dec["kind"] != "fix" or sid != dec["step"]):
                    carry = None
                if fix == "poses" and sid != dec["step"]:
                    images = {}
                if fix == "tileset" and dec["kind"] != "fix":
                    carry = None
                if fix == "prop" and carry:
                    # Old carry files used one source for both fields. Retain only app-owned fields.
                    source = carry.get("source", {})
                    carry = {key: carry[key] for key in ("anchor", "collision", "light", "glow", "savedLight") if key in carry
                             and (source == "app" or isinstance(source, dict) and source.get(key) == "app")}
                    carry = {**carry, "source": {key: "app" for key in carry}} if carry else None
                if fix == "prop" and sid == dec["step"]:
                    edits = dec["edits"] if dec["kind"] == "fix" else {}
                    # Read the light before archive moves prop.json. A stored None keeps a previously unlit prop unlit.
                    meta = Path(d) / "prop.json"
                    if not meta.is_file():
                        meta = Path(d) / sid / f"_attempt-{old['attempt']}" / "prop.json"
                    try:
                        current = json.loads(meta.read_text(encoding="utf-8"))
                    except (OSError, ValueError):
                        current = None
                    carry = carry or {"source": {}}
                    if isinstance(current, dict):
                        light = current.get("light")
                        if valid_prop_light(light) or "light" in spec["prop"] or carry.get("glow") or "savedLight" in carry:
                            carry["savedLight"] = light if valid_prop_light(light) else None
                            carry["source"]["savedLight"] = "app"
                    saved_light = carry.get("savedLight")
                    if "glow" in edits:
                        carry.pop("savedLight", None)
                        carry["source"].pop("savedLight", None)
                        if edits["glow"] and valid_prop_light(saved_light) and "light" not in edits:
                            carry["light"] = [int(v) for v in saved_light["at"]]
                            carry["source"]["light"] = "app"
                        if old["state"] == "done" and set(edits) == {"glow"}:
                            # Keep the confirmed geometry, including positions chosen by the agent.
                            kept = {key: current.get(key) for key in ("anchor", "collision")} if isinstance(current, dict) else {}
                            if len(kept) != 2 or not valid_prop_fix(spec["prop"], {**kept, **edits}):
                                raise Stop("확정한 프롭의 위치를 읽을 수 없습니다. 마무리 결과를 확인하세요.")
                            carry.update(kept)
                            carry["source"].update({key: "app" for key in kept})
                    elif "light" in edits and valid_prop_light(saved_light):
                        carry["savedLight"] = {**saved_light, "at": edits["light"]}
                    if not carry["source"]:
                        carry = None
                if fix == "map":
                    maps_note, recovery = redo_map_placement(Path(d), spec, carry_path, old, dec, map_errors.get(dec["id"]))
                    if recovery:
                        old["placementRecovery"] = recovery
                        rec["handled"].append(dec["id"])
                        return [*applied, dec["id"]]
                else:
                    maps_note = archive(d, sid, old, spec, keep_tileset_pngs=keep_tileset_pngs)
                if sid == dec["step"] and marked is not None:
                    files, seed = marked
                    design_markup.carry(Path(d), files, sid, seed)
                if fix != "map" and dec["kind"] == "fix" and sid == dec["step"]:
                    if fix == "joints":
                        carry = moved_fit(read_json(Path(d) / "skeleton.json"), carry or {}, dec["edits"]["joints"])
                    elif fix == "poses":
                        folder = Path(d) / sid
                        archive_dir = folder / f"_attempt-{old['attempt']}"
                        for name in ("sources", "patches", "poses.json"):
                            source = archive_dir / name
                            if source.is_dir():
                                shutil.copytree(source, folder / name)
                            elif source.is_file():
                                shutil.copyfile(source, folder / name)
                        carry = {"source": "app", "poses": {**(carry or {}).get("poses", {}), **dec["edits"]["poses"]}}
                    elif fix in ("grip", "material", "tileset"):
                        carry = {**dec["edits"], "source": "app"}
                    elif fix == "prop":
                        source = {**(carry or {}).get("source", {}), **{key: "app" for key in dec["edits"]}}
                        carry = {**(carry or {}), **dec["edits"], "source": source}
                    else:
                        carry = [*(carry or []), *dec["edits"].get("moves", [dec["edits"]])]
                if carry is not None:
                    carry_path.parent.mkdir(parents=True, exist_ok=True)
                    write_json_atomic(carry_path, carry)
                for name, image in images.items():
                    image_path = Path(d) / sid / name
                    image_path.parent.mkdir(parents=True, exist_ok=True)
                    image_path.write_bytes(image)
                steps[sid] = blank_record(old["attempt"] + 1, old["handled"])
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
    return applied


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


def tileset_work_matches(d, record):
    hashes = record.get("workPngSha256", {})
    if not isinstance(hashes, dict) or set(hashes) != {"tiles.png", "lower.png"}:
        return False
    work = Path(d) / "05-tileset"
    if work.is_symlink():
        return False
    try:
        return all(not (work / name).is_symlink() and sha256(work / name) == digest for name, digest in hashes.items())
    except OSError:
        return False


def can_revisit_review(steps, step, decisions):
    """The step is still in review and no step or unhandled decision supersedes it."""
    return (steps.get(step, {}).get("state") == "needs_review" and
            all(record["state"] == "done" for key, record in steps.items() if key != step) and
            not any(dec["id"] not in steps[dec["step"]]["handled"] for dec in decisions))


def changed_inputs(d, rec):
    """Recorded input files that are gone or differ now."""
    return [f for f, h in rec.get("inputs", {}).items() if not (Path(d) / f).exists() or sha256(Path(d) / f) != h]


def aseprite_edited(d):
    """04-touch/base.aseprite changed since touch.py last exported base.png from it (04-touch/touch.json)."""
    ase, rec = Path(d) / "04-touch" / "base.aseprite", Path(d) / "04-touch" / "touch.json"
    if not (ase.exists() and rec.exists()):
        return False
    return sha256(ase) != json.loads(rec.read_text(encoding="utf-8")).get("aseprite")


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
        applied = apply_decisions(d, status, decisions, notes, live_confirmation)
    except (Stop, design_markup.MarkupError) as e:
        return {"next": None, "attempt": None, "reasons": [], "stop": str(e), "handled": []}
    if fresh or interrupted or applied:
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


def guide(step):
    """The step's instructions (package D's tools/make/steps/); 03 runs inside 02, so its file is 02's."""
    return f"tools/make/steps/{'02-pixel' if step == '03-clean' else step}.md"


def read_status(d):
    return read_json(Path(d) / "status.json")


def heartbeat(d, now=None):
    """Keep a long review alive; never reset steps or consume app decisions."""
    save(d, read_status(d), now)


def start(d, step, now=None):
    status = read_status(d)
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
    if step == "02-pixel" and state == "done" and "05-map" in status["steps"]:
        if rec.get("terrainConfirmedAttempt") == rec["attempt"] or (
                rec["state"] == "done" and not (Path(d) / "02-pixel/terrain.json").exists()):
            return
        raise Stop("맵의 칸 색상표는 앱에서 확정하세요.")
    if step == DIRECTION_STEP and state == "done":
        raise Stop("방향 그림은 앱에서 확정하세요.")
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
            out["guide"] = guide(out["next"])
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
