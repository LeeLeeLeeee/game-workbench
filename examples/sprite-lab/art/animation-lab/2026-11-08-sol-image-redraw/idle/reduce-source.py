"""Raster-derived underpainting. Fixed isotropic scale; no rigs, polygons, or old cutouts.
Only creates the selected cut so representative review precedes other keypose work.
"""
from pathlib import Path
from PIL import Image
import numpy as np
import json, hashlib, sys
D=Path(__file__).resolve().parent
SOURCE=D.parent/'references/idle-v1.png'
PALETTE=json.loads((D/'request.json').read_text())['source']['palette']
COLORS=np.array([tuple(bytes.fromhex(s[1:])) for s in PALETTE],dtype=float)
RECTS=[(0,0,670,586),(670,0,671,586),(0,586,670,587),(670,586,671,587)]
SCALE=7.75
# Source floor/heel layout correction only, in source pixels, never bbox normalization.
TRANSLATIONS=[(0,0),(30,0),(-1,-1),(30,-1)]
OFFSET=(6.4,14.2)
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def crop_sources():
 im=Image.open(SOURCE).convert('RGBA');(D/'source-crops').mkdir(exist_ok=True)
 records=[]
 for i,(x,y,w,h) in enumerate(RECTS):
  f=D/f'source-crops/cut-{i+1}.png';im.crop((x,y,x+w,y+h)).save(f)
  records.append({'cut':i+1,'rectangle':{'x':x,'y':y,'width':w,'height':h},'sha256':sha(f),'sourcePixelTranslation':TRANSLATIONS[i]})
 (D/'source-crops.json').write_text(json.dumps({'source':str(SOURCE),'sha256':sha(SOURCE),'size':list(im.size),'cuts':records,'commonReductionFactor':SCALE,'targetOffset':OFFSET,'method':'central-window median over opaque source pixels; binary coverage; nearest request palette; Aseprite pixel cleanup follows'},indent=2))
def reduce(i):
 a=np.array(Image.open(D/f'source-crops/cut-{i+1}.png').convert('RGBA'))
 out=np.zeros((84,96,4),dtype=np.uint8)
 tx,ty=TRANSLATIONS[i]
 # Central sampling avoids low-alpha fringes and blended boundaries without blurring planes.
 for y in range(84):
  for x in range(96):
   sx=(x+.5-OFFSET[0])*SCALE-tx;sy=(y+.5-OFFSET[1])*SCALE-ty
   half=SCALE*.36
   x0=max(0,round(sx-half));x1=min(a.shape[1],round(sx+half));y0=max(0,round(sy-half));y1=min(a.shape[0],round(sy+half))
   if x1<=x0 or y1<=y0:continue
   block=a[y0:y1,x0:x1];mask=block[:,:,3]>128
   if mask.mean()<.5:continue
   rgb=np.median(block[:,:,:3][mask],axis=0)
   k=((COLORS-rgb)**2).sum(1).argmin()
   out[y,x,:3]=COLORS[k];out[y,x,3]=255
 f=D/f'before/cut-{i+1}.png';f.parent.mkdir(exist_ok=True);Image.fromarray(out).save(f)
 return out
if __name__=='__main__':
 crop_sources()
 i=int(sys.argv[1])-1
 out=reduce(i)
 im=Image.fromarray(out)
 for bg in ['dark','light']:
  b=Image.new('RGBA',im.size,'#24232b' if bg=='dark' else '#dedbd1');b.alpha_composite(im);b.resize((768,672),Image.Resampling.NEAREST).save(D/f'before/cut-{i+1}-8x-{bg}.png')
 print('cut',i+1,'bbox',im.getbbox())
