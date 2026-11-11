import sys, time
sys.path.insert(0,"/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/scripts")
import numpy as np
from PIL import Image
import gridlib as G, elastic as E
import importlib
g2=importlib.import_module("02_grid")
OUT="/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/"

def lattice(phase, P, N):
    b=[]
    i=0
    # boundaries covering [0,N]
    x=phase
    while x<=N+P:
        b.append(int(round(x))); x+=P
    return np.array(sorted(set(b)))

def axis_sse(F, axis, bounds):
    """sum over lines and blocks of per-line SSE (blocks between consecutive bounds inside [0,N])."""
    if axis==0: F=F.transpose(1,0,2)
    L,N,C=F.shape
    P1=np.zeros((L,N+1,C)); P1[:,1:]=np.cumsum(F,axis=1)
    P2=np.zeros((L,N+1)); P2[:,1:]=np.cumsum((F**2).sum(axis=2),axis=1)
    return P1,P2

def cost_for(P1,P2,bounds,N):
    b=bounds[(bounds>=0)&(bounds<=N)]
    tot=0.0
    for a,c in zip(b[:-1],b[1:]):
        w=c-a
        if w<=0: continue
        s1=P1[:,c]-P1[:,a]; s2=P2[:,c]-P2[:,a]
        tot+=float((s2-(s1**2).sum(axis=1)/w).sum())
    return tot

P=float(sys.argv[1]) if len(sys.argv)>1 else 7.5
res={}
for m in ["idle","attack"]:
    for n in range(4):
        key=f"{m}-{n}"
        rgba=np.array(Image.open(OUT+f"crops/{key}.png"))
        F=G.feature(rgba)
        out=[]
        for axis in (1,0):
            P1,P2=axis_sse(F,axis,None)
            N=P1.shape[1]-1
            best=None
            for ph in np.arange(0,P,0.25):
                c=cost_for(P1,P2,lattice(ph,P,N),N)
                if best is None or c<best[0]: best=(c,ph)
            out.append(best[1])
        res[key]=out
        print(key,"best phase x=%.2f y=%.2f"%tuple(out),flush=True)
