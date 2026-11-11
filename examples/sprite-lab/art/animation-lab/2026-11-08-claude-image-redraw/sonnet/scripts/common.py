"""Shared paths and helpers for the sonnet image->pixel-art fidelity experiment.

Every script in this folder imports this module. Nothing here touches anything outside OUT.
"""
import hashlib
import json
import subprocess
import time
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path("/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw")
REFS = ROOT / "references"
OUT = ROOT / "sonnet"
ASEPRITE = "/opt/homebrew/bin/aseprite"
PY = "/tmp/game-workbench-make-venv/bin/python"

MODEL = "claude-sonnet-5-5"
MOTIONS = ["idle", "walk", "attack"]
# 2x2 sheet, read order TL, TR, BL, BR -> pose index 0..3
SPLIT_X, SPLIT_Y = 670, 586
CELLS = [  # (x, y, w, h) in source pixels, source is 1341x1173
    (0, 0, SPLIT_X, SPLIT_Y),
    (SPLIT_X, 0, 1341 - SPLIT_X, SPLIT_Y),
    (0, SPLIT_Y, SPLIT_X, 1173 - SPLIT_Y),
    (SPLIT_X, SPLIT_Y, 1341 - SPLIT_X, 1173 - SPLIT_Y),
]

CMD_LOG = OUT / "commands.log"


def sha256_file(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def sha256_bytes(data):
    return hashlib.sha256(data).hexdigest()


def now_iso():
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def write_json(path, data):
    path = Path(path)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(path)


def read_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def write_status(state, message, **extra):
    """status.json: analyzing -> representative-ready -> processing -> complete | blocked."""
    data = {
        "version": 1,
        "state": state,
        "message": message,
        "model": MODEL,
        "registration": "none",
        "userApproval": "pending",
        "updatedAt": now_iso(),
    }
    data.update(extra)
    write_json(OUT / "status.json", data)


def log_command(argv, note=""):
    """Append the exact command line to commands.log (one JSON object per line)."""
    entry = {"time": now_iso(), "argv": [str(a) for a in argv], "note": note}
    with CMD_LOG.open("a", encoding="utf-8") as f:
        f.write(json.dumps(entry, ensure_ascii=False) + "\n")


def run_aseprite(args, note="", timeout=180):
    """Run the real Aseprite executable in batch mode; log the exact argv and return (rc, stdout, stderr)."""
    argv = [ASEPRITE, *map(str, args)]
    log_command(argv, note)
    t0 = time.time()
    res = subprocess.run(argv, capture_output=True, text=True, timeout=timeout)
    entry = {"time": now_iso(), "result": {"returncode": res.returncode, "seconds": round(time.time() - t0, 2),
                                           "stdout": res.stdout[-2000:], "stderr": res.stderr[-2000:]}}
    with CMD_LOG.open("a", encoding="utf-8") as f:
        f.write(json.dumps(entry, ensure_ascii=False) + "\n")
    return res.returncode, res.stdout, res.stderr
