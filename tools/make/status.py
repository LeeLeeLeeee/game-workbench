"""status.json for make agents (docs/character-maker-architecture.md §4-2, §5-2). The agent writes only status.json and the
step folders; spec.json, skeleton.json, skeleton-ref.png, requests/, decisions.json and _presets/ belong to the app.

  python3 tools/make/status.py prepare <char_dir>
      read manifest -> spec, skeleton -> status -> decisions, apply the decisions not handled yet and print
      {"next", "attempt", "reasons", "stop", "handled", optional "fixes"} (JSON). "stop" set = do nothing and tell the user.
  python3 tools/make/status.py start <char_dir> <step>
  python3 tools/make/status.py heartbeat <char_dir>
      refresh updatedAt during long work, without applying decisions or changing step records.
  python3 tools/make/status.py finish <char_dir> <step> done|needs_review|failed
      [--output FILE LABEL]... [--candidate FILE]... [--checks FILE.json] [--check ID ok|fail DETAIL]... [--message TEXT]

Every write is a temp file + os.replace. Paths in status.json are relative to the character folder.
finish records the sha256 of the step's input files (STEP_INPUTS; 02 reads the design picked in 01) in the record's
"inputs"; prepare stops when the input of a done or waiting step changed since, and marks that step's "inputs" check.
The manifest supplies the step order, including old 05-split characters. A joint redo/fix also resets parts,
carrying fit.json/edits.json; earlier and old redos reset all later steps. prepare applies fixes.
04-touch/base.aseprite counts as an input of 05 and 06 too: if its hash differs from 04-touch/touch.json after
confirmation, new characters must request the pixel stage again instead of changing the locked base in 05/06.
"""
import argparse
import hashlib
import json
import os
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path
from prop_geometry import valid_settings as valid_prop_settings, valid_fix as valid_prop_fix
from material_geometry import valid_settings as valid_material_settings, valid_fix as valid_material_fix
from tileset_geometry import valid_settings as valid_tileset_settings, valid_fix as valid_tileset_fix
from map_geometry import valid_settings as valid_map_settings, valid_layout as valid_map_layout, valid_fix as valid_map_fix, apply_fix as apply_map_fix

STEP_IDS = ("01-design", "02-pixel", "03-clean", "04-touch", "05-joints", "06-parts")
KIND_STEPS = {"character": (STEP_IDS, (*STEP_IDS[:4], "05-split")), "item": ((*STEP_IDS[:4], "05-item"),),
              "prop": ((*STEP_IDS[:4], "05-prop"),), "material": ((*STEP_IDS[:4], "05-material"),), "tileset": ((*STEP_IDS[:4], "05-tileset"),), "map": (("01-design", "02-pixel", "05-map"),)}
CAMERA_KINDS = frozenset(("item", "prop", "material", "tileset", "map"))
SUPPORTED_STEPS = (*STEP_IDS, "05-split", "05-item", "05-prop", "05-material", "05-tileset", "05-map")
PICTURE_CHECKS = frozenset(("fits", "palette", "alpha", "outlineGaps"))
STEP_RULES = {
    "01-design": {"label": "디자인"},
    "02-pixel": {"label": "픽셀 그림", "failureTarget": "디자인"},
    "03-clean": {"label": "픽셀 그림"},
    "04-touch": {"label": "픽셀 그림", "kindGates": {"material": ("fits", "alpha", "palette"), "tileset": ("fits", "alpha", "palette")}},
    "05-joints": {"label": "관절", "local": True, "carry": "fit.json", "fix": "joints", "reset": ("06-parts",)},
    "06-parts": {"label": "부위", "local": True, "carry": "edits.json", "fix": "cells"},
    "05-split": {"label": "관절·부위"},
    "05-map": {"label": "배치 초안", "local": True, "carry": "placement.json", "fix": "map", "gateChecks": "all",
               "gateMessage": "지형·프롭·미리보기 검사를 통과한 뒤 확정하세요."},
    "05-item": {"label": "마무리", "local": True, "carry": "grip.json", "fix": "grip",
                "pictureChecks": PICTURE_CHECKS},
    "05-prop": {"label": "마무리", "local": True, "carry": "placement.json", "fix": "prop",
                "pictureChecks": PICTURE_CHECKS},
    "05-tileset": {"label": "마무리", "local": True, "carry": "edits.json", "carryImages": ("tiles.png", "lower.png", "harmonize.json"), "fix": "tileset",
                   "gateChecks": "all", "reasonCheck": "neighbours", "reasonLegacyFail": True,
                   "reasonMessage": "이웃 경계를 고치거나 그대로 확정할 이유를 적어 주세요 (200자 이내).", "pictureChecks": ("confirmedPicture",),
                   "gateMessage": "타일 크기·색·빈 칸·연결·편집 파일 검사를 통과한 뒤 확정하세요.",
                   "reviewMessage": "검사 결과를 확인하세요. 이웃 경계만 실패했다면 앱에서 그대로 확정할 이유를 적거나 고칠 타일을 보내세요."},
    "05-material": {"label": "마무리", "local": True, "carry": "edits.json", "carryImage": "tiles.png", "fix": "material",
                    "gateChecks": "all", "reasonCheck": "seams", "reasonLegacyFail": True,
                    "reasonMessage": "이음새 실패를 고치거나 그대로 확정할 이유를 적어 주세요 (200자 이내).",
                    "gateMessage": "크기·색·빈 칸·변형·가장자리 검사를 통과한 뒤 확정하세요.",
                    "pictureChecks": ("confirmedPicture",),
                    "reviewMessage": "이음새와 변형을 확인하세요. 이음새만 실패했다면 앱에서 그대로 확정할 이유를 적거나 고칠 곳을 보내세요."},
}
STEP_LABELS = {sid: rule["label"] for sid, rule in STEP_RULES.items()}


def step_label(sid, kind="character"):
    return "칸 색상표" if kind == "map" and sid == "02-pixel" else STEP_LABELS[sid]


for _sid in ("05-joints", "06-parts", "05-split"):
    STEP_RULES[_sid].update(reasonCheck="joints", reasonMessage="연결 실패를 고치거나 그대로 확정할 이유를 적어 주세요 (200자 이내).")
END_STATES = ("done", "needs_review", "failed")
PICK_LABEL = "고른 디자인"
STEP_INPUTS = {"05-map": ("02-pixel/pixel.png",), "03-clean": ("02-pixel/pixel.png",), "04-touch": ("03-clean/clean.png",),
               "05-split": ("04-touch/base.png", "skeleton.json"),
               "05-joints": ("04-touch/base.png", "skeleton.json"),
               "06-parts": ("04-touch/base.png", "skeleton.json", "05-joints/fit.json"),
               "05-item": ("04-touch/base.png",), "05-prop": ("04-touch/base.png",), "05-material": ("04-touch/base.png",), "05-tileset": ("04-touch/base.png",)}


class Stop(Exception):
    """A reason to do nothing this run, in words for the user."""


def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def read_json(path):
    obj = json.loads(Path(path).read_text(encoding="utf-8"))
    if obj.get("version") != 1:
        raise Stop(f"{Path(path).name}: 이 도구가 모르는 형식입니다 (version {obj.get('version')}).")
    return obj


def write_json_atomic(path, obj):
    """Same bytes as the app's writeJsonAtomic: 2-space indent, trailing newline."""
    path = Path(path)
    tmp = path.with_name(f".{path.name}.{os.getpid()}.tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, path)


def blank_record(attempt=1, handled=()):
    return {"state": "pending", "attempt": attempt, "startedAt": None, "endedAt": None, "handled": list(handled),
            "outputs": [], "candidates": [], "checks": [], "message": None}


def load(d):
    """(manifest, spec, skeleton, status, decisions) in the agreed read order. status is new when the file is missing."""
    d = Path(d)
    if not (d / "requests" / "manifest.json").exists():
        raise Stop("저장한 요청이 없습니다. 앱에서 '요청 저장'을 누릅니다.")
    manifest = read_json(d / "requests" / "manifest.json")
    step_ids = [s["id"] for s in manifest["steps"]]
    if sha256(d / "spec.json") != manifest["specSha256"]:
        raise Stop("저장한 뒤 기준이 바뀌었습니다. 앱에서 요청을 다시 저장합니다.")
    spec = read_json(d / "spec.json")
    kind = spec.get("kind", "character")
    if kind == "prop" and not valid_prop_settings(spec.get("prop")):
        raise Stop("프롭 크기를 읽을 수 없습니다. 앱에서 크기를 다시 정하세요.")
    if kind == "material" and not valid_material_settings(spec.get("material")):
        raise Stop("재질 크기를 읽을 수 없습니다. 앱에서 크기를 다시 정하세요.")
    if kind == "tileset" and not valid_tileset_settings(spec.get("tileset")):
        if spec.get("tileset", {}).get("view") == "quarter" and isinstance(spec.get("tileset", {}).get("tileSize"), int) and spec["tileset"]["tileSize"] % 2:
            raise Stop("쿼터뷰 타일셋은 반 칸씩 맞물려 짝수 크기가 필요합니다. 게임 시점 옆의 한 칸 크기를 짝수로 바꿔 새로 만드세요.")
        raise Stop("타일셋 크기를 읽을 수 없습니다. 앱에서 크기를 다시 정하세요.")
    if kind == "map" and not valid_map_settings(spec.get("map")):
        raise Stop("맵은 가로·세로 8–128칸이며 쿼터뷰 한 칸 크기는 짝수여야 합니다. 앱에서 구성을 다시 정하세요.")
    if tuple(step_ids) not in KIND_STEPS.get(kind, ()):
        raise Stop("저장한 요청의 단계 목록을 읽을 수 없습니다.")
    if kind in CAMERA_KINDS and not (d / "status.json").exists():
        game_file = d.parent / "_game.json"
        view = read_json(game_file)["view"] if game_file.exists() else "side"
        if kind in ("prop", "material", "tileset", "map"):
            view = spec[kind].get("view", view)
        if manifest.get("view", "side") != view:
            raise Stop("시점이 바뀌었습니다. 앱에서 요청을 다시 저장합니다.")
    skeleton = read_json(d / "skeleton.json") if kind == "character" else None
    manifest_sha = sha256(d / "requests" / "manifest.json")
    if (d / "status.json").exists():
        status = read_json(d / "status.json")
        if status["manifestSha256"] != manifest_sha:
            raise Stop("진행 기록(status.json)이 지금과 다른 요청으로 만들어졌습니다. 처음부터 다시 할지 사용자에게 묻습니다.")
        if set(status["steps"]) != set(step_ids):
            raise Stop("진행 기록과 저장한 요청의 단계가 다릅니다.")
        status["steps"] = {s: status["steps"][s] for s in step_ids}
    else:
        status = {"version": 1, "char": manifest["char"], "manifestSha256": manifest_sha, "updatedAt": "",
                  "steps": {s: blank_record() for s in step_ids}}
    decisions = read_json(d / "decisions.json")["decisions"] if (d / "decisions.json").exists() else []
    return manifest, spec, skeleton, status, decisions


def save(d, status, now=None):
    status["updatedAt"] = now or now_iso()
    write_json_atomic(Path(d) / "status.json", status)


def archive(d, step, rec):
    """Move the step folder's files (and outputs kept elsewhere, e.g. <char>.aseprite) into <step>/_attempt-<n>/."""
    d, out = Path(d), Path(d) / step
    dest = out / f"_attempt-{rec['attempt']}"
    moving = [p for p in out.iterdir() if not p.name.startswith("_attempt-")] if out.exists() else []
    if STEP_RULES[step].get("fix") not in ("joints", "cells"):
        moving += [d / o["file"] for o in rec["outputs"] if (d / o["file"]).exists() and out not in (d / o["file"]).parents]
    for p in moving:
        dest.mkdir(parents=True, exist_ok=True)
        shutil.move(str(p), str(dest / p.name))


def decision_number(dec):
    return int(dec["id"][1:])


def fix_edits(d, dec):
    """Validate before archiving anything. App edits are logical, whole-pixel coordinates."""
    edits = dec.get("edits", {})
    fix = STEP_RULES[dec["step"]].get("fix")
    if fix == "map":
        spec = read_json(Path(d) / "spec.json")
        try:
            layout = json.loads((Path(d) / "map.json").read_text()) if (Path(d) / "map.json").exists() else None
        except (OSError, ValueError):
            raise Stop("배치 초안을 읽을 수 없습니다. 앱에서 이유를 적어 다시 요청하세요.") from None
        if spec.get("kind") == "map" and valid_map_settings(spec.get("map")) and valid_map_fix(spec["map"], edits, layout):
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
        if spec.get("kind") == "prop" and valid_prop_settings(spec.get("prop")) and valid_prop_fix(spec["prop"], edits):
            return edits
        raise Stop("기준점이나 부딪히는 영역을 읽을 수 없습니다. 앱에서 다시 요청하세요.")
    if fix == "grip":
        spec = read_json(Path(d) / "spec.json")
        item = spec.get("item", {})
        p = edits.get("grip") if isinstance(edits, dict) else None
        if (spec.get("kind") == "item" and item.get("held") and isinstance(edits, dict) and set(edits) == {"grip"}
                and isinstance(p, list) and len(p) == 2 and all(type(v) is int and 0 <= v < item["size"] for v in p)):
            return edits
        raise Stop("잡는 점의 위치를 읽을 수 없습니다. 앱에서 다시 요청하세요.")
    sk = read_json(Path(d) / "skeleton.json")
    w, h = sk["canvas"]
    def point(p):
        return (isinstance(p, list) and len(p) == 2 and all(type(v) is int for v in p)
                and 0 <= p[0] < w and 0 <= p[1] < h)
    if fix == "joints" and isinstance(edits, dict):
        joints = edits.get("joints")
        names = {b["name"] for b in sk["bones"]} | {f"{n}.end" for n in sk["ik"]}
        names |= {f"{b['name']}.tip" for b in sk["bones"] if not any(c["parent"] == b["name"] for c in sk["bones"])
                  and not any(c["bones"][1] == b["name"] for c in sk["ik"].values())}
        if isinstance(joints, dict) and joints and set(edits) == {"joints"} and all(n in names and point(p) for n, p in joints.items()):
            return edits
    if fix == "cells" and isinstance(edits, dict):
        cells = edits.get("cells")
        rig_path = Path(d) / "06-parts" / "rig.json"
        rig = json.loads(rig_path.read_text(encoding="utf-8")) if rig_path.exists() else sk
        if (isinstance(cells, list) and cells and set(edits) == {"cells", "part"} and all(point(p) for p in cells)
                and isinstance(edits.get("part"), str)
                and edits.get("part") in {s["part"] for s in rig["slots"] if s["part"]}):
            return edits
    raise Stop("수정 요청의 위치나 부위를 읽을 수 없습니다. 앱에서 다시 요청하세요.")


def moved_fit(sk, fit, moves):
    """Keep coincident girdles/children and IK ends together; accept old bone-only fix keys."""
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
    return fit


def map_carry(d, path):
    """A damaged working copy stays in the archive; it must not poison the next attempt."""
    from map import resources, palette_terrains
    try:
        spec = read_json(Path(d) / "spec.json")
        terrains, _, _, _ = resources(Path(d), spec["map"])
        layout = json.loads(path.read_text(encoding="utf-8"))
        if valid_map_layout(spec["map"], layout, {t["id"] for t in terrains or palette_terrains(spec)}):
            return layout
    except (OSError, ValueError, KeyError, TypeError):
        pass
    return None


def apply_decisions(d, status, decisions, notes=None):
    """confirm/pick -> done; redo/fix -> a new pending attempt, archiving results and carrying new fit/edits.
    Joint redos also reset parts. Returns the ids applied, in id order."""
    steps = status["steps"]
    handled = {i for rec in steps.values() for i in rec["handled"]}
    pending = sorted((x for x in decisions if x["id"] not in handled), key=decision_number)
    for dec in pending:
        if dec["step"] not in steps or dec["kind"] not in ("confirm", "pick", "redo", "fix"):
            raise Stop("저장한 결정의 단계를 읽을 수 없습니다.")
        if dec["kind"] == "fix":
            fix_edits(d, dec)
    applied = []
    for dec in pending:
        rec = steps[dec["step"]]
        rule = STEP_RULES[dec["step"]]
        if dec["kind"] == "confirm":
            kind = read_json(Path(d) / "spec.json").get("kind", "character")
            gates = rule.get("kindGates", {}).get(kind, rule.get("gateChecks", ("fits",)))
            if any(not c.get("ok") and c.get("id") != rule.get("reasonCheck")
                   and (gates == "all" or c.get("id") in gates) for c in rec["checks"]):
                raise Stop(rule.get("gateMessage", "그림이 기준에 맞지 않습니다. 픽셀 그림을 다시 요청하세요."))
            needs_reason = any(c.get("id") == rule.get("reasonCheck") and (c.get("severity") == "fail"
                               or rule.get("reasonLegacyFail") and not c.get("ok")) for c in rec["checks"])
            if needs_reason and not 1 <= len((dec.get("reason") or "").strip()) <= 200:
                raise Stop(rule["reasonMessage"])
            if rule.get("local") and (rec["state"] != "needs_review"
                    or any(steps[s]["state"] != "done" for s in list(steps)[:list(steps).index(dec["step"])])
                    or changed_inputs(d, rec) or aseprite_edited(d)):
                raise Stop("이전 결과는 확정할 수 없습니다. 앱에서 다시 요청하세요.")
            rec["state"] = "done"
        elif dec["kind"] == "pick":
            rec["outputs"] = [{"file": dec["choice"], "label": PICK_LABEL}]
            rec["state"] = "done"
        else:
            step_ids = list(steps)
            local = dec["kind"] == "fix" or rule.get("local", False)
            later = rule.get("reset", ()) if local else step_ids[step_ids.index(dec["step"]) + 1:]
            for sid in (dec["step"], *later):
                old = steps[sid]
                if sid != dec["step"] and old["state"] == "pending":
                    continue
                fix = STEP_RULES[sid].get("fix")
                carry_name = STEP_RULES[sid].get("carry") if local else None
                carry_path = Path(d) / sid / carry_name if carry_name else None
                if fix == "map" and local:
                    source = carry_path if carry_path.exists() else Path(d) / "map.json"
                    carry = map_carry(d, source) if source.exists() else None
                    if source.exists() and carry is None and notes is not None:
                        note = "이전 배치 파일을 읽을 수 없어 칸 색상표에서 다시 만듭니다."
                        if note not in notes:
                            notes.append(note)
                else:
                    carry = json.loads(carry_path.read_text(encoding="utf-8")) if carry_path and carry_path.exists() else None
                rule_images = STEP_RULES[sid].get("carryImages", (STEP_RULES[sid].get("carryImage"),)) if local else ()
                images = {name: (Path(d) / sid / name).read_bytes() for name in rule_images if name and (Path(d) / sid / name).exists()}
                if fix == "grip" and dec["kind"] != "fix":
                    carry = None
                if fix == "tileset" and dec["kind"] != "fix":
                    carry = None
                if fix == "prop" and carry:
                    # Old carry files used one source for both fields. Retain only app-owned fields.
                    source = carry.get("source", {})
                    carry = {key: carry[key] for key in ("anchor", "collision") if key in carry
                             and (source == "app" or isinstance(source, dict) and source.get(key) == "app")}
                    carry = {**carry, "source": {key: "app" for key in carry}} if carry else None
                archive(d, sid, old)
                if dec["kind"] == "fix" and sid == dec["step"]:
                    if fix == "joints":
                        carry = moved_fit(read_json(Path(d) / "skeleton.json"), carry or {}, dec["edits"]["joints"])
                    elif fix in ("grip", "material", "tileset"):
                        carry = {**dec["edits"], "source": "app"}
                    elif fix == "map" and carry is not None:
                        carry = apply_map_fix(carry, dec["edits"])
                    elif fix == "map":
                        carry = None
                    elif fix == "prop":
                        source = {**(carry or {}).get("source", {}), **{key: "app" for key in dec["edits"]}}
                        carry = {**(carry or {}), **dec["edits"], "source": source}
                    else:
                        carry = [*(carry or []), dec["edits"]]
                if carry is not None:
                    carry_path.parent.mkdir(parents=True, exist_ok=True)
                    write_json_atomic(carry_path, carry)
                for name, image in images.items():
                    image_path = Path(d) / sid / name
                    image_path.parent.mkdir(parents=True, exist_ok=True)
                    image_path.write_bytes(image)
                steps[sid] = blank_record(old["attempt"] + 1, old["handled"])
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
            if sid == "05-tileset" and {c["id"] for c in rec["checks"] if not c["ok"]} == {"aseprite"}:
                return None, "편집 파일을 저장하지 못했습니다. 편집 도구를 확인하고 앱에서 마무리를 다시 요청하세요."
            if STEP_RULES[sid].get("reviewMessage") and any(not c["ok"] or c.get("severity") == "warning" for c in rec["checks"]):
                return None, STEP_RULES[sid]["reviewMessage"]
            return None, (f"{step_label(sid, kind)} 단계가 확인을 기다립니다. 앱에서 확정하거나 후보를 고르세요. "
                          "그런 뒤 앱의 '실행하기'에서 Claude Code 또는 Codex 명령을 복사해 에이전트에게 이어서 하라고 하세요.")
        if rec["state"] == "failed":
            target = STEP_RULES[sid].get("failureTarget", step_label(sid, kind))
            if any(c["id"] in STEP_RULES[sid].get("pictureChecks", ()) and not c["ok"] for c in rec["checks"]):
                target = "픽셀 그림"
            return None, f"{step_label(sid, kind)} 제작이 실패했습니다. 앱에서 이유를 확인하고 {target}의 '다시 요청'에 이유를 적으세요."
    return None, "모든 단계가 끝났습니다."


def input_files(status, step, d=None):
    selected = [o["file"] for o in status["steps"]["01-design"]["outputs"][:1]]
    guides = []
    if d is not None and selected and step in ("02-pixel", "04-touch"):
        from design_sheet import references
        guides = references(d, selected[0])
    if step == "02-pixel":
        return selected + guides
    return list(STEP_INPUTS.get(step, ())) + guides


def changed_inputs(d, rec):
    """Recorded input files that are gone or differ now."""
    return [f for f, h in rec.get("inputs", {}).items() if not (Path(d) / f).exists() or sha256(Path(d) / f) != h]


def aseprite_edited(d):
    """04-touch/base.aseprite changed since touch.py last exported base.png from it (04-touch/touch.json)."""
    ase, rec = Path(d) / "04-touch" / "base.aseprite", Path(d) / "04-touch" / "touch.json"
    if not (ase.exists() and rec.exists()):
        return False
    return sha256(ase) != json.loads(rec.read_text(encoding="utf-8")).get("aseprite")


def prepare(d, now=None):
    try:
        _, spec, _, status, decisions = load(d)
    except Stop as e:
        return {"next": None, "attempt": None, "reasons": [], "stop": str(e), "handled": []}
    fresh = not (Path(d) / "status.json").exists()
    interrupted = [s for s, rec in status["steps"].items() if rec["state"] == "running"]
    for sid in interrupted:
        status["steps"][sid]["state"] = "pending"
    notes = []
    kind = spec.get("kind", "character")
    try:
        applied = apply_decisions(d, status, decisions, notes)
    except Stop as e:
        return {"next": None, "attempt": None, "reasons": [], "stop": str(e), "handled": []}
    if fresh or interrupted or applied:
        save(d, status, now)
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
    nxt, stop = next_step(status, kind)
    by_id = {x["id"]: x for x in decisions}
    reasons = [] if nxt is None else [by_id[i]["reason"] for i in status["steps"][nxt]["handled"]
                                      if i in by_id and by_id[i]["kind"] == "redo"]
    result = {"next": nxt, "attempt": None if nxt is None else status["steps"][nxt]["attempt"], "reasons": reasons,
              "stop": stop, "handled": applied}
    fixes = [] if nxt is None else [by_id[i] for i in applied if by_id[i]["step"] == nxt and by_id[i]["kind"] == "fix"]
    if fixes:
        result["fixes"] = fixes
    if notes:
        result["notes"] = notes
    return result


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
    rec.pop("inputs", None)
    save(d, status, now)


def finish(d, step, state, outputs=(), candidates=(), checks=(), message=None, now=None, extra_inputs=()):
    """Last write of a step: its files must already exist."""
    if state not in END_STATES:
        raise ValueError(f"state must be one of {END_STATES}")
    missing = [f for f in [o["file"] for o in outputs] + list(candidates) if not (Path(d) / f).exists()]
    if missing:
        raise FileNotFoundError(f"write the step's files before its status: {missing}")
    status = read_status(d)
    now = now or now_iso()
    rec = status["steps"][step]
    rec.update(state=state, endedAt=now, outputs=list(outputs), candidates=list(candidates), checks=list(checks),
               message=message)
    inputs = {f: sha256(Path(d) / f) for f in [*input_files(status, step, d), *extra_inputs] if (Path(d) / f).exists()}
    if inputs:
        rec["inputs"] = inputs
    save(d, status, now)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("prepare").add_argument("char_dir", type=Path)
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
    a = ap.parse_args(argv)
    if a.cmd == "prepare":
        print(json.dumps(prepare(a.char_dir), ensure_ascii=False, indent=1))
        return 0
    if a.cmd == "start":
        start(a.char_dir, a.step)
        return 0
    if a.cmd == "heartbeat":
        heartbeat(a.char_dir)
        return 0
    checks = json.loads(a.checks.read_text(encoding="utf-8")) if a.checks else []
    checks += [{"id": i, "ok": ok == "ok", "detail": detail} for i, ok, detail in a.check]
    finish(a.char_dir, a.step, a.state, [{"file": p, "label": label} for p, label in a.output], a.candidate, checks,
           a.message)
    return 0


if __name__ == "__main__":
    sys.exit(main())
