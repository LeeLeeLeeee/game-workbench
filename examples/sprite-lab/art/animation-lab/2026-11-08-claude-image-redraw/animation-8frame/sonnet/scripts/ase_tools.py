"""Thin wrappers: every .aseprite / export produced for the deliverables goes through the real Aseprite executable."""
import hashlib, json, shutil, subprocess, sys, time
from pathlib import Path
import numpy as np
from PIL import Image
sys.path.insert(0, str(Path(__file__).resolve().parent))
from lib import OUT, load, read_json, write_json

ASEPRITE = "/opt/homebrew/bin/aseprite"
LOG = OUT / "commands.log"


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def run(args, note):
    argv = [ASEPRITE] + [str(a) for a in args]
    t = time.time()
    r = subprocess.run(argv, capture_output=True, text=True)
    rec = {"note": note, "argv": argv, "command": " ".join(argv), "returncode": r.returncode, "seconds": round(time.time() - t, 2),
           "stdout": r.stdout.strip()[-400:], "stderr": r.stderr.strip()[-400:]}
    with open(LOG, "a") as f:
        f.write(json.dumps(rec, ensure_ascii=False) + "\n")
    if r.returncode != 0:
        raise SystemExit(f"aseprite failed ({note}): {r.stderr}\n{r.stdout}")
    return rec


def edits_between(base, final):
    """per-pixel edit list that turns `base` into `final` (both HxWx4 uint8)"""
    ys, xs = np.nonzero((base != final).any(axis=2))
    return [[int(x), int(y)] + [int(v) for v in final[y, x]] for y, x in zip(ys, xs)]


def apply(src_ase, out_ase, frames, durations=None, tag=None, drop_tags=True, work=None):
    """src_ase is copied first (the original is never touched); frames: [{index, copyOf, final(np array) | edits}]"""
    work = Path(work or OUT / "work")
    work.mkdir(exist_ok=True)
    tmp = work / (Path(out_ase).stem + ".copy.aseprite")
    shutil.copyfile(src_ase, tmp)
    keys = {}
    job_frames = []
    for fr in frames:
        if "edits" not in fr:
            if fr["copyOf"] not in keys:
                keys[fr["copyOf"]] = key_pixels(src_ase, fr["copyOf"], work)
            fr = dict(fr, edits=edits_between(keys[fr["copyOf"]], fr["final"]))
        job_frames.append({"index": fr["index"], "copyOf": fr["copyOf"], "edits": fr["edits"]})
    job = {"out": str(out_ase), "frames": job_frames, "durations": {str(k): v for k, v in (durations or {}).items()},
           "tag": tag, "drop_tags": drop_tags}
    jp = work / (Path(out_ase).stem + ".job.json")
    jp.write_text(json.dumps(job))
    rec = run(["-b", tmp, "--script-param", f"job={jp}", "--script", OUT / "scripts" / "ase_apply.lua"],
              f"apply {len(job_frames)} frames / {sum(len(f['edits']) for f in job_frames)} pixel edits to a copy of {Path(src_ase).name} -> {Path(out_ase).name}")
    tmp.unlink()
    return {"frames": [{"index": f["index"], "copyOf": f["copyOf"], "editedPixels": len(f["edits"])} for f in job_frames], "aseprite": rec}


def key_pixels(ase, idx, work):
    """pixels of frame idx (1-based) of an .aseprite, read through Aseprite itself"""
    out = Path(work) / f"key-{Path(ase).parent.name}-{idx}.png"
    run(["-b", ase, "--frame-range", f"{idx - 1},{idx - 1}", "--save-as", out], f"read key frame {idx} of {Path(ase).parent.name}/{Path(ase).name}")
    # --save-as with a frame range writes <name>.png (single frame) -- tolerate the numbered variants
    cands = [out] + sorted(Path(work).glob(out.stem + "*.png"))
    for c in cands:
        if Path(c).exists():
            return load(c)
    raise SystemExit("key export missing")


def export_all(ase, folder):
    folder = Path(folder)
    (folder / "frames").mkdir(parents=True, exist_ok=True)
    run(["-b", ase, "--sheet", folder / "sheet.png", "--sheet-type", "horizontal", "--data", folder / "export.json", "--format", "json-array",
         "--list-tags", "--list-layers", "--list-slices"], f"export horizontal sheet + json of {folder.name}")
    run(["-b", ase, "--save-as", folder / "frames" / "{frame00}.png"], f"export per-frame PNGs of {folder.name}")
