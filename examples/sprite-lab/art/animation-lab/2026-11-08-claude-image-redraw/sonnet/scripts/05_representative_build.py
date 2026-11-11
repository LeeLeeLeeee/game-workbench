"""05: build the ONE representative frame (attack pose 2, IMPACT) through the real Aseprite executable and export it.

This runs before the other 11 poses are built.  Output: representative/draft-representative.aseprite,
representative/export-00.png (+ export-sheet.png, export.json), representative/job-build.json
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import numpy as np
from PIL import Image

from common import OUT, read_json, run_aseprite, write_json, log_command

log_command(["python", "scripts/05_representative_build.py"], "representative frame build+export")
rep = OUT / "representative"
rep.mkdir(exist_ok=True)
for f in ("draft-representative.aseprite", "export-00.png", "export-sheet.png", "export.json"):
    (rep / f).unlink(missing_ok=True)
pal = read_json(OUT / "analysis" / "palette.json")["palette"]
job = {"file": str(rep / "draft-representative.aseprite"), "canvas": [96, 84], "palette": pal, "layer": "pixels",
       "frames": [{"png": str(OUT / "analysis" / "placed" / "attack-1.png"), "duration_ms": 200}],
       "tags": [{"name": "attack-reference-pose2", "from": 1, "to": 1}]}
jp = rep / "job-build.json"
write_json(jp, job)
rc, so, se = run_aseprite(["-b", "--script-param", f"in={jp}", "--script", OUT / "scripts" / "build_sprite.lua"],
                          "build representative frame (attack pose 2)")
assert rc == 0, (so, se)
rc, so, se = run_aseprite(["-b", rep / "draft-representative.aseprite", "--save-as", rep / "export-{frame00}.png"], "export representative 1x")
assert rc == 0, (so, se)
rc, so, se = run_aseprite(["-b", rep / "draft-representative.aseprite", "--sheet", rep / "export-sheet.png", "--sheet-type", "horizontal",
                           "--data", rep / "export.json", "--format", "json-array", "--list-tags", "--list-layers"],
                          "export representative sheet+json")
assert rc == 0, (so, se)
a = np.array(Image.open(rep / "export-00.png"))
b = np.array(Image.open(OUT / "analysis" / "placed" / "attack-1.png"))
print("export == planned logical pixels:", bool(np.array_equal(a, b)), a.shape)
