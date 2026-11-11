#!/usr/bin/env python3
"""Hand-drawn idle transitions from the three manager-approved pixel poses."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import hashlib

ROOT = Path(__file__).resolve().parent
WORK = ROOT / 'work' / 'phase2'
WORK.mkdir(parents=True, exist_ok=True)
key_path = ROOT / 'keyposes.png'
assert hashlib.sha256(key_path.read_bytes()).hexdigest() == 'a28b58b673122e60e8d4022e506ed29b9310f3ec42a29f1e69fea6ae7186a4df'
keys = Image.open(key_path).convert('RGBA')
neutral, peak, settle = [keys.crop((96*i, 0, 96*(i+1), 84)) for i in range(3)]
C = {'K': (30,23,30,255), 'b': (97,69,59,255), 'd': (62,44,41,255),
     't': (135,101,82,255), 'v': (78,53,69,255), 'r': (129,81,93,255),
     'c': (179,151,120,255), 's': (176,126,131,255), 'e': (240,227,189,255)}

# Ease into the approved peak: retain its connected shoulder and jaw silhouette,
# use a continuous intermediate cream chest, and let the lower tuft lag.
rise = peak.copy()
for y in range(35, 40):
    for x in range(58, 65):
        rise.putpixel((x, y), neutral.getpixel((x, y)))
for x, y, col in [(58,35,'v'), (59,35,'d'), (60,35,'e'), (61,35,'c'),
                  (62,35,'c'), (63,35,'c'), (64,35,'c'),
                  (59,36,'c'), (62,36,'e')]:
    rise.putpixel((x, y), C[col])

# Hold the raised shoulder and most of the chest while the tail begins to lag;
# ease two connected chest edges toward the approved settle, without a pinhole.
chest_edges = ((59, 37), (60, 37), (60, 41), (61, 41))
fall = peak.copy()
fall.paste(settle.crop((19, 62, 26, 66)), (19, 62))
for xy in chest_edges:
    fall.putpixel(xy, settle.getpixel(xy))

# Return the same connected chest edges and the tail underside toward neutral.
# The one-pixel tail tip contour returns on the next f1.
returning = settle.copy()
for xy in chest_edges:
    returning.putpixel(xy, neutral.getpixel(xy))
for x in range(22, 26):
    returning.putpixel((x, 64), neutral.getpixel((x, 64)))

frames = [neutral, rise, peak, fall, settle, returning]
sheet = Image.new('RGBA', (576,84))
for i, frame in enumerate(frames):
    frame.save(WORK / f'authored-frame-{i+1}.png')
    sheet.paste(frame, (96*i,0))
sheet.save(WORK / 'final-authored-sheet.png')

# Work-in-progress views: draw over both backgrounds with the original Base.
font = ImageFont.load_default()
def contact(filename, box, scale):
    crops = [neutral.crop(box)] + [frame.crop(box) for frame in frames]
    labels = ['BASE', 'f1', 'f2', 'f3', 'f4', 'f5', 'f6']
    cw, ch = (box[2]-box[0])*scale, (box[3]-box[1])*scale
    board = Image.new('RGB', (7*(cw+12)+12, 2*(ch+24)+12), '#d4d1c8')
    d = ImageDraw.Draw(board)
    for row, bg in enumerate(['#f4f0e5', '#24232c']):
        for i, crop in enumerate(crops):
            x, y = 12+i*(cw+12), 12+row*(ch+24)
            d.text((x, y), labels[i], fill='#222222', font=font)
            d.rectangle((x, y+16, x+cw-1, y+16+ch-1), fill=bg)
            board.paste(crop.resize((cw,ch), Image.Resampling.NEAREST), (x,y+16),
                        crop.resize((cw,ch), Image.Resampling.NEAREST).getchannel('A'))
    board.save(WORK / filename)
contact('candidate-full.png', (0,0,96,84), 3)
contact('candidate-chest.png', (42,25,73,47), 10)
contact('candidate-tail.png', (15,55,37,69), 12)
