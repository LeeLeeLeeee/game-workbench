import numpy as np
from PIL import Image
OUT="/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/"
def runs_hist(a, axis, thr=40):
    al=a[...,3]>=128
    rgb=a[...,:3].astype(int)
    if axis==1: rgb=rgb.transpose(1,0,2); al=al.T
    H,W=al.shape
    hist={}
    for y in range(H):
        row=rgb[y]; ar=al[y]
        x=0
        while x<W:
            if not ar[x]: x+=1; continue
            x0=x
            ref=row[x]
            x+=1
            while x<W and ar[x] and np.abs(row[x]-row[x-1]).sum()<thr:
                x+=1
            L=x-x0
            hist[L]=hist.get(L,0)+1
    return hist
for m in ["idle","walk","attack"]:
    tot={}
    for n in range(4):
        a=np.array(Image.open(OUT+f"crops/{m}-{n}.png"))
        hx=runs_hist(a,0); hy=runs_hist(a,1)
        def top(h):
            return sorted(h.items(), key=lambda kv:-kv[1])[:10]
        print(m,n,"X runs:",[(k,v) for k,v in top(hx)])
        print(m,n,"Y runs:",[(k,v) for k,v in top(hy)])
