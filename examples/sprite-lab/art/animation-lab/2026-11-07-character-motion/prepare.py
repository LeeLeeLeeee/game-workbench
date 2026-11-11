"""Experiment-only common-grid extraction. Never fits individual sprite bounds."""
from pathlib import Path
import json, sys
import numpy as np
from PIL import Image
ROOT=Path(__file__).resolve().parent
REPO=ROOT.parents[4]
PYTHON='/Users/iyeonghyeon/.pyenv/shims/python3'
def isolate_grid_figures(im,cols,rows):
 """Keep crossing claws attached to their figure; never sample a neighboring figure."""
 alpha=np.array(im)[:,:,3]>=128
 labels=np.zeros(alpha.shape,dtype=np.int32)
 height,width=alpha.shape
 owners=[-1]
 for sy,sx in zip(*np.where(alpha)):
  if labels[sy,sx]:continue
  label=len(owners);labels[sy,sx]=label;stack=[(int(sx),int(sy))];votes=np.zeros(cols*rows,dtype=np.int32)
  while stack:
   x,y=stack.pop();votes[min(rows-1,int(y*rows/height))*cols+min(cols-1,int(x*cols/width))]+=1
   for yy in range(max(0,y-1),min(height,y+2)):
    for xx in range(max(0,x-1),min(width,x+2)):
     if alpha[yy,xx] and labels[yy,xx]==0:
      labels[yy,xx]=label;stack.append((xx,yy))
  owners.append(int(votes.argmax()))
 return np.array(owners)[labels]
def prepare(method,asset):
 d=ROOT/f'method-{method}'/asset
 im=Image.open(d/'raw-v1.png').convert('RGBA')
 cols,rows=4,(3 if method==2 else 6)
 cw,ch=im.width/cols,im.height/rows
 scale=.22 if method==2 else .28
 tx=(96-cw*scale)/2
 ty=10 if method==2 else (4 if asset=='zombie_sheet' else 9)
 exp=json.loads((ROOT/'experiment.json').read_text())
 palette=json.loads(Path(next(c['dir'] for c in exp['clips'] if c['asset']==asset)) .joinpath('request.json').read_text())['source']['palette']
 rgb=np.array([[int(h[i:i+2],16) for i in (1,3,5)] for h in palette],dtype=np.int32)
 frames=[]
 changes=0
 ownership=isolate_grid_figures(im,cols,rows) if method!=2 else None
 for n in range(cols*rows):
  x0,y0=(n%cols)*cw,(n//cols)*ch
  if ownership is not None:
   isolated=np.array(im);isolated[ownership!=n]=0
   fr=Image.fromarray(isolated).transform((96,84),Image.Transform.AFFINE,(1/scale,0,x0-tx/scale,0,1/scale,y0-ty/scale),resample=Image.Resampling.NEAREST)
  else:
   left,top=round(x0),round(y0)
   cell=im.crop((left,top,round(x0+cw),round(y0+ch)))
   fr=cell.transform((96,84),Image.Transform.AFFINE,(1/scale,0,x0-left-tx/scale,0,1/scale,y0-top-ty/scale),resample=Image.Resampling.NEAREST)
  ar=np.array(fr)
  mask=ar[:,:,3]>=128
  src=ar[:,:,:3].astype(np.int32)
  idx=((src[:,:,None,:]-rgb[None,None,:,:])**2).sum(axis=3).argmin(axis=2)
  changes+=int(((src!=rgb[idx]).any(axis=2)&mask).sum())
  ar[:,:,:3]=rgb[idx];ar[:,:,3]=mask.astype(np.uint8)*255;ar[~mask]=0
  frame=Image.fromarray(ar);frames.append(frame)
  out=d/'keys' if method==2 else d/'frames'
  out.mkdir(exist_ok=True)
  frame.save(out/f'{n:02}.png')
 sheet=Image.new('RGBA',(96*cols,84*rows))
 for n,fr in enumerate(frames):sheet.paste(fr,(n%cols*96,n//cols*84))
 sheet.save(d/'normalized.png')
 sheet.resize((96*cols*4,84*rows*4),Image.Resampling.NEAREST).save(d/'normalized-4x.png')
 (d/'normalization.json').write_text(json.dumps(dict(rawSize=im.size,grid=[cols,rows],cell=[cw,ch],canvas=[96,84],scale=scale,translation=[tx,ty],alphaThreshold=128,palette=palette,mappedPixels=changes,perFrameFitting=False,extraction='8-connected figures assigned to majority grid cell' if ownership is not None else 'bounded grid cell'),indent=2))
 if method!=2:
  for k,motion in enumerate(('idle','walk','attack')):
   strip=Image.new('RGBA',(96*8,84))
   for i in range(8):strip.paste(frames[k*8+i],(i*96,0))
   strip.save(d/(motion+'-input.png'))
 print(method,asset,im.size,'=>',len(frames),'frames')
if __name__=='__main__':
 for asset in ('zombie_sheet','werewolf_sheet'):prepare(int(sys.argv[1]),asset)
