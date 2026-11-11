"""Exact lossless cuts + shared-scale source-derived reduction, not original hand drawing."""
from pathlib import Path
import hashlib,json
import numpy as np
from PIL import Image,ImageDraw
D=Path(__file__).resolve().parent
ROOT=D.parent
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
S=Image.open(ROOT/'references/walk-v1.png').convert('RGBA')
P=np.array([tuple(bytes.fromhex(c[1:])) for c in json.loads((D/'request.json').read_text())['source']['palette']],dtype=np.int32)
rects=[(0,0,670,586),(670,0,671,586),(0,586,670,587),(670,586,671,587)]
(D/'source-crops').mkdir(exist_ok=True)
(D/'underlays').mkdir(exist_ok=True)
meta={'source':str(ROOT/'references/walk-v1.png'),'sha256':sha(ROOT/'references/walk-v1.png'),'sourceSize':list(S.size),'rectConvention':'x,y,width,height; half-open','commonSourcePixelsPerLogicalPixel':7.75,'floorLogicalY':81,'cuts':[]}
# X origins align spine/hip rather than independently centered bounding boxes.
# Source sheet offsets differ. Uniform scale for every output; no bbox stretch.
origins=[(-42.5,-124.75),(-103.5,-124.75),(-44.5,-130.75),(-99.5,-130.75)]
for i,((x,y,w,h),(ox,oy)) in enumerate(zip(rects,origins),1):
 cut=S.crop((x,y,x+w,y+h)); fn=D/f'source-crops/cut-{i}.png';cut.save(fn)
 a=np.array(cut); mask=a[:,:,3]>=128
 yy,xx=np.where(mask); print(i,'bbox128', [int(xx.min()),int(yy.min()),int(xx.max()+1),int(yy.max()+1)])
 out=np.zeros((84,96,4),dtype=np.uint8)
 # Vote among original source colors mapped to request palette. Ignore antialias fringes.
 rgb=a[:,:,:3].astype(np.int32)
 ix=np.argmin(np.sum((rgb[:,:,None,:]-P[None,None,:,:])**2,axis=3),axis=2)
 for Y in range(84):
  for X in range(96):
   l,t=int(round(ox+X*7.75)),int(round(oy+Y*7.75));r,b=int(round(ox+(X+1)*7.75)),int(round(oy+(Y+1)*7.75))
   if l<0 or t<0 or r>w or b>h:continue
   v=a[t:b,l:r,3]; valid=v>=128
   if valid.mean()<.48:continue
   votes=np.bincount(ix[t:b,l:r][valid],weights=v[valid]/255,minlength=len(P))
   out[Y,X,:3]=P[votes.argmax()];out[Y,X,3]=255
 Image.fromarray(out).save(D/f'underlays/cut-{i}-reduced.png')
 meta['cuts'].append({'index':i,'rect':[x,y,w,h],'sha256':sha(fn),'sourceOriginForLogical00':[ox,oy],'scale':1/7.75,'alphaMaskThreshold':128,'occupiedAreaThreshold':.48})
(D/'source-crops.json').write_text(json.dumps(meta,indent=2)+'\n')
# Review panels do not alter source art.
panel=Image.new('RGB',(800,700),(44,43,47))
for i in range(1,5):
 im=Image.open(D/f'source-crops/cut-{i}.png');im.thumbnail((390,330))
 panel.paste(im,((i-1)%2*400,(i-1)//2*350),im)
panel.save(D/'source-crops-overview.png')
orig=Image.open(ROOT/'shared/original.png');bg=Image.new('RGBA',orig.size,(205,204,198,255));bg.alpha_composite(orig);bg.resize((768,672),Image.Resampling.NEAREST).convert('RGB').save(D/'original-8x-review.png')
# reduced cut review 8x
im=Image.open(D/'underlays/cut-2-reduced.png');bg=Image.new('RGBA',im.size,(205,204,198,255));bg.alpha_composite(im);bg.resize((768,672),Image.Resampling.NEAREST).convert('RGB').save(D/'representative-before-8x.png')
