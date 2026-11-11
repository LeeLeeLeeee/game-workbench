import sys
import numpy as np
from PIL import Image
OUT="/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/"
def comp(arr,bg=(70,70,80)):
    im=Image.fromarray(arr,"RGBA"); base=Image.new("RGBA",im.size,bg+(255,)); base.alpha_composite(im); return base.convert("RGB")
def recon(key):
    src=np.array(Image.open(OUT+f"crops/{key}.png"))
    z=np.load(OUT+f"analysis/blocks-{key}.npz")
    xs,ys,rgb,alpha=z["xs"],z["ys"],z["rgb"],z["alpha"]
    out=np.zeros_like(src)
    for j in range(len(ys)-1):
        for i in range(len(xs)-1):
            if alpha[j,i]>=128:
                out[ys[j]:ys[j+1], xs[i]:xs[i+1],:3]=rgb[j,i]; out[ys[j]:ys[j+1], xs[i]:xs[i+1],3]=255
    return src,out
key=sys.argv[1]
src,out=recon(key)
# side by side + error map
a=comp(src); b=comp(out)
w,h=a.size
sheet=Image.new("RGB",(w*2+10,h),(0,0,0)); sheet.paste(a,(0,0)); sheet.paste(b,(w+10,0))
sheet.save(OUT+f"analysis/sbs_{key}.png"); print(sheet.size)
# error
sa=np.array(Image.fromarray(src).convert("RGBA"));
m=(src[...,3]>=128)
diff=np.abs(src[...,:3].astype(int)-out[...,:3].astype(int)).sum(axis=2)
err=(np.where(m|(out[...,3]>0),diff,0))
print("mean abs diff inside:",diff[m].mean()," px>90:",int((diff[m]>90).sum()),"of",int(m.sum()))
mask_mismatch=(m!=(out[...,3]>0))
print("silhouette mismatch px:",int(mask_mismatch.sum()),"of",int(m.sum()))
