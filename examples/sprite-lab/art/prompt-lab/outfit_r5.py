"""Round 5 (outfit lock): does a prompt rule keep the walk sheets in the reference outfit?

    python3 art/prompt-lab/outfit_r5.py      (from examples/sprite-lab)

The question came from a band under the chin in the shipped walk. That band turned out to come from the face
stamp, not from the sheets (art/README.md), so this round only asks whether the OUTFIT LOCK sentence changes
how often a sheet adds, drops or restyles a costume detail.

For every walk sheet (p5, p6, p7 = no outfit rule; p8a = general OUTFIT LOCK; p8b = OUTFIT LOCK + NECK) the grid
is recovered and the colours snapped to the 24-colour list with pipeline.detect_grid / nearest, the sheet is
cut into its 8 frames (pipeline.split_frames_grid), and each frame is measured below its eye:
  chin      the lowest row with skin within 6 px of the eye column, searching down from the eye
  band      rows between the chin and the first row of green (the tunic collar) in the chin's columns that
            hold skin, leather or hair: 0-1 = the chin sits on the collar like idle; 2+ = a neck band
Writes blind-r5/<letter>.png (neck crops at 8x, the idle key frame first), blind-r5/<letter>-full.png (the
idle key frame and the 8 frames at 4x) and metrics-r5.json; the letter mapping is in blind-r5-map.json.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

sys.dont_write_bytecode = True
LAB = Path(__file__).resolve().parent
sys.path.insert(0, str(LAB.parent))
import pipeline as pl  # noqa: E402

SHEETS = ['walk-p5-v1', 'walk-p5-v2', 'walk-p6-v1', 'walk-p6-v2', 'walk-p7-v1', 'walk-p7-v2',
          'walk-p8a-v1', 'walk-p8a-v2', 'walk-p8b-v1', 'walk-p8b-v2']
PAL = [pl.hex_rgb(h) for h in pl.DESIGN_24]
CLS = {name: [pl.hex_rgb(h) for h in hexes] for name, hexes in {
    'skin': ['8a5040', 'c98a6a', 'f0c09a'], 'leather': ['2e1d14', '5a3622', '8a5a36', 'b98454'],
    'hair': ['4a1f14', '8a3a20', 'c0602e'], 'green': ['22301c', '3d5230', '5f7a45', '8ea26a'],
    'eye': ['2a5a7a']}.items()}
WIN = (-18, -14, 8, 12)   # crop around the eye: x0, y0, x1, y1


def is_class(f, name):
    rgb = f[..., :3]
    return (f[..., 3] == 255) & np.any([(rgb == c).all(-1) for c in CLS[name]], axis=0)


def frames_of(sheet):
    a = np.array(Image.open(LAB / f'{sheet}.png').convert('RGBA'))
    logical, _ = pl.detect_grid(a)
    op = logical[..., 3] == 255
    logical[op, :3] = pl.nearest(logical[op, :3], PAL)
    return pl.split_frames_grid(logical, 4, 2)


def measure(f):
    eye = is_class(f, 'eye')
    if not eye.any():
        return None
    ys, xs = np.nonzero(eye)
    ey, ex = int(ys.mean()), int(xs.mean())
    skin, green = is_class(f, 'skin'), is_class(f, 'green')
    other = skin | is_class(f, 'leather') | is_class(f, 'hair')
    cols = slice(max(ex - 6, 0), ex + 7)
    chin = None
    for y in range(ey, min(ey + 12, f.shape[0])):
        if skin[y, cols].any():
            chin = y
        elif chin is not None and y > chin + 1:
            break
    if chin is None:
        return {'eye': [ex, ey], 'chin': None, 'band': None}
    chin_cols = np.nonzero(skin[chin, cols])[0] + cols.start
    c = slice(chin_cols.min(), chin_cols.max() + 1)
    band = 0
    for y in range(chin + 1, min(chin + 8, f.shape[0])):
        if green[y, c].any():
            break
        band += int(other[y, c].any())
    return {'eye': [ex, ey], 'chin': chin, 'band': band}


def crop(f, m):
    x0, y0, x1, y1 = WIN
    ex, ey = m['eye'] if m else (f.shape[1] // 2, 20)
    return pl.window(f, ex + x0, ey + y0, ex + x1, ey + y1, 0)


def tile_row(crops, title, k=8):
    w, h = (WIN[2] - WIN[0]) * k, (WIN[3] - WIN[1]) * k
    img = Image.new('RGB', (len(crops) * (w + 6) + 6, h + 34), (40, 40, 46))
    d = ImageDraw.Draw(img)
    d.text((6, 4), title, fill=(230, 230, 230), font=ImageFont.truetype('/System/Library/Fonts/AppleSDGothicNeo.ttc', 18))
    for i, c in enumerate(crops):
        bg = np.full(c.shape[:2] + (3,), 128, np.uint8)
        a = c[..., 3:] / 255.0
        im = (c[..., :3] * a + bg * (1 - a)).astype(np.uint8)
        img.paste(Image.fromarray(im).resize((w, h), Image.NEAREST), (6 + i * (w + 6), 28))
    return img


def main():
    key = pl.load(pl.FRAMES_DIR / 'idle.png')[:, :pl.W]
    km = measure(key)
    letters = 'ABCDEFGHIJ'
    order = [SHEETS[i] for i in (7, 2, 9, 4, 0, 8, 5, 1, 6, 3)]   # fixed shuffle, so the reviewer cannot read the round
    out = LAB / 'blind-r5'
    out.mkdir(exist_ok=True)
    metrics = {'idleKey': km, 'sheets': {}}
    for letter, sheet in zip(letters, order):
        fr = frames_of(sheet)
        ms = [measure(f) for f in fr]
        metrics['sheets'][sheet] = {'frames': len(fr), 'perFrame': ms,
                                    'bandFrames': sum(1 for m in ms if m and m['band'] and m['band'] >= 2)}
        rows = [tile_row([crop(key, km)], '참조 (idle 1)'), tile_row([crop(f, m) for f, m in zip(fr, ms)], f'{letter}: 1-{len(fr)}')]
        sheet_img = Image.new('RGB', (max(r.width for r in rows), sum(r.height for r in rows)), (40, 40, 46))
        y = 0
        for r in rows:
            sheet_img.paste(r, (0, y))
            y += r.height
        sheet_img.save(out / f'{letter}.png')
        full = [key] + [pl.window(f, 0, 0, max(f.shape[1], 1), max(f.shape[0], 1), 0) for f in fr]
        hmax = max(f.shape[0] for f in full)
        full = [np.pad(f, ((hmax - f.shape[0], 0), (0, 0), (0, 0))) for f in full]   # feet on one line
        k = 4
        big = Image.new('RGB', (sum(f.shape[1] * k + 8 for f in full) + 8, hmax * k + 36), (40, 40, 46))
        ImageDraw.Draw(big).text((8, 6), f'참조 (idle 1) | {letter}: 1-{len(fr)}', fill=(230, 230, 230),
                                 font=ImageFont.truetype('/System/Library/Fonts/AppleSDGothicNeo.ttc', 18))
        x = 8
        for f in full:
            bg = np.full(f.shape[:2] + (3,), 128, np.uint8)
            a = f[..., 3:] / 255.0
            big.paste(Image.fromarray((f[..., :3] * a + bg * (1 - a)).astype(np.uint8)).resize((f.shape[1] * k, f.shape[0] * k), Image.NEAREST), (x, 32))
            x += f.shape[1] * k + 8
        big.save(out / f'{letter}-full.png')
    (LAB / 'blind-r5-map.json').write_text(json.dumps(dict(zip(letters, order)), indent=1) + '\n', encoding='utf-8')
    (LAB / 'metrics-r5.json').write_text(json.dumps(metrics, indent=1) + '\n', encoding='utf-8')
    for sheet in SHEETS:
        s = metrics['sheets'][sheet]
        print(sheet, 'band rows per frame', [m['band'] if m else None for m in s['perFrame']], 'band frames', s['bandFrames'])
    print('idle key', km)


if __name__ == '__main__':
    main()
