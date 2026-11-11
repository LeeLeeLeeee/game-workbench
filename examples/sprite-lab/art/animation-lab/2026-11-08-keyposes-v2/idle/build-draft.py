#!/usr/bin/env python3
"""Prepare editable visible-pixel cel layers for the six authored idle frames."""
from pathlib import Path
from PIL import Image
import hashlib, importlib.util, json, shutil

ROOT = Path(__file__).resolve().parent
WORK = ROOT / 'work' / 'phase2'
module_spec = importlib.util.spec_from_file_location('approved_keypose_parts', ROOT / 'draw-keyposes.py')
parts = importlib.util.module_from_spec(module_spec)
module_spec.loader.exec_module(parts)
sheet = Image.open(WORK / 'final-authored-sheet.png').convert('RGBA')
frames = [sheet.crop((96*i, 0, 96*(i+1), 84)) for i in range(6)]
backup = WORK / 'imported-draft.aseprite'
if not backup.exists():
    shutil.copy2(ROOT / 'draft.aseprite', backup)
print('Preserved imported draft backup SHA-256:', hashlib.sha256(backup.read_bytes()).hexdigest())
layers = {name: [] for name in parts.LAYER_NAMES}
for i, frame in enumerate(frames, 1):
    imported = Image.open(ROOT / f'frame-{i-1}.png').convert('RGBA')
    if i in (1, 3, 5):
        assert imported.tobytes() == frame.tobytes(), f'approved frame {i} differs from import'
    elif imported.tobytes() != frame.tobytes():
        print(f'Frame {i} has hand-drawn edits after import')
    images = {name: Image.new('RGBA', frame.size) for name in parts.LAYER_NAMES}
    for y in range(84):
        for x in range(96):
            color = frame.getpixel((x, y))
            if color[3]:
                images[parts.layer_name(x, y)].putpixel((x, y), color)
    merged = Image.new('RGBA', frame.size)
    for j, name in enumerate(parts.LAYER_NAMES, 1):
        image = images[name]
        merged = Image.alpha_composite(merged, image)
        path = WORK / f'layer-{j:02d}-frame-{i}.png'
        image.save(path)
        layers[name].append(str(path))
    assert merged.tobytes() == frame.tobytes()
request = json.loads((ROOT / 'request.json').read_text())
job = {'file': str(WORK / 'layered-draft.aseprite'), 'palette': request['source']['palette'],
       'layers': [{'name': name, 'frames': layers[name]} for name in parts.LAYER_NAMES]}
(WORK / 'draft-job.json').write_text(json.dumps(job, indent=2) + '\n')
