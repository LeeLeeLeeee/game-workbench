import sys, time
sys.path.insert(0,"/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/scripts")
import numpy as np
from PIL import Image
import gridlib as G, elastic as E
import importlib
g2=importlib.import_module("02_grid")
exec(open("/tmp/sonnet_scratch/regular_lattice.py").read().split("P=float(sys.argv[1])")[0])
OUT="/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/"
P=7.5
phases={"idle-0":(5.75,4.75),"idle-1":(0.0,2.25),"attack-1":(1.75,3.75),"walk-1":None}
for key in ["idle-0","idle-1","attack-1"]:
    rgba=np.array(Image.open(OUT+f"crops/{key}.png"))
    F=G.feature(rgba)
    ph=phases[key]
    H,W=rgba.shape[:2]
    xs=lattice(ph[0],P,W); ys=lattice(ph[1],P,H)
    xs=xs[xs<=W]; ys=ys[ys<=H]
    rgb0,al0=g2.central_median(rgba,g2.nominal_rects(xs,ys))
    m0=g2.metrics(rgba,g2.paint(rgba.shape,g2.nominal_rects(xs,ys),rgb0,al0))
    print(key,"regular nominal:",m0["meanAbsRgbDiffInside"],m0["silhouetteMismatchPx"])
    for T in (3,4,5):
        X0,X1,Y0,Y1=E.refine(F,xs,ys,T=T,lam_s=2500.0,lam_w=2000.0,iterations=2)
        rgb1,al1=g2.central_median(rgba,(X0,X1,Y0,Y1))
        m1=g2.metrics(rgba,g2.paint(rgba.shape,(X0,X1,Y0,Y1),rgb1,al1))
        print("   elastic T=%d:"%T,m1["meanAbsRgbDiffInside"],m1["silhouetteMismatchPx"],m1["pixelsDiffOver90"])
