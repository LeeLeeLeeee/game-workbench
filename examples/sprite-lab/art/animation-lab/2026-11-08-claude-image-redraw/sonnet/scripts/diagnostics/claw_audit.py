import sys, json
sys.path.insert(0,"/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/scripts")
import numpy as np
from PIL import Image
import cclib
OUT="/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/"
pl=json.load(open(OUT+"analysis/placement.json"))["cells"]
P=7.45
def comps(mask, lo, hi):
    lab,n=cclib.label(mask,8)
    out=[]
    for k in range(1,n+1):
        yy,xx=np.nonzero(lab==k)
        if lo<=len(xx)<=hi: out.append((int(xx.min()),int(yy.min()),int(xx.max()),int(yy.max()),len(xx)))
    return out
rows=[]
for m in ["idle","walk","attack"]:
    for n in range(4):
        key=f"{m}-{n}"
        s=np.array(Image.open(OUT+f"crops/{key}.png")); R,G,B,A=[s[...,k].astype(int) for k in range(4)]
        sm=(R>205)&(G>190)&(B>150)&(A>=200)
        z=np.load(OUT+f"analysis/grid-{key}.npz"); xs0,ys0=int(z["xs"][0]),int(z["ys"][0])
        u,v=pl[key]["translationLogicalPx"]
        e=np.array(Image.open(OUT+f"{m}/frames/{n:02d}.png")); R,G,B,A=[e[...,k].astype(int) for k in range(4)]
        em=(R>205)&(G>190)&(B>150)&(A>0)
        for c in comps(sm,10,400):
            # source cluster bbox in logical canvas coords (float)
            lx0=(c[0]-xs0)/P+u; lx1=(c[2]+1-xs0)/P+u; ly0=(c[1]-ys0)/P+v; ly1=(c[3]+1-ys0)/P+v
            cx,cy=(lx0+lx1)/2,(ly0+ly1)/2
            # export ivory pixels whose centre within 1.6 px of the cluster centre
            hit=[(x,y) for y in range(max(0,int(cy)-2),min(84,int(cy)+3)) for x in range(max(0,int(cx)-2),min(96,int(cx)+3)) if em[y,x] and abs(x+0.5-cx)<=1.6 and abs(y+0.5-cy)<=1.6]
            rows.append((key,round(cx,1),round(cy,1),round(lx1-lx0,2),round(ly1-ly0,2),c[4],len(hit)))
bad=[r for r in rows if r[6]!=1]
print("source small ivory clusters:",len(rows)," with exactly 1 export ivory px nearby:",len(rows)-len(bad))
for r in bad: print("  CHECK",r,"(key, cx, cy, srcW logical, srcH logical, src area, export px)")
