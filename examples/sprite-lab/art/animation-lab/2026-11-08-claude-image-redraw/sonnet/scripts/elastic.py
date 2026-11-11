"""Elastic refinement of the recovered grid.

The AI source is *not* one regular lattice: a row of small features (e.g. the teeth) can sit half a block off the
rows above it. After the global partition (gridlib.partition) every block keeps its nominal index (i, j) but is
allowed to move its own boundaries by up to +-T source px:

  x pass:  for each logical row j,    boundaries b[j, 0..nx]  (DP, block cost = rectangle SSE)
  y pass:  for each logical column i, boundaries c[i, 0..ny]  (DP, block cost = rectangle SSE)

Block rectangles of one pass are the other pass's current output, so the two passes are alternated.
A shift penalty keeps boundaries on the nominal lattice wherever the picture does not demand otherwise.
"""
import numpy as np

import gridlib as G


class Integral:
    def __init__(self, F):
        H, W, C = F.shape
        self.S1 = np.zeros((H + 1, W + 1, C))
        self.S1[1:, 1:] = F.cumsum(0).cumsum(1)
        sq = (F ** 2).sum(axis=2)
        self.S2 = np.zeros((H + 1, W + 1))
        self.S2[1:, 1:] = sq.cumsum(0).cumsum(1)
        self.H, self.W = H, W

    def sse(self, x0, x1, y0, y1):
        """Vectorised SSE of rectangles (arrays broadcast together)."""
        x0 = np.clip(x0, 0, self.W); x1 = np.clip(x1, 0, self.W)
        y0 = np.clip(y0, 0, self.H); y1 = np.clip(y1, 0, self.H)
        n = np.maximum((x1 - x0) * (y1 - y0), 1)
        s1 = self.S1[y1, x1] - self.S1[y0, x1] - self.S1[y1, x0] + self.S1[y0, x0]
        s2 = self.S2[y1, x1] - self.S2[y0, x1] - self.S2[y1, x0] + self.S2[y0, x0]
        return s2 - (s1 ** 2).sum(axis=-1) / n


def _dp_line(nominal, cost_fn, T, lam_s, lam_w, p0=G.P0):
    """DP over one line of boundaries.

    nominal : int array (n+1,) nominal boundary positions
    cost_fn : cost_fn(k, a, b) -> SSE of block k spanning [a, b)   (a, b broadcastable arrays)
    returns : int array (n+1,) refined boundaries
    """
    n = len(nominal) - 1
    shifts = np.arange(-T, T + 1)
    S = len(shifts)
    INF = 1e30
    best = np.full((n + 1, S), INF)
    back = np.zeros((n + 1, S), dtype=int)
    best[0, :] = lam_s * shifts ** 2
    # the very first boundary only matters if content touches it; keep it on the lattice
    best[0, :] = np.where(shifts == 0, 0.0, INF)
    for k in range(n):
        a = nominal[k] + shifts[:, None]             # (S,1)  boundary k candidates
        b = nominal[k + 1] + shifts[None, :]         # (1,S)  boundary k+1 candidates
        w = b - a
        ok = (w >= G.WMIN) & (w <= G.WMAX)
        c = cost_fn(k, np.broadcast_to(a, (S, S)), np.broadcast_to(b, (S, S)))
        c = c + lam_w * (w - p0) ** 2 + lam_s * shifts[None, :] ** 2
        total = best[k][:, None] + c
        total = np.where(ok, total, INF)
        back[k + 1] = total.argmin(axis=0)
        best[k + 1] = total.min(axis=0)
    s = int(best[n].argmin())
    out = np.zeros(n + 1, dtype=int)
    for k in range(n, -1, -1):
        out[k] = nominal[k] + shifts[s]
        s = back[k, s]
    return out


def refine(F, xs, ys, T=3, lam_s=2500.0, lam_w=2000.0, iterations=2, active=None):
    """Return per-block rectangles X0, X1, Y0, Y1, each (ny, nx) int arrays.

    active (ny, nx) bool: blocks whose cost matters; lines with no active block keep the nominal lattice.
    """
    ii = Integral(F)
    nx, ny = len(xs) - 1, len(ys) - 1
    xs = np.asarray(xs); ys = np.asarray(ys)
    X0 = np.tile(xs[:-1], (ny, 1)); X1 = np.tile(xs[1:], (ny, 1))
    Y0 = np.tile(ys[:-1, None], (1, nx)); Y1 = np.tile(ys[1:, None], (1, nx))
    for _ in range(iterations):
        # x pass: one DP per logical row
        for j in range(ny):
            if active is not None and not active[j].any():
                continue
            def cost(k, a, b, j=j):
                return ii.sse(a, b, Y0[j, k], Y1[j, k])
            bx = _dp_line(xs, cost, T, lam_s, lam_w)
            X0[j] = bx[:-1]; X1[j] = bx[1:]
        # y pass: one DP per logical column
        for i in range(nx):
            if active is not None and not active[:, i].any():
                continue
            def cost(k, a, b, i=i):
                return ii.sse(X0[k, i], X1[k, i], a, b)
            by = _dp_line(ys, cost, T, lam_s, lam_w)
            Y0[:, i] = by[:-1]; Y1[:, i] = by[1:]
    return X0, X1, Y0, Y1
