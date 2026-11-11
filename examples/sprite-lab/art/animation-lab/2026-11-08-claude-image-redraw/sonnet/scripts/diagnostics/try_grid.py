import sys, time
sys.path.insert(0,"/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/scripts")
import numpy as np
from PIL import Image
import gridlib as G
OUT="/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/"
a=np.array(Image.open(OUT+"crops/idle-0.png"))
F=G.feature(a)
for lam in [0, 3e3, 3e4, 3e5]:
    t=time.time()
    xs=G.partition(F,1,lam=lam)
    ys=G.partition(F,0,lam=lam)
    gx=np.diff(xs); gy=np.diff(ys)
    print("lam",lam,"nx",len(xs)-1,"ny",len(ys)-1,"x range",xs[0],xs[-1],"y range",ys[0],ys[-1], "mean gap x %.3f y %.3f"%(gx.mean(),gy.mean()),"time %.1f"%(time.time()-t))
    print("  x gaps hist",dict(zip(*np.unique(gx,return_counts=True))),"y gaps hist",dict(zip(*np.unique(gy,return_counts=True))))
