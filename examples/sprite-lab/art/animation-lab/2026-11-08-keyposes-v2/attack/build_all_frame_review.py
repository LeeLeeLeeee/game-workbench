#!/usr/bin/env python3
"""Draw labeled, integer-scale source/attack comparisons from a pixel sheet."""
import argparse
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

HERE=Path(__file__).resolve().parent
parser=argparse.ArgumentParser()
parser.add_argument('--sheet',default='sheet.png')
parser.add_argument('--output',default='.')
args=parser.parse_args()
dest=HERE/args.output;dest.mkdir(parents=True,exist_ok=True)
sheet=Image.open(HERE/args.sheet).convert('RGBA')
assert sheet.size==(768,84)
images=[Image.open(HERE/'../shared/original.png').convert('RGBA'),Image.open(HERE/'../shared/base.png').convert('RGBA')]+[sheet.crop((96*i,0,96*(i+1),84)) for i in range(8)]
names=['original','Base']+[f'f{i}' for i in range(1,9)]
font=ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial.ttf',15)
small=ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial.ttf',12)
paper=(232,230,221); light=(248,247,241); dark=(30,27,30); ink=(35,31,32)

def preview(im,box,scale,bg):
    crop=im.crop(box)
    tile=Image.new('RGBA',crop.size,(*bg,255));tile.alpha_composite(crop)
    return tile.convert('RGB').resize((crop.width*scale,crop.height*scale),Image.Resampling.NEAREST)

def one_crop(filename, boxes, scale):
    colw=max((b[2]-b[0])*scale for b in boxes)+16
    rowh=max((b[3]-b[1])*scale for b in boxes)+52
    out=Image.new('RGB',(colw*len(images),rowh*2),paper);d=ImageDraw.Draw(out)
    for r,bg in enumerate((light,dark)):
        for i,(im,title,box) in enumerate(zip(images,names,boxes)):
            x=i*colw;y=r*rowh
            d.text((x+7,y+4),f'{title}  {"light" if r==0 else "dark"}',font=font,fill=ink)
            d.text((x+7,y+23),f'{box}  {scale}x',font=small,fill=ink)
            out.paste(preview(im,box,scale,bg),(x+7,y+44))
    out.save(dest/filename)

near=[(70,29,94,48),(66,43,84,60),(66,43,84,60),(53,44,65,57),(47,42,57,54),(78,32,95,48),(80,44,95,57),(74,46,88,60),(72,46,86,60),(66,43,84,60)]
far=[(22,32,37,47)]+[(35,40,52,57)]*9
one_crop('near-hands-light-dark.png',near,12)
one_crop('far-hands-light-dark.png',far,12)
one_crop('arms-light-dark.png',[(20,29,96,61)]*10,6)
one_crop('faces-light-dark.png',[(45,17,74,38)]*10,6)

far_leg=(33,54,57,84);near_leg=(54,54,78,84);scale=8;colw=400;rowh=303
out=Image.new('RGB',(colw*len(images),rowh*2),paper);d=ImageDraw.Draw(out)
for r,bg in enumerate((light,dark)):
    for i,(im,title) in enumerate(zip(images,names)):
        x=i*colw;y=r*rowh
        d.text((x+5,y+3),f'{title}  {"light" if r==0 else "dark"}',font=font,fill=ink)
        d.text((x+5,y+22),f'far {far_leg}    near {near_leg}  8x',font=small,fill=ink)
        out.paste(preview(im,far_leg,scale,bg),(x+5,y+44))
        out.paste(preview(im,near_leg,scale,bg),(x+201,y+44))
out.save(dest/'legs-light-dark.png')

colw=110;rowh=110
out=Image.new('RGB',(colw*len(images),rowh*2),paper);d=ImageDraw.Draw(out)
for r,bg in enumerate((light,dark)):
    for i,(im,title) in enumerate(zip(images,names)):
        x=i*colw;y=r*rowh
        d.text((x+5,y+2),f'{title} {"light" if r==0 else "dark"}',font=small,fill=ink)
        out.paste(preview(im,(0,0,96,84),1,bg),(x+5,y+20))
out.save(dest/'poses-1x-light-dark.png')

out=Image.new('RGB',(96*4*8,84*4),light)
for i,im in enumerate(images[2:]):out.paste(preview(im,(0,0,96,84),4,light),(i*384,0))
out.save(dest/'poses-light-4x.png')
