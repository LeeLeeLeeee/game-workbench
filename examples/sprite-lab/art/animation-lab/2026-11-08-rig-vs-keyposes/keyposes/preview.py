#!/usr/bin/env python3
from pathlib import Path
from PIL import Image, ImageDraw
import sys
HERE=Path(__file__).resolve().parent
source=Path(sys.argv[1]).resolve()
prefix=sys.argv[2]
sheet=Image.open(source).convert('RGBA')
assert sheet.size==(768,84)
frames=[sheet.crop((96*i,0,96*(i+1),84)) for i in range(8)]
for bg_name,bg in [('dark',(46,40,46)),('light',(226,220,207))]:
    for scale in (1,4):
        pad=4*scale; label=9*scale
        out=Image.new('RGB',(4*(96*scale+pad)+pad,2*(84*scale+label+pad)+pad),bg)
        draw=ImageDraw.Draw(out)
        for i,frame in enumerate(frames):
            x=pad+(i%4)*(96*scale+pad); y=pad+(i//4)*(84*scale+label+pad)
            draw.text((x+2*scale,y),str(i),fill=(170,165,160) if bg_name=='dark' else (80,76,74))
            fy=y+label
            im=frame.resize((96*scale,84*scale),Image.Resampling.NEAREST)
            out.paste(im,(x,fy),im.getchannel('A'))
        out.save(HERE/f'{prefix}-{bg_name}-{scale}x.png')
