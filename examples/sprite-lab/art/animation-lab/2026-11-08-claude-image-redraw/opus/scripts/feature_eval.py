"""Analysis: run features.normalize on all 12 cells (v1 grid) and report edits + the param_sweep metrics
on the normalized images. Writes work/feature_eval.json. Nothing delivered is written.

usage: python -I scripts/feature_eval.py <out_dir>
"""
import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import recover  # noqa: E402
from features import normalize  # noqa: E402
from frames import palette_map, SCALE  # noqa: E402
from param_sweep import components, light_mask  # noqa: E402


def metrics(lg):
    llight = light_mask(lg, 1)
    lcomps = [c for c in components(llight) if len(c) <= 6]
    multi = [sorted((int(p[1]), int(p[0])) for p in c) for c in lcomps if len(c) >= 2]
    ys = np.nonzero(lg[..., 3].any(1))[0]
    bottom = ys.max()
    claws = [c for c in lcomps if c[:, 0].min() >= bottom - 3]
    gap = 0
    for p in claws:
        for q in claws:
            if p is not q and abs(p[:, 1].mean() - q[:, 1].mean()) <= 7 and p[:, 0].max() != q[:, 0].max():
                gap += 1
    return len(lcomps), multi, gap // 2


def main(out):
    out = Path(out)
    pal_rgb = [c["rgb"] for c in json.loads((out / "palette.json").read_text())["colours"]]
    res = {}
    for motion in ("idle", "walk", "attack"):
        for n in range(1, 5):
            key = f"{motion}-{n}"
            a = recover.load(out, key)
            raw, _, meta = recover.recover(a, SCALE)
            lg = palette_map(raw, pal_rgb)
            before = metrics(lg)
            lg2, edits, info = normalize(a, meta, lg, pal_rgb, SCALE)
            after = metrics(lg2)
            res[key] = {"features": len(info), "edits": edits,
                        "before": {"small": before[0], "multi": before[1], "heightGap": before[2]},
                        "after": {"small": after[0], "multi": after[1], "heightGap": after[2]}}
            print(f"{key}: features {len(info)} edits {len(edits)} | small {before[0]}->{after[0]} "
                  f"multi {len(before[1])}->{len(after[1])} gap {before[2]}->{after[2]}  remaining multi {after[1]}")
            for e in edits:
                print("     ", e["logical"], e["before"][:3], "->", e["after"][:3], e["reason"][:90])
    (out / "work" / "feature_eval.json").write_text(json.dumps(res, indent=1) + "\n")


if __name__ == "__main__":
    main(sys.argv[1])
