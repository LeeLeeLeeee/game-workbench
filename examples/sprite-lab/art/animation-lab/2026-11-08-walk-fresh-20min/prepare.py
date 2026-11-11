"""Mechanical import only; artwork cleanup is performed by Sonnet in Aseprite."""
from pathlib import Path
import json
import sys
import hashlib
from PIL import Image, ImageDraw
ROOT = Path(__file__).resolve().parents[5]
sys.path.insert(0, str(ROOT / 'tools' / 'animate'))
from clip import normalize
sys.path.insert(0, str(ROOT / 'tools' / 'make'))
import aseprite_io
D = Path(__file__).resolve().parent
source = Image.open(D / 'source-v3.png').convert('RGBA')
spec = json.loads((ROOT / 'examples/sprite-lab/art/make/werewolf_sheet/spec.json').read_text())
palette = spec['criteria']['palette']['colors']
frames = []
for i in range(8):
    x, y = i % 4, i // 4
    box = (x*source.width/4, y*source.height/2, (x+1)*source.width/4, (y+1)*source.height/2)
    cell = source.transform((72,72), Image.Transform.EXTENT, box, Image.Resampling.NEAREST)
    frame = Image.new('RGBA', (96,84))
    frame.paste(cell, (12,14))
    frames.append(frame)
frames, report = normalize(frames, palette, 128)
paths = []
for i, frame in enumerate(frames, 1):
    path = D / f'import-{i:02}.png'
    frame.save(path)
    paths.append(path)
aseprite_io.build_animation(D / 'draft.aseprite', paths, palette, [110]*8)
board = Image.new('RGB', (96*4*4, (84*4+24)*2), '#30343b')
draw = ImageDraw.Draw(board)
for i, frame in enumerate(frames):
    x, y = i%4*384, i//4*360
    board.paste(frame.resize((384,336), Image.Resampling.NEAREST), (x,y), frame.resize((384,336),Image.Resampling.NEAREST))
    draw.text((x+8,y+340), f'F{i+1}', fill='white')
board.save(D / 'import-board.png')
(D / 'import.json').write_text(json.dumps({'source':'source-v3.png','canvas':[96,84],'sourceCellTo':[72,72],'commonOffset':[12,14],'method':'one common nearest-neighbor scale; no per-frame bbox fitting','palette':palette,**report},indent=2))
print(json.dumps({'source':source.size,'draft':str(D/'draft.aseprite'),'import':report}))
