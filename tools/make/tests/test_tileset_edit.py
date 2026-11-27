"""The app's scoped command for a marked-tile retry."""
import json
import os
import shlex
import subprocess

import numpy as np
import pytest
from PIL import Image

import aseprite_io
import pixel
import status
import tileset
import tileset_edit
from test_tileset import MAKE, base, decide, tileset_dir  # noqa: F401


def test_marked_retry_edits_three_tiles_and_reruns_checks(tileset_dir):
    d = tileset_dir
    base(d)
    assert tileset.run(d) == 0
    working = d / "05-tileset/tiles.png"
    before = pixel.load_rgba(working)
    source = (d / "04-touch/base.png").read_bytes()
    decide(d, "fix", {"tiles": [3, 14, 15]})
    repo = MAKE.parent.parent
    env = {**os.environ, "WB_AGENT_SCOPE": json.dumps({"dirs": [str(d)]})}

    def scoped(tool, *args):
        return subprocess.run(["tools/agent/run", "python3", f"tools/make/{tool}.py", *map(str, args)],
                              cwd=repo, env=env, capture_output=True, text=True)

    prepared = scoped("status", "prepare", d)
    assert prepared.returncode == 0, prepared.stderr
    assert json.loads(prepared.stdout)["fixes"][0]["edits"] == {"tiles": [3, 14, 15]}
    rejected = scoped("tileset_edit", d, "--read", 2)
    assert rejected.returncode == 2 and "표시" in rejected.stderr
    expected = before.copy()
    patches = []
    for tile, (x, y) in [(3, (0, 8)), (14, (7, 8)), (15, (7, 8))]:
        ax, ay = (tile % 8) * 16 + x, (tile // 8) * 16 + y
        old = tuple(before[ay, ax])
        new = (16, 16, 16, 255) if old[0] != 16 else (160, 48, 48, 255)
        patches.append({"tile": tile, "x": x, "y": y, "before": "#%02x%02x%02x" % old[:3],
                        "after": "#%02x%02x%02x" % new[:3]})
        read = scoped("tileset_edit", d, "--read", tile)
        assert read.returncode == 0, read.stderr
        assert json.loads(read.stdout)["rows"][y][x] == patches[-1]["before"]
        expected[ay, ax] = new
    patch_file = d / "05-tileset/tile-patches.json"
    for invalid, reason in [({"tile": 2}, "표시"), ({"after": "#ffffff"}, "팔레트"),
                            ({"before": "#000000"}, "현재 색"), ({"x": -1}, "좌표")]:
        status.write_json_atomic(patch_file, {"patches": [patches[0], {**patches[1], **invalid}]})
        rejected = scoped("tileset_edit", d)
        assert rejected.returncode == 2 and reason in rejected.stderr, rejected.stderr
        assert np.array_equal(pixel.load_rgba(working), before)
        assert status.read_status(d)["steps"]["05-tileset"]["state"] == "pending"

    status.write_json_atomic(patch_file, {"patches": patches})
    changed = scoped("tileset_edit", d)
    assert changed.returncode == 1, changed.stderr
    assert np.array_equal(pixel.load_rgba(working), expected)
    assert np.array_equal(pixel.load_rgba(d / "tiles.png"), expected)
    assert (d / "04-touch/base.png").read_bytes() == source
    assert np.array_equal(pixel.load_rgba(d / "05-tileset/_attempt-1/tiles.png"), before)
    step = status.read_status(d)["steps"]["05-tileset"]
    assert step["state"] == "needs_review"
    assert any(c["id"] == "neighbours" and not c["ok"] for c in step["checks"])
    assert any(3 in (m["a"], m["b"]) for m in status.read_json(d / "tileset.json")["mismatches"])
    assert scoped("tileset_edit", d).returncode == changed.returncode
    assert np.array_equal(pixel.load_rgba(working), expected)


@pytest.fixture
def marked_retry(tileset_dir):
    d = tileset_dir
    base(d)
    assert tileset.run(d) == 0
    decide(d, "fix", {"tiles": [3]})
    status.prepare(d)
    working = d / "05-tileset/tiles.png"
    patch_file = working.with_name("tile-patches.json")
    patch = {"tile": 3, "x": 7, "y": 7, "before": tileset_edit.colour(pixel.load_rgba(working)[7, 55])}
    patch["after"] = "#101010" if patch["before"] != "#101010" else "#a03030"
    patch_file.write_text(json.dumps({"patches": [patch]}))
    return d, working, patch_file, patch


def test_review_only_allows_read_or_exact_retry(marked_retry, monkeypatch):
    d, working, patch_file, patch = marked_retry
    assert tileset_edit.run(d) == 0

    def unexpected_run(*args, **kwargs):
        pytest.fail("검토 중에는 마무리를 다시 실행하면 안 됩니다.")

    monkeypatch.setattr(tileset, "run", unexpected_run)
    assert tileset_edit.run(d, read=3) == 0
    assert tileset_edit.run(d) == 0
    patch_file.write_text(json.dumps({"patches": [{**patch, "before": patch["after"], "after": patch["before"]}]}))
    with pytest.raises(status.Stop, match="다시 요청"):
        tileset_edit.run(d)
    assert tileset_edit.colour(pixel.load_rgba(working)[7, 55]) == patch["after"]


@pytest.mark.parametrize("already_applied", [False, True])
def test_retry_does_not_overwrite_manual_edits_during_patch(marked_retry, monkeypatch, already_applied):
    d, working, _, patch = marked_retry
    status.start(d, "05-tileset")
    manual = pixel.load_rgba(working)
    if already_applied:
        manual[7, 55] = (*bytes.fromhex(patch["after"][1:]), 255)
        Image.fromarray(manual).save(working)
    original_repaint = tileset_edit.repaint

    def concurrent_save(*args):
        changed = original_repaint(*args)
        manual[7, 7] = (160, 48, 48, 255) if manual[7, 7, 0] == 16 else (16, 16, 16, 255)
        Image.fromarray(manual).save(working)
        return changed

    monkeypatch.setattr(tileset_edit, "repaint", concurrent_save)
    with pytest.raises(status.Stop, match="바뀌었습니다"):
        tileset_edit.run(d)
    assert np.array_equal(pixel.load_rgba(working), manual)


def test_already_applied_patch_does_not_write_working_sheet(marked_retry):
    d, working, _, patch = marked_retry
    manual = pixel.load_rgba(working)
    manual[7, 55] = (*bytes.fromhex(patch["after"][1:]), 255)
    Image.fromarray(manual).save(working)
    before = working.stat()
    assert tileset_edit.run(d) == 0
    after = working.stat()
    assert (after.st_ino, after.st_mtime_ns) == (before.st_ino, before.st_mtime_ns)


def test_finishing_does_not_overwrite_newer_working_png(marked_retry, monkeypatch):
    d, working, _, _ = marked_retry
    check_neighbours = tileset.check_neighbours
    manual = pixel.load_rgba(working)
    manual[7, 7] = (160, 48, 48, 255) if manual[7, 7, 0] == 16 else (16, 16, 16, 255)

    def save_while_checking(*args):
        Image.fromarray(manual).save(working)
        return check_neighbours(*args)

    monkeypatch.setattr(tileset, "check_neighbours", save_while_checking)
    tileset.run(d)
    assert np.array_equal(pixel.load_rgba(working), manual)


def test_first_retry_reports_success_after_aseprite_roundtrip(marked_retry):
    d, working, _, patch = marked_retry
    before = pixel.load_rgba(working)
    assert tileset_edit.run(d) == 0
    atlas = pixel.load_rgba(working)
    assert tileset_edit.colour(atlas[7, 55]) == patch["after"]
    assert np.count_nonzero(np.any(atlas != before, axis=2)) == 1
    assert np.array_equal(pixel.load_rgba(d / "tiles.aseprite"), atlas)
    meta = status.read_json(d / "tileset.json")
    assert meta["pairs"] == 128 and meta["mismatches"] == []
    checks = status.read_status(d)["steps"]["05-tileset"]["checks"]
    assert {c["id"]: c["ok"] for c in checks} == dict.fromkeys(
        ["confirmedPicture", "fits", "alpha", "palette", "masks", "neighbours", "aseprite"], True
    )


def test_first_retry_roundtrips_real_aseprite(marked_retry, monkeypatch):
    d, working, _, patch = marked_retry
    monkeypatch.undo()
    if not aseprite_io.available(d / "tiles.aseprite"):
        pytest.skip("Aseprite 실행이나 Workbench 브리지가 필요합니다.")
    try:
        aseprite_io.check(d)
    except OSError as error:
        if "Aseprite exit=-6." in str(error):
            pytest.skip(f"실제 Aseprite 사전 검사 실패: {error}")
        raise

    assert tileset_edit.run(d) == 0
    atlas = pixel.load_rgba(working)
    assert tileset_edit.colour(atlas[7, 55]) == patch["after"]
    assert np.array_equal(aseprite_io.export(d / "tiles.aseprite"), atlas)
    checks = status.read_status(d)["steps"]["05-tileset"]["checks"]
    assert all(check["ok"] for check in checks)


def test_tileset_guide_commands_work_without_app_scope(marked_retry):
    d, _, _, _ = marked_retry
    repo = MAKE.parent.parent
    guide = (MAKE / "steps/05-tileset.md").read_text()
    env = {key: value for key, value in os.environ.items() if key != "WB_AGENT_SCOPE"}
    for documented in ("python3 tools/make/tileset_edit.py D --read 3",
                       "python3 tools/make/status.py finish D 05-tileset failed --cause tool --message '실패한 도구와 이유'"):
        assert f"`{documented}`" in guide
        command = [str(d) if arg == "D" else arg for arg in shlex.split(documented)]
        result = subprocess.run(command, cwd=repo, env=env, capture_output=True, text=True)
        assert result.returncode == 0, result.stderr
    assert status.read_status(d)["steps"]["05-tileset"]["cause"] == "tool"
