#!/usr/bin/env python3
"""Make source-comparison contact sheets from the authored or Aseprite-exported pixels."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
P=Path(__file__).resolve().parent
source=next(p for p in (P/'sheet.png',P/'aseprite-proof.png',P/'authored-inbetweens.png') if p.exists())
sheet=Image.open(source).convert('RGBA')
assert sheet.size==(768,84)
original=Image.open(P/'../shared/original.png').convert('RGBA')
base=Image.open(P/'../shared/base.png').convert('RGBA')
frames=[original,base]+[sheet.crop((i*96,0,(i+1)*96,84)) for i in range(8)]
labels=['Original','Corrected Base']+[f'f{i}' for i in range(1,9)]
font=ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial Bold.ttf',17)
small=ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial.ttf',13)
for mode,bg,ink in [('light',(226,217,204),(28,23,26)),('dark',(39,36,47),(244,237,226))]:
    # Crops retain 8x pixel resolution and compare each intermediate to the same sources.
    w,h,scale=500,310,8
    legs=Image.new('RGB',(w*5,h*2),bg); draw=ImageDraw.Draw(legs)
    for i,(im,label) in enumerate(zip(frames,labels)):
        x=(i%5)*w; y=(i//5)*h
        draw.text((x+8,y+5),label+' · hips / knees / hocks / feet',font=font,fill=ink)
        part=im.crop((33,54,83,84)).resize((400,240),Image.Resampling.NEAREST)
        legs.paste(part,(x+8,y+40),part)
    legs.save(P/f'parts-legs-{mode}.png')
    h=305
    arms=Image.new('RGB',(w*5,h*2),bg); draw=ImageDraw.Draw(arms)
    for i,(im,label) in enumerate(zip(frames,labels)):
        x=(i%5)*w; y=(i//5)*h
        draw.text((x+8,y+4),label,font=font,fill=ink)
        draw.text((x+8,y+26),'far: shoulder / elbow / wrist / hand',font=small,fill=ink)
        draw.text((x+253,y+26),'near: shoulder / elbow / wrist / hand',font=small,fill=ink)
        far=(22,30,52,48) if i==0 else (29,29,59,59)
        near=(62,29,92,47) if i==0 else (57,29,87,59)
        for box,dx in [(far,8),(near,253)]:
            part=im.crop(box); part=part.resize((part.width*scale,part.height*scale),Image.Resampling.NEAREST)
            arms.paste(part,(x+dx,y+50),part)
    arms.save(P/f'parts-hands-{mode}.png')
# This is a nearest-neighbor view of the actual export once sheet.png exists.
sheet.resize((3072,336),Image.Resampling.NEAREST).save(P/'all-frames-4x.png')
