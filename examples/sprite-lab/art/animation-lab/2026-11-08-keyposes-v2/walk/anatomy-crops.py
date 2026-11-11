from PIL import Image,ImageDraw,ImageFont
from pathlib import Path
P=Path(__file__).resolve().parent
font=ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial.ttf',16)
src=Image.open(P/'../shared/base.png').convert('RGBA')
regions=[('near shoulder elbow wrist hand',(62,32,82,58)),('far shoulder elbow wrist hand',(35,32,53,56)),('hips thighs calves paws',(35,53,77,84))]
out=Image.new('RGB',(960,500),'#e4dacb');d=ImageDraw.Draw(out);x=8
for text,box in regions:
 im=src.crop(box).resize(((box[2]-box[0])*8,(box[3]-box[1])*8),Image.Resampling.NEAREST)
 d.text((x,10),text,fill='black',font=font);out.paste(im,(x,42),im);x+=im.width+15
out.save(P/'base-anatomy.png')
