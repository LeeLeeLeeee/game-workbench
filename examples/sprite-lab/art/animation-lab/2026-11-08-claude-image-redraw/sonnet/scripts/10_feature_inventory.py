"""10: feature inventory source vs export for all 12 poses (eye, teeth, chest tuft, claws, palette-use of key colours).
Output: analysis/feature-inventory.json (numbers quoted in visual-review.md)"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import numpy as np
from PIL import Image

import cclib
from common import MOTIONS, OUT, log_command, write_json

P = 7.45


def comps(mask, conn=8):
    lab, n = cclib.label(mask, conn)
    out = []
    for k in range(1, n + 1):
        yy, xx = np.nonzero(lab == k)
        out.append((int(xx.min()), int(yy.min()), int(xx.max()), int(yy.max()), len(xx), float(xx.mean()), float(yy.mean())))
    return out


def main():
    log_command(["python", "scripts/10_feature_inventory.py"], "feature inventory")
    inv = {}
    for m in MOTIONS:
        for n in range(4):
            key = f"{m}-{n}"
            s = np.array(Image.open(OUT / "crops" / f"{key}.png"))
            e = np.array(Image.open(OUT / m / "frames" / f"{n:02d}.png"))
            R, G, B, A = [s[..., k].astype(int) for k in range(4)]
            s_iv = (R > 205) & (G > 190) & (B > 150) & (R - B <= 55) & (A >= 200)
            s_eye = (R > 200) & (G > 165) & (R - B > 55) & (A >= 200)
            R, G, B, A = [e[..., k].astype(int) for k in range(4)]
            e_iv = (R > 205) & (G > 190) & (B > 150) & (R - B <= 55) & (A > 0)
            e_eye = (R > 200) & (G > 165) & (R - B > 55) & (A > 0)
            ys0 = np.nonzero((s[..., 3] >= 128).any(axis=1))[0]
            s_eye[int(ys0.min() + 0.30 * (ys0.max() - ys0.min())):] = False      # eye = yellow in the head only
            ysx = np.nonzero((e[..., 3] > 0).any(axis=1))[0]
            e_eye[int(ysx.min() + 0.30 * (ysx.max() - ysx.min())):] = False
            sc = comps(s_iv)
            ec = comps(e_iv)
            chest_s = max(sc, key=lambda c: c[4]); chest_e = max(ec, key=lambda c: c[4])
            small_s = [c for c in sc if c[4] >= 10 and c is not chest_s]
            small_e = [c for c in ec if c is not chest_e]
            # claw/tooth counts by region (head = top 30% of body height, feet = lowest 6 canvas rows)
            ys = np.nonzero((e[..., 3] > 0).any(axis=1))[0]
            top, bottom = ys.min(), ys.max()
            teeth_e = [c for c in small_e if c[6] < top + 0.22 * (bottom - top)]
            feet_e = [c for c in small_e if c[6] >= bottom - 3]
            inv[key] = {
                "eyeSourceColourPx": int(s_eye.sum()), "eyeExportLogicalPx": int(e_eye.sum()),
                "chestTuftAreaSrcPx2": chest_s[4], "chestTuftExportLogicalPx": chest_e[4],
                "chestTuftAreaRatioExportOverSource": round(chest_e[4] * P * P / chest_s[4], 2),
                "smallIvorySourceClusters": len(small_s), "smallIvoryExportClusters": len(small_e),
                "teethExportClusters": len(teeth_e), "footClawExportClusters": len(feet_e),
                "opaqueLogicalPx": int((e[..., 3] > 0).sum()),
                "bodyHeightLogicalPx": int(bottom - top + 1),
            }
            print(key, inv[key])
    write_json(OUT / "analysis" / "feature-inventory.json", inv)


if __name__ == "__main__":
    main()
