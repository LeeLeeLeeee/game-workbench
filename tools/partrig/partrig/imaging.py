"""Frame PNGs from Aseprite, RGBA diffs, compare/render/review images (spec 5-5, 6-1)."""
from __future__ import annotations

import re
import shutil
from pathlib import Path

import numpy as np
from PIL import Image

from . import aseprite

LIGHT = (0xE8, 0xE8, 0xE8, 255)
DARK = (0x10, 0x10, 0x10, 255)
STAMP = ".source_sha256"


def export_frames(file: Path, frames_dir: Path, sha: str) -> Path:
    """build/frames/<tag>-<i>.png with i from 1. Skipped when the stamp matches the file sha."""
    stamp = frames_dir / STAMP
    if stamp.is_file() and stamp.read_text().strip() == sha:
        return frames_dir
    if frames_dir.exists():
        shutil.rmtree(frames_dir)
    tmp = frames_dir.with_name(frames_dir.name + ".tmp")
    if tmp.exists():
        shutil.rmtree(tmp)
    tmp.mkdir(parents=True)
    aseprite.export_tag_frames(file, tmp)
    frames_dir.mkdir(parents=True)
    pat = re.compile(r"^(.*)-(\d+)\.png$")
    for p in tmp.iterdir():
        m = pat.match(p.name)
        if m:
            p.rename(frames_dir / f"{m.group(1)}-{int(m.group(2)) + 1}.png")
    shutil.rmtree(tmp)
    stamp.write_text(sha + "\n")
    return frames_dir


def frame_path(frames_dir: Path, label: str) -> Path:
    tag, i = label.rsplit(":", 1)
    return frames_dir / f"{tag}-{i}.png"


def load_rgba(path: Path) -> np.ndarray:
    with Image.open(path) as im:
        a = np.asarray(im.convert("RGBA")).copy()
    a[a[..., 3] == 0] = 0
    return a


def diff(a: np.ndarray, b: np.ndarray) -> tuple[int, list[int] | None]:
    d = np.any(a != b, axis=2)
    n = int(d.sum())
    if not n:
        return 0, None
    ys, xs = np.nonzero(d)
    return n, [int(xs.min()), int(ys.min()), int(xs.max() - xs.min() + 1), int(ys.max() - ys.min() + 1)]


def on_bg(a: np.ndarray, bg) -> Image.Image:
    base = Image.new("RGBA", (a.shape[1], a.shape[0]), bg)
    base.alpha_composite(Image.fromarray(a, "RGBA"))
    return base


def scaled(img: Image.Image, s: int) -> Image.Image:
    return img.resize((img.width * s, img.height * s), Image.NEAREST) if s != 1 else img


def compare_png(pairs: list[tuple[np.ndarray, np.ndarray]], out: Path, scale: int = 4) -> Path:
    """Rows of before | after at 4x on the light background."""
    gap = 4
    h, w = pairs[0][0].shape[:2]
    sheet = Image.new("RGBA", (w * scale * 2 + gap * 3, (h * scale + gap) * len(pairs) + gap), (180, 180, 180, 255))
    for r, (a, b) in enumerate(pairs):
        y = gap + r * (h * scale + gap)
        sheet.paste(scaled(on_bg(a, LIGHT), scale), (gap, y))
        sheet.paste(scaled(on_bg(b, LIGHT), scale), (gap * 2 + w * scale, y))
    out.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out)
    return out


def tile_rgba(raw: bytes, w: int, h: int, colors: list[str]) -> np.ndarray:
    lut = np.zeros((256, 4), np.uint8)
    for i, c in enumerate(colors[:256]):
        lut[i] = [int(c[1:3], 16), int(c[3:5], 16), int(c[5:7], 16), int(c[7:9], 16) if len(c) >= 9 else 255]
    lut[0] = 0
    return lut[np.frombuffer(raw, np.uint8).reshape(h, w)]


def strip(frames: list[np.ndarray], scale: int, bg, onion: list[list[np.ndarray]] | None = None) -> Image.Image:
    h, w = frames[0].shape[:2]
    out = Image.new("RGBA", (w * scale * len(frames), h * scale), bg)
    for k, a in enumerate(frames):
        cell = Image.new("RGBA", (w, h), bg)
        for ghost in (onion[k] if onion else []):
            g = ghost.copy()
            g[..., 3] = (g[..., 3].astype(np.uint16) * 35 // 100).astype(np.uint8)
            cell.alpha_composite(Image.fromarray(g, "RGBA"))
        cell.alpha_composite(Image.fromarray(a, "RGBA"))
        out.paste(scaled(cell, scale), (k * w * scale, 0))
    return out


def gif(frames: list[np.ndarray], durations: list[int], out: Path, scale: int = 4, bg=LIGHT) -> Path:
    imgs = [scaled(on_bg(a, bg), scale).convert("RGB") for a in frames]
    imgs[0].save(out, save_all=True, append_images=imgs[1:], duration=durations, loop=0, disposal=2)
    return out
