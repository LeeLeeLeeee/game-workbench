"""Source raster reduction, not procedural body construction or original hand drawing.

Only writes inside this attack experiment. Cleanup is a separate Aseprite Lua step.
"""
from pathlib import Path
import hashlib
import json
import numpy as np
from PIL import Image, ImageDraw

D = Path(__file__).resolve().parent
SOURCE = D.parent / 'references/attack-v1.png'
PALETTE = json.loads((D / 'request.json').read_text())['source']['palette']
RGB = np.array([tuple(bytes.fromhex(c[1:])) for c in PALETTE], dtype=float)
SCALE = 7.0
RECTS = [(0, 0, 670, 586), (670, 0, 671, 586),
         (0, 586, 670, 587), (670, 586, 671, 587)]

def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()

def preview(im, background, scale=6):
    out = Image.new('RGBA', im.size, background)
    out.alpha_composite(im)
    return out.convert('RGB').resize((im.width*scale, im.height*scale), Image.Resampling.NEAREST)

def prepare():
    (D/'source-crops').mkdir(exist_ok=True)
    (D/'before').mkdir(exist_ok=True)
    src = Image.open(SOURCE).convert('RGBA')
    records=[]
    crops=[]
    for index, (x,y,w,h) in enumerate(RECTS, 1):
        im=src.crop((x,y,x+w,y+h))
        p=D/f'source-crops/cut-{index}.png'
        im.save(p)
        a=np.array(im)
        yy,xx=np.where(a[:,:,3]>=128)
        bbox=[int(xx.min()),int(yy.min()),int(xx.max()+1),int(yy.max()+1)]
        print(index, 'opaque bbox in cell', bbox)
        records.append(dict(cut=index, rectangle=dict(x=x,y=y,width=w,height=h),
                            file=str(p), sha256=sha(p), alpha128_bbox=bbox))
        crops.append(im)
    (D/'source-crops.json').write_text(json.dumps(dict(source=str(SOURCE),
        sha256=sha(SOURCE),dimensions=list(src.size),cuts=records),indent=2)+'\n')
    # Display only: exact isolated source cells against a neutral background.
    for i,im in enumerate(crops,1):
        preview(im,'#959399',1).save(D/f'source-crops/view-{i}.png')

def reduce(index, offset_x, offset_y):
    """One shared scale. Offsets locate cell origin in the logical canvas.

    Threshold alpha removes generated fringe; alpha-covered median RGB per
    logical cell is robust to the PNG's antialiasing. No bbox scaling.
    """
    a=np.array(Image.open(D/f'source-crops/cut-{index}.png').convert('RGBA'))
    out=np.zeros((84,96,4),np.uint8)
    for y in range(84):
        for x in range(96):
            sx0=round((x-offset_x)*SCALE); sx1=round((x+1-offset_x)*SCALE)
            sy0=round((y-offset_y)*SCALE); sy1=round((y+1-offset_y)*SCALE)
            block=a[max(0,sy0):max(0,sy1),max(0,sx0):max(0,sx1)]
            if block.size==0:
                continue
            mask=block[:,:,3]>=128
            if mask.sum()<0.45*(sx1-sx0)*(sy1-sy0):
                continue
            c=np.median(block[:,:,:3][mask],axis=0)
            dist=((RGB-c)**2*np.array([.30,.55,.15])).sum(axis=1)
            out[y,x,:3]=RGB[np.argmin(dist)]
            out[y,x,3]=255
    im=Image.fromarray(out)
    im.save(D/f'before/cut-{index}.png')
    preview(im,'#c4c2c6',8).save(D/f'before/cut-{index}-8x.png')
    return im

if __name__=='__main__':
    prepare()
