"""Lossless 2x2 cell crop of the three generated reference sheets.

usage: python -I scripts/crop.py <experiment_dir> <out_dir>
Writes <out_dir>/sources/<motion>/cell-<n>.png (n = 1..4, read order TL, TR, BL, BR)
and <out_dir>/sources/crops.json with sheet SHA-256, cut rectangles (x, y, w, h) and crop hashes.
Pixels are copied byte-for-byte (RGBA, no resampling, no alpha change).
"""
import hashlib
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

SPLIT_X, SPLIT_Y = 670, 586
MOTIONS = ("idle", "walk", "attack")


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def main(exp, out):
    exp, out = Path(exp), Path(out)
    record = {"split": {"x": SPLIT_X, "y": SPLIT_Y}, "order": "1=top-left 2=top-right 3=bottom-left 4=bottom-right",
              "motions": {}}
    for motion in MOTIONS:
        sheet = exp / "references" / f"{motion}-v1.png"
        image = Image.open(sheet)
        assert image.mode == "RGBA", image.mode
        w, h = image.size
        assert (w, h) == (1341, 1173), (w, h)
        rects = [(0, 0, SPLIT_X, SPLIT_Y), (SPLIT_X, 0, w - SPLIT_X, SPLIT_Y),
                 (0, SPLIT_Y, SPLIT_X, h - SPLIT_Y), (SPLIT_X, SPLIT_Y, w - SPLIT_X, h - SPLIT_Y)]
        full = np.array(image)
        cells = []
        for n, (x, y, cw, ch) in enumerate(rects, 1):
            cell = full[y:y + ch, x:x + cw].copy()
            target = out / "sources" / motion / f"cell-{n}.png"
            target.parent.mkdir(parents=True, exist_ok=True)
            Image.fromarray(cell, "RGBA").save(target)
            back = np.array(Image.open(target))
            assert np.array_equal(back, cell), target
            cells.append({"cell": n, "rect": {"x": x, "y": y, "width": cw, "height": ch},
                          "file": str(target.relative_to(out)), "sha256": sha(target),
                          "pixelSha256": hashlib.sha256(cell.tobytes()).hexdigest()})
        # The four cells tile the sheet exactly.
        assert sum(c["rect"]["width"] * c["rect"]["height"] for c in cells) == w * h
        record["motions"][motion] = {"sheet": str(sheet.resolve()), "sheetSha256": sha(sheet), "size": [w, h], "cells": cells}
    (out / "sources" / "crops.json").write_text(json.dumps(record, indent=2) + "\n")
    print(json.dumps(record, indent=2))


if __name__ == "__main__":
    main(*sys.argv[1:3])
