"""01: losslessly crop each 2x2 source sheet into four full cells; record hashes and cut rects.

Output: crops/<motion>-<n>.png (n = 0..3, read order TL,TR,BL,BR), analysis/crops.json
Lossless proof: pasting the four crops back reproduces the source RGBA bytes exactly.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import numpy as np
from PIL import Image

from common import CELLS, MOTIONS, OUT, REFS, SPLIT_X, SPLIT_Y, log_command, sha256_bytes, sha256_file, write_json, write_status

log_command(["python", "scripts/01_crop.py"], "lossless 2x2 crop")
(OUT / "crops").mkdir(exist_ok=True)
(OUT / "analysis").mkdir(exist_ok=True)

report = {"version": 1, "split": {"x": SPLIT_X, "y": SPLIT_Y}, "sources": {}}
for motion in MOTIONS:
    src_path = REFS / f"{motion}-v1.png"
    src = Image.open(src_path)
    assert src.size == (1341, 1173) and src.mode == "RGBA", (src.size, src.mode)
    src_arr = np.array(src)
    rebuilt = np.zeros_like(src_arr)
    cells = []
    for n, (x, y, w, h) in enumerate(CELLS):
        crop = src.crop((x, y, x + w, y + h))  # PIL crop is a pure pixel copy
        arr = np.array(crop)
        rebuilt[y:y + h, x:x + w] = arr
        out = OUT / "crops" / f"{motion}-{n}.png"
        crop.save(out)
        cells.append({
            "pose": n,
            "readOrder": ["top-left", "top-right", "bottom-left", "bottom-right"][n],
            "cutRect": {"x": x, "y": y, "w": w, "h": h},
            "file": str(out.relative_to(OUT)),
            "pngSha256": sha256_file(out),
            "rgbaSha256": sha256_bytes(arr.tobytes()),
        })
    lossless = bool(np.array_equal(rebuilt, src_arr))
    report["sources"][motion] = {
        "file": str(src_path),
        "sha256": sha256_file(src_path),
        "size": [src.size[0], src.size[1]],
        "mode": src.mode,
        "losslessReassembly": lossless,
        "cells": cells,
    }
    assert lossless, f"{motion}: crop is not lossless"
    print(motion, "ok", report["sources"][motion]["sha256"][:12], [c["rgbaSha256"][:8] for c in cells])

write_json(OUT / "analysis" / "crops.json", report)
write_status("analyzing", "12 cells cropped losslessly; grid/palette analysis in progress")
print("done")
