import numpy as np
from PIL import Image
import sys
OUT="/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/"

def feature(a):
    al=a[...,3]
    rgb=a[...,:3].astype(float)
    inside=al>=128
    return rgb*inside[...,None]

def profile(f,axis):
    d=np.abs(np.diff(f,axis=axis)).sum(axis=2)
    return d.sum(axis=1-axis)  # axis=1 (x) -> sum over rows? careful

def prof_x(f):
    return np.abs(np.diff(f,axis=1)).sum(axis=2).sum(axis=0)
def prof_y(f):
    return np.abs(np.diff(f,axis=0)).sum(axis=2).sum(axis=1)

def contrast_score(p,per,ph):
    n=len(p)
    xs=np.arange(ph,n-1,per)
    ys=xs+per/2
    ix=np.round(xs).astype(int); iy=np.round(ys).astype(int)
    ix=ix[(ix>=0)&(ix<n)]; iy=iy[(iy>=0)&(iy<n)]
    return p[ix].mean()-p[iy].mean()

def best(p,lo=6.8,hi=8.2,dp=0.005):
    best=(-1e18,None,None)
    # smooth profile by 3-tap to be tolerant to +-1px
    ps=np.convolve(p,[0.25,0.5,0.25],mode="same")
    for per in np.arange(lo,hi,dp):
        for ph in np.arange(0,per,0.25):
            s=contrast_score(ps,per,ph)
            if s>best[0]: best=(s,per,ph)
    return best

for m in ["idle","walk","attack"]:
    for n in range(4):
        a=np.array(Image.open(OUT+f"crops/{m}-{n}.png"))
        f=feature(a)
        bx=best(prof_x(f)); by=best(prof_y(f))
        print(m,n,"X per=%.3f ph=%.2f"%(bx[1],bx[2]),"| Y per=%.3f ph=%.2f"%(by[1],by[2]))
