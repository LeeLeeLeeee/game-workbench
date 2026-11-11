"""Shared helpers for the method-2 (Codex keys -> Claude Aseprite redraw) workflow.

Pixel-art is read/edited as ASCII (one char per palette colour, '.' = transparent), compiled to
{x, y, before, after} patch ops, and APPLIED by Aseprite Lua (lua/apply_patch.lua) -- never by Pillow.
"""
import json, os, subprocess, sys, shutil
from pathlib import Path
import numpy as np
from PIL import Image

REPO = Path('/Users/iyeonghyeon/agent-lab/game-workbench')
EXP = REPO / 'examples/sprite-lab/art/animation-lab/2026-11-07-character-motion'
M2 = EXP / 'method-2'
ANIM = REPO / 'examples/sprite-lab/art/make/.animations'
PY = '/Users/iyeonghyeon/.pyenv/shims/python3'
ASEPRITE = '/opt/homebrew/bin/aseprite'
W, H = 96, 84

CLIPS = {
    'zombie_sheet': {
        'idle':   ANIM / 'a5954ca628562e37/63bdf89b-e285-45c2-a01e-059130644fcc',
        'walk':   ANIM / 'a5954ca628562e37/a1f90ecd-d5b4-4ce5-813e-c19684fabb39',
        'attack': ANIM / 'a5954ca628562e37/e25ad01f-e522-4a85-9b20-4f5bef3f1371',
    },
    'werewolf_sheet': {
        'idle':   ANIM / 'c0ee59683e84c838/729ebd95-1a1d-41df-a4ff-194ace85b39c',
        'walk':   ANIM / 'c0ee59683e84c838/28755ee8-d012-4737-b2e8-55d8dfe576e5',
        'attack': ANIM / 'c0ee59683e84c838/fc41b727-19a8-4bff-b63d-b92a88e52b20',
    },
}
KEYS = {'idle': [0, 1, 2, 3], 'walk': [4, 5, 6, 7], 'attack': [8, 9, 10, 11]}
DURATIONS = {
    ('zombie_sheet', 'idle'): [160]*8, ('zombie_sheet', 'walk'): [120]*8,
    ('werewolf_sheet', 'idle'): [160]*8, ('werewolf_sheet', 'walk'): [100]*8,
    ('zombie_sheet', 'attack'): [100, 100, 140, 45, 100, 65, 110, 160],
    ('werewolf_sheet', 'attack'): [100, 100, 140, 45, 100, 65, 110, 160],
}

# one char per source-palette colour (index = position in request.json source.palette)
CHARS = {
    'zombie_sheet': 'KbBcuGngeEsSrtLW',   # 16 colours
    'werewolf_sheet': 'KBbrpotqWRY',      # 11 colours, same order as request.json source.palette
}
CHAR_NOTES = {
    'zombie_sheet': ('K=#1e171e outline | b=#3e2c29 dark-brown | B=#61453b brown | c=#35323e charcoal | u=#4e7590 shirt-blue | '
                     'G=#9fbd85 skin-light | n=#344c68 shirt-dark | g=#65936a skin-mid | e=#3f6550 skin-shadow | E=#294539 skin-deep | '
                     's=#51515e grey | S=#777784 light-grey | r=#876552 tan-brown | t=#b39778 tan | L=#7da5b9 shirt-light | W=#f0e3bd cream'),
    'werewolf_sheet': ('K=#1e171e outline | B=#61453b brown | b=#3e2c29 dark-brown | r=#876552 tan-brown | p=#4e3545 plum | '
                       'o=#81515d rose-brown | t=#b39778 tan | q=#b07e83 rose-pink | W=#f0e3bd cream | R=#6a372c red-brown | Y=#d8b554 gold'),
}


def palette(asset):
    spec = json.loads((CLIPS[asset]['idle'] / 'request.json').read_text())
    return spec['source']['palette']


def rgb(hexs):
    return tuple(int(hexs[i:i+2], 16) for i in (1, 3, 5))


def char_maps(asset):
    pal = palette(asset)
    chars = CHARS[asset]
    assert len(chars) == len(pal), (len(chars), len(pal))
    c2rgb = {c: rgb(h) for c, h in zip(chars, pal)}
    rgb2c = {v: k for k, v in c2rgb.items()}
    return c2rgb, rgb2c


def load_png(path):
    return np.array(Image.open(path).convert('RGBA'))


def to_ascii(arr, asset, x0=0, y0=0, x1=W, y1=H):
    _, rgb2c = char_maps(asset)
    rows = []
    for y in range(y0, y1):
        s = ''
        for x in range(x0, x1):
            a = arr[y, x]
            s += '.' if a[3] == 0 else rgb2c.get(tuple(int(v) for v in a[:3]), '?')
        rows.append(s)
    return rows


def dump(arr, asset, x0, y0, x1, y1):
    """ASCII dump with x ruler (tens/units) and y labels, for reading coordinates."""
    rows = to_ascii(arr, asset, x0, y0, x1, y1)
    tens = '     ' + ''.join((str((x // 10) % 10) if x % 10 == 0 else ' ') for x in range(x0, x1))
    ones = '     ' + ''.join(str(x % 10) for x in range(x0, x1))
    out = [tens, ones]
    for i, r in enumerate(rows):
        out.append(f'{y0+i:3d}: {r}')
    return '\n'.join(out)


def from_ascii(rows, asset):
    c2rgb, _ = char_maps(asset)
    h, w = len(rows), len(rows[0])
    arr = np.zeros((h, w, 4), np.uint8)
    for y, r in enumerate(rows):
        assert len(r) == w, f'ragged row {y}: {len(r)} != {w}: {r!r}'
        for x, ch in enumerate(r):
            if ch == '.':
                continue
            if ch == '~':           # keep: caller decides
                arr[y, x] = (1, 2, 3, 7)  # sentinel, replaced by compile step
                continue
            arr[y, x] = (*c2rgb[ch], 255)
    return arr
