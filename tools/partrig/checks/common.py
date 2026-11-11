"""Shared helpers for the partrig checks: loading, tile rows, findings."""
from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path

import numpy as np

ZERO_BUDGET = {"dw": [0, 0], "dh": [0, 0], "dpx": [0, 0]}


def load_json(x):
    """A dict passes through; a path is read as UTF-8 JSON."""
    if isinstance(x, dict):
        return x
    return json.loads(Path(x).read_text(encoding="utf-8"))


def sha256_file(path) -> str:
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def hex_rgba(h: str) -> tuple[int, int, int, int]:
    h = h.lstrip("#")
    a = int(h[6:8], 16) if len(h) >= 8 else 255
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), a


def hex6(h: str) -> str:
    return "#" + h.lstrip("#")[:6].lower()


def mask_bbox(mask: np.ndarray):
    """[x, y, w, h] of the True pixels, or None."""
    ys, xs = np.nonzero(mask)
    if not len(xs):
        return None
    return [int(xs.min()), int(ys.min()), int(xs.max() - xs.min() + 1), int(ys.max() - ys.min() + 1)]


def edge_mask(opaque: np.ndarray) -> np.ndarray:
    """Opaque pixels with a transparent 4-neighbour or the image border next to them."""
    pad = np.pad(opaque, 1, constant_values=False)
    inner = pad[:-2, 1:-1] & pad[2:, 1:-1] & pad[1:-1, :-2] & pad[1:-1, 2:]
    return opaque & ~inner


def dilate8(mask: np.ndarray) -> np.ndarray:
    pad = np.pad(mask, 1, constant_values=False)
    h, w = mask.shape
    out = np.zeros_like(mask)
    for dy in (0, 1, 2):
        for dx in (0, 1, 2):
            out |= pad[dy:dy + h, dx:dx + w]
    return out


def points(mask: np.ndarray, limit: int = 64, dx: int = 0, dy: int = 0) -> list[list[int]]:
    """Row-major list of [x, y] for True pixels, shifted by (dx, dy)."""
    ys, xs = np.nonzero(mask)
    return [[int(x) + dx, int(y) + dy] for y, x in list(zip(ys, xs))[:limit]]


def finding(check, level, msg, frame=None, part=None, variant=None, at=None, data=None) -> dict:
    return {"check": check, "level": level, "frame": frame, "part": part, "variant": variant,
            "at": None if at is None else [int(at[0]), int(at[1])], "msg": msg, "data": data or {}}


def _check_rank(check: str):
    m = re.fullmatch(r"([A-Z]+)(\d+)", check or "")
    if not m:
        return (2, check or "", 0)
    return (0 if m.group(1) == "R" else 1, m.group(1), int(m.group(2)))


def report(findings: list[dict], frame_order: dict[str, int] | None = None, **extra) -> dict:
    """{fail, warn, findings}: FAIL first, then check number, then frame order (5-3)."""
    order = frame_order or {}
    findings = sorted(findings, key=lambda f: (f["level"] != "FAIL", _check_rank(f["check"]),
                                               -1 if f["frame"] is None else order.get(f["frame"], 1 << 20)))
    out = {"fail": sum(f["level"] == "FAIL" for f in findings),
           "warn": sum(f["level"] == "WARN" for f in findings),
           "findings": findings}
    out.update(extra)
    return out


def find_root(rig: dict, rig_path: Path | None, root=None) -> Path | None:
    """PARTRIG_ROOT: given, else the nearest ancestor of rig.json under which source.file exists."""
    if root is not None:
        return Path(root)
    src = (rig.get("source") or {}).get("file")
    if rig_path is None or not src:
        return None
    for anc in Path(rig_path).resolve().parents:
        if (anc / src).exists():
            return anc
    return None
