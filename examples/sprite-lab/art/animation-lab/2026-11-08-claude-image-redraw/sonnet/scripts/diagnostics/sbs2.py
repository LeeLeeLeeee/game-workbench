import sys
import numpy as np
from PIL import Image
OUT="/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/"
def comp(arr,bg=(70,70,80)):
    im=Image.fromarray(arr,"RGBA"); base=Image.new("RGBA",im.size,bg+(255,)); base.alpha_composite(im); return base.convert("RGB")
key=sys.argv[1]; recon=sys.argv[2]; box=tuple(int(v) for v in sys.argv[3:7]); scale=int(sys.argv[7]); outname=sys.argv[8]
src=np.array(Image.open(OUT+f"crops/{key}.png"))
out=np.array(Image.open(recon))
x0,y0,x1,y1=box
a=comp(src[y0:y1,x0:x1]).resize(((x1-x0)*scale,(y1-y0)*scale),Image.NEAREST)
b=comp(out[y0:y1,x0:x1]).resize(((x1-x0)*scale,(y1-y0)*scale),Image.NEAREST)
w,h=a.size
s=Image.new("RGB",(w*2+8,h),(0,0,0)); s.paste(a,(0,0)); s.paste(b,(w+8,0))
s.save(outname); print(s.size)
