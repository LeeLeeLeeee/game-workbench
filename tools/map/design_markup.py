"""Verify and carry a sent design or touch-up image into the next attempt."""
import hashlib
import json
import os
import re
import shutil
from pathlib import Path
from io import BytesIO
from tempfile import mkdtemp

STEP = "01-design"
TOUCH = "04-touch"
ERROR = "보낸 디자인 표시를 읽을 수 없습니다. 요청에 보낸 원본·마스크·표시 파일을 복원한 뒤 다시 실행하세요."


TOUCH_ERROR = ERROR.replace("디자인", "손질")


class MarkupError(ValueError):
    pass


def digest(data):
    return hashlib.sha256(data).hexdigest()


def location(d, attempt=None, sid=STEP):
    folder = d.resolve() / sid
    if attempt is not None:
        folder /= f"_attempt-{attempt}"
    return folder / ".markup"


def read(d, folder, ref, sid=STEP):
    try:
        if not isinstance(ref, dict) or not re.fullmatch(r"[a-f0-9]{64}", ref.get("sha256", "")):
            raise ValueError("reference")
        if folder.resolve() != folder or not folder.is_relative_to(d.resolve()):
            raise ValueError("folder")

        def checked(name, sha):
            path = folder / name
            if path.is_symlink():
                raise ValueError(name)
            data = path.read_bytes()
            if digest(data) != sha:
                raise ValueError(name)
            return data

        raw = checked("markup.json", ref["sha256"])
        record = json.loads(raw)
        source = record["source"]
        marks = record["marks"]
        width, height = source["width"], source["height"]
        if (record["version"] != 1 or record["id"] != ref["id"] or record["revision"] != ref["revision"]
                or source["kind"] != ("touch" if sid == TOUCH else "design") or source["attempt"] != ref["attempt"]
                or not isinstance(source["file"], str)
                or type(width) is not int or type(height) is not int or min(width, height) < 1
                or not isinstance(marks, list) or not 1 <= len(marks) <= 16):
            raise ValueError("record")
        files = {
            "markup.json": raw, "source.png": checked("source.png", source["sha256"]),
            "mask.png": checked("mask.png", record["maskSha256"]),
        }
        for i, mark in enumerate(marks, start=1):
            name = f"mask-{i}.png"
            left, top, right, bottom = mark["bounds"]
            if (mark["mask"] != name or not isinstance(mark["text"], str) or not mark["text"].strip()
                    or not all(type(value) is int for value in (left, top, right, bottom))
                    or not (0 <= left <= right < width and 0 <= top <= bottom < height)):
                raise ValueError("mark")
            files[name] = checked(name, mark["maskSha256"])
        return record, files
    except (OSError, ValueError, TypeError, KeyError) as error:
        raise MarkupError(f"{TOUCH_ERROR if sid == TOUCH else ERROR} ({folder})") from error


def pending(d, decision, step, kind):
    ref = decision["markup"]
    sid = decision["step"]
    allowed_step = sid == STEP and kind in ("character", "item")
    if (not allowed_step or decision["kind"] != "redo"
            or not isinstance(ref, dict) or ref.get("attempt") != step["attempt"]
            or not re.fullmatch(r"[a-f0-9]{64}", str(ref.get("sha256")))):
        raise MarkupError("보낸 표시의 시도나 단계를 확인할 수 없습니다.")
    path = Path("sent") / ref["sha256"]
    folder = location(d, sid=sid) / path
    if not folder.is_dir():
        folder = location(d, step["attempt"], sid=sid) / path
    record, files = read(d, folder, ref, sid)
    allowed = step["candidates"] + [entry["file"] for entry in step["outputs"]]
    if record["source"]["file"] not in allowed:
        raise MarkupError(TOUCH_ERROR if sid == TOUCH else ERROR)
    return files, {}


def carry(d, files, sid=STEP, seed=None):
    root = location(d, sid=sid)
    if root.resolve() != root:
        raise MarkupError(TOUCH_ERROR if sid == TOUCH else ERROR)
    staging = None
    try:
        root.mkdir(exist_ok=True)
        staging = Path(mkdtemp(prefix=".input-", dir=root))
        for name, content in files.items():
            (staging / name).write_bytes(content)
        os.rename(staging, root / "input")
        for name, content in (seed or {}).items():
            with (root.parent / name).open("xb") as output:
                output.write(content)
    except OSError as error:
        raise MarkupError(TOUCH_ERROR if sid == TOUCH else ERROR) from error
    finally:
        if staging is not None:
            shutil.rmtree(staging, ignore_errors=True)


def current(d, step, decisions, sid=STEP):
    if not step:
        return None
    ref = next((dec["markup"] for dec in reversed(decisions)
                if dec.get("step") == sid and dec.get("kind") == "redo" and dec["id"] in step["handled"]
                and isinstance(dec.get("markup"), dict) and dec["markup"].get("attempt") == step["attempt"] - 1), None)
    if ref is None:
        return None
    folder = location(d, sid=sid) / "input"
    record, files = read(d, folder, ref, sid)
    source = record["source"]
    result = {
        "source": str(folder / "source.png"), "candidate": source["file"], "mask": str(folder / "mask.png"),
        "record": str(folder / "markup.json"), "sha256": ref["sha256"],
        "width": source["width"], "height": source["height"],
        "marks": [{"number": i, "bounds": mark["bounds"], "text": mark["text"]}
                  for i, mark in enumerate(record["marks"], start=1)],
    }

    if sid == TOUCH:
        for i, mark in enumerate(result["marks"], start=1):
            name = f"mask-{i}.png"
            mark.update(mask=str(folder / name), spans=mask_spans(files[name], source["width"], source["height"]))
    return result


def mask_spans(data, width, height):
    """[y, x start, x end exclusive] runs of marked pixels, in reading order."""
    from PIL import Image

    try:
        mask = Image.open(BytesIO(data)).convert("L")
        if mask.size != (width, height):
            raise ValueError("mask size")
        spans = []
        for y in range(height):
            row = mask.crop((0, y, width, y + 1)).tobytes()
            start = None
            for x, value in enumerate((*row, 0)):
                if value and start is None:
                    start = x
                if not value and start is not None:
                    spans.append([y, start, x])
                    start = None
        return spans
    except (OSError, ValueError) as error:
        raise MarkupError("보낸 손질 마스크를 읽을 수 없습니다.") from error
