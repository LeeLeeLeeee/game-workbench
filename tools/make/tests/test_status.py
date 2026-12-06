"""status.py: read order and stops, atomic writes of agent fields only, decisions, round trip (§5-2)."""
import json
import re
import shutil

import pytest
from PIL import Image

import decisions as make_decisions
import status
from conftest import FIXTURE, REPO, decide, read

NOW = "2026-11-03T05:10:00.000Z"
APP_FILES = ("spec.json", "skeleton.json", "requests/manifest.json", "requests/01-design.md")


def snapshot(d):
    return {f: (d / f).read_bytes() for f in APP_FILES}


def test_first_prepare_writes_every_step_pending(char_dir):
    out = status.prepare(char_dir, now=NOW)
    assert out == {"next": "01-design", "attempt": 1, "reasons": [], "stop": None, "handled": []}
    st = status.read_status(char_dir)
    assert st["manifestSha256"] == status.sha256(char_dir / "requests" / "manifest.json")
    assert st["updatedAt"] == NOW
    assert all(r == status.blank_record() for r in st["steps"].values())


def save_sketch(d):
    path = d / "sketch-ref.png"
    path.write_bytes(b"saved sketch")
    digest = status.sha256(path)
    spec = read(d / "spec.json")
    spec["sketchSha256"] = digest
    status.write_json_atomic(d / "spec.json", spec)
    manifest = read(d / "requests/manifest.json")
    manifest.update(sketchRefSha256=digest, specSha256=status.sha256(d / "spec.json"))
    status.write_json_atomic(d / "requests/manifest.json", manifest)
    return path


@pytest.mark.parametrize("problem", ["missing", "changed", "link"])
def test_design_stops_before_start_if_saved_sketch_cannot_be_verified(char_dir, problem):
    sketch = save_sketch(char_dir)
    if problem == "missing":
        sketch.unlink()
    elif problem == "changed":
        sketch.write_bytes(b"edited sketch")
    else:
        other = sketch.with_name("other.png")
        sketch.rename(other)
        sketch.symlink_to(other)
    out = status.prepare(char_dir, now=NOW)
    assert out["next"] is None and "요청을 다시 저장" in out["stop"]
    assert not (char_dir / "status.json").exists()


def test_design_stops_after_start_and_names_the_snapshot_to_restore(char_dir):
    sketch = save_sketch(char_dir)
    assert status.prepare(char_dir, now=NOW)["next"] == "01-design"
    status.start(char_dir, "01-design", now=NOW)
    before = (char_dir / "status.json").read_bytes()
    sketch.unlink()
    out = status.prepare(char_dir, now=NOW)
    assert out["next"] is None
    assert "sketchRefSha256" in out["stop"] and "sketch-ref.png" in out["stop"]
    assert "요청을 다시 저장" not in out["stop"]
    assert (char_dir / "status.json").read_bytes() == before


def test_design_verifies_sketch_but_pixel_uses_only_selected_design(char_dir):
    sketch = save_sketch(char_dir)
    assert status.prepare(char_dir, now=NOW)["next"] == "01-design"
    status.start(char_dir, "01-design", now=NOW)
    design = char_dir / "01-design/design-v1.png"
    design.parent.mkdir()
    design.write_bytes(b"candidate")
    status.finish(char_dir, "01-design", "done", [{"file": "01-design/design-v1.png", "label": "디자인"}], now=NOW)
    sketch.unlink()
    progress = status.read_status(char_dir)
    assert status.prepare(char_dir, now=NOW)["next"] == "02-pixel"
    assert "01-design/design-v1.png" in status.input_files(progress, "02-pixel", char_dir)
    assert "sketch-ref.png" not in status.input_files(progress, "02-pixel", char_dir)


def test_one_step_room_prepares_and_finishes_without_a_design(tmp_path, capsys):
    d = tmp_path / "new_room"
    (d / "requests").mkdir(parents=True)
    status.write_json_atomic(d / "spec.json", {"version": 1, "kind": "map", "map": {
        "size": [8, 9], "tileSize": 16, "view": "quarter", "tilesets": [], "props": [], "description": ""
    }})
    status.write_json_atomic(d / "requests/manifest.json", {
        "version": 1, "char": "new_room", "specSha256": status.sha256(d / "spec.json"), "view": "quarter",
        "steps": [{"id": "05-map", "file": "requests/05-map.md", "outDir": "05-map", "gate": False}]
    })
    assert status.main(["prepare", str(d)]) == 0
    out = json.loads(capsys.readouterr().out)
    assert (out["next"], out["stop"]) == ("05-map", None)

    status.start(d, "05-map", now=NOW)
    status.finish(d, "05-map", "done", now=NOW)
    rec = status.read_status(d)["steps"]["05-map"]
    assert rec["state"] == "done"
    assert "inputs" not in rec


def test_round_trip_keeps_app_files_and_writes_like_the_app(char_dir):
    before = snapshot(char_dir)
    status.prepare(char_dir, now=NOW)
    status.start(char_dir, "01-design", now="2026-11-03T05:11:00.000Z")
    assert status.read_status(char_dir)["steps"]["01-design"]["state"] == "running"
    (char_dir / "01-design").mkdir()
    (char_dir / "01-design" / "design-v1.png").write_bytes(b"")
    status.finish(char_dir, "01-design", "done", [{"file": "01-design/design-v1.png", "label": "디자인"}],
                  checks=[{"id": "x", "ok": True, "detail": "y"}], now="2026-11-03T05:12:00.000Z")
    text = (char_dir / "status.json").read_text(encoding="utf-8")
    st = json.loads(text)
    rec = st["steps"]["01-design"]
    assert (rec["state"], rec["startedAt"], rec["endedAt"]) == ("done", "2026-11-03T05:11:00.000Z", "2026-11-03T05:12:00.000Z")
    assert rec["outputs"] == [{"file": "01-design/design-v1.png", "label": "디자인"}]
    assert text == json.dumps(st, ensure_ascii=False, indent=2) + "\n", "writeJsonAtomic's bytes"
    assert snapshot(char_dir) == before
    assert sorted(p.name for p in char_dir.iterdir()) == ["01-design", "requests", "skeleton.json", "spec.json", "status.json"]
    assert status.prepare(char_dir)["next"] == "02-pixel"


def test_finish_refuses_before_the_files_exist(char_dir):
    status.prepare(char_dir, now=NOW)
    with pytest.raises(FileNotFoundError):
        status.finish(char_dir, "01-design", "done", [{"file": "01-design/design-v1.png", "label": "디자인"}])
    with pytest.raises(ValueError):
        status.finish(char_dir, "01-design", "pending")


def test_a_changed_spec_stops_before_anything(char_dir):
    spec = read(char_dir / "spec.json")
    spec["criteria"]["description"] += " changed"
    (char_dir / "spec.json").write_text(json.dumps(spec, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    out = status.prepare(char_dir)
    assert out["next"] is None and "다시 저장합니다" in out["stop"]
    assert not (char_dir / "status.json").exists()


def test_character_view_change_requires_new_requests_only_before_starting(char_dir):
    game = char_dir.parent / "_game.json"
    status.write_json_atomic(game, {"version": 1, "view": "quarter", "tileSize": 24})
    assert "시점이 바뀌었습니다" in status.prepare(char_dir)["stop"]
    assert not (char_dir / "status.json").exists()
    status.write_json_atomic(game, {"version": 1, "view": "top-down"})
    assert status.prepare(char_dir)["next"] == "01-design"
    status.write_json_atomic(game, {"version": 1, "view": "quarter", "tileSize": 24})
    assert status.prepare(char_dir)["next"] == "01-design"


def test_no_manifest_and_newer_formats_stop(char_dir, tmp_path):
    empty = tmp_path / "empty"
    empty.mkdir()
    assert "요청 저장" in status.prepare(empty)["stop"]
    m = read(char_dir / "requests" / "manifest.json")
    status.write_json_atomic(char_dir / "decisions.json", {"version": 2, "char": "goblin_sword", "decisions": []})
    assert "모르는 형식" in status.prepare(char_dir)["stop"]
    assert m == read(char_dir / "requests" / "manifest.json")


def test_status_from_another_manifest_stops(char_dir):
    st = read(FIXTURE / "status.gate1.json")
    st["manifestSha256"] = "0" * 64
    status.write_json_atomic(char_dir / "status.json", st)
    assert "다른 요청" in status.prepare(char_dir)["stop"]


def test_running_step_is_taken_as_interrupted(char_dir):
    status.prepare(char_dir, now=NOW)
    status.start(char_dir, "01-design")
    out = status.prepare(char_dir, now=NOW)
    assert out["next"] == "01-design" and status.read_status(char_dir)["steps"]["01-design"]["state"] == "pending"


def test_gates_and_failures_stop_the_run(char_dir):
    for name, words in (("status.gate1.json", "확인을 기다립니다"), ("status.04-failed.json", "실패했습니다"),
                        ("status.done.json", "모든 단계가 끝났습니다")):
        shutil.copy(FIXTURE / name, char_dir / "status.json")
        decide(char_dir, 4 if name == "status.done.json" else 1 if name == "status.gate1.json" else 2)
        out = status.prepare(char_dir)
        assert out["next"] is None and words in out["stop"], name


@pytest.mark.parametrize("name,count,label", [("01-pick", 0, "디자인"), ("gate1", 1, "픽셀 그림"), ("gate2", 3, "픽셀 그림")])
def test_review_stop_works_for_both_agents(char_dir, name, count, label):
    shutil.copy(FIXTURE / f"status.{name}.json", char_dir / "status.json")
    decide(char_dir, count)
    out = status.prepare(char_dir)
    assert out["next"] is None
    assert label in out["stop"]
    if name != "01-pick":
        # 04 is the last step of a character without parts: its confirm goes into the game, no next step follows.
        assert "마지막 확인 지점이라 확정하면 앱이 게임에 넣습니다" in out["stop"]
        assert "이어집니다" not in out["stop"]
    else:
        assert "앱에서 확정하거나 후보를 고르세요" in out["stop"]
        assert "앱 설정에 따라 저절로 이어지거나 '실행'을 눌러 이어집니다" in out["stop"]
    assert not re.search(r"\b0[1-5]\b|\.png|\.json|RUNBOOK", out["stop"])


def test_with_parts_the_pixel_confirm_is_not_the_last(new_char):
    status.prepare(new_char, now=NOW)
    for step in ("01-design", "02-pixel", "03-clean"):
        status.finish(new_char, step, "done", now=NOW)
    status.finish(new_char, "04-touch", "needs_review", now=NOW)
    out = status.prepare(new_char, now=NOW)
    assert "픽셀 그림" in out["stop"] and "이어집니다" in out["stop"] and "마지막" not in out["stop"]


def test_a_character_without_parts_is_done_after_the_pixel_confirm(char_dir):
    shutil.copy(FIXTURE / "status.gate2.json", char_dir / "status.json")
    decide(char_dir, 4)                                # d4: confirm 04
    out = status.prepare(char_dir, now=NOW)
    assert (out["next"], out["handled"]) == (None, ["d4"]) and "모든 단계가 끝났습니다" in out["stop"]
    assert list(status.read_status(char_dir)["steps"]) == list(status.KIND_STEPS["character"][0][:4])
    assert all(r["state"] == "done" for r in status.read_status(char_dir)["steps"].values())


def test_redo_archives_results_and_reopens_later_steps(char_dir):
    """A 픽셀 그림 redo of 02 (a size or tool failure): 02 runs again with the same picked design, 03 and 04 start over."""
    st = read(FIXTURE / "status.gate2.json")
    status.write_json_atomic(char_dir / "status.json", st)
    for f in ("02-pixel/pixel.png", "04-touch/base.png", "04-touch/patches.json"):
        (char_dir / f).parent.mkdir(parents=True, exist_ok=True)
        (char_dir / f).write_bytes(f.encode())
    dec = read(FIXTURE / "decisions.json")
    dec["decisions"] = dec["decisions"][:3] + [{"id": "d4", "step": "02-pixel", "kind": "redo", "reason": "같은 디자인으로 다시",
                                                "choice": None, "at": "2026-11-03T07:00:00.000Z"}]
    status.write_json_atomic(char_dir / "decisions.json", dec)
    out = status.prepare(char_dir, now=NOW)
    steps = status.read_status(char_dir)["steps"]
    assert out == {"next": "02-pixel", "attempt": 2, "reasons": ["같은 디자인으로 다시"], "stop": None, "handled": ["d4"]}
    assert [(steps[s]["state"], steps[s]["attempt"]) for s in ("02-pixel", "03-clean", "04-touch")] == \
        [("pending", 2), ("pending", 2), ("pending", 4)]
    assert steps["04-touch"]["handled"] == ["d2", "d3"] and steps["01-design"] == st["steps"]["01-design"]
    assert (char_dir / "02-pixel" / "_attempt-1" / "pixel.png").read_bytes() == b"02-pixel/pixel.png"
    assert (char_dir / "04-touch" / "_attempt-3" / "base.png").read_bytes() == b"04-touch/base.png"
    assert not (char_dir / "04-touch" / "base.png").exists()


@pytest.mark.parametrize("step", ["04-touch", "06-parts"])
@pytest.mark.parametrize("spec", [{}, {"kind": "character"}])
def test_character_archives_recorded_inputs_not_modified_current_inputs(new_char, step, spec):
    status.prepare(new_char, now=NOW)
    for name in status.STEP_INPUTS[step]:
        path = new_char / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("confirmed")
    out = new_char / step / "result.png"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(b"result")
    status.finish(new_char, step, "done", outputs=[{"file": f"{step}/result.png", "label": "result"}], now=NOW)
    record = status.read_status(new_char)["steps"][step]
    assert record["inputs"]
    (new_char / status.STEP_INPUTS[step][0]).write_text("changed")
    make_decisions.archive(new_char, step, record, spec)
    archive = new_char / step / "_attempt-1"
    assert read(archive / "_attempt-character-inputs.json") == {"version": 1, "inputs": record["inputs"]}
    assert (archive / "result.png").read_bytes() == b"result"


@pytest.mark.parametrize("conflict", ["base.aseprite", "_attempt-character-inputs.json"])
def test_redo_stops_before_overwriting_a_character_attempt(new_char, conflict):
    status.prepare(new_char, now=NOW)
    step = "04-touch"
    out = new_char / step
    attempt = out / "_attempt-1"
    attempt.mkdir(parents=True)
    (attempt / conflict).write_bytes(b"saved")
    (out / "base.aseprite").write_bytes(b"current")
    (out / "base.png").write_bytes(b"current PNG")
    record = status.read_status(new_char)["steps"][step]
    record["inputs"] = {"03-clean/clean.png": "old"}
    with pytest.raises(status.Stop, match=conflict):
        make_decisions.archive(new_char, step, record, {})
    assert (attempt / conflict).read_bytes() == b"saved"
    assert (out / "base.aseprite").read_bytes() == b"current"
    assert (out / "base.png").read_bytes() == b"current PNG"


def test_finish_records_the_picked_design_as_the_02_input(char_dir):
    shutil.copy(FIXTURE / "status.01-pick.json", char_dir / "status.json")
    decide(char_dir, 1)
    status.prepare(char_dir, now=NOW)
    (char_dir / "01-design").mkdir()
    (char_dir / "01-design" / "design-v2.png").write_bytes(b"picked")
    status.start(char_dir, "02-pixel")
    assert "inputs" not in status.read_status(char_dir)["steps"]["02-pixel"]
    status.finish(char_dir, "02-pixel", "failed", message="x")
    rec = status.read_status(char_dir)["steps"]["02-pixel"]
    assert rec["inputs"] == {"01-design/design-v2.png": status.sha256(char_dir / "01-design" / "design-v2.png")}


def test_a_changed_input_stops_until_the_step_is_redone(char_dir):
    """The real run: 03's code changed and clean.png with it after 04 was made from it (§5-2, asset-rules §2-8)."""
    shutil.copy(FIXTURE / "status.gate1.json", char_dir / "status.json")
    decide(char_dir, 1)
    (char_dir / "03-clean").mkdir()
    (char_dir / "03-clean" / "clean.png").write_bytes(b"v1")
    status.finish(char_dir, "04-touch", "needs_review", now=NOW)
    clean_sha = status.sha256(char_dir / "03-clean" / "clean.png")
    assert status.read_status(char_dir)["steps"]["04-touch"]["inputs"] == {"03-clean/clean.png": clean_sha}
    assert "확인을 기다립니다" in status.prepare(char_dir)["stop"]

    (char_dir / "03-clean" / "clean.png").write_bytes(b"v2")
    out = status.prepare(char_dir, now=NOW)
    assert out["next"] is None and "픽셀 그림" in out["stop"] and "'다시 요청'" in out["stop"]
    assert not re.search(r"\b0[1-5]\b|\.png|\.json", out["stop"])
    status.prepare(char_dir, now=NOW)
    rec = status.read_status(char_dir)["steps"]["04-touch"]
    assert [c for c in rec["checks"] if c["id"] == "inputs"] == [
        {"id": "inputs", "ok": False, "detail": "끝난 뒤 바뀐 입력: 03-clean/clean.png"}]

    decide(char_dir, 2)                                # d2: redo 04
    out = status.prepare(char_dir, now=NOW)
    assert (out["next"], out["stop"]) == ("04-touch", None)
    assert "inputs" not in status.read_status(char_dir)["steps"]["04-touch"]


def test_cli_prepare_prints_json_and_the_step_instructions(char_dir, capsys):
    assert status.main(["prepare", str(char_dir)]) == 0
    printed = capsys.readouterr()
    out = json.loads(printed.out)                      # stdout stays one JSON object (the app parses it)
    assert out["next"] == "01-design" and out["guide"] == "tools/make/steps/01-design.md"
    assert printed.err.strip() == "지침: tools/make/steps/01-design.md"
    shutil.copy(FIXTURE / "status.done.json", char_dir / "status.json")
    decide(char_dir, 4)
    assert status.main(["prepare", str(char_dir)]) == 0
    assert json.loads(capsys.readouterr().out)["next"] is None, "no next step: only the JSON"
    assert [status.guide(s) for s in ("02-pixel", "03-clean", "05-joints")] == [
        "tools/make/steps/02-pixel.md", "tools/make/steps/02-pixel.md", "tools/make/steps/05-joints.md"]


def test_heartbeat_updates_only_the_time_without_consuming_a_decision(char_dir):
    status.prepare(char_dir, now=NOW)
    status.start(char_dir, "01-design", now=NOW)
    decide(char_dir, 1)
    before = status.read_status(char_dir)
    app_files = snapshot(char_dir)
    decisions = (char_dir / "decisions.json").read_bytes()
    later = "2026-11-03T05:20:00.000Z"
    status.heartbeat(char_dir, now=later)
    assert status.read_status(char_dir) == {**before, "updatedAt": later}
    assert snapshot(char_dir) == app_files
    assert (char_dir / "decisions.json").read_bytes() == decisions
    assert not list(char_dir.glob("*/_attempt-*"))
    assert status.main(["heartbeat", str(char_dir)]) == 0
    after = status.read_status(char_dir)
    assert after["updatedAt"] != later
    assert {**after, "updatedAt": later} == {**before, "updatedAt": later}


def test_a_retired_05_split_request_is_refused_in_words(char_dir):
    """The old single 관절·부위 step: a clear refusal before anything is written, never a crash."""
    import split
    m = read(char_dir / "requests" / "manifest.json")
    m["steps"].append({"id": "05-split", "file": "requests/05-split.md", "gate": True, "outDir": "05-split"})
    status.write_json_atomic(char_dir / "requests" / "manifest.json", m)
    out = status.prepare(char_dir)
    assert out["next"] is None and "옛 요청은 더 이상 지원하지 않습니다" in out["stop"]
    assert not (char_dir / "status.json").exists()
    with pytest.raises(SystemExit, match="옛 요청은 더 이상 지원하지 않습니다"):
        split.run(char_dir)
    assert "05-split" not in status.SUPPORTED_STEPS and "05-split" not in status.STEP_RULES


def failed_02(d, **why):
    shutil.copy(FIXTURE / "status.01-pick.json", d / "status.json")
    decide(d, 1)
    status.prepare(d, now=NOW)
    (d / "02-pixel").mkdir()
    (d / "02-pixel" / "diagnosis.md").write_text("# 진단\n", encoding="utf-8")
    status.start(d, "02-pixel", now=NOW)
    status.finish(d, "02-pixel", "failed", message="검사를 통과하지 못했습니다.", now=NOW, **why)
    return status.prepare(d, now=NOW)["stop"]


@pytest.mark.parametrize("cause,target", [(None, "디자인"), ("design", "디자인"), ("size", "픽셀 그림"), ("tool", "픽셀 그림")])
def test_a_failed_02_sends_the_redo_where_its_cause_is(char_dir, cause, target):
    stop = failed_02(char_dir, cause=cause, diagnosis="02-pixel/diagnosis.md" if cause else None)
    assert f"{target}의 '다시 요청'" in stop and "다른 디자인 후보를 골라도 됩니다" in stop
    assert ("같은 디자인으로 다시 만듭니다" in stop) == (target == "픽셀 그림")
    rec = status.read_status(char_dir)["steps"]["02-pixel"]
    assert rec.get("cause") == cause and rec.get("diagnosis") == ("02-pixel/diagnosis.md" if cause else None)
    assert not re.search(r"\b0[1-5]\b|\.png|\.json|\.md", stop)


def test_cause_and_diagnosis_belong_to_a_failed_step(char_dir):
    status.prepare(char_dir, now=NOW)
    status.finish(char_dir, "01-design", "done")
    (char_dir / "02-pixel").mkdir()
    (char_dir / "02-pixel" / "diagnosis.md").write_text("x", encoding="utf-8")
    (char_dir / "02-pixel" / "notes.txt").write_text("x", encoding="utf-8")
    for state, why, error in (("done", {"cause": "size"}, ValueError), ("failed", {"cause": "colour"}, ValueError),
                              ("failed", {"diagnosis": "02-pixel/notes.txt"}, ValueError),
                              ("failed", {"diagnosis": str(char_dir / "02-pixel" / "diagnosis.md")}, ValueError),
                              ("failed", {"diagnosis": "02-pixel/missing.md"}, FileNotFoundError)):
        with pytest.raises(error):
            status.finish(char_dir, "02-pixel", state, **why)
    assert status.main(["finish", str(char_dir), "02-pixel", "failed", "--message", "키가 캔버스와 맞지 않습니다.",
                        "--cause", "size", "--diagnosis", "02-pixel/diagnosis.md"]) == 0
    rec = status.read_status(char_dir)["steps"]["02-pixel"]
    assert (rec["cause"], rec["diagnosis"]) == ("size", "02-pixel/diagnosis.md")
    status.start(char_dir, "02-pixel")
    assert not {"cause", "diagnosis"} & set(status.read_status(char_dir)["steps"]["02-pixel"])


@pytest.mark.parametrize("choice", ["01-design/design-v1.png", "01-design/design-v2.png"])
def test_a_pick_after_a_failed_02_starts_02_again_with_the_choice(char_dir, choice):
    """Another candidate (or the same one) after 02 failed: 02 is archived like a redo and runs again."""
    shutil.copy(FIXTURE / "status.01-pick.json", char_dir / "status.json")
    decide(char_dir, 1)                                # d1: pick design-v2
    status.prepare(char_dir, now=NOW)
    (char_dir / "02-pixel").mkdir()
    (char_dir / "02-pixel" / "pixel.png").write_bytes(b"first try")
    status.finish(char_dir, "02-pixel", "failed", [{"file": "02-pixel/pixel.png", "label": "픽셀 그림"}], message="x",
                  now=NOW, cause="size")
    dec = read(char_dir / "decisions.json")
    dec["decisions"].append({"id": "d2", "step": "01-design", "kind": "pick", "reason": None, "choice": choice,
                             "at": "2026-11-03T06:00:00.000Z"})
    status.write_json_atomic(char_dir / "decisions.json", dec)
    out = status.prepare(char_dir, now=NOW)
    steps = status.read_status(char_dir)["steps"]
    assert (out["next"], out["attempt"], out["handled"]) == ("02-pixel", 2, ["d2"])
    assert steps["01-design"]["outputs"] == [{"file": choice, "label": status.PICK_LABEL}]
    assert steps["01-design"]["handled"] == ["d1", "d2"] and steps["02-pixel"] == status.blank_record(2)
    assert (char_dir / "02-pixel" / "_attempt-1" / "pixel.png").read_bytes() == b"first try"
    assert [steps[s]["attempt"] for s in ("03-clean", "04-touch")] == [1, 1], "pending steps are left as they are"


def test_finishing_a_failed_02_again_annotates_it_and_keeps_what_pixel_stored(char_dir):
    """The agent adds its cause and diagnosis after pixel.py failed 02: checks, outputs (and the message unless given)
    stay; a new run of the step (start) clears the annotation."""
    status.prepare(char_dir, now=NOW)
    status.finish(char_dir, "01-design", "done")
    (char_dir / "02-pixel").mkdir()
    for f in ("pixel.png", "diagnosis.md"):
        (char_dir / "02-pixel" / f).write_bytes(b"x")
    status.start(char_dir, "02-pixel", now=NOW)
    height = {"id": "height", "ok": False, "detail": "키 30px (기준 44px)"}
    status.finish(char_dir, "02-pixel", "failed", [{"file": "02-pixel/pixel.png", "label": "픽셀 그림"}], checks=[height],
                  message="크기 기준과 비율을 확인하세요.", now=NOW, cause="size")
    kept = status.read_status(char_dir)["steps"]["02-pixel"]
    assert status.main(["finish", str(char_dir), "02-pixel", "failed", "--diagnosis", "02-pixel/diagnosis.md"]) == 0
    rec = status.read_status(char_dir)["steps"]["02-pixel"]
    assert {k: rec[k] for k in ("outputs", "checks", "message", "cause")} == {k: kept[k] for k in ("outputs", "checks", "message", "cause")}
    assert rec["diagnosis"] == "02-pixel/diagnosis.md"
    assert status.main(["finish", str(char_dir), "02-pixel", "failed", "--message", "뼈대 배치 규칙 문제입니다.",
                        "--cause", "tool"]) == 0
    rec = status.read_status(char_dir)["steps"]["02-pixel"]
    assert (rec["message"], rec["cause"], rec["diagnosis"], rec["checks"], rec["outputs"]) == \
        ("뼈대 배치 규칙 문제입니다.", "tool", "02-pixel/diagnosis.md", [height], kept["outputs"])
    status.start(char_dir, "02-pixel", now=NOW)
    status.finish(char_dir, "02-pixel", "failed", message="x", now=NOW)
    rec = status.read_status(char_dir)["steps"]["02-pixel"]
    assert (rec["checks"], rec["outputs"]) == ([], []) and not {"cause", "diagnosis"} & set(rec)


def test_every_step_has_the_instruction_file_prepare_names():
    """tools/make/steps/<step>.md (package D) for each supported step; 03 runs inside 02 and points at 02's file."""
    steps = {sid for orders in status.KIND_STEPS.values() for order in orders for sid in order}
    assert steps == set(status.SUPPORTED_STEPS)
    for sid in steps:
        assert (REPO / status.guide(sid)).is_file(), status.guide(sid)
    assert status.guide("03-clean") == status.guide("02-pixel")


def changed_skeleton(d, decision):
    """As the app's 뼈대 고치기 leaves the folder: spec.json and the manifest saved again, and `decision` (or none)."""
    spec = read(d / "spec.json")
    spec["skeleton"]["bones"][1]["head"][0] += 1
    status.write_json_atomic(d / "spec.json", spec)
    manifest = read(d / "requests" / "manifest.json")
    manifest["specSha256"] = status.sha256(d / "spec.json")
    status.write_json_atomic(d / "requests" / "manifest.json", manifest)
    dec = read(FIXTURE / "decisions.json")
    dec["decisions"] = dec["decisions"][:3] + ([decision(manifest["specSha256"])] if decision else [])
    status.write_json_atomic(d / "decisions.json", dec)


def test_a_skeleton_changed_after_the_start_starts_again_from_the_design(char_dir):
    """뼈대 고치기 (2026-11-22): the redo of the design that names the new spec.json takes the requests saved again."""
    st = read(FIXTURE / "status.gate2.json")
    status.write_json_atomic(char_dir / "status.json", st)
    (char_dir / "02-pixel").mkdir()
    (char_dir / "02-pixel" / "pixel.png").write_bytes(b"old")

    changed_skeleton(char_dir, None)
    assert "다른 요청" in status.prepare(char_dir)["stop"], "requests saved again without the decision stay refused"
    changed_skeleton(char_dir, lambda sha: {"id": "d4", "step": "01-design", "kind": "redo", "reason": "뼈대를 고쳤습니다.",
                                            "choice": None, "at": "2026-11-22T07:00:00.000Z", "skeletonChange": {"specSha256": "0" * 64}})
    assert "다른 요청" in status.prepare(char_dir)["stop"], "a decision for another spec.json does not vouch for these"

    changed_skeleton(char_dir, lambda sha: {"id": "d4", "step": "01-design", "kind": "redo", "reason": "뼈대를 고쳤습니다.",
                                            "choice": None, "at": "2026-11-22T07:00:00.000Z", "skeletonChange": {"specSha256": sha}})
    out = status.prepare(char_dir, now=NOW)
    after = status.read_status(char_dir)
    assert out["next"] == "01-design" and out["handled"] == ["d4"] and out["reasons"] == ["뼈대를 고쳤습니다."]
    assert after["manifestSha256"] == status.sha256(char_dir / "requests" / "manifest.json")
    assert all(rec["state"] == "pending" for rec in after["steps"].values())
    assert (char_dir / "02-pixel" / "_attempt-1" / "pixel.png").read_bytes() == b"old"
    assert status.prepare(char_dir, now=NOW)["next"] == "01-design", "handled: the next prepare reads the saved status"


def test_quarter_tile_size_requires_new_requests_only_before_starting(char_dir):
    game = char_dir.parent / "_game.json"
    manifest_path = char_dir / "requests" / "manifest.json"
    manifest = dict(read(manifest_path), view="quarter")
    status.write_json_atomic(game, {"version": 1, "view": "quarter", "tileSize": 64})
    status.write_json_atomic(manifest_path, manifest)
    assert "한 칸 크기" in status.prepare(char_dir)["stop"]
    status.write_json_atomic(manifest_path, dict(manifest, tileSize=24))
    assert "한 칸 크기" in status.prepare(char_dir)["stop"]
    assert not (char_dir / "status.json").exists()
    status.write_json_atomic(manifest_path, dict(manifest, tileSize=64))
    assert status.prepare(char_dir)["next"] == "01-design"
    status.write_json_atomic(game, {"version": 1, "view": "quarter", "tileSize": 24})
    assert status.prepare(char_dir)["next"] == "01-design"


@pytest.mark.parametrize(("step", "state"), [("01-design", "done"), ("04-touch", "pending")])
def test_start_refuses_confirmed_and_out_of_order_steps(char_dir, step, state):
    status.prepare(char_dir, now=NOW)
    if state == "done":
        status.finish(char_dir, step, state, now=NOW)
    original = (char_dir / "status.json").read_bytes()

    with pytest.raises(status.Stop):
        status.start(char_dir, step, now=NOW)
    assert (char_dir / "status.json").read_bytes() == original


def test_upstream_redo_archives_pending_touch_work(char_dir):
    st = read(FIXTURE / "status.gate2.json")
    st["steps"]["04-touch"].update(state="pending", outputs=[])
    status.write_json_atomic(char_dir / "status.json", st)
    out = char_dir / "04-touch"
    out.mkdir(exist_ok=True)
    (out / "base.aseprite").write_bytes(b"hand edits")
    dec = read(FIXTURE / "decisions.json")
    dec["decisions"] = dec["decisions"][:3]
    status.write_json_atomic(char_dir / "decisions.json", dec)
    dec["decisions"].append({"id": "d4", "step": "02-pixel", "kind": "redo", "reason": "다시", "choice": None, "at": NOW})
    status.write_json_atomic(char_dir / "decisions.json", dec)

    assert status.prepare(char_dir, now=NOW)["handled"] == ["d4"]
    assert (out / "_attempt-3/base.aseprite").read_bytes() == b"hand edits"
    assert not (out / "base.aseprite").exists()


def test_redo_checks_later_archive_targets_before_moving_any_file(char_dir):
    st = read(FIXTURE / "status.gate2.json")
    status.write_json_atomic(char_dir / "status.json", st)
    pixel = char_dir / "02-pixel/pixel.png"
    touch = char_dir / "04-touch/base.aseprite"
    archived = touch.parent / "_attempt-3" / touch.name
    for file in (pixel, touch, archived):
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_bytes(str(file).encode())
    dec = read(FIXTURE / "decisions.json")
    dec["decisions"] = dec["decisions"][:3]
    status.write_json_atomic(char_dir / "decisions.json", dec)
    dec["decisions"].append({"id": "d4", "step": "02-pixel", "kind": "redo", "reason": "다시", "choice": None, "at": NOW})
    status.write_json_atomic(char_dir / "decisions.json", dec)

    result = status.prepare(char_dir, now=NOW)
    assert result["handled"] == []
    assert archived.name in result["stop"]
    for file in (pixel, touch, archived):
        assert file.read_bytes() == str(file).encode()
    assert status.read_status(char_dir) == st


class TestVisuallyExcludedPick:
    choice = "01-design/design-v3.main.png"
    reason = "망토가 팔을 가립니다."

    def write_pick(self, char_dir, state):
        status.prepare(char_dir, now=NOW)
        picture = char_dir / self.choice
        picture.parent.mkdir()
        Image.new("RGBA", (24, 24), (128, 96, 64, 255)).save(picture)
        sheet = picture.parent / "sheet-v1.png"
        sheet.write_bytes(b"original design sheet")
        status.write_json_atomic(picture.with_suffix(".json"), {"sheet": "01-design/sheet-v1.png",
                                 "sheetSha256": status.sha256(sheet), "mainSha256": status.sha256(picture)})
        status.write_json_atomic(picture.with_suffix(".preview.json"), {"version": 1, "ok": True, "fits": True})
        check = {"id": "visualExclusion", "ok": False, "candidate": self.choice, "detail": self.reason}
        status.write_json_atomic(picture.parent / "checks.json", [check])
        st = status.read_status(char_dir)
        st["steps"]["01-design"].update(state=state, message="이전 실패", cause="design",
                                         diagnosis="01-design/diagnosis.md", checks=[check])
        status.write_json_atomic(char_dir / "status.json", st)
        decide(char_dir, 1)
        decisions_file = char_dir / "decisions.json"
        decisions = read(decisions_file)
        decisions["decisions"][0].update(choice=self.choice, reason=self.reason, fromRejected=True)
        status.write_json_atomic(decisions_file, decisions)
        return picture, st

    @pytest.mark.parametrize("state", ["failed", "needs_review"])
    def test_hands_the_current_crop_to_pixel_without_archiving(self, char_dir, state):
        picture, before = self.write_pick(char_dir, state)
        decisions = (char_dir / "decisions.json").read_bytes()
        original_crop = picture.read_bytes()
        out = status.prepare(char_dir, now=NOW)
        after = status.read_status(char_dir)
        design = after["steps"]["01-design"]
        assert out["next"] == "02-pixel" and out["handled"] == ["d1"]
        assert design["state"] == "done" and design["message"] is None
        assert "cause" not in design and "diagnosis" not in design
        assert design["checks"] == before["steps"]["01-design"]["checks"]
        assert status.input_files(after, "02-pixel", char_dir) == [
            self.choice, "01-design/design-v3.main.json", "01-design/sheet-v1.png"]
        assert (char_dir / "decisions.json").read_bytes() == decisions
        assert picture.read_bytes() == original_crop
        assert not list(picture.parent.glob("_attempt-*"))

    @pytest.mark.parametrize("change", ["missing crop", "failed preview", "new reason", "pixel started"])
    def test_consumes_only_the_decision_when_inputs_are_stale(self, char_dir, change):
        picture, before = self.write_pick(char_dir, "failed")
        if change == "missing crop":
            picture.unlink()
        elif change == "failed preview":
            status.write_json_atomic(picture.with_suffix(".preview.json"), {"version": 1, "ok": False, "fits": True})
        elif change == "new reason":
            checks_file = picture.parent / "checks.json"
            check, = read(checks_file)
            status.write_json_atomic(checks_file, [dict(check, detail="다른 이유")])
        else:
            before["steps"]["02-pixel"]["startedAt"] = NOW
            status.write_json_atomic(char_dir / "status.json", before)
        out = status.prepare(char_dir, now=NOW)
        after = status.read_status(char_dir)
        assert out["next"] is None and out["handled"] == ["d1"]
        assert any("다시 확인" in note for note in out["notes"])
        before["steps"]["01-design"]["handled"].append("d1")
        assert after["steps"] == before["steps"]
        assert not list(picture.parent.glob("_attempt-*"))


class TestFailedPartsReview:
    def test_finish_records_pictures_and_checks_until_redo(self, new_char):
        step = "06-parts"
        status.prepare(new_char, now=NOW)
        current = status.read_status(new_char)
        for earlier in list(current["steps"])[:5]:
            current["steps"][earlier]["state"] = "done"
        status.write_json_atomic(new_char / "status.json", current)
        status.start(new_char, step, now=NOW)
        outputs = [{"file": f"{step}/{file}", "label": label} for file, label in [
            ("recompose.png", "다시 합친 그림"),
            ("review/parts-sheet.png", "부위 하나씩"),
            ("review/order.png", "겹침 순서"),
        ]]
        for output in outputs:
            path = new_char / output["file"]
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b"picture")
        checks = [{"id": "crumbs", "ok": False, "detail": "부스러기 1칸"}]
        checks_path = new_char / step / "checks.json"
        status.write_json_atomic(checks_path, checks)

        args = ["finish", str(new_char), step, "failed", "--cause", "tool",
                "--message", "검사를 통과하지 못했습니다.", "--checks", str(checks_path)]
        for output in outputs:
            args.extend(["--output", output["file"], output["label"]])
        assert status.main(args) == 0
        failed = status.read_status(new_char)["steps"][step]
        assert (failed["state"], failed["cause"], failed["outputs"], failed["checks"]) == ("failed", "tool", outputs, checks)

        status.write_json_atomic(new_char / "decisions.json", {"version": 1, "decisions": [
            {"id": "d1", "kind": "redo", "step": step, "choice": None,
             "reason": "몸통 확인", "at": NOW},
        ]})
        assert status.prepare(new_char, now=NOW)["next"] == step
        pending = status.read_status(new_char)["steps"][step]
        assert (pending["state"], pending["attempt"], pending["outputs"], pending["checks"]) == ("pending", 2, [], [])
        archive = new_char / step / "_attempt-1"
        assert read(archive / "checks.json") == checks
        for output in outputs:
            assert (archive / output["file"].removeprefix(f"{step}/")).read_bytes() == b"picture"
