"""Run Aseprite in batch mode.

NOTICE: the timeout, tail-only stderr and temp-path scrubbing follow
MalloyTheDev/aseprite-mcp (MIT, Copyright (c) 2026 Brendan Malloy), src/aseprite_mcp/core/runner.py.
See tools/partrig/NOTICE.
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

from .errors import ToolError

LUA_DIR = Path(__file__).resolve().parent.parent / "lua"
TIMEOUT = float(os.environ.get("PARTRIG_ASEPRITE_TIMEOUT", "30"))
TAIL = 2000


def exe() -> str:
    return os.environ.get("ASEPRITE") or shutil.which("aseprite") or "aseprite"


def _scrub(text: str, *dirs: str) -> str:
    for d in dirs:
        if d:
            text = text.replace(d + os.sep, "").replace(d, "")
    text = re.sub(r"/[^\s:]*/lua/(\w+\.lua)", r"\1", text)
    return text[-TAIL:]


def _run(argv: list[str], scrub: tuple[str, ...] = ()) -> subprocess.CompletedProcess:
    # A batch run takes ~0.1s, but now and then one hangs when another Aseprite runs at the
    # same time (seen 1 in 80 with two parallel loops). Every script reads its input file and
    # writes a separate output, so one retry inside the 30s budget is safe.
    proc = None
    for limit in (TIMEOUT / 3, TIMEOUT * 2 / 3):
        try:
            proc = subprocess.run([exe(), "-b", *argv], capture_output=True, text=True, timeout=limit)
            break
        except subprocess.TimeoutExpired:
            print(f"partrig: aseprite run passed {limit:.0f}s; retrying once", file=sys.stderr)
        except FileNotFoundError:
            raise ToolError("E_ASEPRITE", "aseprite not found (set ASEPRITE or PATH)", {"exit": None, "stderr_tail": ""})
    if proc is None:
        raise ToolError("E_ASEPRITE", f"aseprite timed out after {TIMEOUT:.0f}s", {"exit": None, "stderr_tail": ""})
    if proc.returncode != 0:
        tail = _scrub((proc.stderr or "") + (proc.stdout or ""), *scrub)
        raise ToolError("E_ASEPRITE", f"aseprite exited with {proc.returncode}", {"exit": proc.returncode, "stderr_tail": tail})
    return proc


def run_lua(script: str, file: Path | str, args: dict | None = None) -> dict:
    """Run lua/<script>.lua with in.json {file, args}; return out.json. Lua errors become ToolError."""
    tmp = tempfile.mkdtemp(prefix="partrig-")
    try:
        inp, out = os.path.join(tmp, "in.json"), os.path.join(tmp, "out.json")
        with open(inp, "w", encoding="utf-8") as f:
            json.dump({"file": str(file), "args": args or {}}, f)
        _run(["--script-param", f"lib={LUA_DIR / 'lib.lua'}", "--script-param", f"in={inp}",
              "--script-param", f"out={out}", "--script", str(LUA_DIR / f"{script}.lua")], (tmp,))
        if not os.path.exists(out):
            raise ToolError("E_ASEPRITE", f"{script}.lua wrote no result", {"exit": 0, "stderr_tail": ""})
        with open(out, encoding="utf-8") as f:
            res = json.load(f)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    if not res.get("ok"):
        err = res.get("error") or {}
        code = err.get("code") or "E_ASEPRITE"
        msg = _scrub(str(err.get("message", "lua error")), tmp)
        details = err.get("details") if isinstance(err.get("details"), dict) else {}
        if code == "E_LUA":  # a Lua runtime error, not one of the op checks
            code, details = "E_ASEPRITE", {"exit": 0, "stderr_tail": msg}
        raise ToolError(code, msg, details)
    return res


def export_tag_frames(file: Path, out_dir: Path) -> None:
    """Flatten every tag to out_dir/<tag>-<i>.png, i from 0 (Aseprite numbering)."""
    _run(["--split-tags", str(file), "--save-as", str(out_dir / "{tag}-{tagframe}.png")])


def export_sheet(file: Path, tag: str, png: Path, data: Path | None = None, layer: str | None = None) -> None:
    argv = []
    if layer:
        argv += ["--layer", layer]
    argv += ["--tag", tag, str(file), "--sheet", str(png), "--sheet-type", "horizontal"]
    if data is not None:
        argv += ["--data", str(data), "--format", "json-array"]
    _run(argv)
