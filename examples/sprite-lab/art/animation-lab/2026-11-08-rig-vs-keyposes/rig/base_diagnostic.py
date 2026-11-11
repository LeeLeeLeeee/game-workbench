from PIL import Image,ImageDraw,ImageFont
from pathlib import Path
import numpy as np
root=Path('examples/sprite-lab/art/animation-lab/2026-11-08-rig-vs-keyposes'); im=Image.open(root/'rig/base-trial-1.png').convert('RGBA'); src=Image.open('examples/sprite-lab/assets/characters/werewolf_sheet/기준그림.png').convert('RGBA'); a=np.array(im);b=np.array(src)
for x0,y0,x1,y1 in [(48,18,72,34),(37,34,53,54),(60,32,84,57)]:
 print('bbox',x0,y0,x1,y1,'changed source=',np.any(a[y0:y1,x0:x1]!=b[y0:y1,x0:x1],axis=2).sum())
 cols=sorted({tuple(c) for c in a.reshape(-1,4) if c[3]}); keys='0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';cmap={c:keys[i] for i,c in enumerate(cols)};print(' '.join(f'{cmap[c]}=#{c[0]:02x}{c[1]:02x}{c[2]:02x}' for c in cols))
 for y in range(y0,y1): print(f'{y:02d}', ''.join(cmap.get(tuple(a[y,x]),'.') for x in range(x0,x1)))
 print('x=', ''.join(str(x//10%10) for x in range(x0,x1))); print('x=', ''.join(str(x%10) for x in range(x0,x1)))
scale=20;bg=Image.new('RGBA',im.size,(232,232,232,255));bg.alpha_composite(im);out=bg.resize((1920,1680),Image.Resampling.NEAREST);d=ImageDraw.Draw(out)
for x in range(96):
 d.line((x*scale,0,x*scale,1680),fill=(170,170,170,100));d.text((x*scale+1,340),str(x),fill='red')
for y in range(84):
 d.line((0,y*scale,1920,y*scale),fill=(170,170,170,100));d.text((720,y*scale),str(y),fill='red')
out.crop((700,640,1700,1160)).save(root/'rig/base-arm-grid.png')
