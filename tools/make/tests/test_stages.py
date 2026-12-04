"""Manifest-driven joints/parts (characters requested with parts: conftest new_char), local fixes and a locked base."""
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

import split
import decisions as make_decisions
import status
from conftest import read
from split_pkg import flex_review
from test_pipeline import design


def base_ready(d):
    status.prepare(d)
    out = d / "04-touch"
    out.mkdir()
    Image.fromarray(design(read(d / "spec.json"), read(d / "skeleton.json"), blade=True)).save(out / "base.png")
    (out / "base.aseprite").write_bytes(b"confirmed base")
    status.write_json_atomic(out / "touch.json", {"aseprite": status.sha256(out / "base.aseprite")})
    for step in list(status.read_status(d)["steps"])[:4]:
        status.finish(d, step, "done")


def base_hashes(d):
    return {p.name: status.sha256(p) for p in (d / "04-touch").glob("base.*")}


def joints_ready(d):
    base_ready(d)
    assert split.run(d, proposal=True) == 0
    assert split.run(d, joints=True) == 0
    status.finish(d, "05-joints", "needs_review", [
        {"file": "05-joints/fit.json", "label": "관절"},
        {"file": "05-joints/review/joints-8x.png", "label": "확인 그림"}])


def decision(d, step, kind, edits=None):
    path = d / "decisions.json"
    file = read(path) if path.exists() else {"version": 1, "char": d.name, "decisions": []}
    dec = {"id": f"d{len(file['decisions']) + 1}", "step": step, "kind": kind,
           "reason": "이 위치로", "choice": None, "at": status.now_iso()}
    if edits is not None:
        dec["edits"] = edits
    file["decisions"].append(dec)
    status.write_json_atomic(path, file)
    return dec


@pytest.fixture
def fake_aseprite(monkeypatch):
    def export(file, canvas, colors, layers):
        assert file.parent.name == "06-parts"
        assert all(p.parent.name == "layers" for _, p in layers)
        file.write_bytes(b"parts export")
        return np.array(Image.open(file.parent.parent / "04-touch" / "base.png")), None
    monkeypatch.setattr(flex_review, "aseprite", export)


def parts_ready(d):
    joints_ready(d)
    decision(d, "05-joints", "confirm")
    assert status.prepare(d)["next"] == "06-parts"
    split.run(d)
    status.finish(d, "06-parts", "needs_review", [{"file": "06-parts/rig.json", "label": "부위"}])


def test_manifest_drives_new_order(new_char):
    assert status.prepare(new_char)["next"] == "01-design"
    assert list(status.read_status(new_char)["steps"]) == list(status.KIND_STEPS["character"][0])
    progress = status.read_status(new_char)
    progress["steps"] = dict(reversed(list(progress["steps"].items())))
    status.save(new_char, progress)
    assert list(status.load(new_char)[3]["steps"]) == list(status.KIND_STEPS["character"][0])


@pytest.mark.parametrize("kind", ["empty", "duplicate", "reversed", "incomplete", "mixed"])
def test_invalid_manifest_order_stops_before_creating_status(new_char, kind):
    path = new_char / "requests" / "manifest.json"
    manifest = read(path)
    steps = manifest["steps"]
    manifest["steps"] = {"empty": [], "duplicate": [*steps, steps[0]], "reversed": list(reversed(steps)),
                         "incomplete": steps[:5], "mixed": [*steps[:4], {**steps[4], "id": "05-split"}, steps[5]]}[kind]
    status.write_json_atomic(path, manifest)
    assert ("옛 요청은 더 이상 지원하지 않습니다" if kind == "mixed" else "단계 목록") in status.prepare(new_char)["stop"]
    assert not (new_char / "status.json").exists()


def test_a_character_without_parts_has_no_joint_or_part_step(char_dir):
    base_ready(char_dir)
    before = base_hashes(char_dir)
    assert list(status.read_status(char_dir)["steps"]) == list(status.KIND_STEPS["character"][0][:4])
    for how in ({"proposal": True}, {"joints": True}, {}):
        with pytest.raises(SystemExit, match="부위 없이 요청한 캐릭터"):
            split.run(char_dir, **how)
    assert not (char_dir / "05-joints").exists() and not (char_dir / "06-parts").exists()
    assert base_hashes(char_dir) == before


def test_joints_review_is_eight_times_base_and_keeps_fit(new_char):
    joints_ready(new_char)
    before = base_hashes(new_char)
    fit = new_char / "05-joints" / "fit.json"
    original = fit.read_bytes()
    assert split.run(new_char, proposal=True) == 0
    assert fit.read_bytes() == original
    w, h = read(new_char / "skeleton.json")["canvas"]
    assert Image.open(new_char / "05-joints" / "review" / "joints-8x.png").size == (w * 8 + 150, h * 8)   # + the legend
    assert "관절" in status.prepare(new_char)["stop"]
    assert not (new_char / "06-parts").exists()
    assert base_hashes(new_char) == before


def test_parts_use_confirmed_fit_and_keep_all_outputs_in_parts(new_char, fake_aseprite):
    parts_ready(new_char)
    out = new_char / "06-parts"
    assert {"rig.json", "parts", "layers", "review", "recompose.png", "goblin_sword.aseprite", "checks.json"} <= {p.name for p in out.iterdir()}
    assert not (new_char / "goblin_sword.aseprite").exists()
    got = {c["id"]: c for c in read(out / "checks.json")}
    assert got["recompose"]["ok"] and got["aseprite"]["ok"]
    assert got["joints"]["joints"]
    assert all(len(j["poses"]) == 2 for j in got["joints"]["joints"])
    assert all((out / j["image"]).exists() for j in got["joints"]["joints"])
    assert set(got["misassigned"]["parts"]) == {s["part"] for s in read(out / "rig.json")["slots"] if s["part"]}
    assert (out / "review" / "order.png").exists()
    assert (out / "review" / "misassigned-4x.png").exists()
    rig = read(out / "rig.json")
    fitted = split.fitted(new_char, read(new_char / "skeleton.json"), "05-joints")
    assert split.joint_points(rig) == split.joint_points(fitted)
    assert len(list((out / "parts").glob("*.json"))) == 13
    assert "부위" in status.prepare(new_char)["stop"]


@pytest.mark.parametrize("checks, allowed", [
    # Rotation, suspect cells and small pieces only inform since 2026-11-18: no reason is asked, the confirm goes through.
    ([{"id": "joints", "ok": False, "severity": "fail", "detail": "연결"}, {"id": "tinyParts", "ok": False, "detail": "작은 조각"}], True),
    ([{"id": "recompose", "ok": False, "detail": "기준 그림과 차이 3px"}], False),
    ([{"id": "aseprite", "ok": False, "detail": "Aseprite 저장 실패"}], False),
])
def test_parts_confirm_is_blocked_only_by_a_changed_picture(new_char, fake_aseprite, checks, allowed):
    parts_ready(new_char)
    progress = status.read_status(new_char)
    progress["steps"]["06-parts"]["checks"] = checks
    status.save(new_char, progress)
    dec = decision(new_char, "06-parts", "confirm")
    prepared = status.prepare(new_char)
    record = status.read_status(new_char)["steps"]["06-parts"]
    assert (record["state"] == "done") == allowed
    assert (dec["id"] in record["handled"]) == allowed
    if not allowed:
        assert "확정한 원본과 다릅니다" in prepared["stop"]


def test_parts_rotation_findings_inform_without_failing_the_cut(new_char, fake_aseprite):
    parts_ready(new_char)
    got = {c["id"]: c for c in read(new_char / "06-parts" / "checks.json")}
    for key in ("joints", "misassigned", "emptyParts", "tinyParts", "boneOnPart", "stand"):
        assert got[key]["ok"] and got[key]["severity"] in ("pass", "warning"), got[key]
    assert split.run(new_char) == (0 if all(got[k]["ok"] for k in ("recompose", "crumbs", "aseprite")) else 1)


def test_parts_are_made_whole_and_another_model_judges_them_until_they_change(new_char, fake_aseprite, monkeypatch):
    import json
    import subprocess
    parts_ready(new_char)
    rig = read(new_char / "06-parts" / "rig.json")
    assert rig["thickness"]   # measured once at the cut, so filling again does not grow the parts
    asked = {}

    def codex(cmd, **kw):
        asked["cmd"] = cmd
        Path(cmd[cmd.index("-o") + 1]).write_text(json.dumps({"whole": False, "parts": [
            {"part": "torso", "kind": "잘린 면", "pose": "기본 자세", "severity": "minor",
             "what": "등이 반듯함", "fix": "둥글게"}]}), encoding="utf-8")
        return subprocess.CompletedProcess(cmd, 0, "", "")
    monkeypatch.setattr(split.subprocess, "run", codex)
    split.run(new_char, by="codex")
    cmd = asked["cmd"]
    assert cmd[:2] == ["codex", "exec"] and cmd[cmd.index("-s") + 1] == "read-only" and cmd.count("-i") == 3   # + flex
    assert "torso" in cmd[-1] and "whole-4x" not in cmd[-1]   # the part names, not our file names or findings
    got = {c["id"]: c for c in read(new_char / "06-parts" / "checks.json")}
    assert got["look"]["ok"] and got["look"]["severity"] == "warning" and got["look"]["problems"][0]["part"] == "torso"
    assert got["look"]["problems"][0]["both"], "asked twice, named twice"
    assert got["whole"]["ok"]

    torso = new_char / "06-parts" / "parts" / "torso.json"
    part = json.loads(torso.read_text())
    part["rows"][0] += "."
    torso.write_text(json.dumps(part))
    split.run(new_char)
    got = {c["id"]: c for c in read(new_char / "06-parts" / "checks.json")}
    assert got["look"]["problems"] == [] and "보지 않았습니다" in got["look"]["detail"]


def test_another_model_rejects_part_without_kind(new_char, fake_aseprite, monkeypatch):
    import json
    parts_ready(new_char)
    answer = {"whole": False, "parts": [
        {"part": "torso", "pose": "기본 자세", "severity": "minor", "what": "등이 반듯함", "fix": "둥글게"}]}
    monkeypatch.setattr(flex_review, "run_review_command", lambda *args, **kwargs: (json.dumps(answer), 0))
    with pytest.raises(SystemExit, match=r"parts\[0\]\.kind"):
        split.run(new_char, by="codex")


@pytest.mark.parametrize("kind", ["fix", "redo"])
def test_joint_request_invalidates_parts_until_recut_and_keeps_base(new_char, fake_aseprite, kind):
    parts_ready(new_char)
    before = base_hashes(new_char)
    out = new_char / "06-parts"
    edits = [{"part": "head", "cells": [[39, 31]]}]
    status.write_json_atomic(out / "edits.json", edits)
    old_rig = (out / "rig.json").read_bytes()
    old = read(new_char / "05-joints" / "fit.json")
    fix = decision(new_char, "05-joints", kind, {"joints": {"head": [30, 20]}} if kind == "fix" else None)
    prepared = status.prepare(new_char)
    assert prepared["next"] == "05-joints" and prepared["attempt"] == 2
    assert prepared.get("fixes", []) == ([fix] if kind == "fix" else [])
    fit = read(new_char / "05-joints" / "fit.json")
    assert fit["pivots"] == ({**old["pivots"], "head": [30, 20]} if kind == "fix" else old["pivots"])
    assert fit["ends"] == old["ends"]
    assert (new_char / "05-joints" / "_attempt-1" / "review" / "joints-8x.png").exists()
    assert status.read_status(new_char)["steps"]["06-parts"] == status.blank_record(2)
    assert not (out / "rig.json").exists()
    assert (out / "_attempt-1" / "rig.json").read_bytes() == old_rig
    assert read(out / "edits.json") == edits
    assert status.prepare(new_char)["attempt"] == 2
    assert "fixes" not in status.prepare(new_char)
    with pytest.raises(status.Stop, match="확정할 수 없습니다"):
        make_decisions.apply_decisions(new_char, status.read_status(new_char), [{
            "id": "d99", "step": "06-parts", "kind": "confirm"}])
    split.run(new_char, joints=True)
    status.finish(new_char, "05-joints", "needs_review")
    decision(new_char, "05-joints", "confirm")
    assert status.prepare(new_char)["next"] == "06-parts"
    assert status.read_status(new_char)["steps"]["06-parts"]["state"] == "pending"
    split.run(new_char, recut=True)
    assert read(out / "rig.json")["edits"] == edits
    status.finish(new_char, "06-parts", "needs_review")
    decision(new_char, "06-parts", "confirm")
    assert status.prepare(new_char)["stop"] == "모든 단계가 끝났습니다."
    assert all(s["state"] == "done" for s in status.read_status(new_char)["steps"].values())
    assert base_hashes(new_char) == before


def test_cell_fix_appends_edits_and_recut_keeps_them(new_char, fake_aseprite):
    parts_ready(new_char)
    out = new_char / "06-parts"
    before = base_hashes(new_char)
    y, x = np.argwhere(np.array(Image.open(new_char / "04-touch" / "base.png"))[..., 3] > 0)[0]
    old = [{"part": "head", "cells": [[int(x), int(y)]]}]
    status.write_json_atomic(out / "edits.json", old)
    edit = {"part": "torso", "cells": [[int(x), int(y)]]}
    fix = decision(new_char, "06-parts", "fix", edit)
    prepared = status.prepare(new_char)
    assert prepared["next"] == "06-parts" and prepared["fixes"] == [fix]
    assert read(out / "edits.json") == old + [edit]
    assert read(out / "_attempt-1" / "edits.json") == old
    split.run(new_char, recut=True)
    assert read(out / "edits.json") == old + [edit]
    assert read(out / "rig.json")["edits"] == old + [edit]
    assert {c["id"]: c["ok"] for c in read(out / "checks.json")}["recompose"]
    status.finish(new_char, "06-parts", "needs_review")
    second = decision(new_char, "06-parts", "fix", {"part": "head", "cells": [[int(x), int(y)]]})
    assert status.prepare(new_char)["fixes"] == [second]
    assert "fixes" not in status.prepare(new_char)
    assert read(out / "edits.json") == old + [edit, second["edits"]]
    split.run(new_char, recut=True)
    status.finish(new_char, "06-parts", "needs_review")
    decision(new_char, "06-parts", "redo")
    assert status.prepare(new_char)["attempt"] == 4
    assert read(out / "edits.json") == old + [edit, second["edits"]]
    assert status.read_status(new_char)["steps"]["05-joints"]["state"] == "done"
    assert base_hashes(new_char) == before


@pytest.mark.parametrize("edits", [{"joints": {"head": [-1, 0]}}, {"joints": {"unknown": [1, 2]}},
                                 {"joints": {"head": [True, 2]}}, {"joints": {"head": [1.5, 2]}}, {"joints": {}},
                                 {"joints": {"head": [1, 2]}, "extra": True},
                                 {"joints": {"head.end": [1, 2]}}, {"joints": {"arm_far_lo.tip": [1, 2]}}])
def test_invalid_fix_never_archives_results(new_char, edits):
    joints_ready(new_char)
    before = status.sha256(new_char / "05-joints" / "fit.json")
    decision(new_char, "05-joints", "fix", edits)
    assert status.prepare(new_char)["next"] is None
    assert not (new_char / "05-joints" / "_attempt-1").exists()
    assert status.sha256(new_char / "05-joints" / "fit.json") == before


@pytest.mark.parametrize("edits", [{"part": "unknown", "cells": [[1, 2]]}, {"part": "head", "cells": [[999, 2]]},
                                 {"part": "head", "cells": [[1.5, 2]]}, {"part": "head", "cells": []},
                                 {"part": "", "cells": [[1, 2]]}, {"part": [], "cells": [[1, 2]]},
                                 {"part": "head", "cells": [[1, 2]], "extra": True}])
def test_invalid_part_fix_never_archives_results(new_char, fake_aseprite, edits):
    parts_ready(new_char)
    before = status.sha256(new_char / "06-parts" / "rig.json")
    decision(new_char, "06-parts", "fix", edits)
    assert status.prepare(new_char)["next"] is None
    assert not (new_char / "06-parts" / "_attempt-1").exists()
    assert status.sha256(new_char / "06-parts" / "rig.json") == before


@pytest.mark.parametrize("key, field, linked", [("foot_far", "ends", "leg_far"), ("foot_near", "ends", "leg_near"),
                                             ("weapon", "ends", "arm_near"), ("arm_far.end", "ends", "arm_far"),
                                             ("weapon.tip", "tips", "weapon"), ("head.tip", "tips", "head"),
                                             ("arm_far_up", "pivots", "shoulder_far")])
def test_fix_updates_linked_fit_coordinates(new_char, key, field, linked):
    joints_ready(new_char)
    decision(new_char, "05-joints", "fix", {"joints": {key: [20, 30]}})
    assert status.prepare(new_char)["next"] == "05-joints"
    fit = read(new_char / "05-joints" / "fit.json")
    assert fit[field][linked] == [20, 30]
    fitted = split.fitted(new_char, read(new_char / "skeleton.json"), "05-joints")
    if field == "ends":
        assert fitted["ik"][linked]["end"] == [20, 30]
    if not key.endswith((".end", ".tip")):
        assert fit["pivots"][key] == [20, 30]


def test_part_claim_error_names_actual_output_folder():
    owner = np.array([[0]])
    with pytest.raises(SystemExit, match="06-parts/edits.json"):
        split.claim(owner, [{"part": "missing", "cells": [[0, 0]]}], [], "06-parts")


def test_gates_and_edited_aseprite_stop_without_exporting_base(new_char):
    status.prepare(new_char)
    with pytest.raises(SystemExit, match="픽셀 그림"):
        split.run(new_char, proposal=True)
    # base_ready starts from a fresh status, but the existing one is also a valid pending job.
    base_ready(new_char)
    with pytest.raises(SystemExit, match="관절"):
        split.run(new_char)
    joints_ready_path = new_char / "05-joints"
    split.run(new_char, proposal=True)
    status.finish(new_char, "05-joints", "needs_review")
    png = status.sha256(new_char / "04-touch" / "base.png")
    (new_char / "04-touch" / "base.aseprite").write_bytes(b"edited outside this step")
    assert "픽셀 그림의 '다시 요청'" in status.prepare(new_char)["stop"]
    with pytest.raises(SystemExit, match="픽셀 그림"):
        split.run(new_char, joints=True)
    assert status.sha256(new_char / "04-touch" / "base.png") == png
    assert not (joints_ready_path / "review").exists()


def edited_skeleton(d):
    """What the app writes after 관절 추가·지우기 (review.ts applyBoneOps): weapon gone, an ear under the head."""
    sk = read(d / "skeleton.json")
    sk["bones"] = [b for b in sk["bones"] if b["name"] != "weapon"] + [
        {"name": "head_1", "parent": "head", "pivot": [41, 24], "radius": 1, "part": "head_1"}]
    slots = [s for s in sk["slots"] if s["part"] != "weapon"]
    at = next(i for i, s in enumerate(slots) if "head" in s["bones"])
    sk["slots"] = slots[:at + 1] + [{"name": "head_1", "bone": "head_1", "part": "head_1", "bones": ["head_1"]}] + slots[at + 1:]
    sk["rest"]["pivots"] = {**{n: p for n, p in sk["rest"]["pivots"].items() if n != "weapon"}, "head_1": [41, 24]}
    status.write_json_atomic(d / "skeleton.json", sk)


def test_joints_added_and_removed_in_the_app_reach_the_fit_parts_and_recut(new_char, fake_aseprite):
    parts_ready(new_char)
    out = new_char / "06-parts"
    edits = [{"part": "head", "cells": [[39, 31]]}, {"part": "weapon", "cells": [[53, 48]]}]
    status.write_json_atomic(out / "edits.json", edits)
    old = read(new_char / "05-joints" / "fit.json")
    assert "head" in old["tips"] and "weapon" in old["tips"]
    hx, hy = old["pivots"]["head"]
    edited_skeleton(new_char)
    # The new joint sits on the picture (joints) and, in the skeleton's own coordinates, at the same offset from the head (bones).
    fix = decision(new_char, "05-joints", "fix", {
        "joints": {"head_1": [hx + 2, hy - 7], "head_1.tip": [hx + 3, hy - 11]},
        "bones": [{"op": "remove", "name": "weapon"}, {"op": "add", "name": "head_1", "parent": "head", "pivot": [41, 24], "end": [42, 20]}]})
    prepared = status.prepare(new_char)
    assert prepared["next"] == "05-joints" and prepared["fixes"] == [fix]
    fit = read(new_char / "05-joints" / "fit.json")
    assert fit["pivots"] == {**{n: p for n, p in old["pivots"].items() if n != "weapon"}, "head_1": [hx + 2, hy - 7]}
    # The head has a child now, so its old tip leaves the fit with the weapon's (split.py refuses both).
    assert fit["tips"] == {**{n: p for n, p in old["tips"].items() if n not in ("head", "weapon")}, "head_1": [hx + 3, hy - 11]}
    assert read(out / "edits.json") == edits[:1]
    assert split.run(new_char, joints=True) == 0
    status.finish(new_char, "05-joints", "needs_review")
    decision(new_char, "05-joints", "confirm")
    assert status.prepare(new_char)["next"] == "06-parts"
    # The drawn sword lost its joint, so the picture checks may fail; the parts follow the new skeleton either way.
    split.run(new_char)
    parts = [s["part"] for s in read(out / "rig.json")["slots"] if s["part"]]
    assert "head_1" in parts and "weapon" not in parts


def test_a_part_left_without_cells_is_named(new_char, fake_aseprite):
    """A neighbour that took every cell (e.g. after 조각 합치기) leaves a slot that cannot be posed: emptyParts names it."""
    parts_ready(new_char)
    w, h = read(new_char / "skeleton.json")["canvas"]
    status.write_json_atomic(new_char / "06-parts" / "edits.json", [{"part": "torso", "box": [0, 0, w, h], "from": "head"}])
    split.run(new_char, recut=True)
    got = {c["id"]: c for c in read(new_char / "06-parts" / "checks.json")}
    assert got["emptyParts"]["ok"] and got["emptyParts"]["severity"] == "warning" and "head" in got["emptyParts"]["parts"]
    assert got["recompose"]["ok"]


def test_moves_for_several_parts_in_one_fix_are_carried_into_edits(new_char, fake_aseprite):
    """부위 고치기 (2026-11-18): {moves: [{part, cells}, ...]} reaches edits.json as one entry per part, after any kept ones."""
    parts_ready(new_char)
    out = new_char / "06-parts"
    status.write_json_atomic(out / "edits.json", [{"part": "head", "cells": [[39, 31]]}])
    moves = [{"part": "torso", "cells": [[40, 40], [41, 40]]}, {"part": "head", "cells": [[38, 30]]}]
    decision(new_char, "06-parts", "fix", {"moves": moves})
    assert status.prepare(new_char)["next"] == "06-parts"
    assert read(out / "edits.json") == [{"part": "head", "cells": [[39, 31]]}, *moves]
    assert split.run(new_char, recut=True) in (0, 1)


@pytest.mark.parametrize("edits", [{"moves": []}, {"moves": [{"part": "nobody", "cells": [[1, 1]]}]},
                                   {"moves": [{"part": "head", "cells": [[1, 1]]}], "part": "head"}])
def test_unreadable_moves_stop_before_anything_moves(new_char, fake_aseprite, edits):
    parts_ready(new_char)
    before = (new_char / "06-parts" / "rig.json").read_bytes()
    decision(new_char, "06-parts", "fix", edits)
    assert "앱에서 다시 요청" in status.prepare(new_char)["stop"]
    assert (new_char / "06-parts" / "rig.json").read_bytes() == before


def joined_skeleton(d, name, into):
    """What the app writes after 조각 합치기 (review.ts joinSidePart): the bone's part goes into the part next to it."""
    sk = read(d / "skeleton.json")
    leaving = next(s for s in sk["slots"] if name in s["bones"])
    sk["slots"] = [{**s, "bones": s["bones"] + leaving["bones"]} if s["part"] == into else s for s in sk["slots"] if s is not leaving]
    sk["bones"] = [{**b, "part": into} if b["name"] in leaving["bones"] else b for b in sk["bones"]]
    status.write_json_atomic(d / "skeleton.json", sk)


def test_parts_joined_on_the_joint_stage_after_the_parts_were_cut_are_cut_as_one(new_char, fake_aseprite):
    """관절로 돌아가기: while the parts wait for review, a joint fix (here only 조각 합치기) sends both back."""
    parts_ready(new_char)
    joined_skeleton(new_char, "arm_near_lo", "arm_near_up")
    fix = decision(new_char, "05-joints", "fix", {"joints": {}, "bones": [{"op": "join", "name": "arm_near_lo", "into": "arm_near_up"}]})
    prepared = status.prepare(new_char)
    assert prepared["next"] == "05-joints" and prepared["fixes"] == [fix]
    assert status.read_status(new_char)["steps"]["06-parts"]["state"] == "pending"
    assert split.run(new_char, joints=True) == 0
    status.finish(new_char, "05-joints", "needs_review")
    decision(new_char, "05-joints", "confirm")
    assert status.prepare(new_char)["next"] == "06-parts"
    split.run(new_char, recut=True)
    slots = [s for s in read(new_char / "06-parts" / "rig.json")["slots"] if s["part"]]
    assert "arm_near_lo" not in [s["part"] for s in slots]
    assert "arm_near_lo" in next(s for s in slots if s["part"] == "arm_near_up")["bones"]
    assert len(slots) == 12


def test_a_joined_part_missing_from_the_skeleton_stops_the_run(new_char, fake_aseprite):
    parts_ready(new_char)
    decision(new_char, "05-joints", "fix", {"joints": {}, "bones": [{"op": "join", "name": "arm_near_lo", "into": "arm_near_up"}]})
    assert "skeleton.json" in status.prepare(new_char)["stop"]


def test_joint_changes_missing_from_the_skeleton_stop_the_run(new_char):
    joints_ready(new_char)
    decision(new_char, "05-joints", "fix", {"joints": {}, "bones": [{"op": "remove", "name": "weapon"}]})
    assert "skeleton.json" in status.prepare(new_char)["stop"]
