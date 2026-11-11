from pathlib import Path
from PIL import Image,ImageDraw
D=Path('/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-sol-image-redraw/attack')
s=Image.open(D/'final-export.png').convert('RGBA')
p=D/'phase2-inbetweens-4x.png'
if p.exists() and not (D/'phase2-inbetweens-before-4x.png').exists():p.rename(D/'phase2-inbetweens-before-4x.png')
for name,bg in [('light','#d4d1c8'),('dark','#262631')]:
 b=Image.new('RGB',(1536,712),bg);dr=ImageDraw.Draw(b)
 for i in range(8):
  x=i%4*384;y=i//4*356;im=s.crop((i*96,0,(i+1)*96,84)).resize((384,336),Image.Resampling.NEAREST)
  b.paste(im,(x,y+20),im);dr.text((x+8,y+4),f'{i+1}',fill='black' if name=='light' else 'white')
 b.save(D/f'final-sequence-4x-{name}.png')
# Adjacent-frame overlays are review only; exported art remains binary alpha.
b=Image.new('RGB',(1536,712),'#d4d1c8');dr=ImageDraw.Draw(b)
for i in range(8):
 old=s.crop((((i-1)%8)*96,0,((i-1)%8+1)*96,84));new=s.crop((i*96,0,(i+1)*96,84))
 im=Image.new('RGBA',(96,84),'#d4d1c8');ghost=old.copy();ghost.putalpha(old.getchannel('A').point(lambda x:x//3));im.alpha_composite(ghost);im.alpha_composite(new)
 x=i%4*384;y=i//4*356;b.paste(im.resize((384,336),Image.Resampling.NEAREST).convert('RGB'),(x,y+20));dr.text((x+8,y+4),f'{(i-1)%8+1} -> {i+1}',fill='black')
b.save(D/'final-adjacent-overlays.png')
# Original at 4x beside face/hand/foot bands from every exported frame.
b=Image.new('RGB',(1728,480),'#d4d1c8');dr=ImageDraw.Draw(b)
orig=Image.open(D.parent/'shared/original.png').convert('RGBA').resize((384,336),Image.Resampling.NEAREST);b.paste(orig,(0,26),orig);dr.text((8,8),'Registered original 4x',fill='black')
for i in range(8):
 im=s.crop((i*96,0,(i+1)*96,84));x=384+i*168
 for y,box in [(30,(49,17,73,35)),(140,(57,34,93,64)),(300,(25,62,68,84))]:
  cut=im.crop(box).resize(((box[2]-box[0])*4,(box[3]-box[1])*4),Image.Resampling.NEAREST);b.paste(cut,(x,y),cut)
 dr.text((x+5,8),f'Frame {i+1}',fill='black')
b.save(D/'final-details-4x.png')
# Before/after panels for explicit Aseprite hand repair.
b=Image.new('RGB',(1152,712),'#d4d1c8');dr=ImageDraw.Draw(b)
for k,i in enumerate([3,5,7]):
 for j,im in enumerate([Image.open(D/'phase2-before'/f'frame-{i}.png').convert('RGBA'),s.crop(((i-1)*96,0,i*96,84))]):
  b.paste(im.resize((384,336),Image.Resampling.NEAREST),(384*k,j*356+20),im.resize((384,336),Image.Resampling.NEAREST));dr.text((384*k+8,j*356+4),f'{i} '+('before local pixel cleanup' if j==0 else 'actual Aseprite export'),fill='black')
b.save(D/'phase2-before-after.png')
