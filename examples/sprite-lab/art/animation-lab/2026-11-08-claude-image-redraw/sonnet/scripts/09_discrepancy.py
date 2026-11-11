"""09: objective discrepancy scan between each exported frame and its source cell.

The export is mapped back onto the source with the regular lattice + placement (each logical px -> its nominal source
cell).  Per-pixel RGB distance > DIFF over an area that survives a 1-px erosion (thin edge slivers are the normal
lattice/blur offset) is reported as a blob with its canvas location, source colour and exported colour.
Output: analysis/discrepancy.json  (+ review/discrepancy-<m>-<n>.png for the worst blobs)
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import numpy as np
from PIL import Image

import cclib
from common import MOTIONS, OUT, log_command, read_json, write_json

DIFF = 110          # summed |dR|+|dG|+|dB|
MIN_AREA = 24       # source px^2 after erosion


def erode(m):
    o = m.copy()
    o[1:] &= m[:-1]; o[:-1] &= m[1:]; o[:, 1:] &= m[:, :-1]; o[:, :-1] &= m[:, 1:]
    return o


def main():
    log_command(["python", "scripts/09_discrepancy.py"], "objective discrepancy scan")
    pl = read_json(OUT / "analysis" / "placement.json")["cells"]
    P = 7.45
    report = {}
    for m in MOTIONS:
        for n in range(4):
            key = f"{m}-{n}"
            src = np.array(Image.open(OUT / "crops" / f"{key}.png"))
            exp = np.array(Image.open(OUT / m / "frames" / f"{n:02d}.png"))
            z = np.load(OUT / "analysis" / f"grid-{key}.npz")
            xs, ys = z["xs"], z["ys"]
            u, v = pl[key]["translationLogicalPx"]
            H, W = src.shape[:2]
            recon = np.zeros_like(src)
            ny, nx = len(ys) - 1, len(xs) - 1
            for j in range(ny):
                for i in range(nx):
                    cx, cy = i + u, j + v
                    if 0 <= cx < exp.shape[1] and 0 <= cy < exp.shape[0] and exp[cy, cx, 3] > 0:
                        recon[ys[j]:ys[j + 1], xs[i]:xs[i + 1]] = exp[cy, cx]
            sm = src[..., 3] >= 128
            rm = recon[..., 3] > 0
            d = np.abs(src[..., :3].astype(int) - recon[..., :3].astype(int)).sum(axis=2)
            bad = ((d > DIFF) & sm & rm) | (sm ^ rm)
            bad = erode(bad)
            lab, nl = cclib.label(bad, 8)
            blobs = []
            for k in range(1, nl + 1):
                yy, xx = np.nonzero(lab == k)
                if len(xx) < MIN_AREA:
                    continue
                cxm, cym = float(xx.mean()), float(yy.mean())
                lx = int((cxm - xs[0]) / P) + u
                ly = int((cym - ys[0]) / P) + v
                kind = "silhouette" if (sm ^ rm)[yy, xx].mean() > 0.5 else "colour"
                blobs.append({"areaSrcPx": int(len(xx)), "centreCanvas": [lx, ly], "kind": kind,
                              "srcRgb": [int(c) for c in np.median(src[yy, xx, :3], axis=0)],
                              "exportRgb": [int(c) for c in np.median(recon[yy, xx, :3], axis=0)] if kind == "colour" else None})
            blobs.sort(key=lambda b: -b["areaSrcPx"])
            report[key] = {"blobCount": len(blobs), "top": blobs[:12], "totalBadAreaSrcPx": int(bad.sum()),
                           "badFractionOfOpaque": round(float(bad.sum() / sm.sum()), 4)}
            print(key, "blobs", len(blobs), "bad frac %.4f" % report[key]["badFractionOfOpaque"],
                  [(b["areaSrcPx"], tuple(b["centreCanvas"]), b["kind"]) for b in blobs[:6]])
    write_json(OUT / "analysis" / "discrepancy.json", report)
    montage(report, pl)


def montage(report, pl):
    """review/discrepancy-worst-blobs.png: for 4 frames the 3 largest blobs, source x6 | export x45 (canvas box 10x10)."""
    import compare as C
    from PIL import ImageDraw
    tiles = []
    for key in ("idle-1", "walk-1", "attack-1", "attack-3"):
        m, n = key.split("-")
        src = Image.open(OUT / "crops" / f"{key}.png").convert("RGBA")
        exp = Image.open(OUT / m / "frames" / f"{int(n):02d}.png").convert("RGBA")
        for b in report[key]["top"][:3]:
            cx, cy = b["centreCanvas"]
            box = (max(0, cx - 5), max(0, cy - 5), min(96, cx + 5), min(84, cy + 5))
            sp, rp, _ = C.detail_pair(src, exp, box, pl[key], 6)
            C.label(ImageDraw.Draw(sp), (2, 2), f"{key} blob {b['areaSrcPx']}px {b['kind']} @ {b['centreCanvas']}", size=11)
            t = Image.new("RGB", (sp.width + rp.width + 6, sp.height), (0, 0, 0))
            t.paste(sp, (0, 0)); t.paste(rp, (sp.width + 6, 0))
            tiles.append(t)
    W = max(t.width for t in tiles)
    H = sum(t.height + 6 for t in tiles)
    sheet = Image.new("RGB", (W, H), (18, 18, 22))
    y = 0
    for t in tiles:
        sheet.paste(t, (0, y)); y += t.height + 6
    (OUT / "review").mkdir(exist_ok=True)
    sheet.save(OUT / "review" / "discrepancy-worst-blobs.png")


if __name__ == "__main__":
    main()
