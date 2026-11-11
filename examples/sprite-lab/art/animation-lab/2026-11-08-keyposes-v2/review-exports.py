"""Manager-only contact sheets of the actual exported pixels, with identical crop boxes."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import json, hashlib

HERE = Path(__file__).resolve().parent
FONT = ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial.ttf', 16)
CROPS = {'full': ((0, 0, 96, 84), 3), 'hands': ((28, 25, 96, 64), 4), 'legs': ((28, 48, 86, 84), 5)}

def contact(frames, labels, box, scale, background):
    w, h = (box[2]-box[0])*scale, (box[3]-box[1])*scale
    cw, ch = w+20, h+36
    columns = 4
    output = Image.new('RGB', (cw*columns, ch*((len(frames)+3)//4)), background)
    draw = ImageDraw.Draw(output)
    for i, (frame, label) in enumerate(zip(frames, labels)):
        x, y = i % columns*cw+10, i//columns*ch
        draw.text((x, y+5), label, fill='#9ba5ad' if background=='#272e35' else '#253039', font=FONT)
        crop = frame.crop(box).resize((w, h), Image.Resampling.NEAREST)
        output.paste(crop, (x, y+29), crop)
    return output

for motion in ('idle', 'walk', 'attack'):
    folder = HERE / motion
    if not (folder/'result.json').exists():
        continue
    spec = json.loads((folder/'request.json').read_text())
    sheet = Image.open(folder/'sheet.png').convert('RGBA')
    frames = [Image.open(HERE/'shared/original.png').convert('RGBA'), Image.open(HERE/'shared/base.png').convert('RGBA')]
    frames += [sheet.crop((i*96, 0, (i+1)*96, 84)) for i in range(spec['frameCount'])]
    labels = ['Original', 'Working Base']+[f'{motion} F{i+1}' for i in range(spec['frameCount'])]
    panels = []
    for kind, (box, scale) in CROPS.items():
        dark = contact(frames, labels, box, scale, '#272e35')
        light = contact(frames, labels, box, scale, '#e5e2d9')
        dark.save(folder/f'manager-{kind}.png')
        light.save(folder/f'manager-{kind}-light.png')
        if kind != 'full':
            panels.append(light)
    combined = Image.new('RGB', (max(im.width for im in panels), sum(im.height for im in panels)), '#e5e2d9')
    y = 0
    for panel in panels:
        combined.paste(panel, (0, y)); y += panel.height
    combined.save(folder/'manager-parts.png')
    evidence = {'source': '../shared/original.png', 'base': '../shared/base.png', 'actualExport': 'sheet.png', 'exportSha256': hashlib.sha256((folder/'sheet.png').read_bytes()).hexdigest(), 'frameNumbers': list(range(1, spec['frameCount']+1)), 'crops': {key: {'boxXYXY': box, 'scale': scale} for key, (box, scale) in CROPS.items()}, 'backgrounds': ['#272e35', '#e5e2d9'], 'note': 'Same-canvas crops are visual evidence, not an automatic anatomical verdict.'}
    (folder/'manager-crops.json').write_text(json.dumps(evidence, indent=2))
    print(motion, 'actual export comparison sheets built')
