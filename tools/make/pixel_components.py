"""Connected components and colour keys for logical pixels."""
import numpy as np

N4 = ((-1, 0), (1, 0), (0, -1), (0, 1))
N8 = tuple((dy, dx) for dy in (-1, 0, 1) for dx in (-1, 0, 1) if dy or dx)


def colour_keys(img):
    """One int per pixel for its colour, -1 where transparent."""
    k = (img[..., 0].astype(np.int64) << 16) | (img[..., 1].astype(np.int64) << 8) | img[..., 2]
    return np.where(img[..., 3] > 0, k, -1)


def colour_pieces(img, conn):
    """Same-colour connected pieces of opaque pixels (conn = N4 or N8) as lists of (y, x)."""
    k = colour_keys(img)
    h, w = k.shape
    seen = k < 0
    out = []
    for y0, x0 in zip(*np.nonzero(~seen)):
        if seen[y0, x0]:
            continue
        stack, piece = [(y0, x0)], []
        seen[y0, x0] = True
        while stack:
            y, x = stack.pop()
            piece.append((int(y), int(x)))
            for dy, dx in conn:
                yy, xx = y + dy, x + dx
                if 0 <= yy < h and 0 <= xx < w and not seen[yy, xx] and k[yy, xx] == k[y, x]:
                    seen[yy, xx] = True
                    stack.append((yy, xx))
        out.append(piece)
    return out


def components(mask):
    """8-connected pieces of a boolean mask as lists of (y, x)."""
    h, w = mask.shape
    seen = np.zeros_like(mask)
    out = []
    for y0, x0 in zip(*np.nonzero(mask)):
        if seen[y0, x0]:
            continue
        stack, piece = [(y0, x0)], []
        seen[y0, x0] = True
        while stack:
            y, x = stack.pop()
            piece.append((y, x))
            for yy in (y - 1, y, y + 1):
                for xx in (x - 1, x, x + 1):
                    if 0 <= yy < h and 0 <= xx < w and mask[yy, xx] and not seen[yy, xx]:
                        seen[yy, xx] = True
                        stack.append((yy, xx))
        out.append(piece)
    return out
