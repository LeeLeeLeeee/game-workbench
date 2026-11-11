#!/usr/bin/env python3
"""Create labeled source/pose comparisons from the actual Aseprite export."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

HERE=Path(__file__).resolve().parent
original=Image.open(HERE/'../shared/original.png').convert('RGBA')
base=Image.open(HERE/'../shared/base.png').convert('RGBA')
sheet=Image.open(HERE/'keyposes.png').convert('RGBA')
images=[original,base]+[sheet.crop((96*i,0,96*(i+1),84)) for i in range(4)]
titles=['ORIGINAL reference','BASE corrected','f1  guard  |  cell 0','f3  coil  |  cell 1','f4  impact  |  cell 2','f6  recover  |  cell 3']
near=[(75,30,91,47),(69,44,83,59),(69,44,83,59),(47,42,57,54),(79,32,95,48),(74,46,88,60)]
far=[(22,32,36,46)]+[(36,42,50,55)]*5
head=(46,17,73,37)
arms=(21,30,95,59)
far_leg=(34,55,57,84)
near_leg=(54,55,77,84)
fontpath='/System/Library/Fonts/Supplemental/Arial.ttf'
font=ImageFont.truetype(fontpath,15)
bold=ImageFont.truetype(fontpath,19)
small=ImageFont.truetype(fontpath,13)
bg=(226,224,215)
panel=(248,247,241)
ink=(35,31,32)
colw=460
out=Image.new('RGB',(colw*6,1435),bg)
d=ImageDraw.Draw(out)

def label(x,y,value): d.text((x,y),value,font=font,fill=ink)
def place(im,box,scale,x,y):
    crop=im.crop(box)
    tile=Image.new('RGBA',crop.size,(*panel,255));tile.alpha_composite(crop)
    out.paste(tile.convert('RGB').resize((crop.width*scale,crop.height*scale),Image.Resampling.NEAREST),(x,y))

def coordinates(box): return ','.join(str(n) for n in box)

for i,(im,title) in enumerate(zip(images,titles)):
    x=colw*i
    d.rectangle((x,0,x+colw-3,1434),outline=(188,184,173),width=1)
    d.text((x+8,10),title,font=bold,fill=ink)
    label(x+8,40,'Full pose 3x')
    place(im,(0,0,96,84),3,x+8,62)
    d.text((x+300,42),'Silhouette',font=small,fill=ink)
    d.text((x+300,57),'actual 1x',font=small,fill=ink)
    silhouette=Image.new('RGBA',(96,84),(*panel,255))
    silhouette.paste((35,31,32,255),(0,0,96,84),im.getchannel('A'))
    out.paste(silhouette.convert('RGB'),(x+300,78))
    label(x+8,327,'Head / muzzle / eye 8x')
    d.text((x+8,348),coordinates(head),font=small,fill=ink)
    place(im,head,8,x+8,366)
    label(x+8,532,'Both arms: shoulder - elbow - wrist 6x')
    d.text((x+8,553),coordinates(arms),font=small,fill=ink)
    place(im,arms,6,x+8,571)
    label(x+8,752,'Near hand and wrist 12x')
    d.text((x+8,773),coordinates(near[i]),font=small,fill=ink)
    place(im,near[i],12,x+8,791)
    label(x+240,752,'Far hand 12x')
    d.text((x+240,773),coordinates(far[i]),font=small,fill=ink)
    place(im,far[i],12,x+240,791)
    label(x+8,1028,'Far leg 8x (hip to foot)')
    label(x+204,1028,'Near leg 8x (hip to foot)')
    d.text((x+8,1049),coordinates(far_leg),font=small,fill=ink)
    d.text((x+204,1049),coordinates(near_leg),font=small,fill=ink)
    place(im,far_leg,8,x+8,1068)
    place(im,near_leg,8,x+204,1068)
    d.text((x+8,1325),'All crops: (left, top, right, bottom), right/bottom excluded',font=small,fill=ink)
out.save(HERE/'source-vs-keyposes.png')

review=HERE/'review';review.mkdir(exist_ok=True)
actual=Image.new('RGB',(656,248),(226,224,215))
actual_draw=ImageDraw.Draw(actual)
short_titles=['original','Base','f1','f3','f4','f6']
for row,(title,color) in enumerate((('Light background',(248,247,241)),('Dark background',(30,27,30)))):
    y=15+row*118
    actual_draw.text((6,y-12),title,font=small,fill=ink)
    for i,(im,title) in enumerate(zip(images,short_titles)):
        x=8+i*108
        actual_draw.text((x,y+2),title,font=small,fill=ink)
        tile=Image.new('RGBA',im.size,(*color,255));tile.alpha_composite(im)
        actual.paste(tile.convert('RGB'),(x,y+20))
actual.save(review/'actual-export-1x-light-dark.png')

for i,im in enumerate(images[2:]):
    tile=Image.new('RGBA',im.size,(*panel,255));tile.alpha_composite(im)
    tile.convert('RGB').resize((576,504),Image.Resampling.NEAREST).save(review/f'actual-export-cell-{i}-6x.png')
    hands=Image.new('RGB',(440,260),bg)
    for j,box in enumerate((near[i+2],far[i+2])):
        crop=im.crop(box)
        tile=Image.new('RGBA',crop.size,(*panel,255));tile.alpha_composite(crop)
        hands.paste(tile.convert('RGB').resize((crop.width*12,crop.height*12),Image.Resampling.NEAREST),(j*220,30))
    hd=ImageDraw.Draw(hands);hd.text((0,4),'near hand',font=font,fill=ink);hd.text((220,4),'far hand',font=font,fill=ink)
    hands.save(review/f'actual-export-cell-{i}-hands-12x.png')
