#!/usr/bin/env python3
"""Build readable review sheets from the actual Aseprite export."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import json

HERE = Path(__file__).resolve().parent
sheet = Image.open(HERE / 'keyposes.png').convert('RGBA')
assert sheet.size == (288, 84)
frames = [sheet.crop((i * 96, 0, (i + 1) * 96, 84)) for i in range(3)]
sheet.resize((1152, 336), Image.Resampling.NEAREST).save(HERE / 'keyposes-4x.png')
source = Image.open(HERE / '../shared/original.png').convert('RGBA')
base = Image.open(HERE / '../shared/base.png').convert('RGBA')
images = [source, base, *frames]
labels = ['ORIGINAL', 'CORRECTED BASE', 'ASEPRITE 1 / f1', 'ASEPRITE 2 / f3', 'ASEPRITE 3 / f5']
subtitles = ['Identity source · arms extended', 'Low-guard working Base', 'Neutral low guard', 'Peak inhale', 'Exhale / settle']
near_boxes = [(63, 30, 92, 49)] + [(61, 32, 83, 59)] * 4
far_boxes = [(22, 30, 56, 47)] + [(37, 30, 55, 54)] * 4
legs_box = (36, 54, 79, 84)
face_box, tail_box = (51, 18, 72, 49), (18, 49, 46, 69)
font_path = '/System/Library/Fonts/Supplemental/Arial.ttf'
bold_path = '/System/Library/Fonts/Supplemental/Arial Bold.ttf'
font = ImageFont.truetype(font_path, 14)
small = ImageFont.truetype(font_path, 12)
bold = ImageFont.truetype(bold_path, 16)
title = ImageFont.truetype(bold_path, 21)
COL, MARGIN, GAP = 400, 20, 12
width = MARGIN * 2 + COL * 5 + GAP * 4
canvas = Image.new('RGB', (width, 1720), '#e9e7e3')
draw = ImageDraw.Draw(canvas)
draw.text((MARGIN, 14), 'WEREWOLF IDLE — SOURCE / EXPORTED KEY POSES', font=title, fill='#201b20')
draw.text((MARGIN, 43), 'Full poses 4x · hands, joint transitions, legs and face/tail 8x · silhouettes 1x · 140 ms tags are key-pose placeholders', font=font, fill='#514952')

def tile(img, box, x, y, scale=8):
    crop = img.crop(box)
    crop = crop.resize((crop.width * scale, crop.height * scale), Image.Resampling.NEAREST)
    canvas.paste(crop, (x, y), crop)

def label(x, y, main, detail):
    draw.text((x, y), main, font=bold, fill='#272127')
    draw.text((x, y + 19), detail, font=small, fill='#554e55')

for i, (img, name, sub) in enumerate(zip(images, labels, subtitles)):
    x = MARGIN + i * (COL + GAP)
    draw.rounded_rectangle((x - 5, 68, x + COL + 4, 1695), radius=5, fill='#f7f5f1', outline='#c8c1bc')
    label(x, 76, name, sub)
    draw.rectangle((x, 119, x + 383, 454), fill='#43404a')
    tile(img, (0, 0, 96, 84), x, 119, 4)
    draw.text((x, 463), 'actual 1x', font=small, fill='#514952')
    draw.text((x + 123, 463), 'silhouette 1x', font=small, fill='#514952')
    draw.rectangle((x, 481, x + 95, 564), fill='#dcd9d5')
    canvas.paste(img, (x, 481), img)
    silhouette = Image.new('RGBA', (96, 84), (27, 23, 28, 255))
    silhouette.putalpha(img.getchannel('A'))
    draw.rectangle((x + 123, 481, x + 218, 564), fill='#dcd9d5')
    canvas.paste(silhouette, (x + 123, 481), silhouette)
    label(x, 578, 'NEAR ARM + HAND 8x', 'shoulder → elbow → wrist → claws')
    draw.rectangle((x, 616, x + 383, 831), fill='#dcd9d5')
    tile(img, near_boxes[i], x + 4, 616)
    label(x, 848, 'FAR ARM + HAND 8x', 'shoulder → elbow → wrist; overlap visible')
    draw.rectangle((x, 886, x + 383, 1077), fill='#dcd9d5')
    tile(img, far_boxes[i], x + 4, 886)
    label(x, 1094, 'BOTH LEGS 8x', 'far left / near right · hip → knee → hock → forefoot')
    draw.rectangle((x, 1132, x + 383, 1371), fill='#dcd9d5')
    tile(img, legs_box, x + 4, 1132)
    label(x, 1388, 'FACE + CHEST 8x       TAIL + ROOT 8x', 'identity, shoulder seam and tail follow-through')
    draw.rectangle((x, 1426, x + 391, 1673), fill='#dcd9d5')
    # These two lower panels have different heights; preserve every source pixel.
    tile(img, face_box, x + 0, 1402 + 24)
    tile(img, tail_box, x + 168, 1426)
canvas.save(HERE / 'source-vs-keyposes.png')
boxes = {'near_arm': near_boxes, 'far_arm': far_boxes,
         'legs': legs_box, 'face_chest': face_box, 'tail_root': tail_box}
(HERE / 'work' / 'review-crops.json').write_text(json.dumps(boxes, indent=2) + '\n')
