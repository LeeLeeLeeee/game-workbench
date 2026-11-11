import numpy as np
from PIL import Image
OUT="/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/"

def boundary_votes(a, axis, thr=60):
    """Vote histogram of positions where color changes strongly between adjacent pixels (both inside), plus alpha boundaries."""
    al=a[...,3]>=128
    rgb=a[...,:3].astype(int)
    if axis==1:
        rgb=rgb.transpose(1,0,2); al=al.T   # now iterate over 'rows' along the axis of interest = columns
    # rgb: [lines, positions, 3]
    d=np.abs(np.diff(rgb,axis=1)).sum(axis=2)        # [lines, pos-1]
    inside2=al[:,1:]&al[:,:-1]
    edge_color=(d>=thr)&inside2
    edge_alpha=(al[:,1:]!=al[:,:-1])
    votes=(edge_color|edge_alpha).sum(axis=0).astype(float)   # position i means edge between i and i+1
    return votes

def lattice_score(votes,per,ph,tol=1):
    n=len(votes)
    ks=np.arange(0,int((n-ph)/per)+1)
    xs=np.round(ph+ks*per).astype(int)
    xs=xs[(xs>=0)&(xs<n)]
    s=0.0
    for dx in range(-tol,tol+1):
        idx=np.clip(xs+dx,0,n-1)
        s+=votes[idx].sum()
    return s/(votes.sum()+1e-9)/((2*tol+1)/per)   # normalized: 1.0 == random

def fit(votes,lo=7.2,hi=7.8,dp=0.002,tol=1):
    best=(-1,None,None)
    for per in np.arange(lo,hi,dp):
        for ph in np.arange(0,per,0.2):
            s=lattice_score(votes,per,ph,tol)
            if s>best[0]: best=(s,per,ph)
    return best

if __name__=="__main__":
    for m in ["idle","walk","attack"]:
        for n in range(4):
            a=np.array(Image.open(OUT+f"crops/{m}-{n}.png"))
            vx=boundary_votes(a,0); vy=boundary_votes(a,1)
            bx=fit(vx); by=fit(vy)
            print(m,n,"X: score=%.2f per=%.3f ph=%.1f"%(bx[0],bx[1],bx[2]),"| Y: score=%.2f per=%.3f ph=%.1f"%(by[0],by[1],by[2]))
