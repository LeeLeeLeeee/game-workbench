import sys
sys.path.insert(0,"/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/scripts")
import numpy as np, json
import cclib
import palettelib as P
OUT="/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/"
pal=json.load(open(OUT+"analysis/palette.json"))["palette"]
prgb=np.array([[int(h[i:i+2],16) for i in (1,3,5)] for h in pal],np.uint8)
plab=P.rgb_to_lab(prgb)
bright=plab[:,0]>78
for m in ["idle","walk","attack"]:
    for n in range(4):
        key=f"{m}-{n}"
        idx=np.load(OUT+f"analysis/logical-{key}.npz")["index"]
        op=idx>=0
        jj,ii=np.nonzero(op)
        jlo,jhi,ilo,ihi=jj.min(),jj.max()+1,ii.min(),ii.max()+1
        br=np.zeros_like(op)
        br[op]=bright[idx[op]]
        lab,nl=cclib.label(br,8)
        sizes=np.array([(lab==k).sum() for k in range(1,nl+1)])
        big=int(np.argmax(sizes))+1
        yy,xx=np.nonzero(lab==big); cy,cx=yy.mean(),xx.mean()
        # feet: rows within lowest 5
        low=op[jhi-5:jhi]
        cols=np.nonzero(low.any(axis=0))[0]
        # split into runs
        runs=[]; start=cols[0]; prev=cols[0]
        for c in cols[1:]:
            if c>prev+2: runs.append((start,prev)); start=c
            prev=c
        runs.append((start,prev))
        print(key,"bbox x[%d,%d) y[%d,%d) size %dx%d"%(ilo,ihi,jlo,jhi,ihi-ilo,jhi-jlo),"chest(%.1f,%.1f) size %d"%(cx,cy,sizes[big-1]),"feet runs",runs)
