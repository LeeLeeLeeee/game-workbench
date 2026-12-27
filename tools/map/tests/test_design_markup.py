import pytest

import design_markup
import status
from conftest import write
from step_state import json_bytes


@pytest.fixture
def markup(room, room_design):
    candidate = room_design.relative_to(room).as_posix()
    png = room_design.read_bytes()
    digest = design_markup.digest(png)
    record = {
        "version": 1, "id": "m1", "revision": 1, "maskSha256": digest,
        "source": {"kind": "design", "attempt": 1, "file": candidate, "sha256": digest, "width": 128, "height": 144},
        "marks": [{"mask": "mask-1.png", "maskSha256": digest, "bounds": [1, 0, 2, 1], "text": "길을 넓혀 주세요."}],
    }
    content = json_bytes(record)
    decision = {"id": "d1", "step": "01-design", "kind": "redo", "reason": "길 폭", "choice": None,
                "markup": {"id": "m1", "revision": 1, "attempt": 1, "sha256": design_markup.digest(content)}}
    write(room / "decisions.json", {"version": 1, "char": room.name, "decisions": [decision]})
    return decision, {"markup.json": content, "source.png": png, "mask.png": png, "mask-1.png": png}


def test_room_does_not_archive_a_candidate_for_an_unsupported_markup_request(room, room_design, markup):
    write(room_design.with_suffix(".json"), {"sideLayout": {"solid": [[0, 7, 7, 8]]}})
    status.finish(room, "01-design", "needs_review", candidates=[room_design.relative_to(room).as_posix()])
    before = room_design.read_bytes()
    state = (room / "status.json").read_bytes()
    result = status.prepare(room)
    assert result["next"] is None and "보낸 표시의 시도나 단계" in result["stop"]
    assert room_design.read_bytes() == before
    assert (room / "status.json").read_bytes() == state
    assert not room_design.with_name("_attempt-1").exists()


@pytest.mark.parametrize("damaged", ["source.png", "mask.png", "mask-1.png", "markup.json"])
def test_room_verifies_carried_markup_before_using_it(room, markup, damaged):
    decision, files = markup
    design_markup.carry(room, files)
    progress = status.read_status(room)
    progress["steps"]["01-design"].update(attempt=2, handled=[decision["id"]])
    status.save(room, progress)
    prepared = status.prepare(room)
    assert prepared["attempt"] == 2
    assert prepared["markup"]["marks"] == [{"number": 1, "bounds": [1, 0, 2, 1], "text": "길을 넓혀 주세요."}]
    (room / "01-design/.markup/input" / damaged).write_bytes(b"changed")
    stopped = status.prepare(room)
    assert stopped["next"] is None and "보낸 디자인 표시를 읽을 수 없습니다" in stopped["stop"]
