"""The app's scoped command for a marked-tile retry."""
import json
import os
import subprocess

import numpy as np

import pixel
import status
import tileset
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
