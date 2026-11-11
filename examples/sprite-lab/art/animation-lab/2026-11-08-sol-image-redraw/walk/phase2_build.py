"""Temporary source-raster selections and nonrigid inbetween underlays.
No polygon filling, crossfade, rig, or generated mannequin. Pixel cleanup follows in Lua.
"""
from pathlib import Path
from PIL import Image,ImageDraw
import numpy as np,json,hashlib
D=Path(__file__).resolve().parent
P=json.loads((D/'request.json').read_text())['source']['palette']
KEYS=[np.array(Image.open(D/f'key-{i}-after.png').convert('RGBA')) for i in range(1,5)]
# Source pixel landmarks inspected against phase2-coordinate-study.png.
LAND=[
 {'hip':(53,54),'frontknee':(60,65),'fronthock':(66,75),'frontpaw':(73,79),'backknee':(46,67),'backhock':(34,75),'backpaw':(38,79),'hand':(73,54),'elbow':(64,49),'rearhand':(43,51),'rearelbow':(39,45)},
 {'hip':(53,54),'frontknee':(62,58),'fronthock':(60,66),'frontpaw':(64,70),'backknee':(49,66),'backhock':(44,76),'backpaw':(49,79),'hand':(73,48),'elbow':(65,45),'rearhand':(43,47),'rearelbow':(40,43)},
 {'hip':(53,53),'frontknee':(62,64),'fronthock':(68,75),'frontpaw':(75,79),'backknee':(44,67),'backhock':(32,75),'backpaw':(35,79),'hand':(73,48),'elbow':(64,45),'rearhand':(44,48),'rearelbow':(41,43)},
 {'hip':(53,54),'frontknee':(61,58),'fronthock':(60,67),'frontpaw':(63,72),'backknee':(48,67),'backhock':(44,76),'backpaw':(49,79),'hand':(73,50),'elbow':(65,46),'rearhand':(44,48),'rearelbow':(40,44)}]

def phi(r):return r*r*np.log(r+1e-8)
def warp(im,src,dst):
 # Inverse thin-plate interpolation: sample existing color clusters, binary alpha.
 src=np.array(src,float);dst=np.array(dst,float);n=len(src)
 K=phi(np.linalg.norm(dst[:,None,:]-dst[None,:,:],axis=2));Q=np.c_[np.ones(n),dst]
 M=np.block([[K+np.eye(n)*.001,Q],[Q.T,np.zeros((3,3))]])
 coef=np.linalg.solve(M,np.r_[src,np.zeros((3,2))])
 y,x=np.mgrid[:84,:96];grid=np.c_[x.ravel(),y.ravel()]
 R=np.c_[phi(np.linalg.norm(grid[:,None,:]-dst[None,:,:],axis=2)),np.ones(len(grid)),grid]
 uv=np.rint(R@coef).astype(int);good=(uv[:,0]>=0)&(uv[:,0]<96)&(uv[:,1]>=0)&(uv[:,1]<84)
 out=np.zeros((84*96,4),np.uint8);out[good]=im[uv[good,1],uv[good,0]]
 return out.reshape(84,96,4)
def mask_parts(i):
 a=KEYS[i];y,x=np.mgrid[:84,:96];part=np.zeros((84,96),int)
 # Raster row selections. Their contours come solely from opaque source artwork.
 part[(y>=40)&(x<47)&(y<53)]=1 # bent arm
 part[(y>=42)&(x>=62)&(y<60)]=2 # extended arm, excludes chest
 tail=(y>=51)&(y<=67)&(x<np.interp(y,[51,59,63,66,67],[44,44,39,34,31]))
 part[tail]=3 # tail; excludes the source rear leg below tail
 part[(y>=54)&(part!=3)]=4 # rear leg
 if i in (0,2):
  boundary=np.interp(y,[54,59,64,69,74,83],[55,53,55,60,63,65])
 else:boundary=np.interp(y,[54,60,64,69,74,83],[56,56,56,57,60,65])
 part[(y>=54)&(x>=boundary)&(part!=3)]=5
 # Preserve wrist beyond pelvis rows.
 part[(y>=50)&(y<60)&(x>=68)]=2
 return [np.where((part==p)[...,None],a,0).astype(np.uint8) for p in range(6)]

def controls_leg(L,which,target,dy):
 h=np.array(L['hip']);k=np.array(L[which+'knee']);q=np.array(L[which+'hock']);f=np.array(L[which+'paw'])
 th,tk,tq,tf=map(np.array,[h+(0,dy),*target])
 src=[];dst=[]
 for s,t,w in [(h,th,4),(k,tk,4),(q,tq,2),(f,tf,3)]:
  for off in [(-w,0),(w,0),(0,-1),(0,1)]:src.append(s+off);dst.append(t+off)
 # All toe/sole samples maintain their rigid local pixel offsets, not stretched paws.
 for off in [(-4,2),(4,2),(-4,-2),(4,-2)]:src.append(f+off);dst.append(tf+off)
 return src,dst
JOBS=[
 {'frame':2,'key':1,'role':'down-near-support','dy':1,'front':[(58,66),(55,75),(61,79)],'back':[(46,66),(39,72),(44,75)],'hand':(71,52),'elbow':(63,49),'rearhand':(45,51),'rearelbow':(40,46)},
 {'frame':4,'key':2,'role':'up-near-toe-off-far-forward','dy':-1,'front':[(64,61),(66,70),(72,75)],'back':[(46,67),(37,76),(42,79)],'hand':(72,47),'elbow':(64,44),'rearhand':(43,47),'rearelbow':(40,42)},
 {'frame':6,'key':3,'role':'down-far-support','dy':1,'front':[(59,66),(56,75),(62,79)],'back':[(46,66),(37,71),(42,75)],'hand':(74,50),'elbow':(65,47),'rearhand':(42,50),'rearelbow':(39,45)},
 {'frame':8,'key':4,'role':'up-far-toe-off-near-forward','dy':-1,'front':[(63,62),(65,71),(70,77)],'back':[(45,67),(36,76),(41,79)],'hand':(74,53),'elbow':(65,47),'rearhand':(43,50),'rearelbow':(39,44)}]
manifest=[]
for job in JOBS:
 i=job['key']-1;L=LAND[i];dy=job['dy'];pieces=mask_parts(i);out=np.zeros_like(KEYS[i]);render={}
 for part,im in enumerate(pieces):
  if part in (4,5):s,t=controls_leg(L,'front' if part==5 else 'back',job['front' if part==5 else 'back'],dy)
  elif part in (1,2):
   names=['rearelbow','rearhand'] if part==1 else ['elbow','hand'];s=[];t=[]
   anchor=(46,39) if part==1 else (61,40)
   for v,w in [(anchor,(anchor[0],anchor[1]+dy))]+[(L[n],job[n]) for n in names]:
    for off in [(-2,0),(2,0),(0,-2),(0,2)]:s.append(np.array(v)+off);t.append(np.array(w)+off)
  else:
   s=[(20,20),(75,20),(20,65),(75,65)];t=[(x,y+dy) for x,y in s]
  render[part]=warp(im,s,t)
 # Existing source's occlusion order; front near is 1st half, back near 2nd half.
 for part in ([4,1,3,0,5,2] if i<2 else [5,1,3,0,4,2]):
  im=render[part];m=im[:,:,3]>0;out[m]=im[m]
 out[[0,-1],:]=0;out[:,[0,-1]]=0
 path=f'inbetween-{job["frame"]}-underlay.png';Image.fromarray(out).save(D/path)
 manifest.append({**job,'source':'key-'+str(job['key'])+'-after.png','underlay':path,'method':'source-raster region sampling via inverse thin-plate landmark interpolation; no alpha blend; subsequent cel pixel cleanup'})
 # Selection audit proves raster provenance and records temporary selection, not a rig.
 audit=np.zeros_like(KEYS[i]);colors=[(200,200,200,255),(180,80,80,255),(80,180,80,255),(150,80,180,255),(80,80,180,255),(180,160,80,255)]
 for p,im in enumerate(pieces):audit[im[:,:,3]>0]=colors[p]
 Image.fromarray(audit).save(D/f'inbetween-{job["frame"]}-source-selection.png')
(D/'inbetween-underlays.json').write_text(json.dumps(manifest,indent=2)+'\n')
# Bare underlay strip for art inspection, not final.
can=Image.new('RGB',(1536,336),'#d5d2c7')
for n,j in enumerate(JOBS):
 im=Image.open(D/f'inbetween-{j["frame"]}-underlay.png').resize((384,336),Image.Resampling.NEAREST);can.paste(im,(n*384,0),im)
can.save(D/'inbetweens-before-cleanup.png')
