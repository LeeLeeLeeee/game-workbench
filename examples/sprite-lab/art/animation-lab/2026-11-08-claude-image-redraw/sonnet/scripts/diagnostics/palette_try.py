import sys
sys.path.insert(0,"/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/scripts")
import numpy as np
import palettelib as P
allc=np.load("/tmp/sonnet_scratch/allblocks.npy")
u,cnt=np.unique(allc,axis=0,return_counts=True)
lab=P.rgb_to_lab(u)
print("unique",len(u))
# eye blocks (yellowish by rule)
eye=np.array([c for c in u if c[0]>200 and c[1]>185 and int(c[0])-int(c[2])>50 and c[2]<190],dtype=np.uint8)
print("eye-like unique colors:",len(eye))
for k in (32,40,48):
    for pw in (0.5,1.0):
        w=cnt.astype(float)**pw
        best=None
        for seed in range(6):
            cen,lbl,dist=P.kmeans(lab,w,k,seed=seed)
            sse=(w*dist**2).sum()
            if best is None or sse<best[0]: best=(sse,cen,lbl,dist)
        sse,cen,lbl,dist=best
        # count-weighted stats
        mean=(dist*cnt).sum()/cnt.sum()
        p95=np.percentile(np.repeat(dist,cnt),95)
        over6=(cnt[dist>6]).sum()/cnt.sum()
        # eye distances
        ei,ed=P.nearest(cen,eye)
        print(f"k={k} pow={pw}: meanDE={mean:.2f} p95={p95:.2f} frac>6={over6:.3f} eye max dE={ed.max():.1f} mean={ed.mean():.1f}")
