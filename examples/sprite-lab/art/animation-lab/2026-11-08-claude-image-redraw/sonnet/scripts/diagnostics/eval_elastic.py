import sys
sys.path.insert(0,"/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/scripts")
import numpy as np
from PIL import Image
OUT="/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/"
key=sys.argv[1]
rgba=np.array(Image.open(OUT+f"crops/{key}.png"))
z=np.load(OUT+f"analysis/blocks-{key}.npz")
xs,ys=z["xs"],z["ys"]
e=np.load("/tmp/sonnet_scratch/elastic_%s.npz"%key)
X0,X1,Y0,Y1=e["X0"],e["X1"],e["Y0"],e["Y1"]
ny,nx=X0.shape
def sample(X0,X1,Y0,Y1,frac=0.25,mode="median"):
    rgb=np.zeros((ny,nx,3),np.uint8); al=np.zeros((ny,nx),np.uint8)
    for j in range(ny):
        for i in range(nx):
            x0,x1,y0,y1=X0[j,i],X1[j,i],Y0[j,i],Y1[j,i]
            mx=max(1,int(round((x1-x0)*frac))); my=max(1,int(round((y1-y0)*frac)))
            p=rgba[y0+my:y1-my,x0+mx:x1-mx].reshape(-1,4)
            a=np.median(p[:,3]); al[j,i]=int(a)
            if a<128: continue
            ins=p[p[:,3]>=128][:,:3]
            rgb[j,i]=np.round(np.median(ins,axis=0)).astype(np.uint8)
    return rgb,al
def paint(rgb,al,X0,X1,Y0,Y1):
    out=np.zeros_like(rgba)
    for j in range(ny):
        for i in range(nx):
            if al[j,i]>=128:
                out[Y0[j,i]:Y1[j,i],X0[j,i]:X1[j,i],:3]=rgb[j,i]; out[Y0[j,i]:Y1[j,i],X0[j,i]:X1[j,i],3]=255
    return out
def metrics(out):
    m=rgba[...,3]>=128
    d=np.abs(rgba[...,:3].astype(int)-out[...,:3].astype(int)).sum(axis=2)
    both=m&(out[...,3]>0)
    return dict(meanabs_inside=round(float(d[both].mean()),2),over90=int((d[both]>90).sum()),sil_mismatch=int((m!=(out[...,3]>0)).sum()),opaque=int(m.sum()))
# nominal
NX0=np.tile(xs[:-1],(ny,1)); NX1=np.tile(xs[1:],(ny,1)); NY0=np.tile(ys[:-1,None],(1,nx)); NY1=np.tile(ys[1:,None],(1,nx))
rgbN,alN=sample(NX0,NX1,NY0,NY1)
outN=paint(rgbN,alN,NX0,NX1,NY0,NY1)
rgbE,alE=sample(X0,X1,Y0,Y1)
outE=paint(rgbE,alE,X0,X1,Y0,Y1)
print("nominal:",metrics(outN))
print("elastic:",metrics(outE))
Image.fromarray(outE).save("/tmp/sonnet_scratch/recon_elastic_%s.png"%key)
Image.fromarray(outN).save("/tmp/sonnet_scratch/recon_nominal_%s.png"%key)
