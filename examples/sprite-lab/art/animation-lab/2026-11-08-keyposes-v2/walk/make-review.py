#!/usr/bin/env python3
"""Build review images from actual Aseprite exports and source crops."""
from hashlib import sha256
from pathlib import Path
import json
from PIL import Image, ImageDraw, ImageFont

P=Path(__file__).resolve().parent
original=Image.open(P/'../shared/original.png').convert('RGBA')
base=Image.open(P/'../shared/base.png').convert('RGBA')
sheet=Image.open(P/'keyposes.png').convert('RGBA')
assert sheet.size==(384,84)
poses=[sheet.crop((i*96,0,(i+1)*96,84)) for i in range(4)]
images=[original,base,*poses]
labels=['Original','Corrected Base','F1  near contact','F3  far passing',
        'F5  far contact','F7  near passing']
boxes={'face':(43,16,77,36),'far-arm-hand':(34,31,52,58),
       'near-arm-hand':(62,31,84,58),'legs-joints':(33,54,83,84)}
original_boxes=dict(boxes, **{'far-arm-hand':(22,30,52,48),
                             'near-arm-hand':(62,29,92,47)})
font=ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial.ttf',15)
bold=ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial Bold.ttf',18)
small=ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial.ttf',13)
white=(249,246,240); light=(226,217,204); ink=(33,28,27)
w=414; out=Image.new('RGB',(w*6,1105),white); d=ImageDraw.Draw(out)

def paste_scaled(canvas, im, box, target, scale):
    part=im.crop(box)
    part=part.resize((part.width*scale,part.height*scale),Image.Resampling.NEAREST)
    canvas.paste(part,target,part)

def sha(path): return sha256(path.read_bytes()).hexdigest()

crop_dir=P/'source-crops';crop_dir.mkdir(exist_ok=True)
manifest=[]
for name,im in [('original',original),('base',base)]:
    for name2,box in (original_boxes if name=='original' else boxes).items():
        path=crop_dir/f'{name}-{name2}.png'; im.crop(box).save(path)
        manifest.append({'source':f'../shared/{name}.png','crop':str(path.relative_to(P)),
                         'box_xyxy':box,'sha256':sha(path)})
(P/'source-crops.json').write_text(json.dumps(manifest,indent=2)+'\n')

for i,(name,im) in enumerate(zip(labels,images)):
    x=i*w
    d.rectangle((x,0,x+w-2,1104),fill=white,outline=(188,178,166))
    d.text((x+10,8),name,font=bold,fill=ink)
    d.text((x+10,31),'Full pose, 4x',font=small,fill=ink)
    d.rectangle((x+10,49,x+393,384),fill=light)
    paste_scaled(out,im,(0,0,96,84),(x+10,49),4)
    d.text((x+10,395),'1x silhouette',font=small,fill=ink)
    d.text((x+109,395),'1x actual',font=small,fill=ink)
    d.rectangle((x+10,414,x+105,497),fill=light)
    mask=im.getchannel('A'); silhouette=Image.new('RGB',im.size,(30,23,30))
    out.paste(silhouette,(x+10,414),mask)
    d.rectangle((x+109,414,x+204,497),fill=light)
    out.paste(im,(x+109,414),im)
    d.text((x+210,395),'Face / eye, 6x',font=small,fill=ink)
    d.rectangle((x+210,414,x+413-1,533),fill=light)
    paste_scaled(out,im,boxes['face'],(x+210,414),6)
    if i==0:
        d.text((x+9,548),'Far shoulder / hand, 6x',font=small,fill=ink)
        d.text((x+220,568),'Near shoulder / hand, 6x',font=small,fill=ink)
        d.rectangle((x+9,586,x+188,693),fill=light)
        d.rectangle((x+220,586,x+399,693),fill=light)
        paste_scaled(out,im,original_boxes['far-arm-hand'],(x+9,586),6)
        paste_scaled(out,im,original_boxes['near-arm-hand'],(x+220,586),6)
    else:
        d.text((x+9,548),'Far shoulder / elbow / hand, 8x',font=small,fill=ink)
        d.text((x+182,568),'Near shoulder / hand, 8x',font=small,fill=ink)
        d.rectangle((x+9,586,x+152,801),fill=light)
        d.rectangle((x+181,586,x+356,801),fill=light)
        paste_scaled(out,im,boxes['far-arm-hand'],(x+9,586),8)
        paste_scaled(out,im,boxes['near-arm-hand'],(x+181,586),8)
    d.text((x+9,818),'Both hips / knees / hocks / forefeet, 8x',font=font,fill=ink)
    d.rectangle((x+9,841,x+408,1080),fill=light)
    paste_scaled(out,im,boxes['legs-joints'],(x+9,841),8)
out.save(P/'source-vs-keyposes.png')

# Separate sheets make the per-pose checks readable without shrinking the six-column overview.
for name,box in [('arms',(31,29,85,59)),('legs',(33,54,83,84))]:
    scale=8; cw=(box[2]-box[0])*scale+12; ch=(box[3]-box[1])*scale+35
    preview=Image.new('RGB',(cw*6,ch),white); d=ImageDraw.Draw(preview)
    for i,(label,im) in enumerate(zip(labels,images)):
        x=i*cw; d.text((x+4,5),label,font=bold,fill=ink)
        d.rectangle((x+4,30,x+cw-5,ch-6),fill=light)
        paste_scaled(preview,im,box,(x+4,30),scale)
    preview.save(P/f'review-{name}-8x.png')

# The visible composite is authoritative; these layer-only views expose occluded anatomy.
box=(32,54,83,84); scale=8; cw=420; ch=280
preview=Image.new('RGB',(cw*4,ch),white); d=ImageDraw.Draw(preview)
for i,name in enumerate(['f1','f3','f5','f7']):
    im=Image.open(P/'keypose-layers'/name/'far-leg.png').convert('RGBA')
    d.text((i*cw+5,4),f'{name.upper()} far leg layer (hidden areas included)',font=font,fill=ink)
    d.rectangle((i*cw+5,30,i*cw+412,269),fill=light)
    paste_scaled(preview,im,box,(i*cw+5,30),scale)
preview.save(P/'review-far-leg-layers-8x.png')

# Full original T-pose arms, because the Base's low-guard crop clips their tips.
box=(20,28,93,48)
preview=Image.new('RGB',((box[2]-box[0])*8,(box[3]-box[1])*8+32),white)
d=ImageDraw.Draw(preview); d.text((3,5),'Original: both extended arms and hands, 8x',font=font,fill=ink)
d.rectangle((0,30,preview.width-1,preview.height-1),fill=light)
paste_scaled(preview,original,box,(0,30),8)
preview.save(P/'review-original-arms-8x.png')
