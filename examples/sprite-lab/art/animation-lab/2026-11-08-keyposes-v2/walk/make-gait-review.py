#!/usr/bin/env python3
"""Contact sheets of the actual Aseprite exports and extracted leg cels."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

P = Path(__file__).resolve().parent
old = Image.open(P / 'before-gait-revision/sheet.png').convert('RGBA')
new = Image.open(P / 'sheet.png').convert('RGBA')
font = ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial Bold.ttf', 16)
sequence = list(range(1, 9)) + [1]


def cell(sheet, frame):
    return sheet.crop(((frame-1)*96, 0, frame*96, 84))


def paste_scaled(canvas, im, position, scale):
    big = im.resize((im.width*scale, im.height*scale), Image.Resampling.NEAREST)
    canvas.paste(big, position, big)


# Full figures plus unscaled silhouettes explicitly repeat f1 at the seam.
out = Image.new('RGB', (384*9, 460*2), (226,217,204))
d = ImageDraw.Draw(out)
for row, (label, sheet) in enumerate([('BEFORE',old),('AFTER',new)]):
    for col, f in enumerate(sequence):
        x, y = col*384, row*460
        im = cell(sheet, f)
        d.text((x+8,y+5),f'{label} · f{f}' + (' (loop)' if col == 8 else ''),font=font,fill=(30,23,30))
        paste_scaled(out,im,(x,y+28),4)
        silhouette = Image.new('RGB',im.size,(30,23,30))
        out.paste(silhouette,(x+10,y+368),im.getchannel('A'))
        d.text((x+110,y+402),'1× silhouette',font=font,fill=(30,23,30))
out.save(P / 'gait-before-after.png')

for mode,bg,ink in [('light',(226,217,204),(28,23,26)),('dark',(39,36,47),(244,237,226))]:
    out = Image.new('RGB',(400*9,265*2),bg)
    d = ImageDraw.Draw(out)
    for row,(label,sheet) in enumerate([('BEFORE',old),('AFTER',new)]):
        for col,f in enumerate(sequence):
            x,y = col*400,row*265
            d.text((x+4,y+4),f'{label} · f{f}' + (' (loop)' if col == 8 else ''),font=font,fill=ink)
            paste_scaled(out,cell(sheet,f).crop((33,54,83,84)),(x,y+25),8)
    out.save(P / f'gait-legs-before-after-{mode}.png')

    out = Image.new('RGB',(400*8,265*2),bg)
    d = ImageDraw.Draw(out)
    for row,part in enumerate(('far-leg','near-leg')):
        for col,f in enumerate(range(1,9)):
            x,y = col*400,row*265
            d.text((x+4,y+4),f'{part} actual cel · f{f}',font=font,fill=ink)
            im = Image.open(P / 'revised-leg-cels' / f'{part}-f{f}.png').convert('RGBA')
            paste_scaled(out,im.crop((33,54,83,84)),(x,y+25),8)
    out.save(P / f'gait-isolated-legs-{mode}.png')

# Explicit before/after crops for the two minimally revised passing keys.
out = Image.new('RGB',(400*4,265*2),(226,217,204)); d = ImageDraw.Draw(out)
for row,(f,part) in enumerate([(3,'far-leg'),(7,'near-leg')]):
    images = [('before composite',cell(old,f)),('after composite',cell(new,f)),
              ('before cel',Image.open(P/'before-gait-revision'/f'{part}-f{f}.png').convert('RGBA')),
              ('after cel',Image.open(P/'revised-leg-cels'/f'{part}-f{f}.png').convert('RGBA'))]
    for col,(label,im) in enumerate(images):
        x,y=col*400,row*265
        d.text((x+4,y+4),f'f{f} {part} · {label}',font=font,fill=(28,23,26))
        paste_scaled(out,im.crop((33,54,83,84)),(x,y+25),8)
out.save(P/'gait-passing-keys.png')
