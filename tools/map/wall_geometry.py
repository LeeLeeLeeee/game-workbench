"""Quarter-view wall sheet geometry shared with the app's reference."""
import json
from pathlib import Path

import numpy as np
from PIL import Image

RULES = json.loads((Path(__file__).resolve().parents[2] / "app/src/shared/maker/wallRules.json").read_text())


def valid_settings(value):
    if not isinstance(value, dict) or value.get("view") != "quarter":
        return False
    size, height, layout = (value.get(key) for key in ("tileSize", "height", "layout"))
    return (type(size) is int and 8 <= size <= 64 and size % 2 == 0
            and type(height) is int and 1 <= height <= 4
            and type(layout) is int and layout in (6, 10))


def slots(settings):
    size, height, count = (settings[key] for key in ("tileSize", "height", "layout"))
    cols = count // 2
    width = (cols * 5 + 1) * size // 2
    piece_height = height * size + size // 2
    top = size * 7 // 8
    stride = piece_height + (3 * size - 2 * top)
    boxes = [(size + i % cols * (5 * size // 2), top + i // cols * stride) for i in range(count)]
    return (width, 2 * piece_height + 3 * size), boxes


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
