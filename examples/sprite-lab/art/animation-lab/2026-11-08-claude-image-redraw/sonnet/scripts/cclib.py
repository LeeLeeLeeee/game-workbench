"""Tiny connected-component labelling (no scipy in the project venv)."""
from collections import deque

import numpy as np


def label(mask, connectivity=4):
    """Return (labels, count). labels: int array, 0 = background, components numbered from 1."""
    h, w = mask.shape
    labels = np.zeros((h, w), np.int32)
    n = 0
    if connectivity == 4:
        nbrs = ((1, 0), (-1, 0), (0, 1), (0, -1))
    else:
        nbrs = ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1))
    for y in range(h):
        for x in range(w):
            if not mask[y, x] or labels[y, x]:
                continue
            n += 1
            q = deque([(y, x)])
            labels[y, x] = n
            while q:
                cy, cx = q.popleft()
                for dy, dx in nbrs:
                    ny, nx = cy + dy, cx + dx
                    if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not labels[ny, nx]:
                        labels[ny, nx] = n
                        q.append((ny, nx))
    return labels, n
