from pathlib import Path
from PIL import Image, ImageDraw
import json
import numpy as np
import shutil

rig = Path(__file__).resolve().parents[1]
walk = rig / 'walk'
sheet = Image.open(walk / 'sheet.png').convert('RGBA')
pre = Image.open(rig / 'pre-cleanup.png').convert('RGBA')
shutil.copyfile(walk / 'sheet.png', walk / 'post-preview.png')

for name, color, ink in [('light', (221, 221, 221), 'black'), ('dark', (32, 35, 42), 'white')]:
    out = Image.new('RGB', (1536, 712), color)
    draw = ImageDraw.Draw(out)
    for i in range(8):
        x, y = (i % 4) * 384, (i // 4) * 356
        draw.text((x + 2, y + 3), str(i), fill=ink)
        frame = sheet.crop((96*i, 0, 96*(i+1), 84)).resize((384,336), Image.Resampling.NEAREST)
        out.paste(frame, (x, y+20), frame.getchannel('A'))
    out.save(walk / f'post-4x-{name}.png')

comparison = Image.new('RGB', (1536, 1424), (221, 221, 221))
draw = ImageDraw.Draw(comparison)
for i in range(8):
    for row, (label, img) in enumerate([('before', pre), ('after', sheet)]):
        x = (i % 4) * 384
        y = ((i // 4) * 2 + row) * 356
        draw.text((x+2, y+3), f'{i} {label}', fill='black')
        frame = img.crop((96*i, 0, 96*(i+1), 84)).resize((384,336), Image.Resampling.NEAREST)
        comparison.paste(frame, (x, y+20), frame.getchannel('A'))
comparison.save(rig / 'pre-post-4x.png')

frame4 = sheet.crop((384, 0, 480, 84)).resize((1152,1008), Image.Resampling.NEAREST)
back = Image.new('RGBA', frame4.size, (232,232,232,255))
back.alpha_composite(frame4)
back.save(rig / 'frame4-12x.png')

a = np.array(pre)
b = np.array(sheet)
a[a[:,:,3] == 0] = 0
b[b[:,:,3] == 0] = 0
counts = []
for n in range(8):
    before = a[:,n*96:(n+1)*96]
    after = b[:,n*96:(n+1)*96]
    changed = np.any(before != after, axis=2)
    was, now = before[:,:,3] != 0, after[:,:,3] != 0
    counts.append({'frame':n, 'changedPixels':int(changed.sum()),
        'erased':int((changed & was & ~now).sum()), 'added':int((changed & ~was & now).sum()),
        'recolored':int((changed & was & now).sum())})
(rig / 'cleanup-counts.json').write_text(json.dumps(counts, indent=2) + '\n')
print('Cleanup counts:', [p['changedPixels'] for p in counts])
