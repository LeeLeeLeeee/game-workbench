"""03: derive one source-based palette (<= 48 opaque colours) shared by all 12 poses, then map every logical pixel.

Palette method (quantisation, not drawing):
  * block colours = channel-wise median of the central region of each recovered cluster (all 12 cells, opaque blocks)
  * weighted k-means in CIE Lab, k = K_MAIN, weights = sqrt(count)  (rare mid-tones keep their own entries)
  * every cluster centre is snapped to a *real source colour* (the member nearest to the centre)
  * rescue pass: source colours still > RESCUE_DE away from the palette (eye yellow, dark amber, ...) are clustered
    into up to K_RESCUE extra entries so small accents are not absorbed by the big fur clusters
Mapping: each logical pixel gets the palette colour that wins a vote over its central-region source pixels.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import numpy as np
from PIL import Image

import palettelib as P
from common import MOTIONS, OUT, log_command, write_json, write_status

K_MAIN, K_RESCUE, RESCUE_DE = 42, 6, 6.0
FRAC = 0.25
SEEDS = 8


def central_pixels(rgba, rect, frac=FRAC):
    x0, x1, y0, y1 = rect
    mx = max(1, int(round((x1 - x0) * frac)))
    my = max(1, int(round((y1 - y0) * frac)))
    return rgba[y0 + my:y1 - my, x0 + mx:x1 - mx].reshape(-1, 4)


def load_cell(key):
    rgba = np.array(Image.open(OUT / "crops" / f"{key}.png"))
    z = np.load(OUT / "analysis" / f"grid-{key}.npz")
    return rgba, z["X0"], z["X1"], z["Y0"], z["Y1"]


def block_medians(key):
    rgba, X0, X1, Y0, Y1 = load_cell(key)
    ny, nx = X0.shape
    med = np.zeros((ny, nx, 3), np.uint8)
    alpha = np.zeros((ny, nx), np.uint8)
    for j in range(ny):
        for i in range(nx):
            p = central_pixels(rgba, (X0[j, i], X1[j, i], Y0[j, i], Y1[j, i]))
            a = np.median(p[:, 3])
            alpha[j, i] = int(a)
            if a >= 128:
                med[j, i] = np.round(np.median(p[p[:, 3] >= 128][:, :3], axis=0)).astype(np.uint8)
    return med, alpha


def snap_to_source(centres_lab, unique_lab, weights):
    """Replace every centre by the nearest actual source colour."""
    out = []
    for c in centres_lab:
        d = ((unique_lab - c) ** 2).sum(axis=1)
        out.append(int(d.argmin()))
    return out


def main():
    log_command(["python", "scripts/03_palette.py"], f"palette K_MAIN={K_MAIN} K_RESCUE={K_RESCUE} RESCUE_DE={RESCUE_DE}")
    meds, alphas = {}, {}
    for m in MOTIONS:
        for n in range(4):
            key = f"{m}-{n}"
            meds[key], alphas[key] = block_medians(key)
    allc = np.concatenate([meds[k][alphas[k] >= 128] for k in meds])
    uniq, cnt = np.unique(allc, axis=0, return_counts=True)
    lab = P.rgb_to_lab(uniq)
    w = cnt.astype(float) ** 0.5
    best = None
    for seed in range(SEEDS):
        cen, lbl, dist = P.kmeans(lab, w, K_MAIN, seed=seed)
        sse = float((w * dist ** 2).sum())
        if best is None or sse < best[0]:
            best = (sse, cen, lbl, dist, seed)
    _, cen, lbl, dist, seed = best
    idx = snap_to_source(cen, lab, w)
    palette_idx = list(dict.fromkeys(idx))
    pal_lab = lab[palette_idx]
    # rescue pass: greedy farthest-first on source colours that the main palette represents badly
    rescued = []
    for _ in range(K_RESCUE):
        d_all = np.sqrt(((lab[:, None, :] - lab[palette_idx][None, :, :]) ** 2).sum(axis=2)).min(axis=1)
        far = int(d_all.argmax())
        if d_all[far] <= RESCUE_DE:
            break
        palette_idx.append(far)
        rescued.append(far)
    palette_rgb = uniq[palette_idx]
    # order: dark -> light, stable and readable
    order = np.argsort(P.rgb_to_lab(palette_rgb)[:, 0])
    palette_rgb = palette_rgb[order]
    pal_lab = P.rgb_to_lab(palette_rgb)
    hexes = ["#%02x%02x%02x" % tuple(c) for c in palette_rgb]
    assert len(hexes) <= 48 and len(set(hexes)) == len(hexes)

    # map every logical pixel by voting over its central source pixels
    stats = {}
    usage = np.zeros(len(hexes), int)
    de_all = []
    for m in MOTIONS:
        for n in range(4):
            key = f"{m}-{n}"
            rgba, X0, X1, Y0, Y1 = load_cell(key)
            ny, nx = X0.shape
            index = np.full((ny, nx), -1, np.int16)
            de_blocks = []
            for j in range(ny):
                for i in range(nx):
                    if alphas[key][j, i] < 128:
                        continue
                    p = central_pixels(rgba, (X0[j, i], X1[j, i], Y0[j, i], Y1[j, i]))
                    p = p[p[:, 3] >= 128][:, :3]
                    lab_idx, _ = P.nearest(pal_lab, p)
                    votes = np.bincount(lab_idx, minlength=len(hexes))
                    top = votes.max()
                    tied = np.nonzero(votes == top)[0]
                    if len(tied) > 1:  # break ties with the block median
                        mi, _ = P.nearest(pal_lab, meds[key][j, i][None, :])
                        winner = int(tied[np.argmin(np.abs(tied - mi[0]))]) if mi[0] not in tied else int(mi[0])
                    else:
                        winner = int(tied[0])
                    index[j, i] = winner
                    de_blocks.append(float(np.sqrt(((P.rgb_to_lab(meds[key][j, i]) - pal_lab[winner]) ** 2).sum())))
            np.savez_compressed(OUT / "analysis" / f"logical-{key}.npz", index=index)
            used = index[index >= 0]
            usage += np.bincount(used, minlength=len(hexes))
            de_all += de_blocks
            stats[key] = {"opaqueLogicalPixels": int((index >= 0).sum()),
                          "meanDeltaE76": round(float(np.mean(de_blocks)), 3),
                          "maxDeltaE76": round(float(np.max(de_blocks)), 2)}
    de_all = np.array(de_all)
    report = {
        "version": 1,
        "method": {"blockColour": "channel-wise median of central region (shrink %.2f per side), opaque blocks of all 12 cells" % FRAC,
                   "clustering": f"weighted k-means (k-means++ seeds, best of {SEEDS}, chosen seed {seed}) in CIE Lab, weights = sqrt(count), k={K_MAIN}",
                   "snap": "every centre replaced by the nearest colour that actually occurs in the source blocks",
                   "rescue": f"greedy farthest-first: up to {K_RESCUE} source colours that were more than {RESCUE_DE} dE76 from the palette were added",
                   "mapping": "per logical pixel: vote of nearest palette colour over its central source pixels"},
        "paletteSize": len(hexes),
        "palette": hexes,
        "usageLogicalPixels": {h: int(u) for h, u in zip(hexes, usage)},
        "rescuedFrom": ["#%02x%02x%02x" % tuple(uniq[r]) for r in rescued],
        "quantisationDeltaE76": {"mean": round(float(de_all.mean()), 3), "p95": round(float(np.percentile(de_all, 95)), 2),
                                 "max": round(float(de_all.max()), 2), "fractionOver6": round(float((de_all > 6).mean()), 4)},
        "perCell": stats,
    }
    write_json(OUT / "analysis" / "palette.json", report)
    print("palette", len(hexes), "meanDE %.2f p95 %.2f max %.1f" % (de_all.mean(), np.percentile(de_all, 95), de_all.max()))
    print("rescued", report["rescuedFrom"])
    print(" ".join(hexes))


if __name__ == "__main__":
    main()
