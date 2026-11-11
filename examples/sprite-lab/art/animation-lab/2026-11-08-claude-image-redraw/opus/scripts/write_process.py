"""Assemble process.json from the recorded artefacts (crops.json, palette.json, place.json, normalize.json,
corrections.json, verify.json, stats.json, command-log.txt). Run after verify.py and stats.py.

usage: python -I scripts/write_process.py <out_dir>
"""
import hashlib
import json
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import recover  # noqa: E402

MOTIONS = {"idle": "idle", "walk": "walk-reference", "attack": "attack-reference"}


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def main(out):
    out = Path(out).resolve()
    crops = json.loads((out / "sources" / "crops.json").read_text())
    pal = json.loads((out / "palette.json").read_text())
    verify = json.loads((out / "verify.json").read_text())
    stats = json.loads((out / "stats.json").read_text())
    manual = json.loads((out / "corrections.json").read_text())["corrections"]
    log = (out / "command-log.txt").read_text().splitlines()
    ver = subprocess.run(["/opt/homebrew/bin/aseprite", "--version"], capture_output=True, text=True).stdout.strip()

    def last_cmds(motion):
        mine = [l.split(" $ ", 1)[1] for l in log if "/opt/homebrew/bin/aseprite" in l and f"/opus/{motion}/" in l]
        build = [c for c in mine if "--script-param" in c][-1:]
        export = [c for c in mine if "--sheet" in c and "/work/verify/" not in c][-1:]
        frames = [c for c in mine if "--save-as" in c and "/work/verify/" not in c][-1:]
        rex = [c for c in mine if "/work/verify/" in c][-2:]
        return {"build": build, "exportSheetJson": export, "exportFrames": frames, "independentReexport": rex}

    motions = {}
    for motion, tag in MOTIONS.items():
        d = out / "work" / "frames" / motion
        place = json.loads((d / "place.json").read_text())
        norm = json.loads((d / "normalize.json").read_text())["edits"]
        frames = []
        for fr in place["frames"]:
            k = fr["frame"]
            key = f"{motion}-{k:02d}"
            frames.append({
                "frame": k, "durationMs": 200, "sourceCell": fr["sourceCell"], "sourceKey": fr["sourceKey"],
                "sourceCellRect": crops["motions"][motion]["cells"][fr["sourceCell"] - 1]["rect"],
                "gridPhaseSourcePx": fr["gridPhaseSourcePx"], "translationLogicalPx": fr["translationLogicalPx"],
                "mapping": f"canvas_x = (source_x - {fr['gridPhaseSourcePx'][0]}) / 7.5 + {fr['translationLogicalPx'][0]}, "
                           f"canvas_y = (source_y - {fr['gridPhaseSourcePx'][1]}) / 7.5 + {fr['translationLogicalPx'][1]} "
                           "(lines locally snapped <= 3 source px to the source's own block edges)",
                "meanAbsLineSnapSourcePx": fr["meanAbsSnapSourcePx"],
                "bboxCanvas": fr["bboxCanvas"], "bodyHeightPx": fr["bodyHeightPx"],
                "opaquePx": fr["opaquePx"],
                "editsInsideAseprite": sum(1 for e in norm if e["frame"] == k) +
                sum(1 for c in manual if c["sourceKey"] == fr["sourceKey"]),
                "stats": stats.get(key)})
        motions[motion] = {
            "tag": tag, "frameCount": 4, "durationsMs": [200, 200, 200, 200], "canvas": [96, 84],
            "layers": ["body (one full RGBA cel per frame)"],
            "files": verify["motions"][motion]["files"],
            "opaqueColoursUsed": verify["motions"][motion]["opaqueColoursUsed"],
            "frames": frames,
            "normalizationEdits": norm,
            "asepriteCommands": last_cmds(motion),
            "checks": verify["motions"][motion]["checks"],
            "pixelsChangedInsideAsepritePerFrame": verify["motions"][motion]["pixelsChangedInsideAsepritePerFrame"],
        }
    motions["walk"]["honestyNote"] = ("walk-reference = the four generated source poses only, in source order, "
                                      "translated so head/torso overlap (in-place). It is NOT a validated walk cycle: "
                                      "source poses 1 and 3 show the same leg leading, so near/far leg alternation "
                                      "cannot be read from the pictures; nothing was redrawn to fix that.")
    motions["attack"]["honestyNote"] = ("attack-reference = the four source poses only. The source stance width "
                                        "differs per pose (front-to-rear foot start 25/25/29/23 logical px); frames "
                                        "are aligned by best foot overlap, so the rear foot stays within +-1 px and "
                                        "the front foot moves up to 3-4 px. No stretching or redrawing.")
    motions["idle"]["honestyNote"] = ("idle = the four source poses; feet overlap 97-99 % after translation. "
                                      "Small head/back changes between frames are the source's own variation.")

    proc = {
        "model": "claude-opus-5-5",
        "effortRequested": "max",
        "writtenAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "registration": "none",
        "userApproval": "pending",
        "task": "standalone image-to-pixel-art fidelity experiment; 3 motions x 4 existing source poses; no app job, "
                "no registration, no inbetweens, no redesign",
        "sources": {m: {"sheet": v["sheet"], "sheetSha256": v["sheetSha256"], "sheetSize": v["size"],
                        "split": crops["split"], "cells": v["cells"]} for m, v in crops["motions"].items()},
        "canvas": {"size": [96, 84], "groundRow": 81,
                   "why": "the source's enlarged pixels are ~7.5 px (single claw/tooth squares measured 7.5 x 7.7 px "
                          "on average, 138 samples); at 7.5 source px per logical px the figure is 65-66 px tall (idle/"
                          "walk) and 60-61 px (attack crouch) and fits 96x84 with every source block mapping to about "
                          "one logical pixel. 128x112 would need ~5.6 source px per logical px, i.e. duplicated "
                          "pixels and no extra source detail, so it was not used."},
        "scale": {"sourcePxPerLogicalPx": 7.5, "isotropic": True, "commonToAll12Poses": True,
                  "perFrame": "grid phase (sub-pixel source offset) + integer translation only; no per-frame scaling",
                  "lineSnapping": {k: (list(v) if isinstance(v, tuple) else v) for k, v in recover.PARAMS_V1.items()},
                  "lineSnappingNote": "R = max snap from the nominal 7.5 px lattice (source px), SPACE = allowed source px "
                                      "between neighbouring lines; smoother settings were measured (work/param_sweep.json) "
                                      "and rejected because silhouette and colour error rose."},
        "palette": {"method": pal["method"], "colourCount": pal["colourCount"], "maxAllowed": 48,
                    "minDistanceOklab": pal["minDistanceOklab"], "hex": [c["hex"] for c in pal["colours"]],
                    "file": "palette.json / palette.gpl",
                    "opaqueColoursUsedAcrossAllExports": verify["opaqueColoursUsedAllMotions"],
                    "meanOklabErrorPerFlatSourcePixel": pal["meanOklabErrorPerFlatPixel"],
                    "lightnessSourceVsPalette": pal["meanLightnessSourceVsPalette"],
                    "chromaSourceVsPalette": pal["meanChromaSourceVsPalette"],
                    "note": "derived from the three generated sheets only; the registered 11-colour Base palette was NOT "
                            "used (documented experimental departure; the Base is untouched)."},
        "method": {
            "conversion (automatic, deterministic)": [
                "lossless 2x2 crop of each sheet (scripts/crop.py)",
                "grid recovery at one common scale 7.5 with per-cell phase; lattice lines snapped by dynamic "
                "programming to the source's own block edges within 3 source px (scripts/recover.py)",
                "binary alpha: a logical pixel is opaque iff >= 50 % of its source rectangle has alpha >= 128 "
                "(removes the source's 1-16 alpha halo and soft rim)",
                "colour = dominant flat colour of the rectangle without its 1 px antialiasing rim, then nearest "
                "palette colour in OKLab (quantization, not repainting)",
                "per-frame integer translation: soles on row 81; x by best overlap of feet (idle, attack) or "
                "head+torso (walk) (scripts/align.py, frames.py)",
                "small light feature normalization (scripts/features.py): claws/teeth/eye highlights keep "
                "round(size/7.5) px at the cell nearest the source centroid; claws/teeth of one row share a row "
                "and keep the source spacing; extra cells get the colour beyond the feature. 19 pixel edits, "
                "computed in Python, APPLIED INSIDE ASEPRITE by build_sprite.lua with before-checks."],
            "manual drawing edits (after looking at the source)": [
                {"id": c["id"], "sourceKey": c["sourceKey"], "logical": c["logical"], "before": c["before"],
                 "after": c["after"], "reason": c["reason"]} for c in manual],
            "notRedrawn": "No polygon redraw, no new outline, no erosion/dilation, no smoothing, no inbetweens. "
                          "Everything not listed above is grid recovery + palette quantization of the source.",
            "aseprite": f"{ver}; build_sprite.lua creates the RGB sprite, one 'body' layer, one full RGBA cel per "
                        "frame, 200 ms per frame, one tag, the 48-colour palette, applies the listed edits after "
                        "checking each 'before' pixel, saves draft.aseprite; sheet/json/frames are exported by "
                        "separate CLI runs from the SAVED file."},
        "motions": motions,
        "checks": {"allOk": verify["allOk"], "checkedAt": verify["checkedAt"],
                   "meaning": "file integrity only: independent re-export from the saved .aseprite equals the delivered "
                              "sheet and frames, Aseprite changed exactly the listed pixels, binary alpha, colours in "
                              "palette, real Aseprite header. These checks do NOT judge appearance; see visual-review.md."},
        "representative": {"sourceKey": "attack-2", "frame": "attack frame 01 (0-based) = source cell 2",
                           "files": {"representative-source.png": sha(out / "representative-source.png"),
                                     "representative-result.png": sha(out / "representative-result.png"),
                                     "representative-result-8x.png": sha(out / "representative-result-8x.png"),
                                     "representative-comparison.png": sha(out / "representative-comparison.png")},
                           "resultIsByteIdenticalTo": "attack/frames/01.png",
                           "sourceIsByteIdenticalTo": "sources/attack/cell-2.png"},
        "savedFileInspection": {"file": "work/inspect-sprites.txt",
                                "how": "aseprite -b <motion>/draft.aseprite --script scripts/inspect_sprite.lua (read-only)",
                                "output": (out / "work" / "inspect-sprites.txt").read_text().splitlines()},
        "scripts": sorted(p.name for p in (out / "scripts").iterdir() if p.suffix in (".py", ".lua")),
        "commandLog": "command-log.txt (every command of this run in order, including exploratory analysis)",
    }
    (out / "process.json").write_text(json.dumps(proc, indent=1, ensure_ascii=False) + "\n")
    print("wrote process.json")


if __name__ == "__main__":
    main(sys.argv[1])
