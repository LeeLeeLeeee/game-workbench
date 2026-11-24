"""Run Aseprite in batch mode for the colour tools (palette_reorder, remap) and fixtures.

NOTICE: the time limit, stderr tail and temp-path scrubbing follow MalloyTheDev/aseprite-mcp
(MIT License, Copyright (c) 2026 Brendan Malloy), src/aseprite_mcp/core/runner.py and core/errors.py.
Values never go into Lua source: they travel as in.json / out.json files (spec 5-2).
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.append(str(Path(__file__).resolve().parents[2]))
from _common.aseprite_runner import AsepriteExecSpec, find_binary, run_aseprite

TIMEOUT = 30
TAIL = 2000


class AsepriteError(RuntimeError):
    """code E_ASEPRITE (spec 5-3); details {exit, stderr_tail}."""

    code = "E_ASEPRITE"

    def __init__(self, message, exit=None, stderr_tail=""):
        super().__init__(message)
        self.details = {"exit": exit, "stderr_tail": stderr_tail}


def binary() -> str:
    exe = find_binary(os.environ.get("ASEPRITE"))
    if not exe:
        raise AsepriteError("aseprite not found on PATH (set ASEPRITE)")
    return exe


def _scrub(text: str, tmp: str) -> str:
    text = text.replace(tmp, "<tmp>")
    text = re.sub(r"[^\s:]*\.lua:\d+:\s*", "", text)  # "<script>.lua:12: " prefixes
    return text[-TAIL:]


def run_cli(args: list, timeout: int = TIMEOUT) -> str:
    """aseprite -b <args>; returns stdout."""
    try:
        cmd = [binary(), "-b", *map(str, args)]
        p = run_aseprite(AsepriteExecSpec(cmd, timeout=timeout)).process
    except subprocess.TimeoutExpired as e:
        raise AsepriteError(f"aseprite timed out after {timeout}s", None, str(e.stderr or "")[-TAIL:]) from None
    if p.returncode != 0:
        raise AsepriteError(f"aseprite exited {p.returncode}", p.returncode, (p.stderr or p.stdout)[-TAIL:])
    return p.stdout


def run_lua(script: Path, args: dict, timeout: int = TIMEOUT) -> dict:
    """Run a Lua script with in=<json of args> and return the JSON it writes to out."""
    with tempfile.TemporaryDirectory(prefix="partrig-") as tmp:
        src, dst = Path(tmp) / "in.json", Path(tmp) / "out.json"
        src.write_text(json.dumps(args), encoding="utf-8")
        cmd = [binary(), "-b", "--script-param", f"in={src}", "--script-param", f"out={dst}",
               "--script", str(script)]
        try:
            p = run_aseprite(AsepriteExecSpec(cmd, timeout=timeout)).process
        except subprocess.TimeoutExpired as e:
            raise AsepriteError(f"aseprite timed out after {timeout}s", None,
                                _scrub(str(e.stderr or ""), tmp)) from None
        tail = _scrub((p.stderr or "") + (p.stdout or ""), tmp)
        if p.returncode != 0 or not dst.exists():
            raise AsepriteError(f"{Path(script).name} failed (exit {p.returncode})", p.returncode, tail)
        return json.loads(dst.read_text(encoding="utf-8"))


def export_frames(file, out_dir, split_tags=True, all_layers=False, split_layers=False,
                  timeout: int = TIMEOUT) -> list[Path]:
    """Export frames as PNG. With split_tags the names are <tag>-<i>.png, i from 1 (spec 6-1)."""
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="partrig-x-") as tmp:
        args = []
        if all_layers:
            args.append("--all-layers")
        if split_layers:
            args.append("--split-layers")
        if split_tags:
            args.append("--split-tags")
        name = "{tag}-{tagframe}" if split_tags else "f-{frame}"
        if split_layers:
            name = "{layer}~" + name
        run_cli([*args, file, "--save-as", str(Path(tmp) / f"{name}.png")], timeout)
        paths = []
        for p in sorted(Path(tmp).glob("*.png")):
            stem, _, n = p.stem.rpartition("-")
            dest = out / f"{stem}-{int(n) + 1}.png"  # Aseprite counts from 0
            shutil.move(str(p), dest)
            paths.append(dest)
        return paths
