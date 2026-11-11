from pathlib import Path
import copy, sys, json
from PIL import Image, ImageDraw
import numpy as np
sys.path.insert(0,'tools/make')
import rig2d
root=Path('examples/sprite-lab/art/animation-lab/2026-11-08-rig-vs-keyposes')
rig, parts=rig2d.load(root/'rig/puppet')
variants=[(-1,-1,(45,50),(69,51),0,0),(-1,1,(45,50),(69,51),0,0),(1,-1,(46,50),(70,50),0,0),(1,1,(46,50),(70,50),0,0),(-1,-1,(48,50),(68,49),-25,-35),(-1,1,(48,50),(68,49),-25,-35),(1,-1,(48,50),(68,49),-25,-35),(1,1,(48,50),(68,49),-25,-35)]
out=Image.new('RGBA',(96*4*4, (84*4+24)*2),(52,56,64,255)); draw=ImageDraw.Draw(out)
for i,(fb,nb,ft,nt,fw,nw) in enumerate(variants):
 r=copy.deepcopy(rig);r['ik']['arm_far']['bend']=fb;r['ik']['arm_near']['bend']=nb
 p={'rot':{},'world':{'hand_far':fw,'hand_near':nw},'move':{},'ik':{'arm_far':np.array(ft),'arm_near':np.array(nt)},'attach':{},'order':{}}
 body,fx,clip=rig2d.compose(r,parts,p); im=Image.fromarray(body); im.save(root/f'rig/base-trial-{i}.png');x=(i%4)*384;y=(i//4)*360;out.alpha_composite(im.resize((384,336),Image.Resampling.NEAREST),(x,y+24));draw.text((x+4,y+2),f'{i} bend {fb}/{nb} hand {fw}/{nw}',fill='white')
 W=rig2d.solve(r,p);print(i,clip,{n:(round(W[n][1][0],1),round(W[n][1][1],1),round(W[n][0],1)) for n in ['arm_far_lo','hand_far','arm_near_lo','hand_near']})
out.save(root/'rig/base-trials.png')
