import sys
sys.path.insert(0,"/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/scripts")
import numpy as np
from PIL import Image
import importlib
g=importlib.import_module("02_grid")
OUT="/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/"
rows=[]
for m in ["idle","walk","attack"]:
    for n in range(4):
        key=f"{m}-{n}"
        rgba=np.array(Image.open(OUT+f"crops/{key}.png"))
        z=np.load(OUT+f"analysis/grid-{key}.npz")
        rects=(z["X0"],z["X1"],z["Y0"],z["Y1"])
        rgb,al=g.central_median(rgba,rects)
        op=al>=128
        jj,ii=np.nonzero(op)
        jlo,jhi=jj.min(),jj.max()+1
        # head: top 15 rows of content; width of rows 0..14
        head=op[jlo:jlo+15]
        hx=np.nonzero(head.any(axis=0))[0]
        # snout: rows jlo+5..jlo+14 -> rightmost
        feet=op[jhi-4:jhi]
        fx=np.nonzero(feet.any(axis=0))[0]
        # full body px height / width
        # y-pitch measured on the head rows: source px of top 15 rows
        Y0=z["Y0"]; Y1=z["Y1"]
        rows.append((key,"height",jhi-jlo,"headW",hx.max()-hx.min()+1,"feetW",fx.max()-fx.min()+1,"srcHeadH",int(z['ys'][jlo+15]-z['ys'][jlo])))
for r in rows: print(*r)
