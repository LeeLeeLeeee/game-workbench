"""Artist-selected pixel edits for application by Aseprite Lua, with before assertions."""
from PIL import Image
from pathlib import Path
import json
D=Path(__file__).resolve().parent
palette=json.loads((D/'request.json').read_text())['source']['palette']
C={c:i for i,c in enumerate(palette)}
def char(q):return '.' if q[3]==0 else '0123456789A'[C['#'+bytes(q[:3]).hex()]]
def edits(cut):
 im=Image.open(D/f'underlays/cut-{cut}-reduced.png').convert('RGBA'); out=im.copy();changes=[]
 def row(x,y,s,why):
  for dx,c in enumerate(s):
   X=x+dx;before=out.getpixel((X,y));after=(0,0,0,0) if c=='.' else (*bytes.fromhex(palette[int(c,16)][1:]),255)
   if before==after:continue
   changes.append({'x':X,'y':y,'before':list(before),'after':list(after),'reason':why});out.putpixel((X,y),after)
 return im,out,changes,row
im,out,changes,row=edits(2)
# Original identity: gold eye, separated teeth and short shadowed lower jaw.
row(66,30,'01110','muzzle underside: separate mouth from brown upper lip')
row(66,31,'18080','two visible separated tooth accents, not a white grin')
row(66,32,'0000','continuous lower jaw contour')
# Replace only reduced fist/wrist clusters, using the source diagonal knuckles.
for y,s in enumerate(['133340..','1113380.','0412200.','.011280.','..01100.','...80...','...00...'],48):
 row(69,y,s,'forward wrist into curled palm; three attached pale claw tips')
for y,s in enumerate(['133160','011120','018180','..0000'],47):
 row(42,y,s,'rear forearm/palm continuity and two exposed claw tips; remaining digit occluded')
# Remove reduction-only isolated outline nibs at tail tip, retaining stepped fur.
row(30,65,'2220020','tail edge: connect dark fur plane and remove false alpha pinhole')
row(30,66,'2200...','tail edge: compact pointed contour instead of isolated dark pixels')
row(30,67,'000....','tail edge: close tip')
# Unify loaded sole and separate paired toe highlights; retain source ankle kink.
row(45,79,'11118180','support paw: separated visible toes on continuous forefoot')
row(45,80,'44128200','support paw: preserve shadowed toe bases')
row(60,72,'118180','lifted paw: two visible toe/claw clusters')
row(60,73,'40800.','lifted paw: angled sole under curled toes')
(D/'representative-cleanup.json').write_text(json.dumps({'sourceCut':2,'targetFrame':4,'changes':changes},indent=2)+'\n')
im.save(D/'representative-before.png')
print('representative artist pixel edits',len(changes))
# Remaining poses are only authored after representative-observations.md was written.
assert (D/'representative-observations.md').exists()
for cut in [1,3,4]:
 im,out,changes,row=edits(cut)
 def retone(y,l,r,mapping,why):
  for x in range(l,r+1):
   c=char(out.getpixel((x,y)))
   if c in mapping:row(x,y,mapping[c],why)
 if cut>=3:
  # Hand-picked row selections follow SOURCE raster contours. No limb is generated
  # from polygons, rotated base parts, or translated rig pieces.
  # Keep existing far-leg outline and cross-section; alter planes/depth, never thin.
  far_start=({y:56 for y in range(56,62)}|{62:54,63:55,64:56,65:57,66:59,67:59,68:60,69:61,70:61,71:62,72:62,73:63,74:64,75:65,76:66,77:66,78:66,79:67,80:67,81:67}) if cut==3 else ({y:56 for y in range(53,61)}|{61:57,62:57,63:57,64:57,65:56,66:56,67:56,68:58,69:59,70:60,71:60,72:61,73:61})
  far_map={'3':'1','1':'2','5':'4','7':'5','6':'1'}
  for y,l in far_start.items():retone(y,l,82,far_map,'second half: source forward leg becomes far leg, retain full raster silhouette and shadow planes')
  near_ranges=([(61,44,52),(62,44,53),(63,44,53),(64,43,53),(65,42,51),(66,40,50),(67,39,49),(68,36,48),(69,35,47),(70,34,44),(71,34,41),(72,33,38),(73,32,37),(74,32,35),(75,31,35),(76,30,35),(77,30,37),(78,30,37),(79,30,38),(80,30,38)] if cut==3 else [(60,46,54),(61,46,54),(62,46,54),(63,46,53),(64,45,53),(65,44,53),(66,43,53),(67,43,52),(68,42,51),(69,42,50),(70,42,49),(71,41,48),(72,41,47),(73,41,47),(74,41,47),(75,41,47),(76,41,48),(77,41,50),(78,41,52),(79,42,53),(80,42,54)])
  for y,l,r in near_ranges:retone(y,l,r,{'1':'3','2':'1','4':'4','5':'5'},'second half: source rear support leg brought forward with warm fur plane; no silhouette resizing')
  if cut==3:
   for y,x,s in [(58,53,'11140'),(59,51,'111140'),(60,49,'1131140'),(61,48,'1331140'),(62,47,'1331140')]:row(x,y,s,'redraw crossing hip/thigh seam: near rear thigh now covers far extended thigh')
  else:
   for y,x,s in [(57,53,'1140'),(58,51,'11140'),(59,49,'111140'),(60,47,'1331140'),(61,46,'1331140')]:row(x,y,s,'redraw crossing hip/thigh seam: near support leg emerges in front of far raised leg')
  # Arm depth also alternates: source extended arm comes near, bent rear arm recedes.
  for y in range(38,50):retone(y,38,46,{'3':'1','1':'2','5':'4','7':'5'},'far bent arm: source shape retained, shadow planes behind torso')
  for y in range(42,50):retone(y,63,78,{'1':'3','2':'1','4':'4'},'near forward arm: restore warmer full forearm plane without changing source wrist angle')
 # Small source-aware cleanup, distinct coordinates per source cut.
 if cut==1:
  row(66,30,'01110','short dark mouth under muzzle')
  row(66,31,'18080','separated tooth accents')
  row(66,32,'0000','lower jaw continuity')
  for y,s in enumerate(['1113380.','0412200.','.011280.','..01100.','...80...','...00...'],53):row(69,y,s,'source diagonal fist into attached three claw tips')
  row(41,52,'18180','rear fist: two visible attached tips')
  row(35,79,'1418180','trailing foot: separate two toe accents')
  row(35,80,'41282800','trailing foot: lower toe bases to scene floor')
  row(35,81,'0000000','trailing sole corrected to shared floor')
  row(69,79,'111818180','front paw: three separated toe accents')
  row(69,80,'412828280','front paw: shadow under toes')
  row(31,65,'2000...','remove isolated tail outline nibs')
  row(31,66,'00.....','connect taper of tail tip')
 elif cut==3:
  row(66,29,'01110','dark mouth under original short muzzle')
  row(66,30,'18080','separate small fangs')
  row(66,31,'0000','lower jaw continuity')
  for y,s in enumerate(['133340..','1113380.','0412200.','.011280.','..01100.','...80...','...00...'],46):row(69,y,s,'near wrist: source drawn diagonal arm into three visible claws')
  row(43,49,'12180','far closed hand: visible claw stays attached')
  row(30,79,'311818180','near trailing paw: separate toe tips')
  row(30,80,'441282800','near trailing paw: keep toe bases substantial')
  row(30,81,'000000000','near trailing sole corrected to scene floor')
  row(70,79,'122818180','far extended paw: retain broad toes and two bright tips')
  row(70,80,'442828280','far extended paw: keep visible claw rhythm')
 elif cut==4:
  row(66,28,'01110','short muzzle mouth shadow')
  row(66,29,'18080','separated visible fang accents')
  row(66,30,'0000','lower jaw continuity')
  for y,s in enumerate(['133340..','1113380.','0412200.','.011280.','..01100.','...80...','...00...'],46):row(69,y,s,'near forward hand: attached palm/finger/claw sequence')
  row(42,49,'12180','far closed hand: preserve attached pale tip')
  row(61,70,'1128180','far raised paw: preserve full toe width and separated highlights')
  row(61,71,'4128280','far raised paw: angled sole')
  row(45,79,'331818180','near support paw: three toe accents')
  row(45,80,'441282800','near support paw: toe bases')
 # Keep the 1px transparent perimeter, checked before saving patches.
 assert all(out.getpixel((x,83))[3]==0 for x in range(96))
 (D/f'key-{cut}-cleanup.json').write_text(json.dumps({'sourceCut':cut,'targetFrame':{1:1,3:3,4:2}[cut],'changes':changes},indent=2)+'\n')
 im.save(D/f'source-cut-{cut}-before.png')
 print('key',cut,'artist pixel edits',len(changes))
