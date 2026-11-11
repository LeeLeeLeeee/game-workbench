#!/usr/bin/env python3
"""Create editable part-rig data from the three original squad seed images."""
from __future__ import annotations
import json, math, shutil, subprocess, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

ROOT=Path(__file__).resolve().parents[1]
HERE=Path(__file__).resolve().parent
S=' .123456789abcdefghijklmnopqrstuvwxyz'.strip()  # palette symbols, including transparent
S='.123456789abcdefghijklmnopqrstuvwxyz'
RAMPS={
 'skin':['#535d29','#7f8c40','#b5bd62','#d5d98e'],
 'leather':['#523729','#80543b','#ae7550','#d1a174'],
 'cloth':['#5d3737','#8b4e43','#b76a50'],
 'steel':['#53505a','#89848c','#c9bfc0'],
 'ivory':['#8b725b','#bb9b7d','#ebd4b0'],
}
OUTLINE='#333333'
NAMES=['transparent','outline']+[f'{r}.{i}' for r,cs in RAMPS.items() for i in range(len(cs))]
HEX=['#000000',OUTLINE]+[c for cs in RAMPS.values() for c in cs]
RGB=np.array([[int(c[i:i+2],16) for i in (1,3,5)] for c in HEX],dtype=np.int16)
SYMBOLS=dict(zip(S,NAMES))
I={n:i for i,n in enumerate(NAMES)}

def save(path,obj):
 path.parent.mkdir(parents=True,exist_ok=True)
 path.write_text(json.dumps(obj,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')

def palette():
 p=ROOT/'palettes/goblins.gpl';p.parent.mkdir(parents=True,exist_ok=True)
 lines=['GIMP Palette','Name: Goblins','Columns: 0','#']
 lines += [f'{int(c[1:3],16):3d} {int(c[3:5],16):3d} {int(c[5:7],16):3d}\t{name}' for c,name in zip(HEX,NAMES)]
 p.write_text('\n'.join(lines)+'\n',encoding='utf-8')

def pix(im,poly,allowed):
 m=Image.new('1',(160,160));ImageDraw.Draw(m).polygon(poly,fill=1)
 a=np.asarray(im.convert('RGBA'));mask=np.array(m,dtype=bool)&(a[:,:,3]>127)
 allowed_idx=[i for i,n in enumerate(NAMES) if '.' in n and n.split('.')[0] in allowed]
 # sRGB-distance preserves the distinctive colors of the painted seed.
 dif=a[:,:,:3,None].astype(np.int32)-RGB[allowed_idx].T[None,None,:,:]
 near=np.array(allowed_idx,dtype=np.uint8)[np.argmin((dif*dif).sum(axis=2),axis=2)]
 return np.where(mask,near,0).astype(np.uint8)

def polyimage(poly, col, details=()):
 im=Image.new('L',(160,160));d=ImageDraw.Draw(im);d.polygon(poly,fill=I[col])
 for shape,points,color,width in details:
  getattr(d,shape)(points,fill=I[color],width=width) if shape=='line' else getattr(d,shape)(points,fill=I[color])
 return np.array(im,dtype=np.uint8)

def rotate(a,deg,center):
 return np.array(Image.fromarray(a).rotate(deg,resample=Image.Resampling.NEAREST,center=center),dtype=np.uint8)

def rotpt(pt,deg,center):
 ang=math.radians(deg);x,y=pt[0]-center[0],pt[1]-center[1]
 return [round(center[0]+x*math.cos(ang)+y*math.sin(ang)),round(center[1]-x*math.sin(ang)+y*math.cos(ang))]

def leg_pose(a,dx,pivot,bottom):
 # Bend the leg toward the ankle while keeping the shoe horizontal and intact.
 last=int(np.nonzero(a)[0].max()); start=pivot[1]
 lower=np.asarray(Image.fromarray(a[start:last+1,:]).resize((160,bottom-start+1),Image.Resampling.NEAREST))
 out=np.zeros_like(a);out[:start,:]=a[:start,:]
 for row in range(len(lower)):
  shift=round(dx*min(1,row/20))
  if shift>=0:out[start+row,shift:]=lower[row,:160-shift]
  else:out[start+row,:shift]=lower[row,-shift:]
 return out

def smooth(a):
 # Replace a colour surrounded by other colours with the local majority.
 b=a.copy()
 for _ in range(4):
  pad=np.pad(b,1);same=np.zeros(b.shape,dtype=np.uint8)
  for dy in range(3):
   for dx in range(3):
    if dx==1 and dy==1:continue
    same+=pad[dy:dy+160,dx:dx+160]==b
  isolated=np.where((b>1)&(same==0))
  if not len(isolated[0]):break
  for y,x in zip(*isolated):
   ns=pad[y:y+3,x:x+3].ravel();colors=ns[(ns>1)&(ns!=b[y,x])]
   if len(colors):b[y,x]=np.bincount(colors,minlength=len(NAMES)).argmax()
   elif 1 in ns:b[y,x]=1
 return b

def edge(a,join=None,floor=None):
 op=a>0;p=np.pad(op,1)
 e=op&~(p[:-2,1:-1]&p[2:,1:-1]&p[1:-1,:-2]&p[1:-1,2:])
 b=a.copy();b[e]=1
 if join is not None:
  x,y=join
  # Joint pixels are hidden under their parent; their edge uses the darkest material tone.
  in_join=np.zeros_like(op);in_join[max(y-2,0):y+3,max(x-2,0):x+3]=True
  b[e&in_join]=floor
 return b

# Every mask is drawn against the same 160x160 image and anchored at measured joints.
CONF={
 'goblin_archer':dict(short='archer',
  head=[(40,37),(78,35),(101,40),(109,48),(112,64),(101,65),(98,70),(85,72),(73,68),(65,62),(52,57),(39,42)],
  cap=[(42,15),(79,16),(110,34),(111,48),(101,47),(92,43),(83,43),(77,47),(73,62),(80,72),(69,77),(53,71),(54,59),(42,49)],
  torso=[(53,62),(75,60),(91,67),(96,82),(94,94),(98,111),(93,123),(78,129),(66,125),(54,122),(48,108),(47,85)],
  gear=[(24,48),(52,47),(61,63),(54,87),(41,91),(30,79)],
  near_arm=[(39,74),(61,72),(62,84),(54,99),(52,109),(38,111),(37,91)],
  near_hand=[(37,104),(54,104),(55,117),(45,121),(36,116)],
  far_arm=[(85,82),(96,83),(110,94),(114,101),(109,108),(96,105),(88,99)],
  far_hand=[(101,96),(114,97),(119,107),(110,114),(101,111)],
  leg=[(77,111),(93,111),(96,125),(93,136),(104,141),(108,149),(106,151),(78,151),(76,138)],
  equip=[(120,60),(135,61),(134,72),(128,78),(131,89),(126,98),(116,105),(110,116),(101,124),(88,126),(87,119),(98,114),(103,107),(113,96),(118,87),(117,77)],
  points={'head':(81,65),'eye':(94,50),'mouth':(92,63),'crown':(79,38),'nape':(61,59),'near_shoulder':(54,80),'near_wrist':(46,108),'far_shoulder':(90,89),'far_wrist':(109,104),'near_hip':(84,116),'far_hip':(77,116),'gear':(52,75),'grip':(109,104),'tip':(125,65),'fx':(125,65)},
  eye_box=(91,48,97,53),mouth_box=(88,61,96,66)),
 'goblin_sword':dict(short='sword',
  head=[(31,37),(59,36),(66,30),(90,30),(101,41),(105,54),(101,60),(98,63),(84,64),(69,59),(61,56),(47,54)],
  cap=[(48,24),(75,24),(86,30),(92,36),(81,39),(70,40),(63,43),(55,41),(49,39)],
  torso=[(43,62),(73,60),(87,68),(92,80),(93,98),(92,114),(87,126),(72,129),(58,126),(45,121),(41,104),(39,84)],
  gear=[(37,63),(61,58),(68,70),(60,83),(39,82),(32,75)],
  near_arm=[(30,69),(48,69),(51,83),(46,95),(44,110),(27,111),(24,93),(26,80)],
  near_hand=[(25,105),(43,106),(45,118),(37,122),(26,119),(23,112)],
  far_arm=[(83,81),(94,82),(105,93),(111,100),(106,108),(94,105),(86,99)],
  far_hand=[(96,98),(109,96),(115,104),(110,114),(99,116),(94,109)],
  leg=[(70,110),(88,109),(91,126),(89,135),(96,140),(99,149),(98,151),(70,151),(69,137)],
  equip=[(128,58),(135,59),(132,75),(121,88),(113,99),(108,103),(103,100),(100,97),(108,86),(116,74)],
  points={'head':(78,62),'eye':(86,49),'mouth':(85,59),'crown':(75,36),'nape':(59,56),'near_shoulder':(41,77),'near_wrist':(34,108),'far_shoulder':(89,88),'far_wrist':(104,103),'near_hip':(78,115),'far_hip':(71,115),'gear':(47,71),'grip':(104,102),'tip':(132,61),'fx':(128,68)},
  eye_box=(83,47,90,52),mouth_box=(81,57,90,62)),
 'goblin_shield':dict(short='shield',
  head=[(50,38),(69,34),(91,36),(108,40),(115,52),(113,62),(103,64),(98,69),(84,68),(72,64),(61,57),(51,49)],
  cap=[(32,14),(74,14),(84,22),(96,24),(105,31),(111,43),(109,49),(99,45),(89,43),(82,47),(80,65),(73,67),(69,51),(57,45),(52,40)],
  torso=[(57,62),(78,60),(95,66),(100,81),(100,100),(98,116),(92,126),(76,129),(63,125),(56,114),(52,94)],
  gear=[(53,61),(71,56),(92,65),(98,75),(84,78),(69,74),(56,76)],
  near_arm=[(60,77),(78,75),(81,87),(74,102),(67,109),(56,103),(56,90)],
  near_hand=[(58,94),(72,94),(74,107),(67,113),(57,107)],
  far_arm=[(91,82),(102,83),(113,96),(117,104),(111,111),(99,106),(92,99)],
  far_hand=[(103,99),(115,99),(120,107),(116,116),(104,116),(99,109)],
  leg=[(80,111),(96,111),(99,126),(96,136),(106,141),(111,149),(110,151),(80,151),(78,138)],
  equip=[(107,104),(114,94),(124,81),(133,75),(142,78),(145,84),(141,92),(130,99),(120,108),(115,116),(106,120),(101,116)],
  shield=[(37,65),(52,65),(64,71),(73,81),(77,93),(77,110),(72,123),(64,131),(54,136),(38,137),(27,133),(19,125),(16,114),(16,94),(19,82),(27,71)],
  points={'head':(87,65),'eye':(98,50),'mouth':(97,63),'crown':(84,37),'nape':(68,58),'near_shoulder':(72,82),'near_wrist':(66,103),'far_shoulder':(98,88),'far_wrist':(110,105),'near_hip':(87,116),'far_hip':(80,116),'gear':(69,70),'grip':(110,105),'tip':(140,80),'fx':(76,100),'shield_grip':(66,103)},
  eye_box=(95,48,102,53),mouth_box=(93,61,101,66)),
}


def create(char,c):
 d=HERE/char; seed=Image.open(d/'seed/idle.png').convert('RGBA'); p=c['points']
 parts={}; order=[]
 def add(name, parent,attach,ref,allowed,base,*,kind='body'):
  parts[name]={'parent':parent,'attach':attach,'ref':tuple(ref),'allowed':allowed,'poses':{'stand':base},'anchors':{'stand':{}},'kind':kind}
  order.append(name)
 def extract(which,allowed):return pix(seed,c[which],allowed)
 add('back_gear','torso','gear',p['gear'],['leather','cloth','steel','ivory'],extract('gear',['leather','cloth','steel','ivory']))
 add('arm_far','torso','far_shoulder',p['far_shoulder'],['skin','leather','cloth','steel'],extract('far_arm',['skin','leather','cloth','steel']))
 add('hand_far','arm_far','wrist',p['far_wrist'],['skin','leather','steel'],extract('far_hand',['skin','leather','steel']))
 leg=extract('leg',['leather','cloth','steel'])
 add('leg_far','torso','far_hip',p['near_hip'],['leather','cloth','steel'],leg)
 add('leg_near','torso','near_hip',p['near_hip'],['leather','cloth','steel'],leg)
 add('torso',None,None,(0,0),['skin','leather','cloth','steel','ivory'],extract('torso',['skin','leather','cloth','steel','ivory']))
 add('head','torso','head',p['head'],['skin','leather','ivory'],extract('head',['skin','leather','ivory']))
 # A small, shared pale-green cluster catches light on each nose.
 hx,hy=p['eye'][0]+9,p['eye'][1]+3
 parts['head']['poses']['stand'][hy:hy+2,hx:hx+2]=I['skin.3']
 # The facial patches cover the painted original in both eye variants.
 for name,box,anchor in [('eye',c['eye_box'],p['eye']),('mouth',c['mouth_box'],p['mouth'])]:
  x0,y0,x1,y1=box
  a=np.zeros((160,160),np.uint8);a[y0:y1+1,x0:x1+1]=I['skin.1']
  if name=='eye':
   a[y0+1:y0+3,x0+1:x1]=1;a[y0+2:y0+4,x0+2:x0+5]=I['ivory.2'];a[y0+2:y0+4,x1-2:x1]=1
  else:
   a[y0+1:y0+3,x0+1:x1]=1;a[y0+1:y0+3,x1-3:x1-1]=I['ivory.1']
  add(name,'head',name,anchor,['skin','ivory'],a)
  if name=='eye':
   b=a.copy();b[y0+1:y1,x0+1:x1]=I['skin.1'];b[y0+2:y0+4,x0+1:x1]=1
   parts[name]['poses']={'open':a,'closed':b};parts[name]['anchors']={'open':{},'closed':{}}
 cap='hood' if char.endswith('archer') else 'hair' if char.endswith('sword') else 'helmet'
 allowed=['leather','cloth','steel','ivory']
 cover=extract('cap',allowed)
 for box in [c['eye_box'],c['mouth_box']]:
  x0,y0,x1,y1=box;cover[y0:y1+1,x0:x1+1]=0
 add(cap,'head','crown',p['crown'],allowed,cover)
 if char.endswith('archer'):parts['hood']['poses']['stand'][36,83:85]=I['cloth.2']
 if char.endswith('sword'):
  parts['torso']['poses']['stand'][73,74:76]=I['cloth.2']
  parts['torso']['poses']['stand'][74,71:73]=I['cloth.1']
  parts['hair']['poses']['stand'][36,66:68]=I['leather.3']
 add('arm_near','torso','near_shoulder',p['near_shoulder'],['skin','leather','cloth','steel'],extract('near_arm',['skin','leather','cloth','steel']))
 add('hand_near','arm_near','wrist',p['near_wrist'],['skin','leather','steel'],extract('near_hand',['skin','leather','steel']))
 weapon='bow' if char.endswith('archer') else 'sword' if char.endswith('sword') else 'club'
 add(weapon,'hand_far','grip',p['grip'],['leather','steel','ivory'],extract('equip',['leather','steel','ivory']),kind='equip')
 if char.endswith('archer'):
  x,y=p['near_wrist'];a=Image.new('L',(160,160));dr=ImageDraw.Draw(a)
  dr.line((x,y,x+31,y),fill=I['ivory.1'],width=3)
  dr.polygon([(x+31,y-3),(x+37,y),(x+31,y+3)],fill=I['steel.2'])
  dr.polygon([(x+1,y),(x-4,y-4),(x+5,y-2)],fill=I['ivory.2'])
  dr.polygon([(x+1,y+1),(x-4,y+5),(x+5,y+3)],fill=I['ivory.2'])
  add('arrow','hand_near','grip',p['near_wrist'],['steel','ivory'],np.array(a),kind='equip')
 if char.endswith('shield'):
  add('shield','hand_near','grip',p['shield_grip'],['leather','steel','ivory'],extract('shield',['leather','steel','ivory']),kind='equip')
 fx='fx_arrow' if char.endswith('archer') else 'fx_slash' if char.endswith('sword') else 'fx_impact'
 fxparent='shield' if char.endswith('shield') else weapon
 fxpoint=p['fx']
 a=np.zeros((160,160),np.uint8); im=Image.fromarray(a);dr=ImageDraw.Draw(im)
 x,y=fxpoint
 if fx=='fx_arrow':
  dr.line((x,y,x+22,y),fill=I['ivory.1'],width=2);dr.polygon([(x+22,y-3),(x+28,y),(x+22,y+3)],fill=I['steel.2'])
  dr.line((x,y,x-5,y-4),fill=I['ivory.2'],width=2);dr.line((x,y+1,x-5,y+4),fill=I['ivory.2'],width=2)
 elif fx=='fx_slash':
  dr.arc((x-24,y-16,x+15,y+18),280,70,fill=I['ivory.2'],width=3)
  dr.arc((x-19,y-12,x+11,y+14),285,65,fill=I['steel.2'],width=2);dr.rectangle((x-1,y-1,x+2,y+2),fill=I['ivory.2'])
 else:
  dr.polygon([(x,y),(x+8,y-3),(x+13,y-10),(x+12,y-3),(x+20,y),(x+11,y+3),(x+13,y+10),(x+7,y+4)],fill=I['ivory.2'])
  dr.line((x+3,y,x+13,y),fill=I['steel.1'],width=2)
 add(fx,fxparent,'fx',fxpoint,['steel','ivory'],np.array(im),kind='fx')

 # Anchors are measured in the same seed coordinate system as their original pixels.
 parts['torso']['anchors']['stand']={k:p[k] for k in ['head','gear','near_shoulder','far_shoulder','near_hip','far_hip']}
 parts['head']['anchors']['stand']={k:p[k] for k in ['eye','mouth','crown','nape']}
 for name,shoulder,wrist in [('arm_near','near_shoulder','near_wrist'),('arm_far','far_shoulder','far_wrist')]:
  parts[name]['anchors']['stand']={'wrist':p[wrist]}
  for pose,ang in [('forward',20),('back',-20),('wind',-50),('strike',48),('follow',-55)]:
   if name=='arm_far' and char.endswith('sword'):ang={'wind':50,'strike':-35}.get(pose,ang)
   if name=='arm_near' and char.endswith('shield') and pose=='back':ang=5
   parts[name]['poses'][pose]=rotate(parts[name]['poses']['stand'],ang,p[shoulder])
   parts[name]['anchors'][pose]={'wrist':rotpt(p[wrist],ang,p[shoulder])}
 for name,ref in [('hand_near','near_wrist'),('hand_far','far_wrist')]:
  parts[name]['anchors']['stand']={'grip':p[ref]}
  # Rotation keeps the wrist and grip together; arm anchors move the full hand.
  for pose,ang in [('forward',20),('back',-20),('wind',-50),('strike',48),('follow',-55)]:
   if name=='hand_far' and char.endswith('sword'):ang={'wind':50,'strike':-35}.get(pose,ang)
   if name=='hand_near' and char.endswith('shield') and pose=='back':ang=5
   parts[name]['poses'][pose]=rotate(parts[name]['poses']['stand'],ang,p[ref]);parts[name]['anchors'][pose]={'grip':p[ref]}
 for name,dx in [('reach',18),('plant',9),('push',-1),('back',-18),('recede',-9),('trail',-9),('pass',-8),('swing',9)]:
  bottom=144 if name=='pass' else 145 if name=='swing' else 147 if name=='trail' else 150
  parts['leg_near']['poses'][name]=leg_pose(leg,dx,p['near_hip'],bottom)
  parts['leg_near']['anchors'][name]={}
  parts['leg_far']['poses'][name]=parts['leg_near']['poses'][name]
  parts['leg_far']['anchors'][name]={}
 # Weapon rotates rigidly with the holding hand.
 for name in [weapon]:
  parts[name]['anchors']['stand']={'fx':p['fx']}
  for pose,ang in [('forward',20),('back',-20),('wind',-50),('strike',48),('follow',-55)]:
   if char.endswith('sword'):ang={'wind':50,'strike':-35}.get(pose,ang)
   parts[name]['poses'][pose]=rotate(parts[name]['poses']['stand'],ang,p['grip'])
   parts[name]['anchors'][pose]={'fx':rotpt(p['fx'],ang,p['grip'])}
 if 'shield' in parts:parts['shield']['anchors']['stand']={'fx':p['fx']}

 # Archer draws the free hand back to the cheek; the sleeve remains on the arm.
 if char.endswith('archer'):
  sh=p['near_shoulder']; wrist=(88,61)
  a=polyimage([(sh[0]-5,sh[1]-4),(sh[0]+5,sh[1]-5),(71,71),(84,58),(91,61),(76,78),(61,87),(sh[0]-5,sh[1]+5)],'leather.1',[
   ('polygon',[(58,77),(69,70),(74,73),(63,83)],'skin.1',1),
   ('line',[(65,78),(84,62)],'leather.2',3)])
  parts['arm_near']['poses']['draw']=a;parts['arm_near']['anchors']['draw']={'wrist':list(wrist)}
  # The hand is positioned by the draw arm's wrist anchor.
  parts['hand_near']['poses']['draw']=rotate(parts['hand_near']['poses']['stand'],-18,p['near_wrist'])
  parts['hand_near']['anchors']['draw']={'grip':p['near_wrist']}
  b=parts['bow']['poses']['stand'].copy();im=Image.fromarray(b);dr=ImageDraw.Draw(im)
  dr.line([(124,65),(88,61),(96,121)],fill=I['ivory.0'],width=1)
  parts['bow']['poses']['draw']=np.array(im);parts['bow']['anchors']['draw']={'fx':p['fx']}

 # Keep only genuinely used variants; this also makes one_variant rules truthful.
 idle_ms=[250,250,250,150]
 walk_leg=[('reach','back'),('plant','trail'),('push','pass'),('recede','swing'),('back','reach'),('trail','plant'),('pass','push'),('swing','recede')]
 arm_near_walk=['back','back','stand','forward','forward','forward','stand','back']
 arm_far_walk=['forward','forward','stand','back','back','back','stand','forward']
 if char.endswith('archer'):
  attack=[({},180,'anticipation'),({'arm_near':'draw','hand_near':'draw','bow':'draw'},210,'draw to cheek'),({'arm_near':'draw','hand_near':'draw','bow':'draw'},240,'hold'),({'arm_near':'stand','hand_near':'stand'},80,'loose arrow'),({'arm_near':'forward','hand_near':'forward'},130,'follow-through'),({},220,'recover')]
 elif char.endswith('sword'):
  attack=[({},170,'anticipation'),({'arm_far':'wind','hand_far':'wind','sword':'wind'},210,'raise back'),({'arm_far':'strike','hand_far':'strike','sword':'strike'},80,'slash'),({'arm_far':'follow','hand_far':'follow','sword':'follow'},120,'follow-through'),({'arm_far':'back','hand_far':'back','sword':'back'},160,'recovery'),({},220,'settle')]
 else:
  attack=[({},180,'brace'),({'arm_near':'back','hand_near':'back','leg_near':'plant'},180,'step'),({'arm_near':'strike','hand_near':'strike','leg_near':'reach'},80,'shield bash'),({'arm_near':'forward','hand_near':'forward','leg_near':'plant'},130,'follow-through'),({'arm_near':'back','hand_near':'back'},160,'recover'),({},220,'settle')]
 frames={}
 for tag in ('idle','walk','attack'):
  n={'idle':4,'walk':8,'attack':len(attack)}[tag];fs=[]
  for i in range(n):
   variants={name:('open' if name=='eye' else 'stand') for name in parts if parts[name]['kind']!='fx' and name!='arrow'}
   bob=0;step=0;ms=idle_ms[i] if tag=='idle' else 100
   note=''
   if tag=='idle':
    bob=2 if i in (1,2) else 0
    if i==3:variants['eye']='closed'
    note=['rest','breath down','breath down','blink'][i]
   if tag=='walk':
    variants['leg_near'],variants['leg_far']=walk_leg[i]
    for n0,v in [('arm_near',arm_near_walk[i]),('hand_near',arm_near_walk[i]),('arm_far',arm_far_walk[i]),('hand_far',arm_far_walk[i]),(weapon,arm_far_walk[i])]:variants[n0]=v
    bob=[0,2,1,0,0,2,1,0][i]
    note=['near contact','down','passing','up','far contact','down','passing','up'][i]
   if tag=='attack':
    extra,ms,note=attack[i];variants.update(extra)
    if char.endswith('archer') and i in (1,2):variants['arrow']='stand'
    if (fx=='fx_arrow' and i==3) or (fx!='fx_arrow' and i==2):variants[fx]='stand'
    if char.endswith('shield') and i in (1,2,3):step=[0,2,5,3][i]
   fs.append({'label':f'{tag}:{i+1}','ms':ms,'note':note,'variants':variants,'bob':bob,'step':step})
  frames[tag]=fs
 used={name:set() for name in parts}
 for fs in frames.values():
  for fr in fs:
   for name,pose in fr['variants'].items():used[name].add(pose)
 for name in parts:
  parts[name]['poses']={k:v for k,v in parts[name]['poses'].items() if k in used[name]}
  parts[name]['anchors']={k:v for k,v in parts[name]['anchors'].items() if k in used[name]}

 # Use a tight common tile per part, expanded to contain every motion variant.
 for name,z in parts.items():
  if name=='leg_far':continue
  allmask=np.zeros((160,160),bool)
  for a in z['poses'].values():allmask|=a>0
  yy,xx=np.where(allmask)
  if not len(xx):raise ValueError(f'empty {char} {name}')
  rx,ry=z['ref']; lo_x=max(0,min(int(xx.min())-2,rx-3));lo_y=max(0,min(int(yy.min())-2,ry-3))
  hi_x=min(159,max(int(xx.max())+2,rx+3));hi_y=min(159,max(int(yy.max())+2,ry+3))
  # Anchors must be in the tile even if visually outside its mask.
  for anchors in z['anchors'].values():
   for ax,ay in anchors.values():lo_x=min(lo_x,max(0,ax-1));lo_y=min(lo_y,max(0,ay-1));hi_x=max(hi_x,min(159,ax+1));hi_y=max(hi_y,min(159,ay+1))
  z['box']=(lo_x,lo_y,hi_x+1,hi_y+1)
 parts['leg_far']['box']=parts['leg_near']['box']

 # Parent-relative positions. The idle breath keeps both legs fixed against the floor.
 def placement(fr):
  result={};todo=set(fr['variants'])
  while todo:
   progress=False
   for name in list(todo):
    z=parts[name];parent=z['parent'];pose=fr['variants'][name]
    if parent is not None and parent not in result:continue
    x0,y0,_,_=z['box'];rx,ry=z['ref'];ref=[rx-x0,ry-y0]
    if parent is None:pos=[x0+fr['step'],y0+fr['bob']];q={'part':name,'variant':pose,'at':pos,'z':0,'pos':pos}
    else:
     pp=parts[parent];pa=fr['variants'][parent];px,py,_,_=pp['box'];anc=pp['anchors'][pa][z['attach']]
     off=[0,-fr['bob']] if name in ('leg_far','leg_near') else [0,0]
     pos=[result[parent]['pos'][0]+anc[0]-px-ref[0]+off[0],result[parent]['pos'][1]+anc[1]-py-ref[1]+off[1]]
     q={'part':name,'variant':pose,'anchor':f'{parent}.{z["attach"]}','offset':off,'z':0,'pos':pos}
    result[name]=q;todo.remove(name);progress=True
   if not progress:raise ValueError(f'cycle {todo}')
  return [result[name] for name in order if name in result]
 for tag,fs in frames.items():
  save(d/'motions'/f'{tag}.json',{'tag':tag,'frames':[{'label':fr['label'],'ms':fr['ms'],'note':fr['note'],'parts':placement(fr)} for fr in fs]})

 layers=[];allowed={}
 for ix,name in enumerate(order):
  z=parts[name];x0,y0,x1,y1=z['box'];base='open' if name=='eye' else 'stand'
  allowed[name]=z['allowed'];variants=list(z['poses'])
  layers.append({'layer':ix,'part':name,'tile_size':[x1-x0,y1-y0],'parent':z['parent'],'attach':z['attach'],'slack':3,'base_variant':base,'budget':{'dw':[-40,40],'dh':[-40,40],'dpx':[-600,600]},'kind':z['kind'],'variants':variants})
 rules=[{'type':'one_variant','parts':[n for n in order if len(parts[n]['poses'])==1]},
        {'type':'variants','part':'eye','allow':['open','closed']},
        {'type':'inside','part':'eye','of':'head'},{'type':'inside','part':'mouth','of':'head'},
        {'type':'not_cover','part':cap,'target':'eye'},{'type':'not_cover','part':cap,'target':'mouth'},
        {'type':'hang','part':'hand_near','of':'arm_near','target':'torso','max_dx':7,'tags':['idle','walk']}]
 rules += [{'type':'above','part':b,'target':a} for i,a in enumerate(order) for b in order[i+1:]]
 colors={'outline':OUTLINE,'ramps':RAMPS,'material_order':list(RAMPS),'parts':allowed,'grey_ramps':['steel'],'fx_parts':[fx]}
 save(d/f'{char}.colors.json',colors)
 P={'char':char,'canvas':[160,160],'ground_y':150,'base_tag':'idle','airborne_tags':[],'facing':'right','palette':'palettes/goblins.gpl','colors':f'goblins/{char}/{char}.colors.json','symbols':SYMBOLS,'groups':{},'rules':rules,'layers':layers}
 save(d/'parts/parts.json',P)
 # Stubs are initially populated by the project's seed_rows.py tool.
 for name,z in parts.items():
  for pose in z['poses']:
   x0,y0,x1,y1=z['box'];ref=[z['ref'][0]-x0,z['ref'][1]-y0]
   anchors={k:[v[0]-x0,v[1]-y0] for k,v in z['anchors'][pose].items()}
   V={'part':name,'variant':pose,'tile_size':[x1-x0,y1-y0],'ref':ref,'anchors':anchors,'open_region':[],'ramps':z['allowed'],'rows':None}
   if name=='leg_far':
    V.pop('rows');V['from']=f'leg_near.{pose}'
    V['remap']=[{'from':f'{r}.{i}','to':f'{r}.{i-1}'} for r in z['allowed'] for i in range(1,len(RAMPS[r]))]
   save(d/'parts'/f'{name}.{pose}.json',V)
 for i in range(1,9):shutil.copyfile(d/'seed/idle.png',d/f'seed/walk-{i}.png')
 P['colors']=f'{char}/{char}.colors.json';save(d/'parts/parts.json',P)
 subprocess.run([sys.executable,str(ROOT.parent.parent/'tools/partrig/scripts/seed_rows.py'),str(d),str(d/'seed')],check=True,stdout=subprocess.DEVNULL)
 P['colors']=f'goblins/{char}/{char}.colors.json';save(d/'parts/parts.json',P)
 # Refine the rough seed rows with hand-defined masks, hidden joints and pose-specific silhouettes.
 for name,z in parts.items():
  if name=='leg_far':continue
  for pose,a in z['poses'].items():
   x0,y0,x1,y1=z['box']; f=d/'parts'/f'{name}.{pose}.json'; V=json.loads(f.read_text())
   if name in ('eye','mouth'):
    V['open_region']=[[0,0,x1-x0,y1-y0]]
   elif z['kind']!='fx':
    ref=z['ref']; V['open_region']=[[max(0,ref[0]-x0-2),max(0,ref[1]-y0-2),5,5]] if z['parent'] else []
    a=smooth(edge(smooth(a),ref if z['parent'] else None,I[z['allowed'][0]+'.0']))
   V['rows']=[''.join(S[int(v)] for v in row) for row in a[y0:y1,x0:x1]]
   save(f,V)
 print(char,'parts',len(parts),'variants',sum(len(z['poses']) for z in parts.values()))

if __name__=='__main__':
 palette()
 for ch,c in CONF.items():create(ch,c)
