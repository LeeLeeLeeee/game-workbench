#!/usr/bin/env python3
"""Contact sheets from actual Aseprite-exported pixels, on light and dark."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import hashlib

R = Path(__file__).resolve().parent
sheet_path = R / 'sheet.png'
if not sheet_path.exists():
    sheet_path = R / 'work' / 'phase2' / 'layered-export.png'
sheet = Image.open(sheet_path).convert('RGBA')
assert sheet.size == (576, 84)
original = Image.open(R / '../shared/original.png').convert('RGBA')
base = Image.open(R / '../shared/base.png').convert('RGBA')
frames = [sheet.crop((i*96, 0, (i+1)*96, 84)) for i in range(6)]
images = [original, base] + frames
labels = ['ORIGINAL', 'BASE', 'f1 neutral', 'f2 inhale', 'f3 peak',
          'f4 hold', 'f5 exhale', 'f6 return']
font_path = '/System/Library/Fonts/Supplemental/Arial.ttf'
bold_path = '/System/Library/Fonts/Supplemental/Arial Bold.ttf'
font = ImageFont.truetype(font_path, 13)
bold = ImageFont.truetype(bold_path, 15)
small = ImageFont.truetype(font_path, 11)


def paint_rgba(board, image, xy):
    board.paste(image, xy, image.getchannel('A'))


def parts(filename, title, source_box, frame_box):
    boxes = [source_box] + [frame_box]*7
    scale = 8
    width = max(box[2]-box[0] for box in boxes)*scale
    height = max(box[3]-box[1] for box in boxes)*scale
    gap, margin, header, labelh = 12, 16, 50, 24
    col = width + gap
    row = height + labelh + gap
    board = Image.new('RGB', (margin*2+8*col-gap, header+2*row+margin), '#dedbd4')
    d = ImageDraw.Draw(board)
    d.text((margin, 7), title, fill='#191820', font=bold)
    d.text((margin, 27), '8x nearest-neighbor | ORIGINAL at extended-arm source pose | light then dark', fill='#46404b', font=font)
    for r, background in enumerate(('#f7f1e5', '#25232d')):
        for i, (source, box) in enumerate(zip(images, boxes)):
            x, y = margin+i*col, header+r*row
            d.text((x, y), labels[i], fill='#201c23', font=font)
            d.rectangle((x, y+labelh, x+width-1, y+labelh+height-1), fill=background)
            crop = source.crop(box)
            scaled = crop.resize((crop.width*scale, crop.height*scale), Image.Resampling.NEAREST)
            paint_rgba(board, scaled, (x, y+labelh))
    board.save(R / filename)


def full_contact():
    scale = 4
    width, height = 96*scale, 84*scale
    gap, margin, header, labelh = 12, 16, 50, 24
    col = width + gap
    row = height + labelh + 108
    board = Image.new('RGB', (margin*2+8*col-gap, header+2*row+margin), '#dedbd4')
    d = ImageDraw.Draw(board)
    d.text((margin, 7), 'IDLE: SOURCE AND ALL SIX ASEPRITE EXPORTED FRAMES', fill='#191820', font=bold)
    d.text((margin, 27), 'Full sprite 4x; actual 1x and silhouette 1x underneath; both light and dark', fill='#46404b', font=font)
    for r, background in enumerate(('#f7f1e5', '#25232d')):
        for i, source in enumerate(images):
            x, y = margin+i*col, header+r*row
            d.text((x, y), labels[i], fill='#201c23', font=font)
            d.rectangle((x, y+labelh, x+width-1, y+labelh+height-1), fill=background)
            large = source.resize((width,height), Image.Resampling.NEAREST)
            paint_rgba(board, large, (x, y+labelh))
            sy = y+labelh+height+4
            d.rectangle((x,sy,x+96-1,sy+84-1), fill=background)
            paint_rgba(board, source, (x,sy))
            d.rectangle((x+108,sy,x+108+96-1,sy+84-1), fill=background)
            silhouette = Image.new('RGBA', source.size, (38,31,40,255) if r == 0 else (238,230,216,255))
            silhouette.putalpha(source.getchannel('A'))
            paint_rgba(board, silhouette, (x+108,sy))
            d.text((x+210,sy+7), '1x pixels', fill='#242128', font=small)
            d.text((x+210,sy+24), '1x silhouette', fill='#242128', font=small)
    board.save(R / 'all-frames-review.png')

sheet.resize((576*4, 84*4), Image.Resampling.NEAREST).save(R / 'all-frames-4x.png')
full_contact()
parts('near-arm-hand-review.png', 'NEAR ARM AND HAND: shoulder / elbow / wrist / claws', (63,30,92,49), (61,32,83,59))
parts('far-arm-hand-review.png', 'FAR ARM AND HAND: shoulder / elbow / wrist / waist overlap', (22,30,56,47), (37,30,55,54))
parts('both-legs-review.png', 'BOTH LEGS: hip / knee / hock / planted forefeet', (36,54,79,84), (36,54,79,84))
parts('face-chest-review.png', 'FACE / CHEST: eye, muzzle, throat and breath', (48,14,73,47), (48,14,73,47))
parts('tail-review.png', 'TAIL AND ROOT: delayed tip', (18,49,46,69), (18,49,46,69))
print('Contact sheets use', sheet_path.relative_to(R), hashlib.sha256(sheet_path.read_bytes()).hexdigest())
