from pathlib import Path
import copy,sys
from PIL import Image,ImageDraw
import numpy as np
sys.path.insert(0,'tools/make');import rig2d
root=Path('examples/sprite-lab/art/animation-lab/2026-11-08-rig-vs-keyposes');rig,parts=rig2d.load(root/'rig/puppet')
variants=[((39,52),-1,0),((39,52),-1,45),((42,54),-1,0),((42,54),-1,45),((40,50),-1,90),((43,52),1,0),((42,55),-1,-30),((40,54),-1,90)]
out=Image.new('RGBA',(96*4*4,(84*4+24)*2),(232,232,232,255));d=ImageDraw.Draw(out)
for i,(ft,fb,fw) in enumerate(variants):
 r=copy.deepcopy(rig);r['ik']['arm_far']['bend']=fb;r['ik']['arm_near']['bend']=1
 p={'rot':{},'world':{'hand_far':fw,'hand_near':-15},'move':{},'ik':{'arm_far':np.array(ft),'arm_near':np.array((69,51))},'attach':{},'order':{}}
 b,_,_=rig2d.compose(r,parts,p);im=Image.fromarray(b);im.save(root/f'rig/arm-trial-{i}.png');x=i%4*384;y=i//4*360;out.alpha_composite(im.resize((384,336),Image.Resampling.NEAREST),(x,y+24));d.text((x+4,y+2),f'{i} far {ft} bend {fb} hand {fw}',fill='black')
out.save(root/'rig/arm-trials.png')
