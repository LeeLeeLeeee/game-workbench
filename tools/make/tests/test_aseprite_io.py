import json
import subprocess
import time

import numpy as np
import pytest
from PIL import Image

import aseprite_io as io


def test_abort_keeps_stderr_and_explains_retry_route(monkeypatch):
    monkeypatch.setattr(io, "binary", lambda: "/aseprite")
    monkeypatch.setattr(io.subprocess, "run", lambda *args, **kw: subprocess.CompletedProcess(args[0], -6, "launch", "LaunchServices denied"))
    with pytest.raises(OSError, match="Workbench") as error:
        io.run(["-b"])
    assert "exit=-6" in str(error.value) and "LaunchServices denied" in str(error.value)


def test_failed_build_preserves_existing_aseprite(tmp_path, monkeypatch):
    file, png = tmp_path / "base.aseprite", tmp_path / "layer.png"
    file.write_bytes(b"human edits")
    Image.new("RGBA", (2, 2), "red").save(png)
    def fail(args):
        raise OSError("launch failed")
    monkeypatch.setattr(io, "run", fail)
    with pytest.raises(OSError, match="launch failed"):
        io.build_layers(file, [2, 2], ["#ff0000"], [("base", png)])
    assert file.read_bytes() == b"human edits"


def test_preflight_retries_each_interrupted_operation(tmp_path, monkeypatch):
    calls = []
    images = {}

    def build(file, image, _colors):
        calls.append("build")
        if calls.count("build") == 1:
            raise OSError("save interrupted")
        images[file] = image

    def export(file):
        calls.append("export")
        if calls.count("export") == 1:
            raise subprocess.TimeoutExpired("aseprite", 1)
        return images[file]

    monkeypatch.setattr(io, "build", build)
    monkeypatch.setattr(io, "export", export)
    assert io.check(tmp_path)["ok"]
    assert calls == ["build", "build", "export", "export"]
    calls.clear()
    def changed_export(_):
        calls.append("export")
        return np.zeros((1, 2, 4), np.uint8)

    monkeypatch.setattr(io, "export", changed_export)
    with pytest.raises(OSError, match="픽셀이 바뀌었습니다"):
        io.check(tmp_path)
    assert calls == ["build", "build", "export"]


def test_stale_host_does_not_hang_waiting_for_a_closed_workbench(tmp_path):
    import os
    root = tmp_path / ".aseprite-bridge"
    root.mkdir()
    marker = root / "host.json"
    marker.write_text(json.dumps({"version": 1, "session": "old"}))
    os.utime(marker, (time.time() - 60, time.time() - 60))
    assert io.host(tmp_path / "asset" / "base.aseprite") is None


def test_bridge_error_retains_diagnostics(tmp_path, monkeypatch):
    root = tmp_path / ".aseprite-bridge"
    root.mkdir()
    (root / "host.json").write_text(json.dumps({"version": 1, "session": "live"}))
    def fill(job):
        (job / "result.json").write_text(json.dumps({"ok": False, "error": "SIGABRT", "stderr": "launchservicesd"}))
        return {}
    with pytest.raises(OSError, match="launchservicesd") as error:
        io.request(tmp_path / "asset" / "base.aseprite", "export", fill)
    assert "result.json" in str(error.value)


def test_check_names_missing_python_packages_in_korean(tmp_path, monkeypatch):
    """The preflight stops before Aseprite with the pip names and the install command (tools/make/requirements.txt)."""
    import importlib.util
    find = importlib.util.find_spec
    monkeypatch.setattr(importlib.util, "find_spec", lambda name, *a: None if name == "PIL" else find(name, *a))
    assert io.missing_packages() == ["Pillow"]
    with pytest.raises(OSError, match="파이썬 패키지가 없습니다: Pillow") as error:
        io.check(tmp_path)
    assert "requirements.txt" in str(error.value) and not list(tmp_path.iterdir())
    requirements = (io.HERE / "requirements.txt").read_text(encoding="utf-8")
    assert {line.split(">=")[0] for line in requirements.splitlines() if line and not line.startswith("#")} == {"numpy", "Pillow"}
