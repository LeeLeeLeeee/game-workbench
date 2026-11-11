import numpy as np
from PIL import Image, ImageDraw
OUT="/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet/"
def comp(im,bg=(70,70,80)):
    base=Image.new("RGBA",im.size,bg+(255,)); base.alpha_composite(im); return base.convert("RGB")
tiles=[]
info=[]
for m in ["idle","walk","attack"]:
    for n in range(4):
        key=f"{m}-{n}"
        im=Image.open(OUT+f"crops/{key}.png"); a=np.array(im)
        al=a[...,3]>=128
        ys,xs=np.nonzero(al)
        top=ys.min()
        # yellowish pixels in top 130 rows of content
        sub=a[top:top+130]
        R,G,B=[sub[...,k].astype(int) for k in range(3)]
        ye=(R>200)&(G>185)&(B<175)&(sub[...,3]>=200)&((R-B)>50)
        yy,xx=np.nonzero(ye)
        if len(yy)==0:
            info.append((key,None)); tiles.append(None); continue
        cy,cx=int(yy.mean())+top,int(xx.mean())
        info.append((key,(cx,cy,len(yy))))
        box=(cx-50,cy-30,cx+80,cy+50)
        t=comp(im.crop(box)).resize((130*5,80*5),Image.NEAREST)
        d=ImageDraw.Draw(t); d.text((4,4),key,fill=(255,255,0))
        tiles.append(t)
print(info)
W=130*5; H=80*5
sheet=Image.new("RGB",(W*3,H*4),(0,0,0))
for idx,t in enumerate(tiles):
    if t is None: continue
    m=idx//4; n=idx%4
    sheet.paste(t,(m*W,n*H))
sheet=sheet.resize((W*3//2,H*4//2),Image.LANCZOS)
sheet.save(OUT+"analysis/heads_all.png"); print(sheet.size)
