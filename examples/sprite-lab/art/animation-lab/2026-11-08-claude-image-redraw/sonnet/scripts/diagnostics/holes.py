import sys, json
sys.path.insert(0,"/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/scripts")
import numpy as np
from PIL import Image
import cclib
OUT="/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/"
pl=json.load(open(OUT+"analysis/placement.json"))["cells"]
for m in ["idle","walk","attack"]:
    for n in range(4):
        key=f"{m}-{n}"
        a=np.array(Image.open(OUT+f"analysis/placed/{key}.png"))
        op=a[...,3]>0
        # enclosed transparent regions (not connected to canvas border)
        lab,nl=cclib.label(~op,4)
        border=set(np.unique(np.concatenate([lab[0],lab[-1],lab[:,0],lab[:,-1]])))
        holes=[]
        for k in range(1,nl+1):
            if k in border: continue
            yy,xx=np.nonzero(lab==k)
            holes.append((int(xx.min()),int(yy.min()),len(xx)))
        # isolated opaque components
        lab2,n2=cclib.label(op,8)
        iso=[]
        for k in range(1,n2+1):
            yy,xx=np.nonzero(lab2==k)
            if len(xx)<=3: iso.append((int(xx.min()),int(yy.min()),len(xx)))
        # 1-px notches: transparent px with >=3 opaque 4-neighbours but connected to border
        notch=[]
        H,W=op.shape
        for y in range(1,H-1):
            for x in range(1,W-1):
                if not op[y,x]:
                    nb=op[y-1,x]+op[y+1,x]+op[y,x-1]+op[y,x+1]
                    if nb>=3: notch.append((x,y))
        print(key,"enclosed holes (x,y,size):",holes,"| tiny components:",iso,"| 1px notches:",notch)
