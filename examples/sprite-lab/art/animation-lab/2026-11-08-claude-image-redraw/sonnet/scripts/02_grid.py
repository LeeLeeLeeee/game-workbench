"""02: recover the enlarged-pixel grid of every cell with ONE common pitch and keep one source rectangle per logical pixel.

Why a common pitch (not a per-cell adaptive partition): the same planted feet measured 29/31/31/30 blocks apart in the four idle cells
when block widths were free; the source geometry in source px was identical.  Block counts must not
change between poses, so the nominal lattice is regular (PITCH source px per logical px, same for all 12 cells, only
its phase is fitted per cell), and the source's local irregularity is absorbed by the elastic step.

Method (conversion, not drawing):
  1. regular lattice, pitch PITCH, per-cell phase (x, y) = argmin of the summed per-line block SSE
  2. elastic refinement (elastic.refine): every logical pixel may move its own four edges by up to +-T source px
Outputs
  analysis/grid-<m>-<n>.npz   xs, ys (regular lattice), X0,X1,Y0,Y1 (per-logical-pixel source rectangles)
  analysis/grid.json          summary + reconstruction-error comparison regular lattice vs elastic
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import numpy as np
from PIL import Image

import elastic
import gridlib as G
from common import MOTIONS, OUT, log_command, write_json

PITCH = 7.45
PHASE_STEP = 0.25
ELASTIC = dict(T=4, lam_s=2500.0, lam_w=2000.0, iterations=2)
FRAC = 0.25


def nominal_rects(xs, ys):
    xs, ys = np.asarray(xs), np.asarray(ys)
    ny, nx = len(ys) - 1, len(xs) - 1
    return (np.tile(xs[:-1], (ny, 1)), np.tile(xs[1:], (ny, 1)),
            np.tile(ys[:-1, None], (1, nx)), np.tile(ys[1:, None], (1, nx)))


def central_median(rgba, rects, frac=FRAC):
    X0, X1, Y0, Y1 = rects
    ny, nx = X0.shape
    rgb = np.zeros((ny, nx, 3), np.uint8)
    alpha = np.zeros((ny, nx), np.uint8)
    for j in range(ny):
        for i in range(nx):
            x0, x1, y0, y1 = X0[j, i], X1[j, i], Y0[j, i], Y1[j, i]
            mx = max(1, int(round((x1 - x0) * frac)))
            my = max(1, int(round((y1 - y0) * frac)))
            p = rgba[y0 + my:y1 - my, x0 + mx:x1 - mx].reshape(-1, 4)
            a = np.median(p[:, 3])
            alpha[j, i] = int(a)
            if a >= 128:
                rgb[j, i] = np.round(np.median(p[p[:, 3] >= 128][:, :3], axis=0)).astype(np.uint8)
    return rgb, alpha


def paint(shape, rects, rgb, alpha):
    X0, X1, Y0, Y1 = rects
    out = np.zeros(shape, np.uint8)
    for j in range(X0.shape[0]):
        for i in range(X0.shape[1]):
            if alpha[j, i] >= 128:
                out[Y0[j, i]:Y1[j, i], X0[j, i]:X1[j, i], :3] = rgb[j, i]
                out[Y0[j, i]:Y1[j, i], X0[j, i]:X1[j, i], 3] = 255
    return out


def metrics(src, out):
    m = src[..., 3] >= 128
    both = m & (out[..., 3] > 0)
    d = np.abs(src[..., :3].astype(int) - out[..., :3].astype(int)).sum(axis=2)
    return {"meanAbsRgbDiffInside": round(float(d[both].mean()), 2), "pixelsDiffOver90": int((d[both] > 90).sum()),
            "silhouetteMismatchPx": int((m != (out[..., 3] > 0)).sum()), "sourceOpaquePx": int(m.sum())}


def main():
    log_command(["python", "scripts/02_grid.py"], f"regular lattice pitch={PITCH} per-cell phase, elastic={ELASTIC}, frac={FRAC}")
    report = {"version": 1,
              "method": {"lattice": f"regular, pitch {PITCH} source px per logical px for every cell, phase fitted per cell by summed per-line block SSE (step {PHASE_STEP})",
                         "pitchEvidence": "run-length histogram peaks at 7 and 8 px; data-only SSE of lattices over all 12 cells is lowest at 7.45 for rows and 7.40 for columns (see analysis/pitch-scan.json); planted-foot claws are 15 and 30 px apart (2 and 4 pitches) in identical idle feet",
                         "maskAlphaThreshold": G.ALPHA_T, "maskWeight": G.MASK_WEIGHT,
                         "elastic": ELASTIC,
                         "blockSampling": f"central region, each block shrunk by {FRAC} of its size per side"},
              "cells": {}}
    for m in MOTIONS:
        for n in range(4):
            key = f"{m}-{n}"
            rgba = np.array(Image.open(OUT / "crops" / f"{key}.png"))
            H, W = rgba.shape[:2]
            F = G.feature(rgba)
            px, py = G.fit_phase(F, 1, PITCH, PHASE_STEP)[0], G.fit_phase(F, 0, PITCH, PHASE_STEP)[0]
            xs, ys = G.lattice(px, W, PITCH), G.lattice(py, H, PITCH)
            rgb0, al0 = central_median(rgba, nominal_rects(xs, ys))
            X0, X1, Y0, Y1 = elastic.refine(F, xs, ys, **ELASTIC)
            rgb1, al1 = central_median(rgba, (X0, X1, Y0, Y1))
            np.savez_compressed(OUT / "analysis" / f"grid-{key}.npz", xs=xs, ys=ys, X0=X0, X1=X1, Y0=Y0, Y1=Y1)
            m0 = metrics(rgba, paint(rgba.shape, nominal_rects(xs, ys), rgb0, al0))
            m1 = metrics(rgba, paint(rgba.shape, (X0, X1, Y0, Y1), rgb1, al1))
            opaque = al1 >= 128
            jj, ii = np.nonzero(opaque)
            ilo, ihi, jlo, jhi = ii.min(), ii.max() + 1, jj.min(), jj.max() + 1
            dx = np.concatenate([(X0 - np.tile(xs[:-1], (X0.shape[0], 1)))[opaque],
                                 (X1 - np.tile(xs[1:], (X0.shape[0], 1)))[opaque]])
            dy = np.concatenate([(Y0 - np.tile(ys[:-1, None], (1, X0.shape[1])))[opaque],
                                 (Y1 - np.tile(ys[1:, None], (1, X0.shape[1])))[opaque]])
            report["cells"][key] = {
                "phaseSrcPx": {"x": px, "y": py},
                "logicalGrid": [int(len(xs) - 1), int(len(ys) - 1)],
                "contentBlocks": {"x": [int(ilo), int(ihi)], "y": [int(jlo), int(jhi)],
                                  "width": int(ihi - ilo), "height": int(jhi - jlo)},
                "opaqueLogicalPixels": int(opaque.sum()),
                "elasticShiftFractionNonZero": {"x": round(float((dx != 0).mean()), 3), "y": round(float((dy != 0).mean()), 3)},
                "elasticShiftMaxAbs": {"x": int(np.abs(dx).max()), "y": int(np.abs(dy).max())},
                "reconstruction": {"regularLattice": m0, "elasticLattice": m1},
            }
            c = report["cells"][key]
            print(key, "phase (%.2f,%.2f)" % (px, py), "content %dx%d" % (c["contentBlocks"]["width"], c["contentBlocks"]["height"]),
                  "regular", m0["meanAbsRgbDiffInside"], m0["silhouetteMismatchPx"],
                  "elastic", m1["meanAbsRgbDiffInside"], m1["silhouetteMismatchPx"], flush=True)
    write_json(OUT / "analysis" / "grid.json", report)


if __name__ == "__main__":
    main()
