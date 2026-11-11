"""same_pixels: prove two sprites (or two folders of PNGs) look the same, pixel for pixel.

Fully transparent pixels compare equal whatever their RGB. For .aseprite files every layer
(hidden ones too) is exported per frame, plus the visible composite, so a change under another
layer is not missed.

CLI: python3 tools/partrig/colour/same_pixels.py A B   (two folders or two .aseprite files)
prints {"same", "files", "px", "differ", "missing"}; exit 0 when the same, 1 when not, 2 on bad arguments.
"""
from __future__ import annotations

import sys

sys.dont_write_bytecode = True

import json
import tempfile
from pathlib import Path

if __package__ in (None, ""):  # run as a file (PEP 366)
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    __package__ = "colour"

import numpy as np
from PIL import Image

from . import aseprite_run


def load(path) -> np.ndarray:
    a = np.asarray(Image.open(path).convert("RGBA")).copy()
    a[a[..., 3] == 0] = 0
    return a


def compare_dirs(a, b) -> dict:
    a, b = Path(a), Path(b)
    na = {p.name for p in a.glob("*.png")}
    nb = {p.name for p in b.glob("*.png")}
    differ, total = {}, 0
    for n in sorted(na & nb):
        x, y = load(a / n), load(b / n)
        if x.shape != y.shape:
            differ[n] = {"px": None, "shape": [list(x.shape), list(y.shape)]}
            continue
        d = (x != y).any(-1)
        if d.any():
            ys, xs = np.nonzero(d)
            differ[n] = {"px": int(d.sum()), "first": [int(xs[0]), int(ys[0])]}
            total += int(d.sum())
    missing = sorted(na ^ nb)
    return {"same": not differ and not missing and bool(na), "files": len(na & nb), "px": total,
            "differ": differ, "missing": missing}


def export_all(file, out_dir):
    """Every layer of every frame (hidden included) and the visible composite of every frame."""
    out = Path(out_dir)
    aseprite_run.export_frames(file, out, split_tags=False, all_layers=True, split_layers=True)
    aseprite_run.export_frames(file, out, split_tags=False)


def compare_files(file_a, file_b) -> dict:
    with tempfile.TemporaryDirectory(prefix="partrig-same-") as tmp:
        da, db = Path(tmp) / "a", Path(tmp) / "b"
        export_all(file_a, da)
        export_all(file_b, db)
        return compare_dirs(da, db)


def same_pixels(a, b) -> dict:
    """Folders are compared as they are; anything else is treated as a sprite file."""
    return compare_dirs(a, b) if Path(a).is_dir() and Path(b).is_dir() else compare_files(a, b)


def main(argv=None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    if len(argv) != 2 or not all(Path(p).exists() for p in argv):
        print("usage: same_pixels.py A B (folders of PNGs or .aseprite files)", file=sys.stderr)
        return 2
    rep = same_pixels(*argv)
    json.dump(rep, sys.stdout)
    sys.stdout.write("\n")
    return 0 if rep["same"] else 1


if __name__ == "__main__":
    sys.exit(main())
