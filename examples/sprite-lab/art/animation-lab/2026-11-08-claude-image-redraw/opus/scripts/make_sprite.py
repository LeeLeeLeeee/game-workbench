"""Build the editable .aseprite with the real Aseprite CLI, then export sheet/json/frames from the SAVED file.

usage: python -I scripts/make_sprite.py <out_dir> <input_frames_dir> <target_dir> <tag> [corrections.json]
 corrections.json {"corrections": [{sourceKey, logical [i, j], before "#hex"|null, after "#hex"|null, reason, ...}]}
 lists edits in the source cell's logical grid; place.json in <input_frames_dir> converts them to canvas
 pixels (canvas = logical + translation) for every frame made from that cell. null = transparent.
 1. aseprite -b --script-param in=<job.json> --script scripts/build_sprite.lua   (creates draft.aseprite;
    corrections are applied inside Aseprite and checked against their "before" pixel)
 2. aseprite -b draft.aseprite --sheet sheet.png --sheet-type horizontal --data export.json
       --format json-array --list-tags --list-layers
 3. aseprite -b draft.aseprite --save-as frames/{frame00}.png
Every command line is appended to command-log.txt. Durations: DURATION_MS per frame.
"""
import json
import subprocess
import sys
from pathlib import Path

ASEPRITE = "/opt/homebrew/bin/aseprite"
DURATION_MS = 200


def run(out, args):
    line = " ".join(str(a) for a in args)
    with open(out / "command-log.txt", "a") as log:
        from datetime import datetime, timezone
        log.write(f"{datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')} $ {line}\n")
    r = subprocess.run([str(a) for a in args], capture_output=True, text=True, timeout=180)
    if r.returncode != 0:
        raise SystemExit(f"aseprite failed ({r.returncode}): {line}\nstdout:{r.stdout}\nstderr:{r.stderr}")
    return r


def main(out, src, target, tag, corrections=None):
    out, src, target = Path(out).resolve(), Path(src).resolve(), Path(target).resolve()
    target.mkdir(parents=True, exist_ok=True)
    (target / "frames").mkdir(exist_ok=True)
    pngs = sorted(p for p in src.glob("[0-9][0-9].png"))
    pal = json.loads((out / "palette.json").read_text())
    place = json.loads((src / "place.json").read_text())

    def rgba(h):
        return [0, 0, 0, 0] if h is None else [int(h[1:3], 16), int(h[3:5], 16), int(h[5:7], 16), 255]

    canvas_fixes = []
    # 1) automated small-light-feature normalization edits (computed by frames.py), applied first
    norm = src / "normalize.json"
    if norm.exists():
        for e in json.loads(norm.read_text())["edits"]:
            canvas_fixes.append({"frame": e["frame"], "x": e["x"], "y": e["y"], "before": e["before"],
                                 "after": e["after"], "reason": f"{e['sourceKey']}: {e['reason']}"})
    # 2) manual corrections chosen after looking at the source (corrections.json)
    for c in (json.loads(Path(corrections).read_text())["corrections"] if corrections else []):
        for fr in place["frames"]:
            if fr["sourceKey"] != c["sourceKey"]:
                continue
            tx, ty = fr["translationLogicalPx"]
            canvas_fixes.append({"frame": fr["frame"], "x": c["logical"][0] + tx, "y": c["logical"][1] + ty,
                                 "before": rgba(c["before"]), "after": rgba(c["after"]),
                                 "reason": f"{c['id']} {c['sourceKey']}: {c['reason']}"})
    job = {"file": str(target / "draft.aseprite"), "canvas": [96, 84],
           "palette": [c["hex"] for c in pal["colours"]],
           "frames": [{"png": str(p), "duration_ms": DURATION_MS} for p in pngs],
           "tag": tag,
           "corrections": canvas_fixes,
           "log": str(target / "build.log")}
    jobfile = target / "build-job.json"
    jobfile.write_text(json.dumps(job, indent=1) + "\n")
    run(out, [ASEPRITE, "-b", "--script-param", f"in={jobfile}", "--script", out / "scripts" / "build_sprite.lua"])
    run(out, [ASEPRITE, "-b", target / "draft.aseprite", "--sheet", target / "sheet.png", "--sheet-type",
              "horizontal", "--data", target / "export.json", "--format", "json-array", "--list-tags",
              "--list-layers"])
    run(out, [ASEPRITE, "-b", target / "draft.aseprite", "--save-as", target / "frames" / "{frame00}.png"])
    print((target / "build.log").read_text())


if __name__ == "__main__":
    main(*sys.argv[1:6])
