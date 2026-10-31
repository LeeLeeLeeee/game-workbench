"""Blind review sheets, round 4 (walk: AI vs face-stamped vs p7 vs 3D toon; attack: AI vs stamped vs p7).

    python3 -B art/blind-r4/make_blind.py      (from examples/sprite-lab)

Reads only. Writes only into this folder: <clip>-<LETTER>.png, idle-reference.png, map.json.
Every candidate is an 80x64-frame strip rendered the same way: 1x light | 1x dark, 4x light, 4x dark,
4x onion overlay (all frames at 1/n opacity on light, red line under ground row 61) and an 8x face-crop
row (prompt-lab/measure.py CROP_BOX moved by its align_helmet against shipped idle frame 1).
Sheets carry only the letter; the letter -> candidate mapping is in map.json (hard-coded shuffle below).
"""
import hashlib
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ART = HERE.parent
GAME = ART.parent
sys.path.insert(0, str(ART / 'prompt-lab'))
import measure as M  # noqa: E402  (align_helmet, colour_classes, window, CROP_BOX, art_pipeline)

KNIGHT = GAME / 'assets' / 'characters' / 'knight'
FACE = ART / 'prompt-lab' / 'face-r4'
BL = ART / 'blender-lab' / 'out'
CANDIDATES = {
    'shipped-walk': KNIGHT / 'walk.png',
    'walk-stamped': FACE / 'walk-stamped.png',
    'walk-p7-v1': FACE / 'walk-p7-v1.png',
    'walk-p7-v2': FACE / 'walk-p7-v2.png',
    'walk-3d-toon': BL / 'walk-3d-toon.png',
    'walk-3d-toon-face': BL / 'walk-3d-toon-face.png',
    'shipped-attack': KNIGHT / 'attack.png',
    'attack-stamped': FACE / 'attack-stamped.png',
    'attack-p7-v1': FACE / 'attack-p7-v1.png',
    'attack-p7-v2': FACE / 'attack-p7-v2.png',
}
# Fixed shuffled order (hard-coded on purpose; not the order above).
BLIND = {
    'walk': {'A': 'walk-3d-toon-face', 'B': 'shipped-walk', 'C': 'walk-p7-v2',
             'D': 'walk-stamped', 'E': 'walk-3d-toon', 'F': 'walk-p7-v1'},
    'attack': {'A': 'attack-p7-v1', 'B': 'attack-stamped', 'C': 'shipped-attack', 'D': 'attack-p7-v2'},
}
IDLE = KNIGHT / 'idle.png'
FW, FH = 80, 64
GROUND_Y = 61
LIGHT, DARK, GREY = (0xe8, 0xe8, 0xe8), (0x10, 0x10, 0x10), (0x80, 0x80, 0x80)
WHITE = (255, 255, 255)
BIG = ImageFont.load_default(size=28)
SMALL = ImageFont.load_default(size=14)


def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def frames_of(p):
    a = np.array(Image.open(p).convert('RGBA'))
    assert a.shape[0] == FH and a.shape[1] % FW == 0, (p, a.shape)
    return [np.ascontiguousarray(a[:, i * FW:(i + 1) * FW]) for i in range(a.shape[1] // FW)]


def flatten(f, bg):
    base = Image.new('RGBA', (f.shape[1], f.shape[0]), bg + (255,))
    base.alpha_composite(Image.fromarray(f))
    return base.convert('RGB')


def strip(fs, bg, k, gap):
    img = Image.new('RGB', (len(fs) * (FW * k + gap) + gap, FH * k + 2 * gap), GREY)
    for i, f in enumerate(fs):
        img.paste(flatten(f, bg).resize((FW * k, FH * k), Image.Resampling.NEAREST), (gap + i * (FW * k + gap), gap))
    return img


def onion(fs, k=4):
    """pipeline.onion without the anchor guide: every frame at 1/n opacity on light, red ground line."""
    acc, cov = np.zeros((FH, FW, 3)), np.zeros((FH, FW))
    for f in fs:
        m = f[..., 3] == 255
        acc[m] += f[m, :3]; cov[m] += 1
    img = np.array(LIGHT, float) * (1 - cov[..., None] / len(fs)) + acc / len(fs)
    im = Image.fromarray(img.round().astype(np.uint8)).resize((FW * k, FH * k), Image.Resampling.NEAREST)
    ImageDraw.Draw(im).rectangle([0, GROUND_Y * k + k - 1, FW * k - 1, GROUND_Y * k + k - 1], fill=(220, 30, 30))
    return im


def face_row(fs, als, k=8, gap=16):
    x0, y0, x1, y1 = M.CROP_BOX
    cw, ch = (x1 - x0) * k, (y1 - y0) * k
    img = Image.new('RGB', (len(fs) * (cw + gap) + gap, ch + gap + 18), GREY)
    d = ImageDraw.Draw(img)
    for i, (f, al) in enumerate(zip(fs, als)):
        c = M.window(f, x0 + al['dx'], y0 + al['dy'], x1 + al['dx'], y1 + al['dy'], 0)
        px = gap + i * (cw + gap)
        img.paste(flatten(np.ascontiguousarray(c), LIGHT).resize((cw, ch), Image.Resampling.NEAREST), (px, gap))
        d.text((px, gap + ch + 2), f'F{i + 1}', fill=WHITE, font=SMALL)
    return img


def sheet(title, fs, als):
    s1l, s1d = strip(fs, LIGHT, 1, 4), strip(fs, DARK, 1, 4)
    s4l, s4d = strip(fs, LIGHT, 4, 16), strip(fs, DARK, 4, 16)
    on, fr = onion(fs), face_row(fs, als)
    blocks = [('1x light | 1x dark', None), ('4x light', s4l), ('4x dark', s4d),
              ('4x onion (all frames overlaid)', on), ('8x face crops, helmet-aligned', fr)]
    lab, head = 20, 44
    width = max(s4l.width, fr.width, s1l.width + s1d.width + 8, on.width + 32)
    height = head + sum(lab + (s1l.height if b is None else b.height) for _, b in blocks)
    img = Image.new('RGB', (width, height), GREY)
    d = ImageDraw.Draw(img)
    d.text((16, 6), title, fill=WHITE, font=BIG)
    y = head
    for t, b in blocks:
        d.text((16, y + 2), t, fill=WHITE, font=SMALL); y += lab
        if b is None:
            img.paste(s1l, (0, y)); img.paste(s1d, (s1l.width + 8, y)); y += s1l.height
        else:
            img.paste(b, (16 if b is on else 0, y)); y += b.height
    return img


def main():
    P = M.art_pipeline()
    C = M.colour_classes(P)
    key_f = frames_of(IDLE)[0]
    out = {'note': 'Letter -> candidate. Sheets show only the letter. Face crops: prompt-lab/measure.py CROP_BOX '
                   f'{list(M.CROP_BOX)} moved by align_helmet against shipped idle frame 1.',
           'idleReference': {'file': 'idle-reference.png', 'source': str(IDLE.relative_to(GAME)), 'sha256': sha(IDLE)}}

    def align(fs):
        return [M.align_helmet(P, key_f, f, C) for f in fs]

    idle_fs = frames_of(IDLE)
    ia = align(idle_fs)
    sheet('IDLE REFERENCE', idle_fs, ia).save(HERE / 'idle-reference.png')
    out['idleReference']['helmetMatch'] = [a['helmetMatch'] for a in ia]
    for clip, letters in BLIND.items():
        out[clip] = {}
        for letter, name in letters.items():
            p = CANDIDATES[name]
            fs = frames_of(p)
            als = align(fs)
            sheet(letter, fs, als).save(HERE / f'{clip}-{letter}.png')
            out[clip][letter] = {'candidate': name, 'source': str(p.relative_to(GAME)), 'sha256': sha(p),
                                 'frames': len(fs), 'helmetAlign': [[a['dx'], a['dy'], a['helmetMatch']] for a in als]}
            print(clip, letter, name, min(a['helmetMatch'] for a in als))
    (HERE / 'map.json').write_text(json.dumps(out, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
