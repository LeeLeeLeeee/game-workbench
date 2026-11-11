import sys
sys.path.insert(0,"/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/scripts")
import numpy as np
from PIL import Image
import gridlib as G
OUT="/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/"
for m in ["idle","walk","attack"]:
    for n in range(4):
        a=np.array(Image.open(OUT+f"crops/{m}-{n}.png"))
        F=G.feature(a)
        mask=a[...,3]>=128
        ys_,xs_=np.nonzero(mask)
        bb=(xs_.min(),ys_.min(),xs_.max()+1,ys_.max()+1)
        res=[]
        for lam in (3e5,):
            xs=np.array(G.partition(F,1,lam=lam)); ys=np.array(G.partition(F,0,lam=lam))
            # content blocks: boundaries within bbox +- 1 block
            cx=xs[(xs>=bb[0]-8)&(xs<=bb[2]+8)]; cy=ys[(ys>=bb[1]-8)&(ys<=bb[3]+8)]
            res.append((lam,len(cx)-1,(cx[-1]-cx[0])/(len(cx)-1),len(cy)-1,(cy[-1]-cy[0])/(len(cy)-1)))
        print(m,n,"bbox",bb,"size",(bb[2]-bb[0],bb[3]-bb[1]),"-> x blocks %d pitch %.3f | y blocks %d pitch %.3f"%res[0][1:])
