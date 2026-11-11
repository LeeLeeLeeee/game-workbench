"""Source-derived palette (quantization of the source's own colours, not hand-picked colours).

usage: python -I scripts/palette.py <out_dir> [max_colours=48] [min_distance=0.02]
Input: flat pixels of all 12 source cells (alpha >= 250 and every 4-neighbour within 30 RGB-sum), i.e.
the interiors of the enlarged pixels; antialiasing rims and low-alpha halos are excluded.
1. Pixels are binned in OKLab (BIN) -> bins with pixel count and mean colour.
2. Agglomerative centroid-linkage merging: the closest pair of clusters (OKLab distance) merges into its
   pixel-weighted mean, until at most max_colours remain AND no two remain closer than min_distance.
   Distance-only merging keeps rare but distinct colours (eye, pupil, rust strap) and avoids spending
   entries on near-identical outline shades; cluster means keep the source's lightness/chroma (no global
   darkening or desaturation).
3. A final cluster supported by fewer than MIN_COUNT flat pixels over all 12 cells (less than one enlarged
   pixel interior per 2 cells) is noise: it is removed and its pixels go to the nearest remaining colour.
Writes palette.json (hex, OKLab, flat-pixel count, nearest-neighbour distance) and palette.gpl.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

BIN = 0.008
MIN_COUNT = 30


def srgb_to_linear(c):
    c = np.asarray(c, np.float64) / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


M1 = np.array([[0.4122214708, 0.5363325363, 0.0514459929],
               [0.2119034982, 0.6806995451, 0.1073969566],
               [0.0883024619, 0.2817188376, 0.6299787005]])
M2 = np.array([[0.2104542553, 0.7936177850, -0.0040720468],
               [1.9779984951, -2.4285922050, 0.4505937099],
               [0.0259040371, 0.7827717662, -0.8086757660]])


def oklab(rgb):
    return np.cbrt(srgb_to_linear(rgb) @ M1.T) @ M2.T


def oklab_to_rgb(lab):
    lms = (np.asarray(lab, np.float64) @ np.linalg.inv(M2).T) ** 3
    lin = np.clip(lms @ np.linalg.inv(M1).T, 0, 1)
    s = np.where(lin <= 0.0031308, 12.92 * lin, 1.055 * lin ** (1 / 2.4) - 0.055) * 255
    return np.clip(np.round(s), 0, 255).astype(int)


def flat_pixels(a):
    rgb = a[..., :3].astype(np.int32)
    g = np.zeros(a.shape[:2], np.int32)
    dx = np.abs(np.diff(rgb, axis=1)).sum(-1)
    dy = np.abs(np.diff(rgb, axis=0)).sum(-1)
    g[:, 1:] = np.maximum(g[:, 1:], dx)
    g[:, :-1] = np.maximum(g[:, :-1], dx)
    g[1:] = np.maximum(g[1:], dy)
    g[:-1] = np.maximum(g[:-1], dy)
    m = (g < 30) & (a[..., 3] >= 250)
    return a[m][:, :3]


def main(out, max_colours=48, min_distance=0.02):
    out, max_colours, min_distance = Path(out), int(max_colours), float(min_distance)
    pix = np.concatenate([flat_pixels(np.array(Image.open(out / "sources" / m / f"cell-{n}.png").convert("RGBA")))
                          for m in ("idle", "walk", "attack") for n in range(1, 5)])
    lab = oklab(pix)
    key = np.floor(lab / BIN).astype(np.int64)
    _, inv, cnt = np.unique(key, axis=0, return_inverse=True, return_counts=True)
    inv = inv.ravel()
    sums = np.zeros((len(cnt), 3))
    np.add.at(sums, inv, lab)
    keep = cnt >= 1
    cen = sums[keep] / cnt[keep, None]
    w = cnt[keep].astype(np.float64)
    print("bins", len(cen), flush=True)
    # agglomerative centroid linkage. D holds distances between live clusters (inf elsewhere).
    D = np.sqrt(((cen[:, None] - cen[None]) ** 2).sum(-1))
    np.fill_diagonal(D, np.inf)
    alive = np.ones(len(cen), bool)

    def merge(i, j):
        cen[i] = (cen[i] * w[i] + cen[j] * w[j]) / (w[i] + w[j])
        w[i] += w[j]
        alive[j] = False
        D[j, :] = D[:, j] = np.inf
        d = np.sqrt(((cen - cen[i]) ** 2).sum(-1))
        d[~alive] = np.inf
        d[i] = np.inf
        D[i, :] = D[:, i] = d

    # A: merge everything closer than min_distance
    while True:
        i, j = np.unravel_index(np.argmin(D), D.shape)
        if D[i, j] >= min_distance:
            break
        merge(i, j)
    after_a = int(alive.sum())
    # B: prune low-support clusters (smallest first) into their nearest live neighbour
    while True:
        idx = np.nonzero(alive)[0]
        small = idx[w[idx] < MIN_COUNT]
        if not len(small):
            break
        k = small[np.argmin(w[small])]
        merge(int(np.argmin(D[k])), k)
    after_b = int(alive.sum())
    # C: if still too many, keep merging the closest pair
    while alive.sum() > max_colours:
        i, j = np.unravel_index(np.argmin(D), D.shape)
        merge(i, j)
    print("clusters after distance merge", after_a, "after noise prune", after_b, "final", int(alive.sum()))
    centres = cen[alive]
    # final assignment of ALL flat pixels (also the dropped noise bins) for counts / error
    nearest = np.empty(len(lab), np.int64)
    err = np.empty(len(lab))
    for s in range(0, len(lab), 200000):
        dist = np.sqrt(((lab[s:s + 200000, None, :] - centres[None]) ** 2).sum(-1))
        nearest[s:s + 200000] = dist.argmin(1)
        err[s:s + 200000] = dist.min(1)
    counts = np.bincount(nearest, minlength=len(centres))
    rgb = oklab_to_rgb(centres)
    order = np.argsort(centres[:, 0])
    nn = np.sqrt(((centres[:, None] - centres[None]) ** 2).sum(-1)) + np.eye(len(centres)) * 9
    colours = [{"hex": "#%02x%02x%02x" % tuple(rgb[k]), "rgb": rgb[k].tolist(),
                "oklab": [round(float(v), 4) for v in centres[k]], "flatPixels": int(counts[k]),
                "nearestOtherOklab": round(float(nn[k].min()), 4)} for k in order]
    src_L, src_C = lab[:, 0].mean(), np.hypot(lab[:, 1], lab[:, 2]).mean()
    q = centres[nearest]
    q_L, q_C = q[:, 0].mean(), np.hypot(q[:, 1], q[:, 2]).mean()
    meta = {"method": "OKLab bins of flat source pixels (all 12 cells) -> agglomerative centroid-linkage merge",
            "bin": BIN, "minCountPerBin": MIN_COUNT, "maxColours": max_colours, "minDistanceOklab": min_distance,
            "flatPixelsUsed": int(len(pix)), "binsKept": int(keep.sum()), "colourCount": len(colours),
            "meanOklabErrorPerFlatPixel": round(float(err.mean()), 4),
            "p99OklabErrorPerFlatPixel": round(float(np.percentile(err, 99)), 4),
            "meanLightnessSourceVsPalette": [round(float(src_L), 4), round(float(q_L), 4)],
            "meanChromaSourceVsPalette": [round(float(src_C), 4), round(float(q_C), 4)],
            "colours": colours}
    (out / "palette.json").write_text(json.dumps(meta, indent=1) + "\n")
    lines = ["GIMP Palette", "Name: werewolf source-derived (opus fidelity experiment)", "Columns: 8", "#"]
    lines += ["%3d %3d %3d\t%s" % (*c["rgb"], c["hex"]) for c in colours]
    (out / "palette.gpl").write_text("\n".join(lines) + "\n")
    print(len(colours), "colours | mean err %.4f p99 %.4f | L src %.4f pal %.4f | C src %.4f pal %.4f" % (
        err.mean(), np.percentile(err, 99), src_L, q_L, src_C, q_C))
    for c in colours:
        print(c["hex"], c["rgb"], c["flatPixels"], c["nearestOtherOklab"])


if __name__ == "__main__":
    main(*sys.argv[1:4])
