import json
import subprocess
import sys

import pixel
from conftest import MAKE, read


def test_room_preview_from_cli_writes_only_the_candidate_report(room, room_design):
    candidate = room_design.relative_to(room).as_posix()
    before = {path: path.read_bytes() for path in room.rglob("*") if path.is_file()}
    run = subprocess.run([sys.executable, str(MAKE / "pixel.py"), str(room), "--preview", candidate],
                         capture_output=True, text=True, check=True)
    report = room_design.with_suffix(".preview.json")
    assert json.loads(run.stdout) == read(report)
    assert read(report)["ok"] is True
    assert {path for path in room.rglob("*") if path.is_file()} == set(before) | {report}
    assert all(path.read_bytes() == content for path, content in before.items())


def test_room_preview_rejects_png_outside_the_request(room, room_design, capsys):
    outside = room.parent / "outside.png"
    outside.write_bytes(room_design.read_bytes())
    for candidate in (str(outside), "../outside.png"):
        assert pixel.preview(room, candidate) == 1
        assert "에셋 폴더 안의 PNG" in capsys.readouterr().out
    assert not outside.with_suffix(".preview.json").exists()
