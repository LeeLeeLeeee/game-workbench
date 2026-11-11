"""Final contour corrections; phase-1 artwork is never overwritten.
Run after phase2_cleanup.py, before phase2_aseprite.lua.
"""
from PIL import Image
from pathlib import Path
import json
D=Path(__file__).resolve().parent
changes=[]
for n,source,pts,reason in [
 (1,'key-1-after.png',[(77,y) for y in range(53,56)],'remove three-pixel outer-hand contour spur; claw-bearing paw remains unchanged'),
 (8,'inbetween-8-cleanup-preview.png',[(25,67),(26,67)],'remove diagonal two-pixel tail-edge nib introduced by raster warp')]:
 before=Image.open(D/source).convert('RGBA');after=before.copy()
 for x,y in pts:
  changes.append(dict(frame=n,x=x,y=y,before=list(before.getpixel((x,y))),after=[0,0,0,0],reason=reason))
  after.putpixel((x,y),(0,0,0,0))
 out=Image.new('RGB',(768,336),'#d5d2c7')
 for i,im in enumerate([before,after]):
  q=im.resize((384,336),Image.Resampling.NEAREST);out.paste(q,(i*384,0),q)
 out.save(D/f'final-correction-frame-{n}-before-after.png')
(D/'final-corrections.json').write_text(json.dumps({'changes':changes},indent=2)+'\n')
