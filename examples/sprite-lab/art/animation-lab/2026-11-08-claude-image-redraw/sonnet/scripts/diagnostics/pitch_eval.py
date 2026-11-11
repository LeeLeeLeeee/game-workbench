import sys, time
sys.path.insert(0,"/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/scripts")
import numpy as np
from PIL import Image
import gridlib as G, elastic as E
import importlib
g2=importlib.import_module("02_grid")
exec(open("/tmp/sonnet_scratch/regular_lattice.py").read().split("P=float(sys.argv[1])")[0])
OUT="/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/"
keys=["idle-0","walk-0","attack-1","walk-3"]
cache={}
for k in keys:
    rgba=np.array(Image.open(OUT+f"crops/{k}.png")); cache[k]=(rgba,G.feature(rgba))
for P in (7.40,7.44,7.47,7.50,7.53,7.56,7.60):
    tot=[]; sil=[]
    for k in keys:
        rgba,F=cache[k]
        H,W=rgba.shape[:2]
        phs=[]
        for axis in (1,0):
            P1,P2=axis_sse(F,axis,None); N=P1.shape[1]-1
            best=None
            for ph in np.arange(0,P,0.5):
                c=cost_for(P1,P2,lattice(ph,P,N),N)
                if best is None or c<best[0]: best=(c,ph)
            phs.append(best[1])
        xs=lattice(phs[0],P,W); ys=lattice(phs[1],P,H)
        xs=xs[xs<=W]; ys=ys[ys<=H]
        X0,X1,Y0,Y1=E.refine(F,xs,ys,T=4,lam_s=2500.0,lam_w=2000.0,iterations=2)
        rgb1,al1=g2.central_median(rgba,(X0,X1,Y0,Y1))
        m1=g2.metrics(rgba,g2.paint(rgba.shape,(X0,X1,Y0,Y1),rgb1,al1))
        tot.append(m1["meanAbsRgbDiffInside"]); sil.append(m1["silhouetteMismatchPx"])
    print("P=%.2f meanabs %s -> %.2f  sil %s -> %d"%(P,tot,np.mean(tot),sil,np.sum(sil)),flush=True)
