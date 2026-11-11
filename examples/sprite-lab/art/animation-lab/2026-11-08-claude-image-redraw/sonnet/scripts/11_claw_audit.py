"""11: does every small ivory feature of the source (teeth, claws) have exactly one counterpart in the export, and does every
pose keep its yellow eye?
Ivory = R>205,G>190,B>150 and R-B<=55 (the yellow eye has R-B>55 and is audited separately).  For each source small ivory
cluster (10..400 px^2) its centre is mapped to canvas logical coordinates and the exported ivory pixels whose centre is within
1.2 px are counted.  Eye: source yellow clusters in the head vs exported yellow pixels.  Output: analysis/claw-audit.json"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import numpy as np
from PIL import Image

import cclib
from common import MOTIONS, OUT, log_command, read_json, write_json

P = 7.45


def comps(mask, lo, hi):
    lab, n = cclib.label(mask, 8)
    out = []
    for k in range(1, n + 1):
        yy, xx = np.nonzero(lab == k)
        if lo <= len(xx) <= hi:
            out.append((int(xx.min()), int(yy.min()), int(xx.max()), int(yy.max()), len(xx)))
    return out


def main():
    log_command(["python", "scripts/11_claw_audit.py"], "claw/teeth one-to-one audit")
    pl = read_json(OUT / "analysis" / "placement.json")["cells"]
    rows, flagged, eyes = [], [], {}
    for m in MOTIONS:
        for n in range(4):
            key = f"{m}-{n}"
            s = np.array(Image.open(OUT / "crops" / f"{key}.png"))
            R, G, B, A = [s[..., k].astype(int) for k in range(4)]
            sm = (R > 205) & (G > 190) & (B > 150) & (R - B <= 55) & (A >= 200)
            z = np.load(OUT / "analysis" / f"grid-{key}.npz")
            xs0, ys0 = int(z["xs"][0]), int(z["ys"][0])
            u, v = pl[key]["translationLogicalPx"]
            e = np.array(Image.open(OUT / m / "frames" / f"{n:02d}.png"))
            R, G, B, A = [e[..., k].astype(int) for k in range(4)]
            em = (R > 205) & (G > 190) & (B > 150) & (R - B <= 55) & (A > 0)
            # eye audit: yellow pixels (R-B>55) in the head = upper 30 % of the body
            ys_s = np.nonzero((s[..., 3] >= 128).any(axis=1))[0]
            ys_e = np.nonzero((e[..., 3] > 0).any(axis=1))[0]
            Rs, Gs, Bs, As = [s[..., k].astype(int) for k in range(4)]
            eye_s = (Rs > 200) & (Gs > 165) & (Rs - Bs > 55) & (As >= 200)
            eye_s[int(ys_s.min() + 0.30 * (ys_s.max() - ys_s.min())):] = False
            Re, Ge, Be, Ae = [e[..., k].astype(int) for k in range(4)]
            eye_e = (Re > 200) & (Ge > 165) & (Re - Be > 55) & (Ae > 0)
            eye_e[int(ys_e.min() + 0.30 * (ys_e.max() - ys_e.min())):] = False
            eyes[key] = {"sourceEyeClusters": len([c for c in comps(eye_s, 20, 400)]), "sourceEyeAreaPx2": int(eye_s.sum()),
                         "exportEyePixels": int(eye_e.sum())}
            for c in comps(sm, 10, 400):
                lx0, lx1 = (c[0] - xs0) / P + u, (c[2] + 1 - xs0) / P + u
                ly0, ly1 = (c[1] - ys0) / P + v, (c[3] + 1 - ys0) / P + v
                cx, cy = (lx0 + lx1) / 2, (ly0 + ly1) / 2
                hit = [(x, y) for y in range(max(0, int(cy) - 2), min(84, int(cy) + 3))
                       for x in range(max(0, int(cx) - 2), min(96, int(cx) + 3))
                       if em[y, x] and abs(x + 0.5 - cx) <= 1.2 and abs(y + 0.5 - cy) <= 1.2]
                row = {"cell": key, "centreCanvas": [round(cx, 1), round(cy, 1)], "sourceSizeLogical": [round(lx1 - lx0, 2), round(ly1 - ly0, 2)],
                       "sourceAreaPx2": c[4], "exportIvoryPx": len(hit)}
                rows.append(row)
                if len(hit) != 1:
                    flagged.append(row)
    write_json(OUT / "analysis" / "claw-audit.json", {"version": 1, "sourceSmallIvoryClusters": len(rows),
               "withExactlyOneExportPixel": len(rows) - len(flagged), "flagged": flagged,
               "eyeAudit": eyes, "eyeKeptInAllPoses": all(v["sourceEyeClusters"] == 1 and v["exportEyePixels"] == 1 for v in eyes.values())})
    print("clusters", len(rows), "exactly one export px:", len(rows) - len(flagged), "flagged", len(flagged))
    print("eye audit:", {k: (v["sourceEyeClusters"], v["exportEyePixels"]) for k, v in eyes.items()})


if __name__ == "__main__":
    main()
