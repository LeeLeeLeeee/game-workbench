#!/usr/bin/env python3
"""Factual pixel checks; visual anatomy and playback still require review."""
from pathlib import Path
from PIL import Image
import hashlib, json, sys

R = Path(__file__).resolve().parent
p = R / sys.argv[1] if len(sys.argv) > 1 else R / 'sheet.png'
if not p.exists():
    p = R / 'work/phase2/layered-export.png'
sheet = Image.open(p).convert('RGBA')
assert sheet.size == (576,84)
f = [sheet.crop((96*i,0,96*(i+1),84)) for i in range(6)]
base = Image.open(R/'../shared/base.png').convert('RGBA')
keys = Image.open(R/'keyposes.png').convert('RGBA')
for n, i in enumerate((0,2,4)):
    assert f[i].tobytes() == keys.crop((96*n,0,96*(n+1),84)).tobytes()
assert f[0].tobytes() == base.tobytes()
assert len({v.tobytes() for v in f}) == 6
palette = {tuple(bytes.fromhex(c.lstrip('#'))) for c in json.loads((R/'request.json').read_text())['source']['palette']}
for im in f:
    assert {p[3] for p in im.get_flattened_data()} == {0,255}
    assert {p[:3] for p in im.get_flattened_data() if p[3]}.issubset(palette)
    assert max(y for y in range(84) for x in range(96) if im.getpixel((x,y))[3]) == 82
    for box in [(51,0,96,32), (36,54,79,84), (65,38,83,59), (37,37,48,54)]:
        assert im.crop(box).tobytes() == base.crop(box).tobytes(), box
    assert im.getpixel((65,40))[3] == base.getpixel((65,40))[3] == 0
    for x,y in [(79,53),(79,55),(77,56)]:
        assert im.getpixel((x,y)) == (240,227,189,255)
        assert any(im.getpixel((x+dx,y+dy))[3] for dx,dy in ((1,0),(-1,0),(0,1),(0,-1)))
changes = []
excursions = []
for i in range(6):
    changes.append(sum(f[i].getpixel((x,y)) != f[(i+1)%6].getpixel((x,y)) for y in range(84) for x in range(96)))
    excursions.append([(x,y) for y in range(31,44) for x in range(52,70)
        if f[(i-1)%6].getpixel((x,y)) == f[(i+1)%6].getpixel((x,y)) != f[i].getpixel((x,y))])
assert not any(excursions)
report = {'source':str(p.relative_to(R)), 'sourceSha256':hashlib.sha256(p.read_bytes()).hexdigest(),
          'frames':6, 'distinctFrames':6, 'logicalCanvas':[96,84], 'floorRow':82,
          'approvedKeysExact':[1,3,5], 'fixedBaseCrops':[[51,0,96,32],[36,54,79,84],[65,38,83,59],[37,37,48,54]],
          'chestJawBox':[52,31,70,44], 'singleFrameColorExcursionsInChestJaw':excursions,
          'baseTransparentSeamPixel':[65,40], 'changedPixelsToNextFrame':changes}
(R/'work/phase2/checks.json').write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps(report))
