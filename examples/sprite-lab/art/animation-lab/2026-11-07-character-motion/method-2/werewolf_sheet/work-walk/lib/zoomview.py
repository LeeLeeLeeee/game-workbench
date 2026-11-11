"""Zoom viewer with coordinate rulers; used to read pixel coordinates for drawing decisions."""
import numpy as np
from PIL import Image, ImageDraw, ImageFont

def load(path):
    return Image.open(path).convert('RGBA')

def to_img(a):
    if isinstance(a, np.ndarray): return Image.fromarray(a.astype(np.uint8), 'RGBA')
    return a.convert('RGBA')

def render(imgs, zoom=8, crop=None, bg=(200,200,200), grid=5, titles=None, pad=6, ruler=True, dots=True):
    imgs=[to_img(i) for i in imgs]
    W,H=imgs[0].size
    x0,y0,x1,y1 = crop if crop else (0,0,W,H)
    cw,ch=(x1-x0)*zoom,(y1-y0)*zoom
    rul = 24 if ruler else 0
    tit = 14 if titles else 0
    tiles=[]
    font=ImageFont.load_default()
    for k,im in enumerate(imgs):
        base=Image.new('RGBA',im.size,bg+(255,))
        base.alpha_composite(im)
        base=base.crop((x0,y0,x1,y1)).resize((cw,ch),Image.NEAREST)
        t=Image.new('RGBA',(cw+rul,ch+rul+tit),(255,255,255,255))
        t.paste(base,(rul,rul+tit))
        d=ImageDraw.Draw(t)
        if titles: d.text((rul+2,1),titles[k],fill=(0,0,0,255),font=font)
        if ruler:
            for gx in range(x0,x1):
                if gx%grid==0:
                    px=rul+(gx-x0)*zoom
                    d.line([(px,rul+tit-5 if gx%10 else rul+tit-3),(px,rul+tit)],fill=(0,0,0,255),width=1)
                    if gx%10==0: d.text((px-6,tit+2),str(gx),fill=(150,0,0,255),font=font)
            for gy in range(y0,y1):
                if gy%grid==0:
                    py=rul+tit+(gy-y0)*zoom
                    d.line([(rul-5 if gy%10 else rul-3,py),(rul,py)],fill=(0,0,0,255),width=1)
                    if gy%10==0: d.text((0,py-5),str(gy),fill=(150,0,0,255),font=font)
            if dots:
                for gx in range(x0,x1):
                    if gx%grid==0:
                        for gy in range(y0,y1):
                            if gy%grid==0:
                                px=rul+(gx-x0)*zoom; py=rul+tit+(gy-y0)*zoom
                                d.rectangle([px,py,px+1,py+1],fill=(255,0,0,255) if (gx%10==0 and gy%10==0) else (0,90,255,255))
        tiles.append(t)
    tw=sum(t.width for t in tiles)+pad*(len(tiles)-1)
    th=max(t.height for t in tiles)
    out=Image.new('RGBA',(tw,th),(255,255,255,255))
    x=0
    for t in tiles:
        out.paste(t,(x,0)); x+=t.width+pad
    return out.convert('RGB')
