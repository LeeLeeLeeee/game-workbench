"""Aseprite build / export / verification for one motion (4 poses). Everything that ends up in draft.aseprite,
sheet.png, export.json and frames/*.png goes through the real Aseprite executable (batch mode)."""
import json
import shutil
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import numpy as np
from PIL import Image

from common import ASEPRITE, OUT, read_json, run_aseprite, sha256_file, write_json

DURATION_MS = 200
CANVAS = (96, 84)
TAGS = {"idle": "idle", "walk": "walk-reference", "attack": "attack-reference"}
PATCH_FILE = OUT / "analysis" / "patches.json"


def load_patches(motion):
    if not PATCH_FILE.exists():
        return []
    return [p for p in read_json(PATCH_FILE).get("patches", []) if p["motion"] == motion]


def build(motion):
    """PNG frames (planned logical pixels) -> draft.aseprite; then recorded patches are applied inside Aseprite."""
    folder = OUT / motion
    folder.mkdir(exist_ok=True)
    pal = read_json(OUT / "analysis" / "palette.json")["palette"]
    patches = load_patches(motion)
    final = folder / "draft.aseprite"
    first = folder / "draft-prepatch.aseprite" if patches else final
    job = {"file": str(first), "canvas": list(CANVAS), "palette": pal, "layer": "pixels",
           "frames": [{"png": str(OUT / "analysis" / "placed" / f"{motion}-{n}.png"), "duration_ms": DURATION_MS} for n in range(4)],
           "tags": [{"name": TAGS[motion], "from": 1, "to": 4}]}
    job_path = folder / "job-build.json"
    write_json(job_path, job)
    rc, so, se = run_aseprite(["-b", "--script-param", f"in={job_path}", "--script", OUT / "scripts" / "build_sprite.lua"],
                              f"{motion}: build 4-frame RGB sprite from planned logical pixels")
    if rc != 0 or not first.exists():
        raise SystemExit(f"{motion}: Aseprite build failed rc={rc}\n{so}\n{se}")
    if patches:
        # frame numbers in patches.json are 1-based like the Aseprite Lua API
        pjob = {"out": str(final), "patches": [{k: p[k] for k in ("frame", "x", "y", "before", "after", "region", "reason")} for p in patches]}
        pjob_path = folder / "job-patches.json"
        write_json(pjob_path, pjob)
        rc, so, se = run_aseprite(["-b", first, "--script-param", f"in={pjob_path}", "--script", OUT / "scripts" / "apply_patches.lua"],
                                  f"{motion}: apply {len(patches)} recorded pixel patches inside Aseprite")
        if rc != 0 or not final.exists():
            raise SystemExit(f"{motion}: Aseprite patch failed rc={rc}\n{so}\n{se}")
    return final


def export(motion):
    """Sheet + JSON + per-frame PNGs from the saved .aseprite (three separate batch invocations are not needed;
    sheet/json in one, frames in another)."""
    folder = OUT / motion
    (folder / "frames").mkdir(exist_ok=True)
    ase = folder / "draft.aseprite"
    rc, so, se = run_aseprite(["-b", ase, "--sheet", folder / "sheet.png", "--sheet-type", "horizontal",
                               "--data", folder / "export.json", "--format", "json-array",
                               "--list-tags", "--list-layers", "--list-slices"],
                              f"{motion}: export horizontal sheet + json")
    if rc != 0:
        raise SystemExit(f"{motion}: sheet export failed\n{so}\n{se}")
    rc, so, se = run_aseprite(["-b", ase, "--save-as", folder / "frames" / "{frame00}.png"], f"{motion}: export frames 00..03")
    if rc != 0:
        raise SystemExit(f"{motion}: frame export failed\n{so}\n{se}")


def _arr(path):
    return np.array(Image.open(path).convert("RGBA"))


def verify(motion):
    """Independent checks; returns a dict that is also written to <motion>/verify.json."""
    folder = OUT / motion
    ase = folder / "draft.aseprite"
    w, h = CANVAS
    checks = {}
    sheet = _arr(folder / "sheet.png")
    frames = [_arr(folder / "frames" / f"{n:02d}.png") for n in range(4)]
    data = read_json(folder / "export.json")
    checks["sheetSize"] = list(sheet.shape[:2][::-1]) == [w * 4, h]
    checks["framesEqualSheetCrops"] = all(np.array_equal(frames[n], sheet[:, n * w:(n + 1) * w]) for n in range(4))
    checks["frameRectsAndDurations"] = all(
        f["frame"] == {"x": n * w, "y": 0, "w": w, "h": h} and f["duration"] == DURATION_MS and not f["trimmed"] and not f["rotated"]
        for n, f in enumerate(data["frames"])) and len(data["frames"]) == 4
    tags = data["meta"]["frameTags"]
    checks["tag"] = [(t["name"], t["from"], t["to"]) for t in tags] == [(TAGS[motion], 0, 3)]
    alpha = np.concatenate([f[..., 3].ravel() for f in frames])
    checks["binaryAlpha"] = bool(np.isin(alpha, (0, 255)).all())
    pal = {tuple(int(hx[i:i + 2], 16) for i in (1, 3, 5)) for hx in read_json(OUT / "analysis" / "palette.json")["palette"]}
    used = {tuple(c) for f in frames for c in f[..., :3][f[..., 3] == 255].tolist()}
    checks["opaqueColoursInPalette"] = used <= pal
    checks["opaqueColourCount"] = len(used)
    # independent re-export of the saved file, from a fresh copy in a temp folder
    with tempfile.TemporaryDirectory(prefix="sonnet-verify-") as tmp:
        tmp = Path(tmp)
        copy = tmp / "copy.aseprite"
        shutil.copyfile(ase, copy)
        rc, so, se = run_aseprite(["-b", copy, "--sheet", tmp / "sheet2.png", "--sheet-type", "horizontal", "--data", tmp / "data2.json",
                                   "--format", "json-array", "--list-tags", "--list-layers", "--list-slices"],
                                  f"{motion}: independent re-export of a copy of the saved .aseprite (verification)")
        checks["reexportRc"] = rc
        sheet2 = _arr(tmp / "sheet2.png")
        data2 = read_json(tmp / "data2.json")
        checks["reexportSheetIdentical"] = bool(np.array_equal(sheet, sheet2))
        strip = lambda d: ([{k: v for k, v in f.items() if k != "filename"} for f in d["frames"]],
                           [{k: v for k, v in t.items()} for t in d["meta"]["frameTags"]], d["meta"]["size"], d["meta"]["layers"])
        checks["reexportJsonIdentical"] = strip(data) == strip(data2)
        # Lua read-back (different code path: Lua API flatten instead of the CLI exporter)
        rb = tmp / "rb"
        rb.mkdir()
        rc, so, se = run_aseprite(["-b", copy, "--script-param", f"out={rb}", "--script", OUT / "scripts" / "readback.lua"],
                                  f"{motion}: Lua read-back of the saved .aseprite (verification)")
        checks["readbackRc"] = rc
        rbd = read_json(rb / "rb.json")
        checks["readbackFramesIdentical"] = all(np.array_equal(frames[n], _arr(rb / f"rb-{n:02d}.png")) for n in range(4))
        checks["readbackMeta"] = (rbd["colorMode"] == "RGB" and rbd["width"] == w and rbd["height"] == h and rbd["frames"] == 4
                                  and rbd["durations"] == [DURATION_MS] * 4 and len(rbd["layers"]) == 1
                                  and rbd["layers"][0]["cels"] == 4 and rbd["layers"][0]["visible"])
    # planned pixels (Python) vs saved/exported pixels (Aseprite): equal except the recorded patches
    patches = load_patches(motion)
    patched = {(p["frame"] - 1, p["x"], p["y"]) for p in patches}
    diff_unplanned = 0
    diff_planned = 0
    for n in range(4):
        planned = _arr(OUT / "analysis" / "placed" / f"{motion}-{n}.png")
        ys, xs = np.nonzero((planned != frames[n]).any(axis=2))
        for y, x in zip(ys.tolist(), xs.tolist()):
            if (n, x, y) in patched:
                diff_planned += 1
            else:
                diff_unplanned += 1
    checks["exportEqualsPlanPlusPatches"] = diff_unplanned == 0
    checks["patchedPixelsDiffering"] = diff_planned
    checks["patchCount"] = len(patches)
    checks["allOk"] = all(v for k, v in checks.items() if isinstance(v, bool))
    checks["sha256"] = {"draft.aseprite": sha256_file(ase), "sheet.png": sha256_file(folder / "sheet.png"),
                        "export.json": sha256_file(folder / "export.json"),
                        **{f"frames/{n:02d}.png": sha256_file(folder / "frames" / f"{n:02d}.png") for n in range(4)}}
    write_json(folder / "verify.json", checks)
    return checks


if __name__ == "__main__":
    motions = sys.argv[1:] or ["idle", "walk", "attack"]
    for m in motions:
        build(m)
        export(m)
        c = verify(m)
        print(m, "allOk" if c["allOk"] else "FAILED", {k: v for k, v in c.items() if k not in ("sha256",)})
