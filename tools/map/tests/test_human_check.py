import pytest

import human_check
import status


@pytest.mark.parametrize("has_legacy_list", [False, True])
def test_room_design_review_does_not_require_a_character_checklist(room, room_design, capsys, has_legacy_list):
    if has_legacy_list:
        room_design.with_name(human_check.FILE).write_text("invalid legacy checklist", encoding="utf-8")
    candidate = room_design.relative_to(room).as_posix()
    status.finish(room, "01-design", "needs_review", candidates=[candidate])
    record = status.read_status(room)["steps"]["01-design"]
    assert record["state"] == "needs_review"
    assert record["candidates"] == [candidate]
    assert human_check.FILE not in capsys.readouterr().err
