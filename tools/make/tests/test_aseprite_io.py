import json
import subprocess
import time

import pytest

import aseprite_io as io


def test_abort_keeps_stderr_and_explains_retry_route(monkeypatch):
    monkeypatch.setattr(io, "binary", lambda: "/aseprite")
    monkeypatch.setattr(io.subprocess, "run", lambda *args, **kw: subprocess.CompletedProcess(args[0], -6, "launch", "LaunchServices denied"))
    with pytest.raises(OSError, match="Workbench") as error:
        io.run(["-b"])
    assert "exit=-6" in str(error.value) and "LaunchServices denied" in str(error.value)


def test_failed_build_preserves_existing_aseprite(tmp_path, monkeypatch):
    from PIL import Image
    file, png = tmp_path / "base.aseprite", tmp_path / "layer.png"
    file.write_bytes(b"human edits")
    Image.new("RGBA", (2, 2), "red").save(png)
    def fail(args):
        raise OSError("launch failed")
    monkeypatch.setattr(io, "run", fail)
    with pytest.raises(OSError, match="launch failed"):
        io.build_layers(file, [2, 2], ["#ff0000"], [("base", png)])
    assert file.read_bytes() == b"human edits"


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
