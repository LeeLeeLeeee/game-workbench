import sys
import numpy as np
from PIL import Image
OUT="/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/"
def comp(arr,bg=(70,70,80)):
    im=Image.fromarray(arr,"RGBA"); base=Image.new("RGBA",im.size,bg+(255,)); base.alpha_composite(im); return base.convert("RGB")
key=sys.argv[1]; box=tuple(int(v) for v in sys.argv[2:6]); scale=int(sys.argv[6]); outname=sys.argv[7]
src=np.array(Image.open(OUT+f"crops/{key}.png"))
z=np.load(OUT+f"analysis/blocks-{key}.npz")
xs,ys,rgb,alpha=z["xs"],z["ys"],z["rgb"],z["alpha"]
out=np.zeros_like(src)
for j in range(len(ys)-1):
    for i in range(len(xs)-1):
        if alpha[j,i]>=128:
            out[ys[j]:ys[j+1], xs[i]:xs[i+1],:3]=rgb[j,i]; out[ys[j]:ys[j+1], xs[i]:xs[i+1],3]=255
x0,y0,x1,y1=box
a=comp(src[y0:y1,x0:x1]).resize(((x1-x0)*scale,(y1-y0)*scale),Image.NEAREST)
b=comp(out[y0:y1,x0:x1]).resize(((x1-x0)*scale,(y1-y0)*scale),Image.NEAREST)
w,h=a.size
s=Image.new("RGB",(w*2+8,h),(0,0,0)); s.paste(a,(0,0)); s.paste(b,(w+8,0))
s.save(OUT+"analysis/"+outname); print(s.size)
