import sys
sys.path.insert(0,"/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/scripts")
import numpy as np
from PIL import Image, ImageDraw
OUT="/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/"
def comp(im,bg=(70,70,80)):
    base=Image.new("RGBA",im.size,bg+(255,)); base.alpha_composite(im); return base.convert("RGB")
def diag(key, box, scale, out, thr=30):
    im=Image.open(OUT+f"crops/{key}.png")
    z=np.load(OUT+f"analysis/blocks-{key}.npz")
    xs,ys,dev,alpha=z["xs"],z["ys"],z["dev"],z["alpha"]
    x0,y0,x1,y1=box
    c=comp(im.crop(box)).resize(((x1-x0)*scale,(y1-y0)*scale),Image.NEAREST)
    d=ImageDraw.Draw(c,"RGBA")
    for x in xs:
        if x0<=x<=x1: d.line([((x-x0)*scale,0),((x-x0)*scale,c.size[1])],fill=(255,60,60,200),width=1)
    for y in ys:
        if y0<=y<=y1: d.line([(0,(y-y0)*scale),(c.size[0],(y-y0)*scale)],fill=(60,255,255,200),width=1)
    for j in range(len(ys)-1):
        for i in range(len(xs)-1):
            if alpha[j,i]>=128 and dev[j,i]>thr:
                X0,Y0,X1,Y1=xs[i],ys[j],xs[i+1],ys[j+1]
                if X1<x0 or X0>x1 or Y1<y0 or Y0>y1: continue
                d.rectangle([(X0-x0)*scale+1,(Y0-y0)*scale+1,(X1-x0)*scale-1,(Y1-y0)*scale-1],outline=(255,0,255,255))
    c.save(out); print(out,c.size)
diag("idle-1",(60,20,360,300),3,OUT+"analysis/diag_idle1_upper.png")
