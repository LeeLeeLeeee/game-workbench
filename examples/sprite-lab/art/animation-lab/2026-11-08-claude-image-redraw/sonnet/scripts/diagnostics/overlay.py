import sys
sys.path.insert(0,"/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/scripts")
import numpy as np
from PIL import Image, ImageDraw
import gridlib as G
OUT="/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/"
def comp(im,bg=(70,70,80)):
    base=Image.new("RGBA",im.size,bg+(255,)); base.alpha_composite(im); return base.convert("RGB")
def overlay(name, box, lam, scale=4, out=None):
    im=Image.open(OUT+f"crops/{name}.png")
    a=np.array(im)
    F=G.feature(a)
    xs=G.partition(F,1,lam=lam); ys=G.partition(F,0,lam=lam)
    x0,y0,x1,y1=box
    c=comp(im.crop(box)).resize(((x1-x0)*scale,(y1-y0)*scale),Image.NEAREST)
    d=ImageDraw.Draw(c)
    for x in xs:
        if x0<=x<=x1: d.line([((x-x0)*scale,0),((x-x0)*scale,c.size[1])],fill=(255,60,60),width=1)
    for y in ys:
        if y0<=y<=y1: d.line([(0,(y-y0)*scale),(c.size[0],(y-y0)*scale)],fill=(60,255,255),width=1)
    c.save(out)
    return xs,ys
overlay("idle-0",(280,30,520,200),3e4,out=OUT+"analysis/ov_idle0_head_l3e4.png")
overlay("idle-0",(280,30,520,200),3e5,out=OUT+"analysis/ov_idle0_head_l3e5.png")
