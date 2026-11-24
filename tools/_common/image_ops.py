"""Connected regions and morphology on two-dimensional pixel masks."""
import numpy as np

N4 = ((-1, 0), (1, 0), (0, -1), (0, 1))
N8 = tuple((dy, dx) for dy in (-1, 0, 1) for dx in (-1, 0, 1) if dy or dx)


def _neighbors(connectivity):
    if connectivity == 4:
        return N4
    if connectivity == 8:
        return N8
    return connectivity


def connected_components(mask, connectivity=4, *, values=None, legacy_order=False):
    """Return connected groups of (y, x) pixels, optionally separated by value."""
    return list(_component_groups(mask, connectivity, values, legacy_order))


def _component_groups(mask, connectivity, values=None, legacy_order=False):
    neighbors = _neighbors(connectivity)
    h, w = mask.shape
    seen = ~np.asarray(mask, dtype=bool)
    seeds = zip(*np.nonzero(~seen))
    pending = None
    if legacy_order:
        # Existing part diagnostics serialize the set-pop and discovery order.
        pending = set(seeds)
        seeds = iter(lambda: pending.pop() if pending else None, None)
    for y0, x0 in seeds:
        if seen[y0, x0]:
            continue
        stack = [(y0, x0)]
        group = stack.copy() if legacy_order else []
        seen[y0, x0] = True
        while stack:
            y, x = stack.pop()
            if not legacy_order:
                group.append((y, x))
            for dy, dx in neighbors:
                yy, xx = y + dy, x + dx
                if not (0 <= yy < h and 0 <= xx < w) or seen[yy, xx]:
                    continue
                if values is not None and values[yy, xx] != values[y0, x0]:
                    continue
                seen[yy, xx] = True
                stack.append((yy, xx))
                if pending is not None:
                    pending.remove((yy, xx))
                    group.append((yy, xx))
        yield group


def label_components(mask, connectivity=4):
    """Return the component labels (-1 outside the mask) and their count."""
    labels = np.full(mask.shape, -1)
    count = 0
    for group in _component_groups(mask, connectivity):
        ys, xs = zip(*group)
        labels[ys, xs] = count
        count += 1
    return labels, count


def dilate(mask, radius=1, *, connectivity=8):
    """Grow the mask within its original bounds by the given number of pixels."""
    neighbors = _neighbors(connectivity)
    h, w = mask.shape
    out = mask.copy()
    for _ in range(radius):
        padded = np.pad(out, 1)
        for dy, dx in neighbors:
            out |= padded[1 - dy:1 - dy + h, 1 - dx:1 - dx + w]
    return out


def fill_holes(mask):
    """Fill background regions that cannot reach the edge by cardinal steps."""
    background = np.pad(~mask, 1, constant_values=True)
    outside = np.zeros_like(background)
    outside[0, :] = outside[-1, :] = outside[:, 0] = outside[:, -1] = True
    while True:
        grown = dilate(outside, connectivity=4) & background
        if np.array_equal(grown, outside):
            return ~outside[1:-1, 1:-1]
        outside = grown
