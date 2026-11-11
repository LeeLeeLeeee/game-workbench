"""Build the three 8-frame drafts inside Aseprite (copy of the old 4-pose ASE -> frames created/edited by Lua) and export them."""
import json, sys
from lib import *
import build_idle, build_attack, walk_frames
from ase_tools import *

REQ = read_json(OUT.parent / "request.json")
KEYMAP = {   # role -> 1-based frame of <motion>/source-4pose.aseprite that the cel starts from
    "idle": [1, 1, 2, 3, 3, 4, 4, 4],
    "walk": [1, 1, 2, 2, 1, 1, 4, 4],
    "attack": [1, 1, 2, 2, 3, 4, 4, 4],
}
TAG = {"idle": "idle", "walk": "walk", "attack": "attack"}


def finals(motion):
    out = []
    for r in range(1, 9):
        if motion == "idle":
            f, _ = build_idle.build(r)
        elif motion == "walk":
            f = walk_frames.build(r)
        else:
            f, _ = build_attack.build(r)
        out.append(f)
    return out


def build(motion):
    cfg = REQ["motions"][motion]
    fr = finals(motion)
    frames = [{"index": i + 1, "copyOf": KEYMAP[motion][i], "final": fr[i]} for i in range(8)]
    durs = {i + 1: cfg["durations"][i] for i in range(8)}
    tag = {"name": TAG[motion], "from": 1, "to": 8, "repeats": 0 if cfg["loop"] else 1}
    info = apply(OUT / motion / "source-4pose.aseprite", OUT / motion / "draft.aseprite", frames, durs, tag, drop_tags=True)
    export_all(OUT / motion / "draft.aseprite", OUT / motion)
    return fr, info


if __name__ == "__main__":
    LOG.write_text("") if "--reset-log" in sys.argv else None
    res = {}
    for m in (sys.argv[1:] if len([a for a in sys.argv[1:] if not a.startswith('--')]) else ["idle", "walk", "attack"]):
        if m.startswith("--"):
            continue
        fr, info = build(m)
        res[m] = info["frames"]
        print(m, info["frames"])
    write_json(OUT / "work" / "build-info.json", res)
