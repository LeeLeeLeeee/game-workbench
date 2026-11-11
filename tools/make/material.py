"""Materials of the spec palette (skin, leather, steel ...): 03 cleans specks only within one material, 04 lists specks of
a material none of their neighbours has.

Names come from the spec's .gpl (criteria.palette.file, relative to the game folder; the character folder is
<game>/art/make/<char>): the part of a colour's name before '.', e.g. steel.3 -> steel. A row named transparent is
skipped. Names count only when they group colours: at least two materials and one of them with two colours or more. A
palette naming each colour on its own (#14121a, Lospec downloads, night/dusk ...) or all alike (Untitled) is read as
having no names. A colour without a name falls back to its OKLab hue and chroma: near-greys (chroma < GREY_C) are one
material, the others are sorted by hue and split where the hue jumps by more than HUE_GAP degrees.
"""
from collections import Counter
from pathlib import Path

import numpy as np

from pixel import oklab, rgbs

GREY_C = 0.04
HUE_GAP = 20


def gpl(path):
    """[(#rrggbb, name)] of a GIMP palette's colour rows; a row named transparent is skipped."""
    out = []
    for row in Path(path).read_text(encoding="utf-8").splitlines():
        p = row.split()
        if len(p) < 3 or not all(v.isdigit() for v in p[:3]):
            continue
        name = " ".join(p[3:])
        if name == "transparent":
            continue
        out.append(("#{:02x}{:02x}{:02x}".format(*(int(v) for v in p[:3])), name))
    return out


def palette_file(d, spec):
    """The spec's .gpl in the game folder, or None."""
    f = spec["criteria"]["palette"]["file"]
    path = Path(d).resolve().parents[2] / f if f else None
    return path if path and path.exists() else None


def by_colour(colors, names=None):
    """{(r, g, b): material} for every palette colour; names = {#rrggbb: gpl name}."""
    names = names or {}
    rgb = [tuple(int(v) for v in c) for c in rgbs(colors)]
    out = {c: names[h.lower()].split(".")[0] for h, c in zip(colors, rgb) if names.get(h.lower())}
    groups = Counter(out.values())
    if len(groups) < 2 or max(groups.values()) < 2:     # one name per colour, or one name for all: not materials
        out = {}
    rest = [c for c in rgb if c not in out]
    if not rest:
        return out
    lab = oklab(np.array(rest, float))
    chroma = np.hypot(lab[:, 1], lab[:, 2])
    hue = np.degrees(np.arctan2(lab[:, 2], lab[:, 1])) % 360
    hues = sorted((hue[i], i) for i in range(len(rest)) if chroma[i] >= GREY_C)
    group, groups = 0, {}
    for k, (h, i) in enumerate(hues):
        if k and h - hues[k - 1][0] > HUE_GAP:
            group += 1
        groups[i] = group
    if len(hues) > 1 and hues[0][0] + 360 - hues[-1][0] <= HUE_GAP:   # the hue circle closes between the ends
        groups = {i: 0 if g == group else g for i, g in groups.items()}
    for i, c in enumerate(rest):
        out[c] = f"hue{groups[i]}" if i in groups else "grey"
    return out


def load(d, spec):
    """{(r, g, b): material} for the spec palette of the character folder d."""
    f = palette_file(d, spec)
    return by_colour(spec["criteria"]["palette"]["colors"], dict(gpl(f)) if f else None)
