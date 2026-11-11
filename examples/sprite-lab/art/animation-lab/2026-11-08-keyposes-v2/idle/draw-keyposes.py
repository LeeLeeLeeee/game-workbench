#!/usr/bin/env python3
"""Draw the idle key poses from the corrected Base; no rig or generated pixels."""
from pathlib import Path
from PIL import Image, ImageDraw
import json

HERE = Path(__file__).resolve().parent
BASE = Image.open(HERE / '../shared/base.png').convert('RGBA')
TRANSPARENT = (0, 0, 0, 0)


def copy_rows(destination, x0, x1, y0, y1, source_offset):
    """Copy source samples into a local region; x1/y1 are exclusive."""
    for y in range(y0, y1):
        for x in range(x0, x1):
            destination.putpixel((x, y), BASE.getpixel((x, y + source_offset)))


def draw_poses():
    neutral = BASE.copy()
    inhale = BASE.copy()
    # Draw the left/back shoulder a pixel higher, without moving the head or arm.
    copy_rows(inhale, 45, 51, 30, 37, 1)
    # Raise the chest tuft and the front shoulder; the lower rows remain anchored.
    copy_rows(inhale, 58, 65, 35, 40, 1)
    copy_rows(inhale, 65, 70, 33, 38, 1)
    # Connect the lifted shoulder to the neck beneath the jaw; avoid pinholes.
    for x, y in ((65, 32), (66, 32), (64, 33)):
        assert BASE.getpixel((x, y))[3] == 0
        inhale.putpixel((x, y), (30, 23, 30, 255))
    settle = BASE.copy()
    # Slightly soften the upper tuft and extend its lower edge without a pink collar.
    for x, y in ((60, 36), (61, 36), (59, 37), (60, 37), (60, 41), (61, 41)):
        settle.putpixel((x, y), (179, 151, 120, 255))
    # The outer tail tip follows a beat later; the root and fur clumps stay put.
    copy_rows(settle, 19, 26, 62, 66, -1)
    return [neutral, inhale, settle]


LAYER_NAMES = ('tail', 'far leg and foot', 'near leg and foot',
               'far arm and hand visible', 'torso and shoulders',
               'near arm and claw', 'head and muzzle')


def layer_name(x, y):
    # Split visible pixels only. No invented concealed anatomy or persistent rig.
    if x >= 50 and y <= 31:
        return 'head and muzzle'
    if (53 <= y <= 60 and x <= 45) or (61 <= y <= 64 and x <= 42) or (65 <= y <= 67 and x <= 38):
        return 'tail'
    if y >= 58 and x >= 56:
        return 'near leg and foot'
    if y >= 63 and x < 56:
        return 'far leg and foot'
    if 36 <= y <= 52 and x <= 47:
        return 'far arm and hand visible'
    if 32 <= y <= 57 and x >= 65:
        return 'near arm and claw'
    return 'torso and shoulders'


def write_layer_inputs(frames, out):
    layers = {name: [] for name in LAYER_NAMES}
    for index, frame in enumerate(frames, 1):
        images = {name: Image.new('RGBA', BASE.size, TRANSPARENT) for name in LAYER_NAMES}
        for y in range(BASE.height):
            for x in range(BASE.width):
                color = frame.getpixel((x, y))
                if color[3]:
                    images[layer_name(x, y)].putpixel((x, y), color)
        # Recombining editable, non-overlapping visible-pixel layers must equal the drawing.
        merged = Image.new('RGBA', BASE.size, TRANSPARENT)
        for layer_index, name in enumerate(LAYER_NAMES):
            img = images[name]
            merged = Image.alpha_composite(merged, img)
            path = out / f'layer-{layer_index + 1:02d}-frame-{index}.png'
            img.save(path)
            layers[name].append(str(path))
        assert merged.tobytes() == frame.tobytes()
    spec = json.loads((HERE / 'request.json').read_text())
    job = {'file': str(HERE / 'keyposes.aseprite'), 'palette': spec['source']['palette'],
           'layers': [{'name': name, 'frames': layers[name]} for name in LAYER_NAMES]}
    (out / 'aseprite-job.json').write_text(json.dumps(job, indent=2) + '\n')


def main():
    out = HERE / 'work'; out.mkdir(exist_ok=True)
    frames = draw_poses()
    write_layer_inputs(frames, out)
    for name, frame in zip(('f1', 'f3', 'f5'), frames):
        frame.save(out / (name + '.png'))
    background = (197, 197, 197)
    canvas = Image.new('RGB', (4*96*6 + 5*18, 84*6+45), background)
    draw = ImageDraw.Draw(canvas)
    for i, (name, frame) in enumerate(zip(('Base', 'f1', 'f3 inhale', 'f5 settle'), [BASE] + frames)):
        x = 18 + i*(96*6+18)
        draw.text((x, 6), name, fill=(0, 0, 0))
        view = frame.resize((96*6, 84*6), Image.Resampling.NEAREST)
        canvas.paste(view, (x, 30), view)
    canvas.save(out / 'draft-preview.png')
    diff = {}
    for name, frame in zip(('f1','f3','f5'), frames):
        changes = []
        for y in range(84):
            for x in range(96):
                before, after = BASE.getpixel((x,y)), frame.getpixel((x,y))
                if before != after:
                    changes.append({'x':x,'y':y,'before':before,'after':after})
        diff[name] = changes
    (out/'changes.json').write_text(json.dumps(diff,indent=2)+'\n')
    print({name:len(diff[name]) for name in diff})

if __name__ == '__main__':
    main()
