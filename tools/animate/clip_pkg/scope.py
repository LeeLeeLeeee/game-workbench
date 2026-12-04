"""Preserve the inherited animation outside the requested frames."""
import json
from contextlib import nullcontext
from pathlib import Path
from shutil import copytree
from tempfile import TemporaryDirectory

import aseprite_io
from _common.animation_scope import anim_lock, BASELINE, ScopeConflict, target_frames

from .request import digest, status, write_json


def require_frames(spec, frames):
    selected = target_frames(spec)
    if selected is not None and set(frames) - selected:
        raise ScopeConflict(selected, frames)
    return selected


def reject_restart(spec, restart):
    if restart and target_frames(spec) is not None:
        raise ValueError("부분 수정 요청에는 --restart를 쓸 수 없습니다.")


def baseline(folder, *, restore=False):
    file = folder / BASELINE / "draft.aseprite"
    error = "부분 수정 전 보존 사본을 확인할 수 없습니다. 앱에서 고칠 점을 적어 전체 동작으로 다시 요청하세요."
    try:
        previous = json.loads((folder / "previous.json").read_text(encoding="utf-8"))
        sha = previous["asepriteSha256"]
        if file.resolve() != file:
            raise ValueError(error)
        if restore and not file.exists() and previous.get("folder"):
            parent = folder.parents[4] / previous["folder"]
            if parent.parent != folder.parent or parent == folder or parent.resolve() != parent:
                raise ValueError(error)
            source = parent / file.name
            if source.resolve() != source or digest(source) != sha:
                raise ValueError(error)
            with TemporaryDirectory(dir=folder) as tmp:
                saved = Path(tmp) / file.name
                aseprite_io.copy_atomic(source, saved)
                if digest(saved) != sha:
                    raise ValueError(error)
                file.parent.mkdir(exist_ok=True)
                record = parent / "import.json"
                if record.is_file() and record.resolve() == record:
                    aseprite_io.copy_atomic(record, file.parent / record.name)
                # Older requests retained the same rig workspace in both folders. Use the prior request as the baseline.
                _restore_legacy_rig(folder, parent, Path(tmp))
                saved.replace(file)
        if digest(file) != sha:
            raise ValueError(error)
    except (OSError, KeyError, TypeError, json.JSONDecodeError) as cause:
        raise ValueError(error) from cause
    return file


def _restore_legacy_rig(folder, parent, staging):
    old, live, saved = parent / "parts-rig", folder / "parts-rig", folder / BASELINE
    if not live.is_dir() or live.resolve() != live or not old.is_dir() or old.resolve() != old:
        return
    plan = parent / "rig-plan.json"
    record = saved / "import.json"
    if not record.is_file():
        record = folder / "import.json"
    if not plan.is_file():
        # P2a copied the named plan, but did not keep rig-plan.json.
        if record.resolve() != record or not record.is_file():
            return
        data = json.loads(record.read_text(encoding="utf-8"))
        rig = data.get("rig") if isinstance(data, dict) else None
        name = rig.get("plan") if isinstance(rig, dict) else None
        if not isinstance(name, str) or Path(name).name != name or Path(name).suffix != ".json":
            return
        plan = folder / name
        if plan.resolve() != plan or not plan.is_file() or digest(plan) != rig.get("planSha256"):
            return
    if plan.resolve() != plan:
        return
    shapes = saved / "parts-rig"
    if not shapes.exists() and shapes.resolve() == shapes:
        copied = staging / shapes.name
        copytree(old, copied, ignore=lambda directory, names: [n for n in names if (Path(directory) / n).is_symlink()])
        copied.replace(shapes)
    for target in (folder / "rig-plan.json", saved / "rig-plan.json"):
        if not target.exists() and target.resolve() == target:
            aseprite_io.copy_atomic(plan, target)
    saved_record = saved / "import.json"
    if not saved_record.exists() and record.is_file() and record.resolve() == record:
        aseprite_io.copy_atomic(record, saved_record)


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
    redrawn = [i for i, (old, new) in enumerate(zip(before_images, images), 1) if old.tobytes() != new.tobytes()]
    retimed = [i for i, (ms, new_ms) in enumerate(zip(before_ms, durations), 1) if ms != new_ms]
    affected = (set(redrawn) | set(retimed)) - selected
    if affected:
        raise ScopeConflict(selected, affected)
    return {"redrawn": redrawn, "retimed": retimed}


def source_record(folder, file, metadata):
    """Keep a sheet once by content hash. Each frame points to the sheet and its crop metadata."""
    sha = digest(file)
    directory = folder / ".frame-sources"
    directory.mkdir(exist_ok=True)
    target = directory / f"{sha}.png"
    if not target.exists():
        aseprite_io.copy_atomic(file, target)
    return {**metadata, "path": target.relative_to(folder).as_posix(), "sha256": sha}


def apply_frames(folder, spec, frames, reference, provenance, updates=None, *, expected=None, expected_record=None,
                 publish_rig=nullcontext()):
    """Install a candidate on the current draft, and bind provenance to the same selected frames."""
    require_frames(spec, frames)
    draft = folder / "draft.aseprite"
    work = folder / ".partrig-anim"
    record_file = folder / "import.json"
    canvas = (spec["frameWidth"], spec["frameHeight"])
    with anim_lock(folder), TemporaryDirectory(dir=folder) as tmp:
        before = digest(draft)
        record_bytes = record_file.read_bytes() if record_file.is_file() else None
        if expected_record is not None and record_bytes != expected_record:
            raise ValueError("적용 중 작업 계획이 바뀌었습니다. 새 계획을 확인한 뒤 다시 적용하세요.")
        record = json.loads(record_bytes) if record_bytes is not None else {"version": 1}
        candidate = draft
        if frames:
            candidate = Path(tmp) / "draft.aseprite"
            aseprite_io.retry_aseprite(aseprite_io.patch_frames, draft, candidate, canvas, spec["frameCount"], frames, expected)
        durations, images = split_export(spec, *aseprite_io.retry_aseprite(aseprite_io.export_animation, candidate))
        verify_outside(folder, spec, durations, images)
        redrawn = [n for n, (png, _) in frames.items() if png is not None]
        source = source_record(folder, reference, provenance) if redrawn and reference is not None else provenance
        sources = record.get("frameSources", {})
        for frame in redrawn:
            sources[str(frame)] = source
        record.update(updates or {})
        record.update(frameSources=sources, durations=durations, draftSha256=digest(candidate))
        if "rig" in record:
            record["mixed"] = True
        candidate_record = Path(tmp) / "import.json"
        write_json(candidate_record, record)
        with publish_rig:
            rollback = Path(tmp) / "previous.aseprite"
            if frames:
                rollback.hardlink_to(draft)
            history = work / "history"
            archived = None
            if frames and history.exists():
                n = 1
                while (work / f"history-before-patch-{n}").exists():
                    n += 1
                archived = history.rename(work / f"history-before-patch-{n}")
            replaced = False
            try:
                if digest(draft) != before:
                    raise ValueError("적용 중 작업본이 바뀌었습니다. Aseprite 저장을 마친 뒤 다시 적용하세요.")
                if frames:
                    candidate.replace(draft)
                    replaced = True
                candidate_record.replace(record_file)
            except (OSError, ValueError):
                if replaced:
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
