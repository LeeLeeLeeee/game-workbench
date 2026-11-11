import numpy as np, sys
sys.path.insert(0,"/tmp/sonnet_scratch")
from PIL import Image
from gridfit2 import boundary_votes
OUT="/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/"

def local_phase(votes, per, lo, hi):
    seg=votes[lo:hi]
    best=(-1,0)
    for ph in np.arange(0,per,0.25):
        xs=np.round(ph+np.arange(0,(hi-lo)/per+1)*per).astype(int)
        xs=xs[(xs>=1)&(xs<len(seg)-1)]
        s=sum(seg[np.clip(xs+d,0,len(seg)-1)].sum() for d in (-1,0,1))/(seg.sum()+1e-9)
        if s>best[0]: best=(s,ph)
    # return phase in absolute coords relative to lattice anchored at 0
    return best[0], (lo+best[1])%per

for m,n in [("idle",0),("walk",0),("attack",1)]:
    a=np.array(Image.open(OUT+f"crops/{m}-{n}.png"))
    for axis,name in [(0,"X"),(1,"Y")]:
        v=boundary_votes(a,axis)
        # window along axis
        L=len(v)
        res=[]
        for lo in range(0,L-120,60):
            s,ph=local_phase(v,7.5,lo,lo+120)
            res.append((lo,round(s,2),round(ph,2)))
        print(m,n,name,res)
