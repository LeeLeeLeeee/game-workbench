"""The optional one-based frame scope shared by clip.py and the animation MCP."""
import fcntl
import json
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path

from .files import replace_bytes

BASELINE = ".baseline"


@contextmanager
def anim_lock(folder):
    work = folder / ".partrig-anim"
    work.mkdir(exist_ok=True)
    with (work / "lock").open("a+") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        yield work


def recorded_conflict(folder):
    try:
        value = json.loads((folder / "status.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    if isinstance(value, dict) and value.get("state") == "failed" and value.get("cause") == "scope":
        return value
    return None


class ScopeConflict(ValueError):
    def __init__(self, selected, affected):
        self.details = {"affectedFrames": sorted(set(affected) - selected),
                        "suggestedTargetFrames": sorted(selected | set(affected))}
        super().__init__(f"{', '.join(map(str, self.details['affectedFrames']))}번 컷에도 변경이 생깁니다. 범위를 넓혀 다시 요청하세요.")

    def record(self, folder):
        value = {"version": 1, "state": "failed", "cause": "scope", "message": str(self),
                 "updatedAt": datetime.now(timezone.utc).isoformat(), **self.details}
        replace_bytes(folder / "status.json", json.dumps(value, ensure_ascii=False, indent=2).encode("utf-8"))


def target_frames(spec):
    if "targetFrames" not in spec:
        return None
    frames, count = spec["targetFrames"], spec["frameCount"]
    if (not isinstance(frames, list) or not frames
            or any(type(n) is not int or not 1 <= n <= count for n in frames)
            or len(set(frames)) != len(frames)):
        raise ValueError("targetFrames에는 겹치지 않는 1부터 시작하는 프레임 번호를 적습니다.")
    return set(frames)
