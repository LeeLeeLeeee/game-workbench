"""Checks of the delivered files (these prove file integrity, NOT that the drawing looks right).

usage: python -I scripts/verify.py <out_dir>
Per motion (idle, walk, attack):
 1. draft.aseprite is a real Aseprite file (header magic 0xA5E0, frame count field) - not a renamed PNG.
 2. INDEPENDENT re-export: the Aseprite CLI exports the SAVED draft.aseprite again into work/verify/<motion>/
    (sheet + json + frames); the result must equal the delivered sheet.png / frames/NN.png pixel for pixel.
 3. sheet.png == the four delivered frames side by side; export.json: 4 frames of 96x84, 200 ms, tag, layer.
 4. Exported frame == pre-Aseprite input with exactly the listed edits (normalize.json + corrections.json),
    i.e. Aseprite changed nothing else.
 5. Binary alpha (0 or 255 only); every opaque colour is in palette.json.
Writes verify.json (also copied into process.json by write_process.py).
"""
import hashlib
import json
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from PIL import Image

ASEPRITE = "/opt/homebrew/bin/aseprite"
TAGS = {"idle": "idle", "walk": "walk-reference", "attack": "attack-reference"}


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def rgba(p):
    a = np.array(Image.open(p).convert("RGBA"))
    a[a[..., 3] == 0] = 0
    return a


def run(out, args):
    with open(out / "command-log.txt", "a") as log:
        log.write(f"{datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')} $ {' '.join(str(a) for a in args)}\n")
    r = subprocess.run([str(a) for a in args], capture_output=True, text=True, timeout=180)
    if r.returncode != 0:
        raise SystemExit(f"aseprite failed: {r.stderr}")


def main(out):
    out = Path(out).resolve()
    pal = {tuple(c["rgb"]) for c in json.loads((out / "palette.json").read_text())["colours"]}
    manual = json.loads((out / "corrections.json").read_text())["corrections"]
    report = {"checkedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"), "motions": {}}
    all_ok = True
    used_all = set()
    for motion, tag in TAGS.items():
        d = out / motion
        ase = d / "draft.aseprite"
        head = ase.read_bytes()[:16]
        magic = int.from_bytes(head[4:6], "little")
        nframes = int.from_bytes(head[6:8], "little")
        w, h = int.from_bytes(head[8:10], "little"), int.from_bytes(head[10:12], "little")
        depth = int.from_bytes(head[12:14], "little")
        v = out / "work" / "verify" / motion
        (v / "frames").mkdir(parents=True, exist_ok=True)
        run(out, [ASEPRITE, "-b", ase, "--sheet", v / "sheet.png", "--sheet-type", "horizontal", "--data",
                  v / "export.json", "--format", "json-array", "--list-tags", "--list-layers"])
        run(out, [ASEPRITE, "-b", ase, "--save-as", v / "frames" / "{frame00}.png"])
        sheet, resheet = rgba(d / "sheet.png"), rgba(v / "sheet.png")
        frames = [rgba(d / "frames" / f"{k:02d}.png") for k in range(4)]
        reframes = [rgba(v / "frames" / f"{k:02d}.png") for k in range(4)]
        ej = json.loads((d / "export.json").read_text())
        rej = json.loads((v / "export.json").read_text())
        # expected = pre-Aseprite input + listed edits
        src = out / "work" / "frames" / motion
        place = json.loads((src / "place.json").read_text())
        norm = json.loads((src / "normalize.json").read_text())["edits"]
        expected = [rgba(src / f"{k:02d}.png") for k in range(4)]
        n_edits = [0] * 4
        for e in norm:
            expected[e["frame"]][e["y"], e["x"]] = e["after"]
            n_edits[e["frame"]] += 1
        for c in manual:
            for fr in place["frames"]:
                if fr["sourceKey"] == c["sourceKey"]:
                    tx, ty = fr["translationLogicalPx"]
                    hx = c["after"]
                    expected[fr["frame"]][c["logical"][1] + ty, c["logical"][0] + tx] = \
                        [int(hx[1:3], 16), int(hx[3:5], 16), int(hx[5:7], 16), 255]
                    n_edits[fr["frame"]] += 1
        inputs = [rgba(src / f"{k:02d}.png") for k in range(4)]
        diff_vs_input = [int((inputs[k] != frames[k]).any(-1).sum()) for k in range(4)]
        used = set()
        alpha_vals = set()
        for f in frames:
            alpha_vals |= set(np.unique(f[..., 3]).tolist())
            used |= {tuple(c) for c in f[f[..., 3] > 0][:, :3].tolist()}
        used_all |= used
        checks = {
            "asepriteHeaderMagicA5E0": magic == 0xA5E0,
            "asepriteHeaderFrames4": nframes == 4,
            "asepriteHeaderCanvas96x84": (w, h) == (96, 84),
            "asepriteHeaderRGBA32bpp": depth == 32,
            "independentReexportSheetEqualsDelivered": bool(np.array_equal(sheet, resheet)),
            "independentReexportFramesEqualDelivered": all(np.array_equal(a, b) for a, b in zip(frames, reframes)),
            "sheetEqualsDeliveredFramesSideBySide": bool(np.array_equal(sheet, np.concatenate(frames, axis=1))),
            "sheetSize384x84": sheet.shape[:2] == (84, 384),
            "exportJson4Frames96x84": len(ej["frames"]) == 4 and all(f["sourceSize"] == {"w": 96, "h": 84} for f in ej["frames"]),
            "exportJsonDurations200ms": [f["duration"] for f in ej["frames"]] == [200] * 4,
            "exportJsonTag": [(t["name"], t["from"], t["to"]) for t in ej["meta"]["frameTags"]] == [(tag, 0, 3)],
            "exportJsonLayerBodyOnly": [l["name"] for l in ej["meta"]["layers"]] == ["body"],
            "reexportJsonSameFrames": [f["frame"] for f in ej["frames"]] == [f["frame"] for f in rej["frames"]],
            "framesEqualInputPlusListedEditsOnly": all(np.array_equal(a, b) for a, b in zip(frames, expected)),
            "binaryAlpha": alpha_vals <= {0, 255},
            "allOpaqueColoursInPalette": used <= pal,
        }
        ok = all(checks.values())
        all_ok &= ok
        report["motions"][motion] = {
            "tag": tag, "ok": ok, "checks": checks,
            "pixelsChangedInsideAsepritePerFrame": diff_vs_input, "listedEditsPerFrame": n_edits,
            "opaqueColoursUsed": len(used),
            "opaquePixelsPerFrame": [int((f[..., 3] > 0).sum()) for f in frames],
            "files": {"draft.aseprite": sha(ase), "sheet.png": sha(d / "sheet.png"), "export.json": sha(d / "export.json"),
                      **{f"frames/{k:02d}.png": sha(d / "frames" / f"{k:02d}.png") for k in range(4)}},
            "reexportFiles": {"sheet.png": sha(v / "sheet.png")},
        }
        print(motion, "OK" if ok else "FAIL", {k: v for k, v in checks.items() if not v} or "",
              "changed px per frame", diff_vs_input, "colours", len(used))
    report["allOk"] = all_ok
    report["opaqueColoursUsedAllMotions"] = len(used_all)
    report["paletteSize"] = len(pal)
    (out / "verify.json").write_text(json.dumps(report, indent=1) + "\n")
    print("all ok:", all_ok, "| colours used across motions:", len(used_all), "of", len(pal))


if __name__ == "__main__":
    main(sys.argv[1])
