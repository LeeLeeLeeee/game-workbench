"""Put one redrawn cut of a partial request back to its preserved draft and check it at once; undo puts the files back."""
import fcntl
import json
import shutil
from pathlib import Path
from tempfile import TemporaryDirectory

import aseprite_io
from _common.animation_scope import BASELINE, target_frames

from .dependencies import Image
from .hand import load_hand
from .request import digest, write_json
from .review import _review_export, RESTORE_SNAPSHOT, reviewed_result
from .scope import baseline, split_export

# What a restore changes, kept as they were checked: undo puts them all back without Aseprite or another check.
SNAPSHOT_FILES = ("draft.aseprite", "sheet.png", "result.json", "hand.json", "status.json")


def reminder(frame):
    return f"{frame}번을 수정 전 그림으로 되돌렸습니다. 재생해서 확인하세요."


def _lock(folder):
    work = folder / ".partrig-anim"
    work.mkdir(exist_ok=True)
    lock = open(work / "lock", "a+")
    fcntl.flock(lock, fcntl.LOCK_EX)
    return lock


def _snapshot(folder):
    snapshot = folder / RESTORE_SNAPSHOT
    if snapshot.is_symlink():
        raise ValueError("되돌리기 전 그림을 보관할 폴더가 연결되어 있습니다.")
    shutil.rmtree(snapshot, ignore_errors=True)
    with TemporaryDirectory(dir=folder) as tmp:
        staged = Path(tmp) / "snapshot"
        staged.mkdir()
        for name in SNAPSHOT_FILES:
            if (folder / name).is_file() and not (folder / name).is_symlink():
                aseprite_io.copy_atomic(folder / name, staged / name)
        staged.replace(snapshot)
    return snapshot


def _put_back(folder, snapshot, names):
    for name in names:
        if (snapshot / name).is_file():
            aseprite_io.copy_atomic(snapshot / name, folder / name)


def restore_cut(folder, spec, frame):
    if target_frames(spec) is None:
        raise ValueError("부분 수정 요청에서만 컷을 수정 전으로 되돌릴 수 있습니다.")
    previous = reviewed_result(folder, spec, "검토 중인 동작에서만 컷을 수정 전으로 되돌릴 수 있습니다.")
    draft = folder / "draft.aseprite"
    if digest(draft) != previous["asepriteSha256"]:
        raise ValueError("Aseprite에서 저장한 그림이 있습니다. 먼저 다시 검사하거나 고치기 전으로 되돌리세요.")
    revision = previous.get("revision")
    if not isinstance(revision, dict) or frame not in (revision.get("redrawn") or []):
        raise ValueError(f"{frame}번은 이 요청에서 새로 그린 컷이 아닙니다.")
    saved = baseline(folder)
    count, w, h = spec["frameCount"], spec["frameWidth"], spec["frameHeight"]
    with _lock(folder), TemporaryDirectory(dir=folder) as tmp:
        candidate = Path(tmp) / "draft.aseprite"
        aseprite_io.retry_aseprite(aseprite_io.restore_frames, draft, saved, candidate, (w, h), count, frame)
        durations, after = split_export(spec, *aseprite_io.retry_aseprite(aseprite_io.export_animation, candidate))
        _, before = split_export(spec, *aseprite_io.retry_aseprite(aseprite_io.export_animation, saved))
        sheet = Image.open(folder / "sheet.png").convert("RGBA")
        now = [sheet.crop((i * w, 0, (i + 1) * w, h)) for i in range(count)]
        if (durations != previous["durations"] or after[frame - 1].tobytes() != before[frame - 1].tobytes()
                or any(after[i].tobytes() != now[i].tobytes() for i in range(count) if i != frame - 1)):
            raise ValueError("되돌린 그림이 수정 전 그림과 맞지 않습니다. 앱에서 이 컷을 다시 요청하세요.")
        hand = None
        if spec.get("hand") is True and (current := load_hand(folder, spec)[0]) is not None:
            old, _ = load_hand(folder / BASELINE, spec)
            frames = current["frames"].copy()
            frames[frame - 1] = old["frames"][frame - 1] if old else None
            hand = {**current, "frames": frames}
        open_items = previous.get("open")
        open_items = [item for item in open_items if isinstance(item, str)] if isinstance(open_items, list) else []
        if reminder(frame) not in open_items:
            open_items.append(reminder(frame))
        restored = {"frame": frame, "fromAsepriteSha256": previous["asepriteSha256"]}
        snapshot = _snapshot(folder)
        if digest(draft) != previous["asepriteSha256"]:
            shutil.rmtree(snapshot, ignore_errors=True)
            raise ValueError("검사하는 동안 Aseprite 그림이 바뀌었습니다. 저장을 마치고 다시 검사하세요.")
        installed = digest(candidate)
        candidate.replace(draft)
        if hand is not None:
            write_json(folder / "hand.json", hand)
        try:
            result = _review_export(folder, spec, previous["review"], "draft", open_items, previous=previous,
                                    extra={"restoredCut": restored})
        except BaseException:
            # The check left sheet.png and result.json as they were. Put the draft and hand back, unless the draft was
            # saved again meanwhile: that save is the user's and stays.
            if digest(draft) == installed:
                _put_back(folder, snapshot, ("draft.aseprite", "hand.json"))
            shutil.rmtree(snapshot, ignore_errors=True)
            raise
    return {**result, "restoredCut": restored}


def undo_restore(folder, spec):
    previous = reviewed_result(folder, spec, "검토 중인 동작에서만 되돌리기를 취소할 수 있습니다.")
    restored = previous.get("restoredCut")
    snapshot = folder / RESTORE_SNAPSHOT
    gone = "취소할 컷 되돌리기가 없습니다."
    if not isinstance(restored, dict) or snapshot.is_symlink() or not snapshot.is_dir():
        raise ValueError(gone)
    if digest(folder / "draft.aseprite") != previous["asepriteSha256"]:
        raise ValueError("되돌린 뒤 Aseprite에서 저장한 그림이 있어 취소할 수 없습니다.")
    with _lock(folder):
        try:
            kept = json.loads((snapshot / "result.json").read_bytes())
            ok = (isinstance(kept, dict) and kept.get("asepriteSha256") == restored.get("fromAsepriteSha256")
                  and digest(snapshot / "draft.aseprite") == kept["asepriteSha256"]
                  and digest(snapshot / "sheet.png") == kept.get("pngSha256")
                  and (not kept.get("handSha256") or digest(snapshot / "hand.json") == kept["handSha256"]))
        except (OSError, ValueError, KeyError):
            ok = False
        if not ok:
            raise ValueError("되돌리기 전 그림을 확인할 수 없어 취소할 수 없습니다.")
        if digest(folder / "draft.aseprite") != previous["asepriteSha256"]:
            raise ValueError("되돌린 뒤 Aseprite에서 저장한 그림이 있어 취소할 수 없습니다.")
        # result.json last: until it is back, the job still reads as the restored one.
        _put_back(folder, snapshot, ("draft.aseprite", "sheet.png", "hand.json", "status.json", "result.json"))
        shutil.rmtree(snapshot, ignore_errors=True)
    return {"undone": restored.get("frame")}
