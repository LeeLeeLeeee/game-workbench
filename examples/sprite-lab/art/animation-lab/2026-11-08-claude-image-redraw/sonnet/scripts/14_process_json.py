"""14: write process.json from the artefacts of the final run (nothing is typed in by hand except the prose fields).

Reads: analysis/*.json, <motion>/verify.json, <motion>/export.json, commands.log (exact Aseprite argv), invocation.json
Writes: process.json
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import numpy as np
from PIL import Image

from common import ASEPRITE, MODEL, MOTIONS, OUT, now_iso, read_json, sha256_file, write_json

TAG = {"idle": "idle", "walk": "walk-reference", "attack": "attack-reference"}


def aseprite_commands():
    """Group the exact argv lists of the final run by note (commands.log is reset at the start of run_all.sh)."""
    cmds = []
    for line in (OUT / "commands.log").read_text(encoding="utf-8").splitlines():
        e = json.loads(line)
        if "argv" in e and e["argv"][0] == ASEPRITE:
            cmds.append({"note": e["note"], "argv": e["argv"], "command": " ".join(json.dumps(a) if " " in a else a for a in e["argv"])})
        elif "result" in e and cmds and "returncode" not in cmds[-1]:
            cmds[-1]["returncode"] = e["result"]["returncode"]
    return cmds


def main():
    crops = read_json(OUT / "analysis" / "crops.json")
    grid = read_json(OUT / "analysis" / "grid.json")
    pal = read_json(OUT / "analysis" / "palette.json")
    place = read_json(OUT / "analysis" / "placement.json")
    pitch = read_json(OUT / "analysis" / "pitch-scan.json")
    feat = read_json(OUT / "analysis" / "feature-inventory.json")
    claw = read_json(OUT / "analysis" / "claw-audit.json")
    holes = read_json(OUT / "analysis" / "holes.json")
    color = read_json(OUT / "analysis" / "color-compare.json")
    disc = read_json(OUT / "analysis" / "discrepancy.json")
    selftest = read_json(OUT / "analysis" / "patch-selftest.json")
    seq = read_json(OUT / "analysis" / "sequence-stats.json")
    v1v2 = read_json(OUT / "analysis" / "v1-vs-v2.json")
    inv = read_json(OUT / "invocation.json")
    cmds = aseprite_commands()

    used_all = set()
    motions = {}
    for m in MOTIONS:
        verify = read_json(OUT / m / "verify.json")
        data = read_json(OUT / m / "export.json")
        frames = [np.array(Image.open(OUT / m / "frames" / f"{n:02d}.png")) for n in range(4)]
        used = {tuple(c) for f in frames for c in f[..., :3][f[..., 3] == 255].tolist()}
        used_all |= used
        motions[m] = {
            "draft": f"{m}/draft.aseprite", "sheet": f"{m}/sheet.png", "exportJson": f"{m}/export.json",
            "frames": [f"{m}/frames/{n:02d}.png" for n in range(4)],
            "frameCount": 4, "frameSize": [96, 84], "durationsMs": [f["duration"] for f in data["frames"]],
            "tag": data["meta"]["frameTags"], "layers": data["meta"]["layers"],
            "label": {"idle": "idle: four source poses of the generated 'breath' sheet, 200 ms each (reference comparison, not a tuned loop)",
                      "walk": "walk-reference: the four generated key poses in source order, 200 ms each. NOT a validated walk cycle: pose 3 repeats pose 1's leading-leg shape and pose 4 repeats pose 2's raised-leg shape (silhouette IoU 1v3 %.2f, 2v4 %.2f; lower body %.2f / %.2f) instead of swapping legs, and this was not fixed" % (seq["walk"]["silhouetteIoU"][0][2], seq["walk"]["silhouetteIoU"][1][3], seq["walk"]["lowerBodyIoU_rows50plus"][0][2], seq["walk"]["lowerBodyIoU_rows50plus"][1][3]),
                      "attack": "attack-reference: the four generated key poses (anticipation, impact, follow-through, recovery), 200 ms each. Reference sequence, not a finished game animation"}[m],
            "opaqueColoursUsed": len(used),
            "opaqueColours": sorted("#%02x%02x%02x" % c for c in used),
            "bodySizeLogicalPx": {f"pose{n + 1}": place["cells"][f"{m}-{n}"]["bodySizeLogicalPx"] for n in range(4)},
            "sha256": verify["sha256"],
            "independentExportChecks": {k: v for k, v in verify.items() if k != "sha256"},
        }
    rep = read_json(OUT / "representative" / "evidence.json")
    process = {
        "version": 1,
        "generatedAt": now_iso(),
        "model": {"actual": MODEL, "effort": "max", "invocation": inv},
        "registration": "none",
        "userApproval": "pending",
        "scope": "standalone fidelity experiment; no app jobs/decisions/registration; no registered asset, old experiment or app code touched",
        "sources": {m: {"file": crops["sources"][m]["file"], "sha256": crops["sources"][m]["sha256"], "size": crops["sources"][m]["size"],
                        "mode": crops["sources"][m]["mode"], "split": crops["split"],
                        "losslessReassemblyVerified": crops["sources"][m]["losslessReassembly"],
                        "cells": crops["sources"][m]["cells"]} for m in MOTIONS},
        "canvas": {"width": 96, "height": 84, "colourMode": "RGB", "alpha": "binary (0 or 255)",
                   "choice": "96x84 kept for all three motions. One recovered source cluster = one logical pixel, so the body is 60-66 logical px tall (idle 65-66, walk 65-66, attack 60-62), "
                             "inside the preferred ~64-72 px except the crouched attack poses that are shorter in the source itself. 128x112 was not needed: at 1 cluster = 1 pixel %d of %d small ivory source features "
                             "(teeth, claws) map to exactly one exported pixel (the rest are elongated/wide source claws exported 2 px long/wide), the small-ivory cluster count equals the source in all 12 poses, the yellow eye is kept in %s, "
                             "and a 128x112 canvas could only be reached by resampling clusters by a non-integer 1.33, which would break the cluster structure the task asks to recover." % (
                                 claw["withExactlyOneExportPixel"], claw["sourceSmallIvoryClusters"], "all 12 poses" if claw["eyeKeptInAllPoses"] else "NOT all poses")},
        "scale": {"sourcePxPerLogicalPx": place["pitchSrcPxPerLogicalPx"], "common": True,
                  "evidence": {"pitchScan": pitch, "note": "regular-lattice SSE over all 12 cells is lowest at 7.45 (rows) / 7.40-7.45 (cols); elastic-fit reconstruction error is flat for 7.40-7.50; 1341 px / 180 columns = 7.45; "
                                                           "identical planted-foot claws are 15 and 30 px apart (2 and 4 pitches)"},
                  "firstAttempt": "an adaptive per-cell partition (block widths free 5..10 px) was built first and rejected after the representative review: the same planted feet came out 29/31/31/30 blocks apart in the four idle cells (30/30/30/30 after correction) although the source geometry was identical. Its output is archived in representative/v1-adaptive-dp-lattice/",
                  "firstAttemptEvidence": v1v2,
                  "perCellLatticePhaseSrcPx": {k: v["phaseSrcPx"] for k, v in grid["cells"].items()},
                  "elasticShifts": grid["method"]["elastic"]},
        "translation": {"rule": ["vertical: lowest opaque logical row of every pose -> canvas row %d (6 empty rows below)" % place["groundRow"],
                                 "horizontal idle/attack: planted-foot registration, the front-foot toe tip of pose k is moved onto pose 1's toe tip",
                                 "horizontal walk: only the sheet-layout offset measured on idle (right column laid out %d logical px left of the left column) is removed" % place["layoutOffsetLogicalPx"],
                                 "one common integer x offset (%d) centres the union of all 12 placed boxes, identical for the three motions" % place["commonXOffsetAdded"],
                                 "translation only: no pose or part is scaled, stretched, mirrored, or re-posed"],
                        "perCell": {k: {"registrationShiftLogicalPx": v["registrationShiftLogicalPx"], "translationLogicalPx": v["translationLogicalPx"],
                                        "placedBox": v["placedBox"], "toeTipOnCanvas": v["toeTipOnCanvas"], "rearClawOnCanvas": v["rearClawOnCanvas"]}
                                    for k, v in place["cells"].items()}},
        "palette": {"size": pal["paletteSize"], "colours": pal["palette"], "usedByAnyFrame": len(used_all), "usageLogicalPixels": pal["usageLogicalPixels"],
                    "derivation": pal["method"], "rescuedFrom": pal["rescuedFrom"], "quantisationDeltaE76": pal["quantisationDeltaE76"],
                    "note": "NOT the registered 11-colour Base palette: that was an explicit experiment departure. Every entry is a colour that occurs in the source."},
        "method": {
            "summary": "Conversion, not redraw. The grid of the AI-generated enlarged pixels was recovered, one colour per recovered cluster was sampled, colours were quantised to a source-derived palette, "
                       "and the result was placed on a common canvas. No shape was drawn, smoothed, eroded or dilated; no pixel was hand-edited.",
            "steps": [
                {"id": "crop", "type": "lossless copy", "script": "scripts/01_crop.py"},
                {"id": "pitch", "type": "analysis", "script": "scripts/01b_pitch_scan.py"},
                {"id": "grid", "type": "conversion (grid recovery)", "script": "scripts/02_grid.py + gridlib.py + elastic.py",
                 "detail": grid["method"]},
                {"id": "sample+palette", "type": "conversion (colour quantisation)", "script": "scripts/03_palette.py", "detail": pal["method"]},
                {"id": "place", "type": "translation only", "script": "scripts/04_place.py"},
                {"id": "aseprite", "type": "real Aseprite batch (Lua)", "script": "scripts/build_sprite.lua, scripts/asepipe.py",
                 "detail": "RGB sprite, one layer 'pixels', one full-canvas cel per frame, 200 ms, one tag; palette entries 1..48 = source-derived colours; saved as .aseprite and exported by the Aseprite CLI"},
                {"id": "verify", "type": "independent re-export", "script": "scripts/asepipe.py verify + scripts/readback.lua"},
            ],
            "alphaHaloHandling": "pixels with source alpha < 128 are background; the soft alpha ramp (1..250) and the faint halo (alpha 1..18) around the silhouette therefore never reach the sprite; every logical pixel is fully opaque or fully transparent",
            "handDrawnEdits": {"count": 0, "patchesFile": "none (analysis/patches.json absent)",
                               "why": "no confirmed defect justified a hand edit; faithful grid/colour recovery was enough. The patch mechanism (scripts/apply_patches.lua: before/after verified inside Aseprite) exists and was self-tested on a temp copy only",
                               "selfTest": selftest},
            "knownResidualDifferences": [
                "sub-cluster details narrower than ~5 px are not representable: the orange half of the source eye (an orange+yellow block in some idle and attack poses) becomes one gold pixel beside a dark pixel; part of the muzzle's notched tan edge is simplified",
                "a claw that straddles two lattice cells is exported 2 px wide when it is ~1.3 px wide in the source (attack pose 4 near hand lower claw); elongated source claws (walk lifted foot) become 1x2 px",
                "contour steps differ by up to one logical pixel where the source clusters are not on a perfectly regular lattice (about 1.1-2.6 % of the opaque source area after erosion, largest blob 90 source px = 1.6 logical px)",
            ]},
        "representative": rep,
        "asepriteExecutable": ASEPRITE,
        "asepriteCommands": cmds,
        "motions": motions,
        "fidelityMeasures": {"eyeAudit": claw["eyeAudit"], "sequenceStats": seq, "featureInventory": feat, "clawAudit": {k: claw[k] for k in ("sourceSmallIvoryClusters", "withExactlyOneExportPixel")},
                             "clawAuditFlagged": claw["flagged"], "colourCompareMeanOverFrames": color["meanOverFrames"],
                             "colourCompareDeltaPerFrame": {k: {"dL": v["delta"]["meanL"], "dChroma": v["delta"]["meanChroma"]} for k, v in color["perFrame"].items()},
                             "holesAndComponents": holes, "discrepancyBlobs": {k: {"blobCount": v["blobCount"], "badFractionOfOpaque": v["badFractionOfOpaque"], "largestAreaSrcPx": (v["top"][0]["areaSrcPx"] if v["top"] else 0)} for k, v in disc.items()},
                             "reconstructionError": {k: v["reconstruction"] for k, v in grid["cells"].items()}},
        "limitations": [
            "walk is a reference sequence of four source poses, not a validated walk cycle; pose 3 repeats pose 1's leading leg and pose 4 repeats pose 2's raised leg (see analysis/sequence-stats.json) and this was not corrected",
            "idle shows the source's four subtle breathing poses; it is not a tuned loop",
            "attack is four key poses only; no inbetweens, no swipe trail",
            "hidden anatomy is not invented: the far hand is hidden or only claw tips show in several poses, the far leg is partly behind the near leg and tail, the chest under the near arm is not visible",
            "per-pose horizontal registration (planted front foot for idle/attack, layout offset for walk) is a choice: without it the right-column poses sit 4 logical px left and attack pose 2 sits 9 px left of pose 1",
            "one 96x84 canvas for all motions; the attack impact arm leaves a 10 px right margin, idle/walk have 21-29 px at the right (common x anchor)",
        ],
    }
    write_json(OUT / "process.json", process)
    print("process.json written;", len(cmds), "Aseprite commands recorded")


if __name__ == "__main__":
    main()
