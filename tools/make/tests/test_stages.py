"""Manifest-driven joints/parts, local fixes and a locked base; legacy folders remain readable."""
import numpy as np
import pytest
from PIL import Image

import split
import status
from conftest import read
from test_pipeline import design


@pytest.fixture
def new_char(char_dir):
    manifest = read(char_dir / "requests" / "manifest.json")
    manifest["steps"] = manifest["steps"][:4] + [
        {"id": step, "file": f"requests/{step}.md", "gate": True, "outDir": step}
        for step in ("05-joints", "06-parts")]
    status.write_json_atomic(char_dir / "requests" / "manifest.json", manifest)
    return char_dir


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
    monkeypatch.setattr(split, "aseprite", export)


def parts_ready(d):
    joints_ready(d)
    decision(d, "05-joints", "confirm")
    assert status.prepare(d)["next"] == "06-parts"
    split.run(d)
    status.finish(d, "06-parts", "needs_review", [{"file": "06-parts/rig.json", "label": "부위"}])


def test_manifest_drives_new_order(new_char):
    assert status.prepare(new_char)["next"] == "01-design"
    assert list(status.read_status(new_char)["steps"]) == list(status.STEP_IDS)
    progress = status.read_status(new_char)
    progress["steps"] = dict(reversed(list(progress["steps"].items())))
    status.save(new_char, progress)
    assert list(status.load(new_char)[3]["steps"]) == list(status.STEP_IDS)


@pytest.mark.parametrize("kind", ["empty", "duplicate", "reversed", "incomplete", "mixed"])
def test_invalid_manifest_order_stops_before_creating_status(new_char, kind):
    path = new_char / "requests" / "manifest.json"
    manifest = read(path)
    steps = manifest["steps"]
    manifest["steps"] = {"empty": [], "duplicate": [*steps, steps[0]], "reversed": list(reversed(steps)),
                         "incomplete": steps[:4], "mixed": [*steps[:4], {**steps[4], "id": "05-split"}, steps[5]]}[kind]
    status.write_json_atomic(path, manifest)
    assert "단계 목록" in status.prepare(new_char)["stop"]
    assert not (new_char / "status.json").exists()


def test_legacy_five_step_proposal_stays_in_split(char_dir):
    base_ready(char_dir)
    before = base_hashes(char_dir)
    assert status.prepare(char_dir)["next"] == "05-split"
    assert list(status.read_status(char_dir)["steps"])[-1] == "05-split"
    assert split.run(char_dir, proposal=True) == 0
    assert split.run(char_dir, joints=True) == 0
    assert (char_dir / "05-split" / "fit.json").exists()
    assert (char_dir / "05-split" / "review" / "joints-8x.png").exists()
    assert not (char_dir / "05-joints").exists()
    assert base_hashes(char_dir) == before


def test_joints_review_is_eight_times_base_and_keeps_fit(new_char):
    joints_ready(new_char)
    before = base_hashes(new_char)
    fit = new_char / "05-joints" / "fit.json"
    original = fit.read_bytes()
    assert split.run(new_char, proposal=True) == 0
    assert fit.read_bytes() == original
    w, h = read(new_char / "skeleton.json")["canvas"]
    assert Image.open(new_char / "05-joints" / "review" / "joints-8x.png").size == (w * 8, h * 8)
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


@pytest.mark.parametrize("severity, reason, allowed", [("fail", "", False), ("fail", "   ", False),
                                                      ("fail", "의도한 틈", True), ("warning", "", True),
                                                      (None, "", True)])
def test_connection_failure_needs_fix_or_reason(new_char, fake_aseprite, severity, reason, allowed):
    parts_ready(new_char)
    progress = status.read_status(new_char)
    check = {"id": "joints", "ok": severity == "warning", "detail": "연결"}
    if severity is not None:
        check["severity"] = severity
    progress["steps"]["06-parts"]["checks"] = [check]
    status.save(new_char, progress)
    dec = decision(new_char, "06-parts", "confirm")
    dec["reason"] = reason
    status.write_json_atomic(new_char / "decisions.json", {"version": 1, "char": new_char.name, "decisions": [
        *read(new_char / "decisions.json")["decisions"][:-1], dec]})
    prepared = status.prepare(new_char)
    record = status.read_status(new_char)["steps"]["06-parts"]
    assert (record["state"] == "done") == allowed
    assert (dec["id"] in record["handled"]) == allowed
    if not allowed:
        assert "그대로 확정할 이유" in prepared["stop"]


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
        status.apply_decisions(new_char, status.read_status(new_char), [{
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
