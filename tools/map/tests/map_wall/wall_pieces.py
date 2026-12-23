"""Plain quarter-view wall pieces for the map_wall fixture, in the app's piece order."""
import json
from pathlib import Path

import numpy as np
from PIL import Image

RULES = json.loads((Path(__file__).resolve().parents[4] / "app/src/shared/maker/wallRules.json").read_text())


def faces(size, height):
    """Diamond rows have two pixels per step and remain symmetric at both tips."""
    yy, xx = np.indices((height + size // 2, size))
    rows = size // 2
    inset = 2 * np.maximum((rows - 1) // 2 - np.minimum(yy, rows - 1 - yy), 0)
    top = (yy < size // 2) & (xx >= inset) & (xx < size - inset)
    solid = np.zeros_like(top)
    for x in range(size):
        rows = np.flatnonzero(top[:, x])
        solid[:, x] = (yy[:, x] >= rows[0]) & (yy[:, x] <= rows[-1] + height)
    return top, solid


def block(size, height):
    top, solid = faces(size, height)
    result = np.zeros((*solid.shape, 4), dtype=np.uint8)
    result[solid & (np.indices(solid.shape)[1] < size // 2)] = (128, 128, 128, 255)
    result[solid & (np.indices(solid.shape)[1] >= size // 2)] = (96, 96, 96, 255)
    result[top] = (160, 160, 160, 255)
    return Image.fromarray(result)


def low_piece(piece, size, low):
    """Keep the cap and the foot, removing an even band from the wall face."""
    foot = low // 2
    if foot < size // 4:
        raise ValueError("낮은 벽의 밑단은 칸 너비의 1/4 이상이어야 합니다.")
    cap_rows = size // 2 + low - foot
    return np.concatenate((piece[:cap_rows], piece[-foot:]))
