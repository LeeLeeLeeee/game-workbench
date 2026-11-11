"""status.py: read order and stops, atomic writes of agent fields only, decisions, round trip (§5-2)."""
import json
import re
import shutil

import pytest

import status
from conftest import FIXTURE, decide, read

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
        decide(char_dir, 5 if name == "status.done.json" else 1 if name == "status.gate1.json" else 2)
        out = status.prepare(char_dir)
        assert out["next"] is None and words in out["stop"], name


@pytest.mark.parametrize("name,count,label", [("01-pick", 0, "디자인"), ("gate1", 1, "픽셀 그림"), ("gate2", 4, "관절·부위")])
def test_review_stop_works_for_both_agents(char_dir, name, count, label):
    shutil.copy(FIXTURE / f"status.{name}.json", char_dir / "status.json")
    decide(char_dir, count)
    out = status.prepare(char_dir)
    assert out["next"] is None
    assert label in out["stop"]
    assert "앱에서 확정하거나 후보를 고르세요" in out["stop"]
    assert "앱의 '실행하기'에서 Claude Code 또는 Codex 명령을 복사" in out["stop"]
    assert not re.search(r"\b0[1-5]\b|\.png|\.json|RUNBOOK", out["stop"])


def test_redo_archives_results_and_reopens_later_steps(char_dir):
    st = read(FIXTURE / "status.gate2.json")
    status.write_json_atomic(char_dir / "status.json", st)
    for f in ("04-touch/base.png", "04-touch/patches.json", "05-split/recompose.png", "goblin_sword.aseprite"):
        (char_dir / f).parent.mkdir(parents=True, exist_ok=True)
        (char_dir / f).write_bytes(f.encode())
    dec = read(FIXTURE / "decisions.json")
    dec["decisions"] = dec["decisions"][:4] + [{"id": "d5", "step": "04-touch", "kind": "redo", "reason": "칼을 1px 길게",
                                                "choice": None, "at": "2026-11-03T07:00:00.000Z"}]
    status.write_json_atomic(char_dir / "decisions.json", dec)
    out = status.prepare(char_dir, now=NOW)
    steps = status.read_status(char_dir)["steps"]
    assert out == {"next": "04-touch", "attempt": 4, "reasons": [d["reason"] for d in dec["decisions"] if d["kind"] == "redo"],
                   "stop": None, "handled": ["d5"]}
    assert (steps["04-touch"]["state"], steps["04-touch"]["handled"]) == ("pending", ["d2", "d3", "d4", "d5"])
    assert (steps["05-split"]["state"], steps["05-split"]["attempt"]) == ("pending", 2)
    assert (char_dir / "04-touch" / "_attempt-3" / "base.png").read_bytes() == b"04-touch/base.png"
    assert (char_dir / "05-split" / "_attempt-1" / "goblin_sword.aseprite").exists()
    assert not (char_dir / "goblin_sword.aseprite").exists() and not (char_dir / "04-touch" / "base.png").exists()
    assert steps["03-clean"] == st["steps"]["03-clean"]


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


def test_an_aseprite_edit_after_05_stops_until_05_is_redone(char_dir):
    """05 waits for 확정 2; the user fixes the base in 04-touch/base.aseprite: confirming would keep parts cut from the
    old base.png, so prepare stops (05's own input check), and a 05 redo runs again (split.py has touch.py run first)."""
    shutil.copy(FIXTURE / "status.gate2.json", char_dir / "status.json")
    decide(char_dir, 4)
    (char_dir / "04-touch").mkdir()
    (char_dir / "04-touch" / "base.aseprite").write_bytes(b"exported")
    status.write_json_atomic(char_dir / "04-touch" / "touch.json", {"aseprite": status.sha256(char_dir / "04-touch" / "base.aseprite")})
    assert "확인을 기다립니다" in status.prepare(char_dir)["stop"]

    (char_dir / "04-touch" / "base.aseprite").write_bytes(b"edited in Aseprite")
    out = status.prepare(char_dir, now=NOW)
    assert out["next"] is None and "관절·부위" in out["stop"] and "'다시 요청'" in out["stop"]
    assert not re.search(r"\b0[1-5]\b|\.aseprite|\.json", out["stop"])
    rec = status.read_status(char_dir)["steps"]["05-split"]
    assert [c for c in rec["checks"] if c["id"] == "inputs"] == [
        {"id": "inputs", "ok": False, "detail": "끝난 뒤 바뀐 입력: 04-touch/base.aseprite"}]

    dec = read(FIXTURE / "decisions.json")
    dec["decisions"] = dec["decisions"][:4] + [{"id": "d5", "step": "05-split", "kind": "redo", "reason": "Aseprite에서 고침",
                                                "choice": None, "at": "2026-11-03T07:00:00.000Z"}]
    status.write_json_atomic(char_dir / "decisions.json", dec)
    assert status.prepare(char_dir, now=NOW)["next"] == "05-split"


def test_cli_prepare_prints_json(char_dir, capsys):
    assert status.main(["prepare", str(char_dir)]) == 0
    assert json.loads(capsys.readouterr().out)["next"] == "01-design"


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
