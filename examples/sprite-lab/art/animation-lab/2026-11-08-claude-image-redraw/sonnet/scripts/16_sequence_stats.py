"""16: sequence statistics of the exported frames (silhouette IoU matrices, planted-foot stability, vertical ground).
Output: analysis/sequence-stats.json"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import numpy as np
from PIL import Image

from common import MOTIONS, OUT, log_command, read_json, write_json


def sil(m, n):
    return np.array(Image.open(OUT / m / "frames" / f"{n:02d}.png"))[..., 3] > 0


def iou(a, b):
    return float((a & b).sum() / (a | b).sum())


def main():
    log_command(["python", "scripts/16_sequence_stats.py"], "sequence statistics")
    pl = read_json(OUT / "analysis" / "placement.json")["cells"]
    res = {}
    for m in MOTIONS:
        full = [[round(iou(sil(m, i), sil(m, j)), 3) for j in range(4)] for i in range(4)]
        low = [[round(iou(sil(m, i)[50:], sil(m, j)[50:]), 3) for j in range(4)] for i in range(4)]
        ground = []
        for n in range(4):
            ys = np.nonzero(sil(m, n).any(axis=1))[0]
            ground.append(int(ys.max()))
        res[m] = {"silhouetteIoU": full, "lowerBodyIoU_rows50plus": low, "lowestOpaqueRow": ground,
                  "frontToeTipOnCanvas": [pl[f"{m}-{n}"]["toeTipOnCanvas"] for n in range(4)],
                  "rearClawOnCanvas": [pl[f"{m}-{n}"]["rearClawOnCanvas"] for n in range(4)]}
    write_json(OUT / "analysis" / "sequence-stats.json", res)
    print({m: (res[m]["lowestOpaqueRow"], res[m]["frontToeTipOnCanvas"], res[m]["rearClawOnCanvas"]) for m in res})


if __name__ == "__main__":
    main()
