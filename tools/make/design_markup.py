"""Verify and carry the displayed design candidate and masks into the next attempt."""
import hashlib
import json
import os
import re
import shutil
from pathlib import Path
from tempfile import mkdtemp

STEP = "01-design"
ERROR = "보낸 디자인 표시를 읽을 수 없습니다. 요청에 보낸 원본·마스크·표시 파일을 복원한 뒤 다시 실행하세요."


class MarkupError(ValueError):
    pass


def digest(data):
    return hashlib.sha256(data).hexdigest()


def location(d, attempt=None):
    folder = d.resolve() / STEP
    if attempt is not None:
        folder /= f"_attempt-{attempt}"
    return folder / ".markup"


def read(d, folder, ref):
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
                or source["kind"] != "design" or source["attempt"] != ref["attempt"]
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
        raise MarkupError(f"{ERROR} ({folder})") from error


def pending(d, decision, step, kind):
    ref = decision["markup"]
    if (kind not in ("character", "item") or decision["step"] != STEP or decision["kind"] != "redo"
            or not isinstance(ref, dict) or ref.get("attempt") != step["attempt"]
            or not re.fullmatch(r"[a-f0-9]{64}", str(ref.get("sha256")))):
        raise MarkupError(ERROR)
    path = Path("sent") / ref["sha256"]
    folder = location(d) / path
    if not folder.is_dir():
        folder = location(d, step["attempt"]) / path
    record, files = read(d, folder, ref)
    allowed = step["candidates"] + [entry["file"] for entry in step["outputs"]]
    if record["source"]["file"] not in allowed:
        raise MarkupError(ERROR)
    return files


def carry(d, files):
    root = location(d)
    if root.resolve() != root:
        raise MarkupError(ERROR)
    staging = None
    try:
        root.mkdir(exist_ok=True)
        staging = Path(mkdtemp(prefix=".input-", dir=root))
        for name, content in files.items():
            (staging / name).write_bytes(content)
        os.rename(staging, root / "input")
    except OSError as error:
        raise MarkupError(ERROR) from error
    finally:
        if staging is not None:
            shutil.rmtree(staging, ignore_errors=True)


def current(d, step, decisions):
    if not step:
        return None
    ref = next((dec["markup"] for dec in reversed(decisions)
                if dec.get("step") == STEP and dec.get("kind") == "redo" and dec["id"] in step["handled"]
                and isinstance(dec.get("markup"), dict) and dec["markup"].get("attempt") == step["attempt"] - 1), None)
    if ref is None:
        return None
    folder = location(d) / "input"
    record, _ = read(d, folder, ref)
    source = record["source"]
    return {
        "source": str(folder / "source.png"), "candidate": source["file"], "mask": str(folder / "mask.png"),
        "record": str(folder / "markup.json"), "sha256": ref["sha256"],
        "width": source["width"], "height": source["height"],
        "marks": [{"number": i, "bounds": mark["bounds"], "text": mark["text"]}
                  for i, mark in enumerate(record["marks"], start=1)],
    }
