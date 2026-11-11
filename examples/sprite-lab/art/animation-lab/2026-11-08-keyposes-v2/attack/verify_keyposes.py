#!/usr/bin/env python3
"""Check deliverable properties; visual anatomy is reviewed separately."""
from collections import deque
from pathlib import Path
import json
from PIL import Image

here=Path(__file__).resolve().parent
sheet=Image.open(here/'keyposes.png').convert('RGBA')
scaled=Image.open(here/'keyposes-4x.png').convert('RGBA')
base=Image.open(here/'../shared/base.png').convert('RGBA')
request=json.loads((here/'request.json').read_text())
palette={tuple(int(h[i:i+2],16) for i in (1,3,5)) for h in request['source']['palette']}
assert sheet.size==(384,84)
assert scaled.tobytes()==sheet.resize((1536,336),Image.Resampling.NEAREST).tobytes()
frames=json.loads((here/'keyposes-export.json').read_text())['frames']
assert [f['frame'] for f in frames]==[{'x':96*i,'y':0,'w':96,'h':84} for i in range(4)]
assert [f['duration'] for f in frames]==[120,180,60,140]
offsets=[(0,0),(-1,1),(1,0),(0,1)]
tips=[[(79,53),(79,55),(77,56)],[(49,51),(53,51),(51,52)],[(91,36),(93,39),(91,45)],[(79,56),(83,56),(81,57)]]
names=['f1 guard','f3 coil','f4 impact','f6 recover']
for i,name in enumerate(names):
    frame=sheet.crop((96*i,0,96*(i+1),84))
    pixels=frame.load()
    occupied={(x,y) for y in range(84) for x in range(96) if pixels[x,y][3]}
    assert set(frame.getchannel('A').get_flattened_data())<={0,255}
    assert all(pixels[x,y][3]==255 and pixels[x,y][:3] in palette for x,y in occupied)
    bbox=frame.getchannel('A').getbbox()
    assert bbox and bbox[0]>0 and bbox[1]>0 and bbox[2]<96 and bbox[3]==83
    found={next(iter(occupied))}; queue=deque(found)
    while queue:
        x,y=queue.popleft()
        for xx in range(x-1,x+2):
            for yy in range(y-1,y+2):
                if (xx,yy) in occupied and (xx,yy) not in found:
                    found.add((xx,yy));queue.append((xx,yy))
    assert found==occupied, f'{name}: disconnected pixels'
    dx,dy=offsets[i]
    face=(48,19,71,33)
    translated=(face[0]+dx,face[1]+dy,face[2]+dx,face[3]+dy)
    assert frame.crop(translated).tobytes()==base.crop(face).tobytes()
    assert all(pixels[x,y]==(240,227,189,255) for x,y in tips[i])
    expected=Image.open(here/'work'/['01_guard','03_coil','04_impact','06_recover'][i]/'flat.png').convert('RGBA')
    assert frame.tobytes()==expected.tobytes()
    if i==0: assert frame.tobytes()==base.tobytes()
    print(f'{name}: bbox={bbox}, connected, palette/alpha/face/tips/export OK')
print('Four Aseprite export cells and 4x nearest-neighbor export OK; visual assessment remains separate.')
