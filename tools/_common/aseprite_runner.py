"""Run local Aseprite or submit a fixed operation to Workbench's file queue."""
from __future__ import annotations

import json
import shutil
import subprocess
import time
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Sequence


@dataclass(frozen=True)
class BridgeJob:
    file: Path | str
    operation: str
    fill: Callable[[Path], dict]
    label: str = "Aseprite"


@dataclass(frozen=True)
class AsepriteExecSpec:
    argv: Sequence[str] = ()
    timeout: float = 120
    bridge: BridgeJob | None = None


@dataclass(frozen=True)
class AsepriteResult:
    process: subprocess.CompletedProcess[str] | None = None
    job: Path | None = None


def find_binary(override=None):
    return override or shutil.which("aseprite")


def bridge_host(file):
    for parent in Path(file).resolve().parents:
        marker = parent / ".aseprite-bridge" / "host.json"
        if not marker.is_file():
            continue
        try:
            data = json.loads(marker.read_text())
            if data["version"] == 1 and 0 <= time.time() - marker.stat().st_mtime < 35:
                return marker.parent, data["session"]
        except (OSError, ValueError, KeyError):
            continue
    return None


class LocalAsepriteStrategy:
    @staticmethod
    def run(argv, timeout):
        return subprocess.run(argv, capture_output=True, text=True, timeout=timeout)


class BridgeAsepriteStrategy:
    @staticmethod
    def run(request, timeout):
        connection = bridge_host(request.file)
        if connection is None:
            return None
        root, session = connection
        job = root / str(uuid.uuid4())
        job.mkdir()
        payload = {"version": 1, "session": session, "operation": request.operation, **request.fill(job)}
        pending = job / "request.tmp"
        pending.write_text(json.dumps(payload), encoding="utf-8")
        pending.replace(job / "request.json")
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            result = job / "result.json"
            if result.exists():
                data = json.loads(result.read_text())
                if not data.get("ok"):
                    raise OSError(f"Workbench {request.label}: {data.get('error')}\nstdout: {data.get('stdout', '')}"
                                  f"\nstderr: {data.get('stderr', '')}\n진단: {result}")
                return job
            if bridge_host(request.file) != connection:
                raise OSError(f"Workbench 연결이 끊겼습니다. 앱을 켜고 저장만 재시도하세요. 진단: {job}")
            time.sleep(.1)
        raise OSError(f"Workbench {request.label} 응답 시간 초과. 앱을 확인하고 저장만 재시도하세요. 진단: {job}")


def run_aseprite(req: AsepriteExecSpec) -> AsepriteResult:
    if req.bridge is not None:
        job = BridgeAsepriteStrategy.run(req.bridge, req.timeout)
        if job is not None:
            return AsepriteResult(job=job)
    if req.argv:
        return AsepriteResult(process=LocalAsepriteStrategy.run(req.argv, req.timeout))
    return AsepriteResult()
