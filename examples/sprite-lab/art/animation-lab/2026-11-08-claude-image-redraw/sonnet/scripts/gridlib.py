"""Grid recovery for AI-generated 'enlarged pixel art' (non-integer, slightly irregular pixel pitch).

The source blocks are ~7.5 px with 7/8/(6/9) px steps, so a fixed lattice drifts. We therefore choose, per cell and
per axis, the block boundaries that make the picture best explained by piecewise-constant blocks:

  boundaries = argmin  sum_blocks SSE(block)  +  lam * sum (width - p0)^2        (dynamic programming)

SSE is measured per line (each source row for the x partition, each source column for the y partition), so the
partition needs no prior knowledge of the other axis. A second 2-D pass re-estimates one axis using bands from the
other (pooling a whole logical row of blocks), which is more robust to noise.
"""
import numpy as np

P0 = 7.45        # common source px per logical pixel (pitch scan + 1341/180 = 7.45, see analysis/pitch-scan.json)
WMIN, WMAX = 5, 10
MASK_WEIGHT = 100.0
ALPHA_T = 128


def feature(rgba):
    """H x W x 4 float feature: RGB inside the mask (0 outside) + a weighted mask channel."""
    a = rgba[..., 3]
    m = (a >= ALPHA_T).astype(np.float64)
    rgb = rgba[..., :3].astype(np.float64) * m[..., None]
    return np.concatenate([rgb, (m * MASK_WEIGHT)[..., None]], axis=2)


def _prefix(F):
    L, N, C = F.shape
    P1 = np.zeros((L, N + 1, C))
    P1[:, 1:] = np.cumsum(F, axis=1)
    P2 = np.zeros((L, N + 1))
    P2[:, 1:] = np.cumsum((F ** 2).sum(axis=2), axis=1)
    return P1, P2


def partition(F, axis, lam=3e4, p0=P0, band_edges=None, return_cost=False):
    """Return boundary list [b0 < b1 < ...] along `axis` (1 = x/columns, 0 = y/rows).

    band_edges: optional boundaries of the *other* axis; if given, lines are pooled into those bands so the
    cost is the 2-D block SSE for that other-axis partition.
    """
    if axis == 0:
        F = F.transpose(1, 0, 2)
    L, N, C = F.shape
    if band_edges is not None:
        # pool consecutive lines of each band: replace lines by band sums, track band heights for the SSE formula
        be = list(band_edges)
        sums, heights = [], []
        for lo, hi in zip(be[:-1], be[1:]):
            sums.append(F[lo:hi].sum(axis=0))
            heights.append(hi - lo)
        sums = np.stack(sums)
        heights = np.array(heights, dtype=np.float64)
        sq = np.zeros((len(heights), N))
        for k, (lo, hi) in enumerate(zip(be[:-1], be[1:])):
            sq[k] = (F[lo:hi] ** 2).sum(axis=2).sum(axis=0)
        P1 = np.zeros((len(heights), N + 1, C))
        P1[:, 1:] = np.cumsum(sums, axis=1)
        P2 = np.zeros((len(heights), N + 1))
        P2[:, 1:] = np.cumsum(sq, axis=1)
        h = heights[:, None]
    else:
        P1, P2 = _prefix(F)
        h = np.ones((L, 1))
    costs = {}
    for w in range(WMIN, WMAX + 1):
        a = np.arange(0, N - w + 1)
        s1 = P1[:, a + w] - P1[:, a]
        s2 = P2[:, a + w] - P2[:, a]
        sse = s2 - (s1 ** 2).sum(axis=2) / (w * h)
        costs[w] = sse.sum(axis=0)
    INF = 1e30
    best = np.full(N + 1, INF)
    back = np.zeros(N + 1, dtype=int)
    best[: WMAX + 1] = 0.0            # free start inside the blank margin
    for n in range(WMIN, N + 1):
        for w in range(WMIN, WMAX + 1):
            a = n - w
            if a < 0 or best[a] >= INF:
                continue
            c = best[a] + costs[w][a] + lam * (w - p0) ** 2
            if c < best[n]:
                best[n] = c
                back[n] = a
    end = int(np.argmin(best[N - WMAX:]) + (N - WMAX))
    total_cost = float(best[end])
    out = [end]
    # states <= WMAX are free start states (cost 0, never overwritten): the walk back stops at the first one
    while out[-1] > WMAX:
        out.append(int(back[out[-1]]))
    out = sorted(out)
    if return_cost:
        # data-only cost (no width prior): sum of block SSE along the chosen path
        data = float(sum(costs[b - a][a] for a, b in zip(out[:-1], out[1:])))
        return out, data
    return out


def centers(edges):
    return [(a + b) / 2.0 for a, b in zip(edges[:-1], edges[1:])]


# ---------------------------------------------------------------- regular lattice helpers
def lattice(phase, n, pitch=P0):
    """Boundaries round(phase + i*pitch) inside [0, n]."""
    b, x = [], phase
    while x <= n:
        b.append(int(round(x)))
        x += pitch
    return np.array(sorted(set(b)))


def _line_prefix(F, axis):
    if axis == 0:
        F = F.transpose(1, 0, 2)
    L, N, C = F.shape
    P1 = np.zeros((L, N + 1, C))
    P1[:, 1:] = np.cumsum(F, axis=1)
    P2 = np.zeros((L, N + 1))
    P2[:, 1:] = np.cumsum((F ** 2).sum(axis=2), axis=1)
    return P1, P2, N


def lattice_cost(P1, P2, bounds):
    """Sum of per-line block SSE for a set of boundaries."""
    total = 0.0
    for a, c in zip(bounds[:-1], bounds[1:]):
        w = c - a
        s1 = P1[:, c] - P1[:, a]
        s2 = P2[:, c] - P2[:, a]
        total += float((s2 - (s1 ** 2).sum(axis=1) / w).sum())
    return total


def fit_phase(F, axis, pitch=P0, step=0.25, prefix=None):
    """Return (best_phase, best_cost) of a regular lattice of the given pitch along axis (1 = x, 0 = y)."""
    P1, P2, N = prefix or _line_prefix(F, axis)
    best = None
    for ph in np.arange(0, pitch, step):
        c = lattice_cost(P1, P2, lattice(ph, N, pitch))
        if best is None or c < best[1]:
            best = (float(ph), c)
    return best
