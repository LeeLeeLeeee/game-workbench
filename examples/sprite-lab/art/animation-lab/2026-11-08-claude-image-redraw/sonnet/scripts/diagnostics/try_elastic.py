import sys, time
sys.path.insert(0,"/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/scripts")
import numpy as np
from PIL import Image
import gridlib as G, elastic as E
OUT="/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/"
key=sys.argv[1]
rgba=np.array(Image.open(OUT+f"crops/{key}.png"))
z=np.load(OUT+f"analysis/blocks-{key}.npz")
xs,ys,alpha0=z["xs"],z["ys"],z["alpha"]
F=G.feature(rgba)
t=time.time()
X0,X1,Y0,Y1=E.refine(F,xs,ys,T=3,lam_s=2500,lam_w=2000,iterations=2,active=(alpha0>=0))
print("refine time %.1f"%(time.time()-t))
nx,ny=len(xs)-1,len(ys)-1
dx0=X0-np.tile(xs[:-1],(ny,1)); dx1=X1-np.tile(xs[1:],(ny,1))
dy0=Y0-np.tile(ys[:-1,None],(1,nx)); dy1=Y1-np.tile(ys[1:,None],(1,nx))
op=alpha0>=128
print("opaque blocks",int(op.sum()))
for name,d in [("dx0",dx0),("dx1",dx1),("dy0",dy0),("dy1",dy1)]:
    v=d[op]
    print(name,"nonzero frac %.3f"%(v!=0).mean(),"hist",dict(zip(*np.unique(v,return_counts=True))))
np.savez_compressed("/tmp/sonnet_scratch/elastic_%s.npz"%key,X0=X0,X1=X1,Y0=Y0,Y1=Y1)
