#!/usr/bin/env python3
"""Check exported key-pose pixels; visual anatomy review is separate."""
from collections import deque
from hashlib import sha256
from pathlib import Path
import json
from PIL import Image

root = Path(__file__).resolve().parent
request = json.loads((root / 'request.json').read_text())
meta = json.loads((root / 'keyposes-export.json').read_text())
palette = {tuple(bytes.fromhex(color[1:])) for color in request['source']['palette']}
poses = ('f1', 'f3', 'f5', 'f7')
layers = ('tail', 'far-leg', 'torso', 'far-arm', 'near-leg', 'waist-fur', 'near-forearm')
base = Image.open(root / '../shared/base.png').convert('RGBA')
original = Image.open(root / '../shared/original.png').convert('RGBA')
sheet = Image.open(root / 'keyposes.png').convert('RGBA')
scaled = Image.open(root / 'keyposes-4x.png').convert('RGBA')
assert sheet.size == (384, 84)
assert scaled.tobytes() == sheet.resize((1536, 336), Image.Resampling.NEAREST).tobytes()
assert [tag['name'] for tag in meta['meta']['frameTags']] == list(poses)
assert [layer['name'] for layer in meta['meta']['layers']] == list(layers)
assert len(meta['frames']) == 4
assert all(frame['duration'] == 100 and frame['sourceSize'] == {'w': 96, 'h': 84}
           for frame in meta['frames'])
assert original.crop((48, 19, 75, 33)).tobytes() == base.crop((48, 19, 75, 33)).tobytes()

checks = []
for index, name in enumerate(poses):
    frame = sheet.crop((index * 96, 0, (index + 1) * 96, 84))
    pixels = list(frame.getdata())
    assert {p[3] for p in pixels} <= {0, 255}
    colors = {p[:3] for p in pixels if p[3]}
    assert colors == palette
    assert sum(p[:3] == (216, 181, 84) and p[3] == 255 for p in pixels) == 1
    bbox = frame.getchannel('A').getbbox()
    assert bbox[3] == 83  # support reaches floor row 82
    bob = -1 if name in ('f3', 'f7') else 0
    assert frame.crop((43, 16 + bob, 77, 36 + bob)).tobytes() == base.crop((43, 16, 77, 36)).tobytes()
    expected = Image.new('RGBA', (96, 84))
    for layer in layers:
        part = Image.open(root / 'keypose-layers' / name / (layer + '.png')).convert('RGBA')
        assert part.size == (96, 84)
        expected.alpha_composite(part)
    assert frame.tobytes() == expected.tobytes()
    mask = frame.getchannel('A')
    occupied = {(x, y) for y in range(84) for x in range(96) if mask.getpixel((x, y))}
    seen = {next(iter(occupied))}
    todo = deque(seen)
    while todo:
        x, y = todo.popleft()
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                neighbor = (x + dx, y + dy)
                if neighbor in occupied and neighbor not in seen:
                    seen.add(neighbor)
                    todo.append(neighbor)
    assert seen == occupied
    checks.append({'pose': name, 'face_bob_y': bob, 'visible_colors': len(colors),
                   'floor_row': bbox[3] - 1, 'alpha_connected_8way': True,
                   'layer_composite_matches_aseprite_export': True})
assert len({sheet.crop((i*96, 0, (i+1)*96, 84)).tobytes() for i in range(4)}) == 4
for pose, layer in (('f3', 'far-leg'), ('f7', 'near-leg')):
    foot = Image.open(root / 'keypose-layers' / pose / (layer + '.png')).convert('RGBA')
    assert foot.getchannel('A').getbbox()[3] - 1 < 82

output = {'canvas': [96, 84], 'sheet': [384, 84], 'duration_ms': 100,
          'frame_order': list(poses), 'checks': checks,
          'keyposes_png_sha256': sha256((root / 'keyposes.png').read_bytes()).hexdigest()}
(root / 'keypose-check.json').write_text(json.dumps(output, indent=2) + '\n')
print(json.dumps(output, indent=2))
