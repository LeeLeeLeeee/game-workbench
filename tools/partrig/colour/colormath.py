"""Colour maths in numpy: sRGB -> OKLab / CIELAB (D65), CIEDE2000, HSV, HLS.

Every function takes sRGB as 0-255 values with the channels on the last axis and broadcasts.
CIEDE2000 follows Sharma, Wu, Dalal (2005) with kL = kC = kH = 1; OKLab is Ottosson (2020).
"""
from __future__ import annotations

import numpy as np


def hex_rgb(h: str) -> np.ndarray:
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], dtype=np.float64)


def rgbs(hexes) -> np.ndarray:
    return np.array([hex_rgb(h) for h in hexes], dtype=np.float64).reshape(-1, 3)


def _linear(rgb) -> np.ndarray:
    c = np.asarray(rgb, dtype=np.float64) / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


_OK_M1 = np.array([[0.4122214708, 0.5363325363, 0.0514459929],
                   [0.2119034982, 0.6806995451, 0.1073969566],
                   [0.0883024619, 0.2817188376, 0.6299787005]])
_OK_M2 = np.array([[0.2104542553, 0.7936177850, -0.0040720468],
                   [1.9779984951, -2.4285922050, 0.4505937099],
                   [0.0259040371, 0.7827717662, -0.8086757660]])
_XYZ = np.array([[0.4124564, 0.3575761, 0.1804375],
                 [0.2126729, 0.7151522, 0.0721750],
                 [0.0193339, 0.1191920, 0.9503041]])
_WHITE = np.array([0.95047, 1.0, 1.08883])


def oklab(rgb) -> np.ndarray:
    lms = _linear(rgb) @ _OK_M1.T
    return np.cbrt(lms) @ _OK_M2.T


def lab(rgb) -> np.ndarray:
    """CIELAB with the D65 white."""
    t = (_linear(rgb) @ _XYZ.T) / _WHITE
    d = 6 / 29
    f = np.where(t > d ** 3, np.cbrt(t), t / (3 * d * d) + 4 / 29)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


def ciede2000(lab1, lab2) -> np.ndarray:
    lab1, lab2 = np.broadcast_arrays(np.asarray(lab1, np.float64), np.asarray(lab2, np.float64))
    L1, a1, b1 = lab1[..., 0], lab1[..., 1], lab1[..., 2]
    L2, a2, b2 = lab2[..., 0], lab2[..., 1], lab2[..., 2]
    Cb = (np.hypot(a1, b1) + np.hypot(a2, b2)) / 2
    G = 0.5 * (1 - np.sqrt(Cb ** 7 / (Cb ** 7 + 25.0 ** 7)))
    a1p, a2p = (1 + G) * a1, (1 + G) * a2
    C1p, C2p = np.hypot(a1p, b1), np.hypot(a2p, b2)
    h1 = np.where((a1p == 0) & (b1 == 0), 0.0, np.degrees(np.arctan2(b1, a1p)) % 360)
    h2 = np.where((a2p == 0) & (b2 == 0), 0.0, np.degrees(np.arctan2(b2, a2p)) % 360)
    zero = C1p * C2p == 0
    dh = h2 - h1
    dh = np.where(dh > 180, dh - 360, np.where(dh < -180, dh + 360, dh))
    dh = np.where(zero, 0.0, dh)
    dL, dC = L2 - L1, C2p - C1p
    dH = 2 * np.sqrt(C1p * C2p) * np.sin(np.radians(dh) / 2)
    Lb, Cbp = (L1 + L2) / 2, (C1p + C2p) / 2
    hs = h1 + h2
    Hb = np.where(np.abs(h1 - h2) <= 180, hs / 2, np.where(hs < 360, (hs + 360) / 2, (hs - 360) / 2))
    Hb = np.where(zero, hs, Hb)
    T = (1 - 0.17 * np.cos(np.radians(Hb - 30)) + 0.24 * np.cos(np.radians(2 * Hb))
         + 0.32 * np.cos(np.radians(3 * Hb + 6)) - 0.20 * np.cos(np.radians(4 * Hb - 63)))
    dth = 30 * np.exp(-(((Hb - 275) / 25) ** 2))
    Rc = 2 * np.sqrt(Cbp ** 7 / (Cbp ** 7 + 25.0 ** 7))
    Sl = 1 + 0.015 * (Lb - 50) ** 2 / np.sqrt(20 + (Lb - 50) ** 2)
    Sc, Sh = 1 + 0.045 * Cbp, 1 + 0.015 * Cbp * T
    Rt = -np.sin(np.radians(2 * dth)) * Rc
    return np.sqrt((dL / Sl) ** 2 + (dC / Sc) ** 2 + (dH / Sh) ** 2 + Rt * (dC / Sc) * (dH / Sh))


def de2000(rgb1, rgb2) -> np.ndarray:
    return ciede2000(lab(rgb1), lab(rgb2))


def hsv(rgb) -> np.ndarray:
    """(..., 3) of hue in degrees, saturation 0-1, value 0-1 (colorsys conventions)."""
    c = np.asarray(rgb, np.float64) / 255.0
    r, g, b = c[..., 0], c[..., 1], c[..., 2]
    mx, mn = c.max(-1), c.min(-1)
    d = mx - mn
    s = np.where(mx > 0, d / np.where(mx > 0, mx, 1), 0.0)
    safe = np.where(d > 0, d, 1)
    h = np.where(mx == r, ((g - b) / safe) % 6, np.where(mx == g, (b - r) / safe + 2, (r - g) / safe + 4))
    return np.stack([np.where(d > 0, h * 60, 0.0), s, mx], -1)


def hls_s(rgb) -> np.ndarray:
    """HLS saturation 0-1 (colorsys conventions)."""
    c = np.asarray(rgb, np.float64) / 255.0
    mx, mn = c.max(-1), c.min(-1)
    l, d = (mx + mn) / 2, mx - mn
    den = np.where(l <= 0.5, mx + mn, 2 - mx - mn)
    return np.where(d > 0, d / np.where(den > 0, den, 1), 0.0)


def hue_delta(h1, h2):
    """Signed shortest hue change h2 - h1 in degrees."""
    return (np.asarray(h2, np.float64) - h1 + 180) % 360 - 180
