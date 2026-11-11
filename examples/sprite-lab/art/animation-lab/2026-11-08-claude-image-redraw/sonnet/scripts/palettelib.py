"""Colour helpers: sRGB <-> CIE Lab, weighted k-means (k-means++ seeds), nearest-palette mapping."""
import numpy as np

_M = np.array([[0.4124564, 0.3575761, 0.1804375],
               [0.2126729, 0.7151522, 0.0721750],
               [0.0193339, 0.1191920, 0.9503041]])
_WHITE = np.array([0.95047, 1.0, 1.08883])


def rgb_to_lab(rgb):
    rgb = np.asarray(rgb, dtype=np.float64) / 255.0
    lin = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
    xyz = lin @ _M.T / _WHITE
    f = np.where(xyz > 216 / 24389, np.cbrt(xyz), (24389 / 27 * xyz + 16) / 116)
    L = 116 * f[..., 1] - 16
    a = 500 * (f[..., 0] - f[..., 1])
    b = 200 * (f[..., 1] - f[..., 2])
    return np.stack([L, a, b], axis=-1)


def lab_to_rgb(lab):
    lab = np.asarray(lab, dtype=np.float64)
    fy = (lab[..., 0] + 16) / 116
    fx = fy + lab[..., 1] / 500
    fz = fy - lab[..., 2] / 200
    f = np.stack([fx, fy, fz], axis=-1)
    xyz = np.where(f ** 3 > 216 / 24389, f ** 3, (116 * f - 16) / (24389 / 27)) * _WHITE
    lin = xyz @ np.linalg.inv(_M).T
    rgb = np.where(lin <= 0.0031308, lin * 12.92, 1.055 * np.clip(lin, 0, None) ** (1 / 2.4) - 0.055)
    return np.clip(np.round(rgb * 255), 0, 255).astype(np.uint8)


def kmeans(points, weights, k, seed=0, iters=60, init=None):
    """Weighted k-means with k-means++ seeding (far colours get seeds even if rare)."""
    rng = np.random.default_rng(seed)
    n = len(points)
    if init is None:
        centres = [points[rng.choice(n, p=weights / weights.sum())]]
        d2 = ((points - centres[0]) ** 2).sum(axis=1)
        for _ in range(k - 1):
            p = d2 * weights
            centres.append(points[rng.choice(n, p=p / p.sum())])
            d2 = np.minimum(d2, ((points - centres[-1]) ** 2).sum(axis=1))
        centres = np.array(centres)
    else:
        centres = np.array(init, dtype=np.float64)
    for _ in range(iters):
        d = ((points[:, None, :] - centres[None, :, :]) ** 2).sum(axis=2)
        lab = d.argmin(axis=1)
        new = centres.copy()
        for c in range(len(centres)):
            m = lab == c
            if m.any():
                new[c] = (points[m] * weights[m, None]).sum(axis=0) / weights[m].sum()
        if np.allclose(new, centres, atol=1e-4):
            break
        centres = new
    d = ((points[:, None, :] - centres[None, :, :]) ** 2).sum(axis=2)
    return centres, d.argmin(axis=1), np.sqrt(d.min(axis=1))


def nearest(palette_lab, rgb):
    """Index of the nearest palette colour (Lab Euclidean) for each rgb row, plus distance."""
    lab = rgb_to_lab(rgb)
    d = ((lab[:, None, :] - palette_lab[None, :, :]) ** 2).sum(axis=2)
    return d.argmin(axis=1), np.sqrt(d.min(axis=1))
