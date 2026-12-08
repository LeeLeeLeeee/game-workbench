import pytest

import status
from conftest import REPO


def test_manifest_drives_room_order(room):
    assert status.prepare(room)["next"] == "01-design"
    assert list(status.read_status(room)["steps"]) == ["01-design", "02-pixel", "05-map"]
    with pytest.raises(status.Stop, match="01-design 단계가 먼저"):
        status.start(room, "05-map")
    status.finish(room, "01-design", "done")
    assert status.prepare(room)["next"] == "02-pixel"
    with pytest.raises(status.Stop, match="이미 확정"):
        status.start(room, "01-design")


@pytest.mark.parametrize("steps", [("02-pixel", "01-design", "05-map"), ("01-design", "05-map")])
def test_invalid_room_manifest_order_stops_before_creating_status(room_request, steps):
    room = room_request(steps)
    assert "단계 목록" in status.prepare(room)["stop"]
    assert not (room / "status.json").exists()


def test_room_step_instructions_exist():
    for steps in status.KIND_STEPS["map"]:
        for step in steps:
            assert (REPO / status.guide(step)).is_file()
