import sys
sys.path.insert(0,"/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/scripts")
import numpy as np
from PIL import Image
import importlib
from collections import Counter
g=importlib.import_module("02_grid")
OUT="/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/"
allc=[]
for m in ["idle","walk","attack"]:
    for n in range(4):
        key=f"{m}-{n}"
        rgba=np.array(Image.open(OUT+f"crops/{key}.png"))
        z=np.load(OUT+f"analysis/grid-{key}.npz")
        rgb,al=g.central_median(rgba,(z["X0"],z["X1"],z["Y0"],z["Y1"]))
        op=al>=128
        allc.append(rgb[op])
allc=np.concatenate(allc)
print("opaque blocks:",len(allc),"distinct:",len(np.unique(allc,axis=0)))
np.save("/tmp/sonnet_scratch/allblocks.npy",allc)
q=(allc//8)*8+4
c=Counter(map(tuple,q.tolist()))
print("top colors (8-level bins):")
for col,cnt in c.most_common(40): print(col,"#%02x%02x%02x"%col,cnt)
# bright/saturated rare ones
def lum(c): return 0.299*c[0]+0.587*c[1]+0.114*c[2]
print("\nbright colors (L>190) count:", int((np.array([lum(x) for x in allc])>190).sum()))
br=allc[np.array([lum(x) for x in allc])>190]
cb=Counter(map(tuple,((br//12)*12+6).tolist()))
for col,cnt in cb.most_common(25): print(col,"#%02x%02x%02x"%col,cnt)
# yellow-ish: R>200,G>190,B<190
ye=[tuple(x) for x in allc if x[0]>200 and x[1]>185 and x[2]<175]
print("\nyellowish count",len(ye)); print(Counter(ye).most_common(10))
# orange / reddish saturated: (R-B)>60 and R>130
orr=[tuple(x) for x in allc if x[0]-x[2]>60 and x[0]>120]
print("\nreddish/orange count",len(orr)); print(Counter(orr).most_common(10))
