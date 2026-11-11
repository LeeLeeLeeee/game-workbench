import sys
sys.path.insert(0,"/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/scripts")
import numpy as np
from PIL import Image
import gridlib as G
OUT="/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/"
Fs={}
for m in ["idle","walk","attack"]:
    for n in range(4):
        key=f"{m}-{n}"
        Fs[key]=G.feature(np.array(Image.open(OUT+f"crops/{key}.png")))
pitches=np.arange(7.20,7.81,0.05)
LAM=float(sys.argv[1]) if len(sys.argv)>1 else 2e6
tot={0:[],1:[]}
for p in pitches:
    row={0:0.0,1:0.0}
    for key,F in Fs.items():
        for axis in (0,1):
            _,c=G.partition(F,axis,lam=LAM,p0=p,return_cost=True)
            # subtract the prior part approx? keep total (prior cost is ~equal for every p for 7/8 mixes)
            row[axis]+=c
    for a in (0,1): tot[a].append(row[a])
    print("p=%.2f  y(rows)=%.4e  x(cols)=%.4e"%(p,row[0],row[1]),flush=True)
