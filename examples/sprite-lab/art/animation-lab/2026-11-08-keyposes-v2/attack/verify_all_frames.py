#!/usr/bin/env python3
"""Check exported pixels and continuity; anatomy still requires visual review."""
from collections import deque
from pathlib import Path
import argparse
import json
from PIL import Image

HERE = Path(__file__).resolve().parent
parser = argparse.ArgumentParser()
parser.add_argument('--sheet', type=Path, default=HERE/'sheet.png')
parser.add_argument('--metadata', type=Path)
args = parser.parse_args()
sheet = Image.open(args.sheet).convert('RGBA')
base = Image.open(HERE/'../shared/base.png').convert('RGBA')
approved = Image.open(HERE/'keyposes.png').convert('RGBA')
spec = json.loads((HERE/'request.json').read_text())
palette = {tuple(bytes.fromhex(c[1:])) for c in spec['source']['palette']}
assert sheet.size == (768, 84)
offsets = [(0,0), (0,1), (-1,1), (1,0), (1,1), (0,1), (0,1), (0,0)]
tips = [[(79,53),(79,55),(77,56)], [(56,54),(58,55),(60,54)],
        [(49,51),(53,51),(51,52)], [(91,36),(93,39),(91,45)],
        [(85,53),(87,54),(90,53)], [(79,56),(83,56),(81,57)],
        [(77,56),(79,57),(81,56)], [(79,53),(79,55),(77,56)]]
approval = {0:0, 2:1, 3:2, 5:3}
frame_bytes = []
for i in range(8):
    frame = sheet.crop((i*96, 0, (i+1)*96, 84))
    pix = frame.load()
    occupied = {(x,y) for y in range(84) for x in range(96) if pix[x,y][3]}
    assert set(frame.getchannel('A').get_flattened_data()) <= {0,255}
    assert all(pix[x,y][:3] in palette for x,y in occupied)
    bbox = frame.getchannel('A').getbbox()
    assert bbox and bbox[0] > 0 and bbox[1] > 0 and bbox[2] < 96 and bbox[3] == 83
    seen = {next(iter(occupied))}
    queue = deque(seen)
    while queue:
        x,y = queue.popleft()
        for xx in range(x-1,x+2):
            for yy in range(y-1,y+2):
                if (xx,yy) in occupied and (xx,yy) not in seen:
                    seen.add((xx,yy)); queue.append((xx,yy))
    assert seen == occupied, f'f{i+1}: disconnected pixels: {sorted(occupied-seen)}'
    dx,dy = offsets[i]
    assert frame.crop((48+dx,19+dy,71+dx,33+dy)).tobytes() == base.crop((48,19,71,33)).tobytes()
    assert all(pix[x,y] == (240,227,189,255) for x,y in tips[i]), f'f{i+1}: missing tip'
    expected = Image.open(HERE/'work'/'phase2'/f'{i+1:02d}'/'flat.png').convert('RGBA')
    assert frame.tobytes() == expected.tobytes(), f'f{i+1}: differs from authored layers'
    if i in (1,4,6):
        arm=Image.open(HERE/'work'/'phase2'/f'{i+1:02d}'/'near_arm.png').convert('RGBA')
        occupied_arm={(x,y) for y in range(84) for x in range(96) if arm.getpixel((x,y))[3]}
        assert (64,40) in occupied_arm
        connected={(64,40)}; pending=deque(connected)
        while pending:
            x,y=pending.popleft()
            for xx in range(x-1,x+2):
                for yy in range(y-1,y+2):
                    if (xx,yy) in occupied_arm and (xx,yy) not in connected:
                        connected.add((xx,yy)); pending.append((xx,yy))
        assert all(tip in connected for tip in tips[i]), f'f{i+1}: tip disconnected from arm cel'
    if i in approval:
        j=approval[i]
        assert frame.tobytes() == approved.crop((j*96,0,(j+1)*96,84)).tobytes(), f'f{i+1}: approved pixels changed'
    frame_bytes.append(frame.tobytes())
    print(f'f{i+1}: bbox {bbox}, connected; palette, alpha, face, tips and layer composite OK')
assert frame_bytes[0] == frame_bytes[7] == base.tobytes()
assert len(set(frame_bytes)) >= 2
if args.metadata:
    frames=json.loads(args.metadata.read_text())['frames']
    assert [f['frame'] for f in frames] == [{'x':i*96,'y':0,'w':96,'h':84} for i in range(8)]
    assert [f['duration'] for f in frames] == [120,110,160,60,90,140,130,150]
    assert all(not f['trimmed'] and not f['rotated'] for f in frames)
    print('Aseprite untrimmed export rectangles and durations OK')
print(f'{len(set(frame_bytes))} distinct drawings; approved key poses and identical Base endpoints OK')
