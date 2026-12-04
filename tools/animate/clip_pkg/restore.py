"""Put one redrawn cut of a partial request back to its preserved draft, check it at once, and undo that once."""
import fcntl
from pathlib import Path
from tempfile import TemporaryDirectory

import aseprite_io
from _common.animation_scope import BASELINE, target_frames

from .dependencies import Image
from .hand import load_hand, valid_frame
from .request import digest, write_json
from .review import _review_export, _seal_draft, reviewed_result
from .scope import baseline, split_export

CHANGED = "검사하는 동안 Aseprite 그림이 바뀌었습니다. 저장을 마치고 다시 검사하세요."


def reminder(frame):
    return f"{frame}번을 수정 전 그림으로 되돌렸습니다. 재생해서 확인하세요."


def _open_items(previous):
    items = previous.get("open")
    return [item for item in items if isinstance(item, str)] if isinstance(items, list) else []


def _hand_with(folder, spec, frame, value):
    """hand.json with one frame replaced, or None when the request holds no weapon or has no valid hand yet."""
    if spec.get("hand") is not True:
        return None, None
    hand, _ = load_hand(folder, spec)
    if hand is None:
        return None, None
    frames = hand["frames"].copy()
    before = frames[frame - 1]
    frames[frame - 1] = value
    return {**hand, "frames": frames}, before


def _install_and_check(folder, spec, previous, candidate, hand, open_items, extra):
    """Swap in the candidate draft (and hand.json), then check like recheck. On failure put both back, unless the
    draft was saved again meanwhile: that save is the user's and stays."""
    draft = folder / "draft.aseprite"
    hand_file = folder / "hand.json"
    with TemporaryDirectory(dir=folder) as tmp:
        rollback = Path(tmp) / "draft.aseprite"
        rollback.hardlink_to(draft)
        hand_bytes = hand_file.read_bytes() if hand is not None else None
        if digest(draft) != previous["asepriteSha256"]:
            raise ValueError(CHANGED)
        installed = digest(candidate)
        candidate.replace(draft)
        if hand is not None:
            write_json(hand_file, hand)
        try:
            return _review_export(folder, spec, previous["review"], "draft", open_items, previous=previous, extra=extra)
        except BaseException:
            if digest(draft) == installed:
                rollback.replace(draft)
                if hand_bytes is not None:
                    hand_file.write_bytes(hand_bytes)
            raise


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
    work = folder / ".partrig-anim"
    work.mkdir(exist_ok=True)
    with open(work / "lock", "a+") as lock, TemporaryDirectory(dir=folder) as tmp:
        fcntl.flock(lock, fcntl.LOCK_EX)
        # The draft before this restore is what undo writes back, so keep it sealed first.
        _seal_draft(draft, previous["asepriteSha256"], CHANGED)
        candidate = Path(tmp) / "draft.aseprite"
        aseprite_io.retry_aseprite(aseprite_io.restore_frames, draft, saved, candidate, (w, h), count, frame)
        durations, after = split_export(spec, *aseprite_io.retry_aseprite(aseprite_io.export_animation, candidate))
        _, before = split_export(spec, *aseprite_io.retry_aseprite(aseprite_io.export_animation, saved))
        sheet = Image.open(folder / "sheet.png").convert("RGBA")
        now = [sheet.crop((i * w, 0, (i + 1) * w, h)) for i in range(count)]
        if (durations != previous["durations"] or after[frame - 1].tobytes() != before[frame - 1].tobytes()
                or any(after[i].tobytes() != now[i].tobytes() for i in range(count) if i != frame - 1)):
            raise ValueError("되돌린 그림이 수정 전 그림과 맞지 않습니다. 앱에서 이 컷을 다시 요청하세요.")
        old_hand, _ = load_hand(folder / BASELINE, spec)
        hand, hand_before = _hand_with(folder, spec, frame, old_hand["frames"][frame - 1] if old_hand else None)
        open_items = _open_items(previous)
        if reminder(frame) not in open_items:
            open_items.append(reminder(frame))
        restored = {"frame": frame, "fromAsepriteSha256": previous["asepriteSha256"]}
        if hand is not None:
            restored["hand"] = hand_before
        result = _install_and_check(folder, spec, previous, candidate, hand, open_items, {"restoredCut": restored})
    return {**result, "restoredCut": restored}


def undo_restore(folder, spec):
    previous = reviewed_result(folder, spec, "검토 중인 동작에서만 되돌리기를 취소할 수 있습니다.")
    restored = previous.get("restoredCut")
    count = spec["frameCount"]
    if (not isinstance(restored, dict) or type(restored.get("frame")) is not int or not 1 <= restored["frame"] <= count
            or not isinstance(restored.get("fromAsepriteSha256"), str) or len(restored["fromAsepriteSha256"]) != 64):
        raise ValueError("취소할 컷 되돌리기가 없습니다.")
    frame, source = restored["frame"], restored["fromAsepriteSha256"]
    draft = folder / "draft.aseprite"
    if digest(draft) != previous["asepriteSha256"]:
        raise ValueError("되돌린 뒤 Aseprite에서 저장한 그림이 있어 취소할 수 없습니다.")
    sealed = folder / ".sealed" / f"{source}.aseprite"
    if sealed.parent.is_symlink() or sealed.is_symlink() or not sealed.is_file() or digest(sealed) != source:
        raise ValueError("되돌리기 전 그림을 찾을 수 없어 취소할 수 없습니다.")
    work = folder / ".partrig-anim"
    work.mkdir(exist_ok=True)
    with open(work / "lock", "a+") as lock, TemporaryDirectory(dir=folder) as tmp:
        fcntl.flock(lock, fcntl.LOCK_EX)
        candidate = Path(tmp) / "draft.aseprite"
        aseprite_io.copy_atomic(sealed, candidate)
        if digest(candidate) != source:
            raise ValueError("되돌리기 전 그림을 찾을 수 없어 취소할 수 없습니다.")
        hand = None
        if "hand" in restored and valid_frame(restored["hand"], spec["frameWidth"], spec["frameHeight"]):
            hand, _ = _hand_with(folder, spec, frame, restored["hand"])
        open_items = [item for item in _open_items(previous) if item != reminder(frame)]
        result = _install_and_check(folder, spec, previous, candidate, hand, open_items, None)
    return {**result, "undone": frame}
