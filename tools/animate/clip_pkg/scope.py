"""Preserve the inherited animation outside the requested frames."""
import fcntl
import json
from pathlib import Path
from tempfile import TemporaryDirectory

import aseprite_io
from _common.animation_scope import BASELINE, ScopeConflict, target_frames

from .request import digest, status, write_json


def require_frames(spec, frames):
    selected = target_frames(spec)
    if selected is not None and set(frames) - selected:
        raise ScopeConflict(selected, frames)
    return selected


def reject_restart(spec, restart):
    if restart and target_frames(spec) is not None:
        raise ValueError("부분 수정 요청에는 --restart를 쓸 수 없습니다.")


def baseline(folder):
    previous = json.loads((folder / "previous.json").read_text(encoding="utf-8"))
    file = folder / BASELINE / "draft.aseprite"
    if file.resolve() != file or digest(file) != previous.get("asepriteSha256"):
        raise ValueError("보존 사본의 해시가 바뀌었습니다. 앱에서 작업본을 다시 요청하세요.")
    return file


def split_export(spec, sheet, data):
    frames = data.get("frames", [])
    count, w, h = spec["frameCount"], spec["frameWidth"], spec["frameHeight"]
    if len(frames) != count or sheet.size != (w * count, h):
        raise ValueError("Aseprite의 프레임 수·캔버스가 요청과 다릅니다.")
    durations, images = [], []
    for i, frame in enumerate(frames):
        if frame["frame"] != {"x": i * w, "y": 0, "w": w, "h": h} or frame.get("trimmed") or frame.get("rotated"):
            raise ValueError("가로 시트의 공통 캔버스 좌표가 아닙니다. 자르기·회전을 해제하세요.")
        durations.append(frame["duration"])
        images.append(sheet.crop((i * w, 0, (i + 1) * w, h)).convert("RGBA"))
    return durations, images


def verify_outside(folder, spec, durations, images):
    selected = target_frames(spec)
    if selected is None:
        return
    file = baseline(folder)
    before_ms, before_images = split_export(spec, *aseprite_io.retry_aseprite(aseprite_io.export_animation, file))
    baseline(folder)
    affected = [i for i, (old, new, ms, new_ms) in enumerate(zip(before_images, images, before_ms, durations), 1)
                if i not in selected and (old.tobytes() != new.tobytes() or ms != new_ms)]
    if affected:
        raise ScopeConflict(selected, affected)


def source_record(folder, file, metadata):
    """Keep a sheet once by content hash. Each frame points to the sheet and its crop metadata."""
    sha = digest(file)
    directory = folder / ".frame-sources"
    directory.mkdir(exist_ok=True)
    target = directory / f"{sha}.png"
    if not target.exists():
        aseprite_io.copy_atomic(file, target)
    return {**metadata, "path": target.relative_to(folder).as_posix(), "sha256": sha}


def apply_frames(folder, spec, frames, reference, provenance, updates=None):
    """Install a candidate on the current draft, and bind provenance to the same selected frames."""
    require_frames(spec, frames)
    draft = folder / "draft.aseprite"
    work = folder / ".partrig-anim"
    work.mkdir(exist_ok=True)
    record_file = folder / "import.json"
    canvas = (spec["frameWidth"], spec["frameHeight"])
    with open(work / "lock", "a+") as lock, TemporaryDirectory(dir=folder) as tmp:
        fcntl.flock(lock, fcntl.LOCK_EX)
        before = digest(draft)
        record = json.loads(record_file.read_text(encoding="utf-8")) if record_file.is_file() else {"version": 1}
        candidate = Path(tmp) / "draft.aseprite"
        aseprite_io.retry_aseprite(aseprite_io.patch_frames, draft, candidate, canvas, spec["frameCount"], frames)
        durations, images = split_export(spec, *aseprite_io.retry_aseprite(aseprite_io.export_animation, candidate))
        verify_outside(folder, spec, durations, images)
        if digest(draft) != before:
            raise ValueError("적용 중 작업본이 바뀌었습니다. Aseprite 저장을 마친 뒤 다시 적용하세요.")
        source = source_record(folder, reference, provenance) if reference is not None else provenance
        sources = record.get("frameSources", {})
        for frame in frames:
            sources[str(frame)] = source
        record.update(updates or {})
        record.update(frameSources=sources, durations=durations, draftSha256=digest(candidate))
        if "rig" in record:
            record["mixed"] = True
        candidate_record = Path(tmp) / "import.json"
        write_json(candidate_record, record)
        rollback = Path(tmp) / "previous.aseprite"
        rollback.hardlink_to(draft)
        history = work / "history"
        archived = None
        if history.exists():
            n = 1
            while (work / f"history-before-patch-{n}").exists():
                n += 1
            archived = history.rename(work / f"history-before-patch-{n}")
        try:
            candidate.replace(draft)
            candidate_record.replace(record_file)
        except OSError:
            rollback.replace(draft)
            if archived:
                archived.rename(history)
            raise
    status(folder, "working", "선택한 컷을 적용했습니다. 작업본을 확인한 뒤 review 하세요.")
    return {"frames": sorted(frames), "durations": durations}


def patch_import(folder, spec, name):
    out = folder / name
    if not name or not all(c.isalnum() or c in "-_" for c in name) or out.resolve() != out:
        raise ValueError("import --only의 --out 폴더 이름을 지정하세요.")
    record = json.loads((out / "import.json").read_text(encoding="utf-8"))
    selected = target_frames({**spec, "targetFrames": record["only"]})
    require_frames(spec, selected)
    frames = {n: (out / f"frame-{n}.png", record["durations"][n - 1]) for n in selected}
    raw = None
    provenance = {"kind": "raw"}
    if record.get("columns"):
        raw = folder / record["raw"]
        if not raw.resolve().is_relative_to(folder) or digest(raw) != record["rawSha256"]:
            raise ValueError("후보를 만든 PNG가 바뀌었습니다. import --only로 후보를 다시 만드세요.")
        provenance.update(columns=record["columns"], box=record["box"])
    return apply_frames(folder, spec, frames, raw, provenance)
