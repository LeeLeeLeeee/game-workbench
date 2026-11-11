from pathlib import Path
import json,copy,sys
from PIL import Image,ImageDraw
sys.path.insert(0,'tools/make');import rig2d
root=Path('examples/sprite-lab/art/animation-lab/2026-11-08-rig-vs-keyposes/rig');rig,parts=rig2d.load(root/'puppet');a=json.loads((root/'puppet/anims/walk.json').read_text());out=Image.new('RGBA',(1536,1440),(232,232,232,255));d=ImageDraw.Draw(out)
for row,(far,near) in enumerate([(1,1),(-1,1),(1,-1),(-1,-1)]):
 r=copy.deepcopy(rig);r['ik']['leg_far']['bend']=far;r['ik']['leg_near']['bend']=near
 for col,frame in enumerate([0,2,4,6]):
  p=rig2d.sample(a,frame*100);b,_,_=rig2d.compose(r,parts,p);im=Image.fromarray(b);x=col*384;y=row*360;out.alpha_composite(im.resize((384,336),Image.Resampling.NEAREST),(x,y+24));d.text((x+4,y+3),f'frame {frame} F{far} N{near}',fill='black')
out.save(root/'leg-bends.png')
