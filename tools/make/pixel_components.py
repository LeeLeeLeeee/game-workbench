"""Connected components and colour keys for logical pixels."""
import sys
from pathlib import Path

import numpy as np

sys.path.append(str(Path(__file__).resolve().parents[1]))
from _common.image_ops import N4, N8, connected_components


def colour_keys(img):
    """One int per pixel for its colour, -1 where transparent."""
    k = (img[..., 0].astype(np.int64) << 16) | (img[..., 1].astype(np.int64) << 8) | img[..., 2]
    return np.where(img[..., 3] > 0, k, -1)


def colour_pieces(img, conn):
    """Same-colour connected pieces of opaque pixels (conn = N4 or N8) as lists of (y, x)."""
    keys = colour_keys(img)
    return [[(int(y), int(x)) for y, x in piece]
            for piece in connected_components(keys >= 0, conn, values=keys)]


def components(mask):
    """8-connected pieces of a boolean mask as lists of (y, x)."""
    return connected_components(mask, 8)
