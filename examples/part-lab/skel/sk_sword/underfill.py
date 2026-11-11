"""Hidden under-fill at joints: grow a part by n px near a joint, only where a later slot covers it in the
setup pose (so setup stays == base.png). Colour = the most common non-outline symbol nearby.
Run once on the pre-fill parts: python3 underfill.py <src_parts_dir>"""
import json, sys
from collections import Counter
from pathlib import Path
import numpy as np
D = Path(__file__).resolve().parent
SRC = Path(sys.argv[1])
rig = json.load(open(D / "rig.json")); W, H = rig["canvas"]
slots = [s for s in rig["slots"] if s["part"]]
def load(n):
    p = json.load(open(SRC / f"{n}.json")); g = np.full((H, W), ".", dtype="<U1")
    for y, r in enumerate(p["rows"]):
        for x, c in enumerate(r):
            cy, cx = p["at"][1] + y, p["at"][0] + x
            if c != "." and 0 <= cy < H and 0 <= cx < W: g[cy, cx] = c
    return p, g
JOBS = {  # part: [(n px, joint pivot or None for the whole part, radius), ...]
    "arm_far_up": [(3, None, 0)],
    "leg_far_lo": [(2, (56, 120), 9)],
    "leg_near_lo": [(2, (76, 120), 9)],
    "arm_near_lo": [(2, (83, 91), 9)],

}
grids = {s["part"]: load(s["part"])[1] for s in slots}
order = [s["part"] for s in slots]
yy, xx = np.mgrid[0:H, 0:W]
for name, jobs in JOBS.items():
    p, g = load(name)
    added = 0
    for n, piv, rad in jobs:
        above = np.zeros((H, W), bool)
        for o in order[order.index(name) + 1:]:
            above |= grids[o] != "."
        zone = np.ones((H, W), bool) if piv is None else np.hypot(xx - piv[0], yy - piv[1]) <= rad
        for _ in range(n):
            m = g != "."
            grow = m.copy()
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    grow |= np.roll(np.roll(m, dy, 0), dx, 1)
            for y, x in zip(*np.nonzero(grow & ~m & above & zone)):
                win = g[max(0, y - 3):y + 4, max(0, x - 3):x + 4].ravel()
                c = Counter(v for v in win if v not in ".1")
                g[y, x] = c.most_common(1)[0][0] if c else "1"
                added += 1
    ys, xs = np.nonzero(g != ".")
    x0, y0 = min(xs.min(), p["at"][0]), min(ys.min(), p["at"][1])
    x1, y1 = xs.max() + 1, ys.max() + 1
    rows = ["".join(r) for r in g[y0:y1, x0:x1]]
    (D / "parts" / f"{name}.json").write_text(json.dumps({"at": [int(x0), int(y0)], "rows": rows}))
    print(name, "added", added)
