"""Match the app's agy design run and record a collection failure."""
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
from shlex import quote

from request_check import Stop, read_json

STEP = "01-design"
RUN_ID = re.compile(r"[0-9]{17}-[0-9a-f]{8}")
FAILURE_FILE = "collection-failure.json"


def scoped_run(asset):
    try:
        scope = json.loads(os.environ.get("WB_AGENT_SCOPE", "{}"))
    except ValueError:
        return None
    if not isinstance(scope, dict):
        return None
    run_id = scope.get("agyDesignRun")
    if run_id in ("unavailable", "python-unavailable"):
        return run_id
    if not isinstance(run_id, str) or not RUN_ID.fullmatch(run_id):
        return None
    dirs = scope.get("dirs")
    if isinstance(dirs, list) and any(isinstance(folder, str) and Path(folder).resolve() == asset for folder in dirs):
        return run_id
    return None


def launch_time(run_id):
    return datetime.strptime(run_id.split("-")[0], "%Y%m%d%H%M%S%f").replace(tzinfo=timezone.utc)


def enabled_for(spec):
    return spec.get("kind", "character") == "character" and spec.get("agyCandidates") is True


def collection_failure(scratch, started_at):
    path = scratch / FAILURE_FILE
    if path.is_symlink():
        return None
    try:
        record = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    if isinstance(record, dict) and record.get("version") == 1 and record.get("startedAt") == started_at:
        reason = record.get("reason")
        if isinstance(reason, str) and reason:
            return reason
    return None


def require_collected(asset, design):
    if design["attempt"] != 1 or not os.environ.get("WB_AGENT_SCOPE"):
        return
    asset = Path(asset).resolve()
    run_id = scoped_run(asset)
    if not run_id or not RUN_ID.fullmatch(run_id):
        return
    scratch = asset / ".agy-design" / run_id
    if not scratch.is_dir() or scratch.resolve() != scratch:
        return
    started_at = design["startedAt"]
    if started_at and datetime.fromisoformat(started_at.replace("Z", "+00:00")) < launch_time(run_id):
        return
    if not enabled_for(read_json(asset / "spec.json")) or collection_failure(scratch, started_at):
        return
    command = f"tools/agent/run python3 tools/make/agy_design.py collect {quote(str(asset))}"
    raise Stop(f"agy 후보를 아직 받지 않았습니다. 먼저 {command}를 부르고, pending이면 다시 부르세요.")
