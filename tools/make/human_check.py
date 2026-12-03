"""Validate the human review list next to a maker stage or animation request."""

import hashlib
import json
from io import BytesIO
import re
from pathlib import Path

FILE = "human-check.json"
MAKER_STAGES = ("01-design", "04-touch", "05-joints", "06-parts")


def _image_path(value):
    return (isinstance(value, str) and value.lower().endswith(".png")
            and not re.search(r'[:\\\x00-\x1f]', value)
            and all(part not in ("", ".", "..") for part in value.split("/")))


def _text(value, limit):
    return isinstance(value, str) and bool(value.strip()) and len(value) <= limit


def validate(path, *, stage=None, frame_count=None, candidates=()):
    """Return a list of format errors. Paths are relative to the asset or request."""
    path = Path(path)
    stage = stage or (path.parent.name if path.parent.name in MAKER_STAGES else "animation")
    root = (path.parent if stage == "animation" else path.parent.parent).resolve()
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        return [f"{FILE}을 읽을 수 없습니다. {error}"]
    if (not isinstance(raw, dict) or type(raw.get("version")) is not int
            or raw["version"] != 1 or raw.get("stage") != stage):
        return ["version은 1, stage는 현재 단계여야 합니다."]

    subject = raw.get("subject")
    if not isinstance(subject, list) or not subject:
        return ["subject에 확인한 그림 경로와 SHA-256을 적으세요."]
    from PIL import Image

    sizes = {}
    for entry in subject:
        if not isinstance(entry, dict) or not _image_path(entry.get("path")):
            return ["subject.path는 에셋 또는 요청 폴더 안의 PNG 상대 경로여야 합니다."]
        name, digest = entry["path"], entry.get("sha256")
        if name in sizes or not isinstance(digest, str) or not re.fullmatch(r"[0-9a-fA-F]{64}", digest):
            return [f"subject의 중복 경로나 SHA-256을 확인하세요. ({name})"]
        try:
            image = (root / name).resolve()
            if not image.is_relative_to(root):
                return [f"subject.path가 폴더를 벗어납니다. ({name})"]
            data = image.read_bytes()
            with Image.open(BytesIO(data)) as png:
                if png.format != "PNG":
                    return [f"subject.path가 PNG가 아닙니다. ({name})"]
                sizes[name] = png.size
        except (OSError, ValueError, RuntimeError, Image.DecompressionBombError):
            return [f"subject 그림을 읽을 수 없습니다. ({name})"]
        if hashlib.sha256(data).hexdigest() != digest.lower():
            return [f"subject의 SHA-256이 지금 그림과 다릅니다. ({name})"]
    if stage == "01-design" and not all(name in sizes for name in candidates):
        return ["subject에 남은 디자인 후보를 모두 넣으세요."]

    items = raw.get("items")
    if not isinstance(items, list) or not 3 <= len(items) <= 5:
        return ["items는 3–5개여야 합니다."]
    ids = set()
    errors = []
    for index, item in enumerate(items, 1):
        ident = item.get("id") if isinstance(item, dict) else None
        if not isinstance(ident, str) or not re.fullmatch(r"[a-z0-9-]{1,32}", ident) or ident in ids:
            errors.append(f"{index}번째 항목의 id가 잘못되었거나 중복됩니다.")
            continue
        ids.add(ident)
        if not _text(item.get("what"), 80) or not _text(item.get("why"), 160):
            errors.append(f"{ident}: what은 1–80자, why는 1–160자로 적으세요.")
        locations = item.get("where")
        if not isinstance(locations, list) or not locations:
            errors.append(f"{ident}: where에 위치를 하나 이상 적으세요.")
            continue
        for location in locations:
            location = location if isinstance(location, dict) else {}
            problem = _location_problem(location, stage, sizes, frame_count)
            if problem:
                errors.append(f"{ident}: {problem}")
    return errors


def _location_problem(location, stage, sizes, frame_count):
    if stage == "animation":
        frames = location.get("frames")
        if (set(location) != {"frames"} or not isinstance(frames, list) or not frames
                or any(type(n) is not int or n < 1 or (frame_count is not None and n > frame_count) for n in frames)):
            return "where.frames에 범위 안의 프레임 번호를 1부터 적으세요."
        return None
    name = location.get("image")
    if not isinstance(name, str) or name not in sizes or not set(location) <= {"image", "box"}:
        return "where.image는 subject에 있는 그림이어야 합니다."
    if "box" not in location:
        return None
    box = location["box"]
    if not isinstance(box, list) or len(box) != 4 or not all(type(n) is int for n in box):
        return "where.box는 [x, y, w, h] 정수 네 개여야 합니다."
    x, y, width, height = box
    image_width, image_height = sizes[name]
    if min(x, y) < 0 or min(width, height) < 1 or x + width > image_width or y + height > image_height:
        return "where.box가 그림 크기를 벗어납니다."
    return None
