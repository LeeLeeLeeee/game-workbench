from pathlib import Path
import json,sys
import numpy as np
from PIL import Image,ImageDraw
sys.path.insert(0,'tools/make');import rig2d
root=Path('examples/sprite-lab/art/animation-lab/2026-11-08-rig-vs-keyposes').resolve();puppet=root/'rig/puppet';(puppet/'anims').mkdir(exist_ok=True)
path=puppet/'rig.json';r=json.loads(path.read_text());r['base']='../../shared/base.png';r['ik']['arm_far']['bend']=-1;r['ik']['arm_near']['bend']=1;path.write_text(json.dumps(r,ensure_ascii=False,indent=2)+'\n')
# Each leg target is the hock (the two-bone IK chain end), not the toe.
phases=[
 ('near contact',     (59,75),(48,73), 0, 'near contact', 'far late stance'),
 ('near down',        (57,75),(49,71), 1, 'near stance', 'far swing'),
 ('passing',          (53,75),(53,69), 0, 'near stance', 'far swing'),
 ('near toe-off',     (47,74),(58,73),-1, 'near toe-off', 'far landing'),
 ('far contact',      (45,72),(62,73), 0, 'near swing', 'far contact'),
 ('far down',         (47,70),(60,73), 1, 'near swing', 'far stance'),
 ('passing',          (51,69),(56,73), 0, 'near swing', 'far stance'),
 ('far toe-off',      (55,75),(52,72),-1, 'near landing', 'far toe-off'),
]
keys=[]
for i,(label,near,far,bob,near_state,far_state) in enumerate(phases):
 na=[68,69,70,70,70,69,68,68][i];fa=[45,46,46,45,44,44,44,45][i]
 keys.append({'t':i*100,'phase':label,'contacts':{'near':near_state,'far':far_state},'curve':'linear',
  'move':{'root':[0,bob]},'rot':{'tail_base':[1,0,-1,-2,-1,0,1,2][i], 'tail_tip':[0,-1,-2,-1,0,1,2,1][i]},
  'world':{'head':0,'hock_near':0,'hock_far':0,'foot_near':0,'foot_far':0,'hand_near':0,'hand_far':0},
  'ik':{'leg_near':list(near),'leg_far':list(far),'arm_near':[na,51+bob],'arm_far':[fa,50+bob]},'order':{},'attach':{}})
a={'tag':'walk','length_ms':800,'loop':True,'frames':[{'t':i*100,'ms':100} for i in range(8)],'keys':keys,'description':'Two-bone IK hock and wrist controls; constant world hocks/feet; backward stance on y=82, swing lift. The foot pivots are offset from the hock; contact is checked on the raster.'}
(puppet/'anims/walk.json').write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n')
rig,parts=rig2d.load(puppet);out=root/'rig';(out/'renders').mkdir(exist_ok=True)
pre=Image.new('RGBA',(96*8,84));over=Image.new('RGBA',(96*8*4,(84+13)*4),(42,46,53,255));draw=ImageDraw.Draw(over);joint=[]
colors={'leg_near':'#51f4d6','leg_far':'#fa899c','arm_near':'#ffe55a','arm_far':'#82bcff'}
for i,k in enumerate(keys):
 p=rig2d.sample(a,k['t']);b,fx,clip=rig2d.compose(rig,parts,p);img=Image.fromarray(b);img.save(out/f'renders/pre-{i}.png');pre.paste(img,(96*i,0));W=rig2d.solve(rig,p)
 js={name:{'x':round(float(pos[0]),3),'y':round(float(pos[1]),3),'angle':round(float(ang),3)} for name,(ang,pos) in W.items()}
 joint.append({'frame':i,'t':k['t'],'phase':k['phase'],'contacts':k['contacts'],'targets':k['ik'],'clipped_pixels':clip,'bones':js})
 over.alpha_composite(img.resize((384,336),Image.Resampling.NEAREST),(i*384,52));draw.text((i*384+8,4),f"{i} {k['phase']}",fill='white');draw.text((i*384+8,22),f"N {k['contacts']['near']} / F {k['contacts']['far']}",fill='white')
 for key,names in [('leg_near',['leg_near_up','leg_near_lo','hock_near','foot_near']),('leg_far',['leg_far_up','leg_far_lo','hock_far','foot_far']),('arm_near',['arm_near_up','arm_near_lo','hand_near']),('arm_far',['arm_far_up','arm_far_lo','hand_far'])]:
  pts=[(i*384+4*W[n][1][0]+2,52+4*W[n][1][1]+2) for n in names];draw.line(pts,fill=colors[key],width=2)
  for x,y in pts:draw.ellipse((x-3,y-3,x+3,y+3),fill=colors[key])
 print(i,k['phase'],'clip',clip,'stats',rig2d.stats(b),'feet', {n:tuple(round(float(q),1) for q in W[n][1]) for n in ['foot_near','foot_far']})
pre.save(out/'pre-cleanup.png');over.save(out/'joints.png');(out/'joints.json').write_text(json.dumps(joint,indent=2)+'\n')
