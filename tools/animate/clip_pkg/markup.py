"""Load the app's pinned markup snapshots and return one mask per marked frame."""
import hashlib
import json
import re
from io import BytesIO

from .dependencies import Image


def read_markup_masks(folder, spec):
    masks = {}
    for ref in (spec.get("attachments") or {}).get("markup", []):
        # The B0 attachment contract also allowed references without a record hash.
        if isinstance(ref, dict) and "sha256" not in ref:
            continue
        frame = ref.get("frame") if isinstance(ref, dict) else None
        try:
            masks[frame] = _read_mask(folder, spec, ref, masks)
        except (OSError, ValueError, TypeError, KeyError) as error:
            raise ValueError(
                f"{frame or '?'}번 프레임에 보낸 표시를 읽을 수 없습니다. "
                f"원본·마스크·표시 파일을 확인하고 앱에서 표시를 다시 저장해 요청하세요. ({error})"
            ) from error
    return masks


def _read_mask(folder, spec, ref, masks):
    key, revision, frame = ref["id"], ref["revision"], ref["frame"]
    if (not _hash(key) or type(revision) is not int or revision < 1
            or type(frame) is not int or not 1 <= frame <= spec["frameCount"] or frame in masks):
        raise ValueError("request.json")
    path = folder / ".markup" / key / f"rev-{revision}"
    dimensions = (spec["frameWidth"], spec["frameHeight"])

    def checked(name, digest):
        file = path / name
        if file.resolve() != file or not file.is_file() or file.stat().st_size > 32 * 1024 * 1024:
            raise ValueError(name)
        data = file.read_bytes()
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError(name)
        return data

    def picture(name, digest, *, mask=False):
        try:
            with Image.open(BytesIO(checked(name, digest)), formats=("PNG",)) as image:
                if image.size != dimensions:
                    raise ValueError(name)
                image.load()
                if not mask:
                    return
                if image.mode != "L" or any(image.histogram()[1:255]) or image.getbbox() is None:
                    raise ValueError(name)
                return image.copy()
        except (OSError, Image.DecompressionBombError) as error:
            raise ValueError(name) from error

    record = json.loads(checked("markup.json", ref["sha256"]))
    source, marks = record["source"], record["marks"]
    basis = source["animation"]
    job = basis["jobId"]
    if (record["version"] != 1 or record["id"] != key or record["revision"] != revision
            or source["kind"] != "animation" or source["file"] != "sheet.png" or source["attempt"] != 1
            or (source["width"], source["height"]) != dimensions
            or basis["frame"] != frame or not _hash(basis["sheetSha256"])
            or not isinstance(job, str) or not re.fullmatch(r"[a-f0-9-]{36}", job)
            or hashlib.sha256(f"{job}/{frame}".encode()).hexdigest() != key
            or not isinstance(marks, list) or not 1 <= len(marks) <= 16):
        raise ValueError("markup.json")

    picture("source.png", source["sha256"])
    for i, mark in enumerate(marks, 1):
        name = f"mask-{i}.png"
        if mark["mask"] != name or not isinstance(mark["text"], str) or not mark["text"].strip():
            raise ValueError("markup.json")
        picture(name, mark["maskSha256"], mask=True)
    return picture("mask.png", record["maskSha256"], mask=True)


def _hash(value):
    return isinstance(value, str) and re.fullmatch(r"[a-f0-9]{64}", value) is not None
