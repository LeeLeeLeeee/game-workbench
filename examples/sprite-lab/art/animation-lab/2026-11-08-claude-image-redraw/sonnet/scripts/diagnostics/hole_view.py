import sys, json
import numpy as np
from PIL import Image, ImageDraw
OUT="/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/"
def comp(im,bg=(70,70,80)):
    base=Image.new("RGBA",im.size,bg+(255,)); base.alpha_composite(im); return base.convert("RGB")
holes=[("idle-0",26,48),("walk-1",45,56),("walk-3",56,28),("attack-1",49,24)]
pl=json.load(open(OUT+"analysis/placement.json"))["cells"]
tiles=[]
for key,cx,cy in holes:
    p=pl[key]; u,v=p["translationLogicalPx"]
    z=np.load(OUT+f"analysis/grid-{key}.npz")
    i,j=cx-u,cy-v   # logical index in cell lattice
    X0,X1,Y0,Y1=z["X0"][j,i],z["X1"][j,i],z["Y0"][j,i],z["Y1"][j,i]
    print(key,"canvas",(cx,cy),"cell idx",(i,j),"src rect",(X0,Y0,X1,Y1))
    src=Image.open(OUT+f"crops/{key}.png")
    pad=24
    box=(X0-pad,Y0-pad,X1+pad,Y1+pad)
    s=8
    t=comp(src.crop(box)).resize(((box[2]-box[0])*s,(box[3]-box[1])*s),Image.NEAREST)
    d=ImageDraw.Draw(t)
    d.rectangle([(X0-box[0])*s,(Y0-box[1])*s,(X1-box[0])*s,(Y1-box[1])*s],outline=(255,0,255))
    d.text((3,3),f"{key} canvas({cx},{cy})",fill=(255,255,0))
    tiles.append(t)
    a=np.array(src)[Y0:Y1,X0:X1]
    print("   alpha in rect: min/median/max",a[...,3].min(),np.median(a[...,3]),a[...,3].max(), "rgb median",np.median(a[...,:3].reshape(-1,3),axis=0))
W=sum(t.width for t in tiles)+10*(len(tiles)-1); H=max(t.height for t in tiles)
sheet=Image.new("RGB",(W,H),(0,0,0)); x=0
for t in tiles: sheet.paste(t,(x,0)); x+=t.width+10
sheet.save("/tmp/sonnet_scratch/holes_src.png"); print(sheet.size)
