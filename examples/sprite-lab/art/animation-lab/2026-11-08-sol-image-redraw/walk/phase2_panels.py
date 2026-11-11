from PIL import Image,ImageDraw
from pathlib import Path
import json
D=Path(__file__).resolve().parent
s=Image.open(D/'draft-inspection.png').convert('RGBA');frames=[s.crop((i*96,0,(i+1)*96,84)) for i in range(8)]
for title,bg in [('dark','#211e27'),('light','#d5d2c7')]:
 out=Image.new('RGB',(3072,336),bg)
 for n,im in enumerate(frames):out.paste(im.resize((384,336),Image.Resampling.NEAREST),(n*384,0),im.resize((384,336),Image.Resampling.NEAREST))
 out.save(D/f'final-4x-{title}.png')
 one=Image.new('RGB',(768,84),bg);one.paste(s,(0,0),s);one.save(D/f'final-1x-{title}.png')
 panel=Image.new('RGB',(1536,720),bg);dr=ImageDraw.Draw(panel)
 for n,im in enumerate(frames):
  x=n%4*384;y=n//4*360+20
  q=im.resize((384,336),Image.Resampling.NEAREST);panel.paste(q,(x,y),q);dr.text((x+10,y-16),str(n+1)+(' key' if n%2==0 else ' inbetween'),fill='#888888')
 panel.save(D/f'final-phases-{title}.png')
# Feet in all phases; guides belong only to review image.
out=Image.new('RGB',(1536,640),'#d5d2c7');dr=ImageDraw.Draw(out)
for n,im in enumerate(frames):
 x=n%4*384;y=n//4*320+20;q=im.crop((24,48,84,84)).resize((360,216),Image.Resampling.NEAREST)
 out.paste(q,(x,y),q);dr.text((x+8,y-15),f'F{n+1}',fill='black');dr.line((x,y+33*6+5,x+360,y+33*6+5),fill='#b8aca0')
out.save(D/'final-feet-sequence.png')
# Original next to head/forelimbs from all real ASE exports, 4x.
out=Image.new('RGB',(1536,650),'#d5d2c7');dr=ImageDraw.Draw(out)
for n,im in enumerate(frames):
 x=n%4*384;y=n//4*310+20;q=im.crop((35,17,80,60)).resize((270,258),Image.Resampling.NEAREST)
 out.paste(q,(x,y),q);dr.text((x+8,y-15),f'F{n+1}',fill='black')
out.save(D/'final-upper-sequence.png')
# Opaque display GIF only: local review artifact; ASE remains binary alpha.
g=[]
for im in frames:
 bg=Image.new('RGBA',im.size,'#d5d2c7');bg.alpha_composite(im);g.append(bg.convert('RGB').resize((192,168),Image.Resampling.NEAREST))
g[0].save(D/'review-loop-2x.gif',save_all=True,append_images=g[1:],duration=100,loop=0,disposal=2,optimize=False)
# Slow local inspection version, also not the request output.
g[0].save(D/'review-loop-slow-2x.gif',save_all=True,append_images=g[1:],duration=300,loop=0,disposal=2,optimize=False)
