import json

import pytest

import status
from conftest import read, write


def test_one_step_room_prepares_and_finishes_without_a_design(room_request, capsys):
    room = room_request(("05-map",))
    assert status.main(["prepare", str(room)]) == 0
    out = json.loads(capsys.readouterr().out)
    assert (out["next"], out["stop"]) == ("05-map", None)
    status.start(room, "05-map")
    status.finish(room, "05-map", "done")
    rec = status.read_status(room)["steps"]["05-map"]
    assert rec["state"] == "done"
    assert "inputs" not in rec


def test_running_room_step_is_taken_as_interrupted(room):
    status.prepare(room)
    status.start(room, "01-design")
    assert status.read_status(room)["steps"]["01-design"]["state"] == "running"
    assert status.prepare(room)["next"] == "01-design"
    assert status.read_status(room)["steps"]["01-design"]["state"] == "pending"


def test_changed_room_spec_stops_before_status_is_written(room):
    spec_path = room / "spec.json"
    spec = read(spec_path)
    spec["map"]["description"] = "changed"
    write(spec_path, spec)
    assert "기준이 바뀌었습니다" in status.prepare(room)["stop"]
    assert not (room / "status.json").exists()


def test_finish_missing_room_output_leaves_status_unchanged(room):
    status.prepare(room)
    state = room / "status.json"
    before = state.read_bytes()
    with pytest.raises(FileNotFoundError, match="design-v1.png"):
        status.finish(room, "01-design", "needs_review", candidates=["01-design/design-v1.png"])
    assert state.read_bytes() == before


def test_side_review_requires_ground_for_every_candidate(room, room_design):
    candidate = room_design.relative_to(room).as_posix()
    meta = room_design.with_suffix(".json")
    for bad in (None, [], [[0, 7, 8, 8]], [[4, 3, 2, 3]]):
        if bad is not None:
            write(meta, {"sideLayout": {"solid": bad}})
        with pytest.raises(status.Stop, match="sideLayout"):
            status.finish(room, "01-design", "needs_review", candidates=[candidate])
    write(meta, {"sideLayout": {"solid": [[0, 7, 7, 8]]}})
    status.finish(room, "01-design", "needs_review", candidates=[candidate])
    assert status.read_status(room)["steps"]["01-design"]["candidates"] == [candidate]
