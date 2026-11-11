"""Independent verification: fresh re-export of a copy of each saved .aseprite + Lua read-back, compared with the delivered PNG/JSON; format, timing, alpha, palette, distinctness."""
import hashlib, json, shutil, sys, tempfile
from pathlib import Path
import numpy as np
from lib import *
from rig import OUTLINES
from ase_tools import run, sha

REQ = read_json(OUT.parent / "request.json")
PAL = {tuple(int(h[i:i + 2], 16) for i in (1, 3, 5)) for h in read_json(OLD / "analysis" / "palette.json")["palette"]}
TAG = {"idle": "idle", "walk": "walk", "attack": "attack"}


def keys(motion):
    return [old_frame(motion, i) for i in range(4)]


def verify(motion):
    d = OUT / motion
    cfg = REQ["motions"][motion]
    ase = d / "draft.aseprite"
    fr = [load(d / "frames" / f"{i:02d}.png") for i in range(8)]
    sheet = load(d / "sheet.png")
    data = read_json(d / "export.json")
    c = {}
    c["eightFrames"] = len(data["frames"]) == 8 and len(fr) == 8
    c["sheetSize768x84"] = list(sheet.shape[:2][::-1]) == [768, 84]
    c["framesEqualSheetSlices"] = all(np.array_equal(fr[i], sheet[:, i * 96:(i + 1) * 96]) for i in range(8))
    c["commonCanvas96x84"] = all(f.shape == (84, 96, 4) for f in fr)
    c["frameRects"] = all(f["frame"] == {"x": i * 96, "y": 0, "w": 96, "h": 84} and not f["trimmed"] for i, f in enumerate(data["frames"]))
    c["durationsMs"] = [f["duration"] for f in data["frames"]]
    c["durationsMatchRequest"] = c["durationsMs"] == cfg["durations"]
    tags = data["meta"]["frameTags"]
    c["tag"] = [(t["name"], t["from"], t["to"]) for t in tags]
    c["tagIsMotion"] = c["tag"] == [(TAG[motion], 0, 7)]
    c["tagRaw"] = tags
    c["requestLoop"] = cfg["loop"]
    alpha_all = np.concatenate([f[..., 3].ravel() for f in fr])
    c["binaryAlpha"] = bool(np.isin(alpha_all, (0, 255)).all())
    c["transparentPerimeter"] = all(not (f[0, :, 3].any() or f[-1, :, 3].any() or f[:, 0, 3].any() or f[:, -1, 3].any()) for f in fr)
    used = {tuple(int(v) for v in px_) for f in fr for px_ in f[..., :3][f[..., 3] == 255]}
    c["opaqueColourCount"] = len(used)
    c["coloursOutsideRecoveredPalette"] = sorted("#%02x%02x%02x" % t for t in used - PAL)
    c["groundRowPerFrame"] = [int(np.nonzero(f[..., 3].any(axis=1))[0].max()) for f in fr]
    c["singleConnectedBody"] = [len(components(alpha(f), diag=True)) == 1 for f in fr]
    hashes = [hashlib.sha256(f.tobytes()).hexdigest() for f in fr]
    c["distinctFrameHashes"] = len(set(hashes))
    # independent re-export from a fresh copy of the saved file
    with tempfile.TemporaryDirectory(prefix="sonnet8-verify-") as tmp:
        tmp = Path(tmp)
        cp = tmp / "copy.aseprite"
        shutil.copyfile(ase, cp)
        run(["-b", cp, "--sheet", tmp / "sheet2.png", "--sheet-type", "horizontal", "--data", tmp / "data2.json", "--format", "json-array",
             "--list-tags", "--list-layers", "--list-slices"], f"verify {motion}: fresh sheet+json export of a copy of the saved draft.aseprite")
        (tmp / "f").mkdir()
        run(["-b", cp, "--save-as", tmp / "f" / "{frame00}.png"], f"verify {motion}: fresh per-frame export")
        sheet2 = load(tmp / "sheet2.png")
        c["reexportSheetIdentical"] = bool(np.array_equal(sheet, sheet2))
        c["reexportFramesIdentical"] = all(np.array_equal(fr[i], load(tmp / "f" / f"{i:02d}.png")) for i in range(8))
        strip = lambda dd: ([{k: v for k, v in f.items() if k != "filename"} for f in dd["frames"]], dd["meta"]["frameTags"], dd["meta"]["size"])
        c["reexportJsonIdentical"] = strip(data) == strip(read_json(tmp / "data2.json"))
        rb = tmp / "rb"; rb.mkdir()
        run(["-b", cp, "--script-param", f"out={rb}", "--script", OUT / "scripts" / "readback.lua"], f"verify {motion}: Lua read-back (flatten) of the saved draft.aseprite")
        rbd = read_json(rb / "rb.json")
        c["luaReadbackFramesIdentical"] = all(np.array_equal(fr[i], load(rb / f"rb-{i:02d}.png")) for i in range(8))
        c["luaReadbackMeta"] = {"colorMode": rbd["colorMode"], "frames": rbd["frames"], "durations": rbd["durations"], "layers": rbd["layers"]}
        c["luaDurationsMatchRequest"] = rbd["durations"] == cfg["durations"]
    # comparison with the four old keys: every frame is either a verbatim old key or a measurably different new/edited pose
    K = keys(motion)
    rows = []
    for i, f in enumerate(fr):
        dk = [diff_count(f, k) for k in K]
        rows.append({"role": i + 1, "diffToOldKeys": dk, "nearestOldKey": int(np.argmin(dk)) + 1, "minDiffPx": int(min(dk)),
                     "verbatimOldKey": bool(min(dk) == 0)})
    c["comparisonToOldKeys"] = rows
    c["newOrEditedFrames"] = [r["role"] for r in rows if not r["verbatimOldKey"]]
    c["verbatimOldKeyFrames"] = [r["role"] for r in rows if r["verbatimOldKey"]]
    adj = [diff_count(fr[i], fr[(i + 1) % 8]) for i in range(8)]
    c["adjacentFrameDiffPx_including_8to1"] = adj
    c["minAdjacentDiffPx"] = int(min(adj))
    c["sha256"] = {"draft.aseprite": sha(ase), "sheet.png": sha(d / "sheet.png"), "export.json": sha(d / "export.json"),
                   "source-4pose.aseprite": sha(d / "source-4pose.aseprite"), **{f"frames/{i:02d}.png": sha(d / "frames" / f"{i:02d}.png") for i in range(8)}}
    ok_keys = ["eightFrames", "sheetSize768x84", "framesEqualSheetSlices", "commonCanvas96x84", "frameRects", "durationsMatchRequest", "tagIsMotion",
               "binaryAlpha", "transparentPerimeter", "reexportSheetIdentical", "reexportFramesIdentical", "reexportJsonIdentical",
               "luaReadbackFramesIdentical", "luaDurationsMatchRequest"]
    c["allMachineChecksOk"] = bool(all(c[k] for k in ok_keys) and not c["coloursOutsideRecoveredPalette"] and c["distinctFrameHashes"] == 8
                                   and all(c["singleConnectedBody"]) and set(c["groundRowPerFrame"]) == {77})
    return c


if __name__ == "__main__":
    allv = {}
    for m in ("idle", "walk", "attack"):
        allv[m] = verify(m)
        write_json(OUT / m / "verify.json", allv[m])
        v = allv[m]
        print(m, "ok" if v["allMachineChecksOk"] else "CHECK", "hashes", v["distinctFrameHashes"], "ground", set(v["groundRowPerFrame"]), "newOrEdited", v["newOrEditedFrames"],
              "verbatim", v["verbatimOldKeyFrames"], "minAdj", v["minAdjacentDiffPx"], "palette-outside", v["coloursOutsideRecoveredPalette"], "tag", v["tag"])
    write_json(OUT / "verify.json", {"model": "claude-sonnet-5-5", "note": "machine checks only; they do not judge drawing quality (see visual-review.md)",
                                      "allMachineChecksOk": all(v["allMachineChecksOk"] for v in allv.values()), "motions": allv})
