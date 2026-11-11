#!/usr/bin/env python3
"""Check the actual Aseprite export and build review-only playback aids."""
from collections import deque
from hashlib import sha256
from pathlib import Path
import json
import subprocess
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageSequence

here = Path(__file__).resolve().parent
repo = here.parents[5]
walk = here / 'walk'
source = here.parent / 'shared'
spec = json.loads((walk / 'request.json').read_text())
result = json.loads((walk / 'result.json').read_text())
status = json.loads((walk / 'status.json').read_text())
digest = lambda path: sha256(Path(path).read_bytes()).hexdigest()

immutable = {
    source / 'base.png': '3d156969b07bc7858f738e850bd3a8fa7d62d176a26a19c5050871690d0d2b61',
    source / 'base.aseprite': '7fed174d6732116053594636fdbdf7a2eaf8e71cbe04ed118a9274fb3f2a1d24',
    source / 'original.png': '2c662ca1492052a58f0e5fb4e3393ba5b37fcc8ec3e04a9bb97ca87d7b43fb10',
    repo / 'examples/sprite-lab/assets/characters/werewolf_sheet/기준그림.png':
        '2c662ca1492052a58f0e5fb4e3393ba5b37fcc8ec3e04a9bb97ca87d7b43fb10',
    here / 'keyposes-v1.png': '78fb8090d6aaee7d6ce21003f6e9c2f5904c716086be3ff4b904e1c2147cf7bb',
}
for path, before in immutable.items():
    if digest(path) != before:
        raise RuntimeError(f'locked input hash changed: {path}')

draft_hash = digest(walk / 'draft.aseprite')
fresh_png, fresh_json = here / 'verification-export.png', here / 'verification-export.json'
subprocess.run(['/opt/homebrew/bin/aseprite', '-b', '--list-tags', '--list-layers',
                str(walk / 'draft.aseprite'), '--sheet-type', 'horizontal', '--format', 'json-array',
                '--sheet', str(fresh_png), '--data', str(fresh_json)], check=True)
data = json.loads(fresh_json.read_text())
assert draft_hash == digest(walk / 'draft.aseprite') == result['asepriteSha256']
assert digest(fresh_png) == digest(here / 'actual-export.png') == digest(walk / 'sheet.png') == result['pngSha256']
assert digest(walk / 'request.json') == result['requestSha256']
assert status['state'] == 'review'
assert len(data['frames']) == 8 and all(f['duration'] == 100 for f in data['frames'])
assert result['durations'] == [100] * 8
assert data['meta']['frameTags'] == [{'name':'walk','from':0,'to':7,'direction':'forward','color':'#000000ff'}]
layer_names = [x['name'] for x in data['meta']['layers']]
assert layer_names == ['tail','far-leg','torso','far-wrist','near-leg','cloth','near-wrist']

sheet = Image.open(walk / 'sheet.png').convert('RGBA')
assert sheet.size == (768,84)
frames = [sheet.crop((96*i,0,96*(i+1),84)) for i in range(8)]
assert len({f.tobytes() for f in frames}) == 8
raw_array = np.array(sheet)
assert set(np.unique(raw_array[:,:,3])) == {0,255}
colors = {tuple(x) for x in raw_array[:,:,:3][raw_array[:,:,3] == 255].tolist()}
expected_colors = {tuple(bytes.fromhex(c[1:])) for c in spec['source']['palette']}
assert colors == expected_colors
base = np.array(Image.open(source / 'base.png').convert('RGBA'))
pre = np.array(Image.open(here / 'pre-cleanup.png').convert('RGBA'))
bob = [0,1,0,-1,0,1,0,-1]
details = []
for i, frame in enumerate(frames):
    a = np.array(frame)
    assert np.array_equal(a[19+bob[i]:33+bob[i],48:72],base[19:33,48:72])
    occupied = {(x,y) for y in range(84) for x in range(96) if a[y,x,3]}
    components = []
    while occupied:
        q = deque([occupied.pop()])
        size = 0
        while q:
            x,y = q.popleft()
            size += 1
            for dx in (-1,0,1):
                for dy in (-1,0,1):
                    point = x+dx,y+dy
                    if point in occupied:
                        occupied.remove(point)
                        q.append(point)
        components.append(size)
    assert len(components) == 1
    bbox = frame.getbbox()
    assert bbox[0]>0 and bbox[1]>0 and bbox[2]<96 and bbox[3]<84 and bbox[3]==83
    prior = np.array(frames[(i-1)%8])
    details.append({'frame':i,'bbox':list(bbox),'alphaComponents8Connected':components,
                    'pixelsChangedFromPrevious':int(np.any(a!=prior,axis=2).sum()),
                    'pixelsChangedFromPreCleanup':int(np.any(a!=pre[:,96*i:96*(i+1)],axis=2).sum()),
                    'faceCropMatchesBase':True,'frameRgbaSha256':sha256(a.tobytes()).hexdigest()})

for name,bg in [('light',(226,220,207)),('dark',(46,40,46))]:
    playback = []
    for frame in frames:
        im = Image.new('RGB',frame.size,bg)
        im.paste(frame,(0,0),frame.getchannel('A'))
        playback.append(im.resize((384,336),Image.Resampling.NEAREST).quantize(colors=32))
    gif = here / f'loop-{name}.gif'
    playback[0].save(gif,save_all=True,append_images=playback[1:],duration=100,loop=0,disposal=2,optimize=False)
    with Image.open(gif) as check:
        durations = [f.info.get('duration') for f in ImageSequence.Iterator(check)]
    assert durations == [100]*8

# Shared silhouette is grey; red is the outgoing frame, teal the incoming one.
onion = Image.new('RGB',(4*400,2*380),(232,228,219))
draw = ImageDraw.Draw(onion)
for i in range(8):
    a = np.array(frames[i])[:,:,3] != 0
    b = np.array(frames[(i+1)%8])[:,:,3] != 0
    rgb = np.full((84,96,3),(232,228,219),dtype=np.uint8)
    rgb[a & b] = (87,83,83)
    rgb[a & ~b] = (203,83,73)
    rgb[b & ~a] = (49,155,164)
    image = Image.fromarray(rgb).resize((384,336),Image.Resampling.NEAREST)
    x,y = (i%4)*400,(i//4)*380
    draw.text((x+8,y+7),f'{i} to {(i+1)%8}: red outgoing, teal incoming',fill=(45,45,45))
    onion.paste(image,(x+8,y+28))
onion.save(here / 'onion-4x.png')

roundtrip = json.loads(subprocess.check_output([
    sys.executable,str(repo/'tools/make/aseprite_io.py'),'check',str(walk)
],text=True))
assert roundtrip['ok'] and roundtrip['route'] == 'direct'
outputs = ['walk/draft.aseprite','walk/sheet.png','walk/result.json','walk/status.json',
           'walk/review.md','walk/import.json','frame-plan.json','pre-cleanup.png','process.md',
           'final-dark-1x.png','final-dark-4x.png','final-light-1x.png','final-light-4x.png',
           'loop-dark.gif','loop-light.gif','onion-4x.png','actual-export.png',
           'actual-export.json','verification-export.png','verification-export.json',
           'draw-keyposes.py','assemble-pass1.lua','cleanup-pass2.lua',
           'pass1-passing.py','pass2-legs.py','pass1-edits.json','pass2-edits.json',
           'review-raw-export.py']
ready = {
    'readyForPlaybackReview':True,
    'status':'review',
    'canvas':[96,84], 'sheet':[768,84], 'frameCount':8, 'durationsMs':[100]*8,
    'tag':data['meta']['frameTags'][0], 'layers':layer_names,
    'binaryAlpha':True,'distinctFrames':8,'visiblePaletteColors':len(colors),
    'sourceFaceCropIdenticalAtIntegerBob':True,'uncroppedCanvas':True,
    'asepriteRoundtrip':roundtrip,
    'freshAsepriteExportMatchesSheetAndResultSha256':True,
    'frames':details,
    'unchangedInputSha256':{str(p):digest(p) for p in immutable},
    'outputSha256':{p:digest(here/p) for p in outputs},
    'remainingVisualLimits':[
        'Passing legs overlap and the far shin has limited contrast on dark backgrounds.',
        'Arm counter-swing and distal tail lag are one-pixel movements; head and shoulders do not deform.',
        'Raised-heel claw clusters are simplified redrawn pixels.',
        'Timed playback is supplied for human review; no registration or approval was performed.'
    ],
    'runtimeModelVerification':'The execution environment does not expose a verifiable model, effort or service-tier identifier.'
}
(here/'ready.json').write_text(json.dumps(ready,ensure_ascii=False,indent=2)+'\n')
print(json.dumps({'ok':True,'sheetSha256':result['pngSha256'],
                  'draftSha256':result['asepriteSha256'],'frames':len(frames),
                  'sourceHashesUnchanged':True,'roundtrip':roundtrip},ensure_ascii=False))
