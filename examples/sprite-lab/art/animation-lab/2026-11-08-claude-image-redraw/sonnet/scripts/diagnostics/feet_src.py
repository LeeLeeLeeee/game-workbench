import sys
sys.path.insert(0,"/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/scripts")
import numpy as np
from PIL import Image
OUT="/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/"
for m in ["idle","walk","attack"]:
    for n in range(4):
        key=f"{m}-{n}"
        a=np.array(Image.open(OUT+f"crops/{key}.png"))
        al=a[...,3]>=128
        ys,xs=np.nonzero(al)
        bottom=ys.max()
        # feet: pixels in lowest 40 source rows
        low=al[bottom-40:bottom+1]
        cols=np.nonzero(low.any(axis=0))[0]
        runs=[];s=cols[0];p=cols[0]
        for c in cols[1:]:
            if c>p+6: runs.append((int(s),int(p))); s=c
            p=c
        runs.append((int(s),int(p)))
        # head top, chest approx: bright pixels centroid
        R,G,B=[a[...,k].astype(int) for k in range(3)]
        bright=(R>215)&(G>200)&(B>170)&al
        # largest blob approx: restrict to central body: take centroid of bright px with y in [150,300]
        sel=bright.copy(); sel[:150]=False; sel[330:]=False
        yy,xx=np.nonzero(sel)
        print(key,"top",int(ys.min()),"bottom",int(bottom),"bbox x",int(xs.min()),int(xs.max()),"feet runs(src px)",runs,"chest src (x=%.0f,y=%.0f)"%(xx.mean(),yy.mean()) if len(xx) else "")
