"""Source-key pixel patch proposals. Actual editable cel edits happen in final-build.lua.
No interpolation, opacity blend, geometry rig or new generated imagery.
"""
import json, hashlib
from pathlib import Path
from PIL import Image
P=Path(__file__).resolve().parent
sheet=Image.open(P/'keyposes.png').convert('RGBA')
keys=[sheet.crop((i*96,0,(i+1)*96,84)) for i in range(4)]
frames=[x.copy() for x in [keys[0],keys[1],keys[2],keys[2],keys[3],keys[3]]]
ops=[[] for _ in frames]
def region(f, donor, box, reason):
 frames[f].paste(keys[donor].crop(box),box[:2]);ops[f].append({'donorKey':donor+1,'boxXYXY':list(box),'reason':reason})
# The two transitions stagger head/chest settling relative to shoulders, arms and tail.
region(3,1,(48,18,72,34),'Middle-height source face/muzzle clusters; shoulders and tail retain key 3 timing.')
region(3,1,(56,34,64,47),'Sternum and chest fur settle one logical pixel before the near arm.')
region(5,0,(48,18,72,36),'Head returns to exhaled height while lower chest and tail still lag at key 4.')
region(5,0,(56,36,65,41),'Upper pale chest fur returns before the lower sternum.')
# Preserve source-derived digitigrade volumes, remove generated knee/toe chatter.
for f in range(1,6):
 for y in range(61,84):
  left=45 if y<64 else 44 if y==64 else 43 if y==65 else 42 if y==66 else 40 if y==67 else 35
  for x in range(left,76):frames[f].putpixel((x,y),keys[0].getpixel((x,y)))
 ops[f].append({'donorKey':1,'region':'y61:83, left edge 45→35, right edge75','reason':'Stable planted paws, heel/calf and knee contour. No body translation.'})
# Hand-authored whole fur-plane rows (not a crossfade) on the two transition chest joins.
palette=json.loads((P/'request.json').read_text())['source']['palette']
colors={c:tuple(bytes.fromhex(h[1:]))+(255,) for c,h in zip('Od smlrhpwby'.replace(' ',''),palette)}
colors['.']=(0,0,0,0)
def row(f,x,y,s):
 for k,c in enumerate(s):frames[f].putpixel((x+k,y),colors[c])
 ops[f].append({'manualRow':[x,y,s]})
# I34: rounded chest edge / warm fur boundary, lower pale fur narrows into sternum.
row(3,56,34,'dswwhhms')
row(3,56,35,'phwwwwhh')
row(3,56,36,'ppwwwwhh')
row(3,56,37,'pphwwwhh')
row(3,56,38,'pphwwwhh')
row(3,56,39,'pdmpwhhh')
row(3,56,40,'sdddmmms')
# I41: broad upper chest; lower fur still follows the delayed shoulder phase.
row(5,56,36,'mhhppsOs')
row(5,56,37,'dwwwhhOO')
row(5,56,38,'pwwwwhhO')
row(5,56,39,'phwwwhhm')
row(5,56,40,'pdhhwhhm')
# Pixel proposals; Lua validates every before value against the source cel.
job={'source':str(P/'keyposes.aseprite'),'output':str(P/'draft.aseprite'),'palette':palette,'frames':[]}
for i,(im,baseindex) in enumerate(zip(frames,[0,1,2,2,3,3])):
 before=keys[baseindex];edits=[]
 for y in range(84):
  for x in range(96):
   a=before.getpixel((x,y));b=im.getpixel((x,y))
   if a!=b:edits.append({'x':x,'y':y,'before':list(a),'after':list(b)})
 job['frames'].append({'baseKey':baseindex+1,'durationMs':140,'operations':ops[i],'edits':edits})
(P/'final-build.json').write_text(json.dumps(job,indent=2)+'\n')
