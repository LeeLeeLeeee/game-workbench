"""Shared state records and input checks for the make workflow."""
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.append(str(Path(__file__).resolve().parents[1]))
from _common.files import replace_bytes, sha256_file as sha256


RULES = json.loads((Path(__file__).resolve().parents[2] / "app/src/shared/rules/workflowRules.json").read_text(encoding="utf-8"))
ROOM_STEPS = (tuple(RULES["kindSteps"]["map"]), tuple(RULES["roomSteps"]))
RETIRED_STEPS = tuple(RULES["retiredSteps"])
RETIRED_MESSAGE = ("옛 요청은 더 이상 지원하지 않습니다. 관절과 부위를 한 단계로 만들던 요청입니다. "
                   "앱에서 요청을 다시 저장하면 새 단계로 이어집니다.")
CAUSES = tuple(RULES["causes"])
STEP_RULES = RULES["stepRules"]


def step_label(sid):
    return "칸 색상표" if sid == "02-pixel" else STEP_RULES[sid]["label"]


END_STATES = ("done", "needs_review", "failed")
PICK_LABEL = "고른 디자인"


def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def json_bytes(obj):
    """Same bytes as the app's writeJsonAtomic: 2-space indent, trailing newline."""
    return (json.dumps(obj, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


def write_json_atomic(path, obj):
    content = json_bytes(obj)
    replace_bytes(path, content)
    return content


def blank_record(attempt=1, handled=()):
    return {"state": "pending", "attempt": attempt, "startedAt": None, "endedAt": None, "handled": list(handled),
            "outputs": [], "candidates": [], "checks": [], "message": None}


def save(d, status, now=None):
    status["updatedAt"] = now or now_iso()
    write_json_atomic(Path(d) / "status.json", status)


def changed_inputs(d, rec):
    """Recorded input files that are gone or differ now."""
    return [f for f, h in rec.get("inputs", {}).items() if not (Path(d) / f).exists() or sha256(Path(d) / f) != h]
