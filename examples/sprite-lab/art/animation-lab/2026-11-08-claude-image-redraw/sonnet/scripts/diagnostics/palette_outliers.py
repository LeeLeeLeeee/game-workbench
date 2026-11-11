import sys
sys.path.insert(0,"/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/scripts")
import numpy as np
import palettelib as P
allc=np.load("/tmp/sonnet_scratch/allblocks.npy")
u,cnt=np.unique(allc,axis=0,return_counts=True)
lab=P.rgb_to_lab(u)
w=cnt.astype(float)**0.5
best=None
for seed in range(8):
    cen,lbl,dist=P.kmeans(lab,w,44,seed=seed)
    sse=(w*dist**2).sum()
    if best is None or sse<best[0]: best=(sse,cen,lbl,dist)
sse,cen,lbl,dist=best
order=np.argsort(-dist)
print("palette (rgb hex, L,a,b):")
pal=P.lab_to_rgb(cen)
for i,(c,l) in enumerate(zip(pal,cen)): print(i,"#%02x%02x%02x"%tuple(c),np.round(l,1),int((lbl==i).sum()), int(cnt[lbl==i].sum()))
print("\nworst-represented unique colors:")
for i in order[:40]:
    print("#%02x%02x%02x"%tuple(u[i]),"n=%d"%cnt[i],"dE=%.1f"%dist[i],"-> #%02x%02x%02x"%tuple(pal[lbl[i]]))
