"""Artist-selected pixel patches, applied in actual Aseprite cels by phase2_aseprite.lua."""
from pathlib import Path
from PIL import Image
import json
D=Path(__file__).resolve().parent
pal=json.loads((D/'request.json').read_text())['source']['palette']
for n in [2,4,6,8]:
 im=Image.open(D/f'inbetween-{n}-underlay.png').convert('RGBA');out=im.copy();changes=[]
 def row(x,y,s,why):
  for k,c in enumerate(s):
   old=out.getpixel((x+k,y));new=(0,0,0,0) if c=='.' else (*bytes.fromhex(pal[int(c,16)][1:]),255)
   if old!=new:changes.append({'x':x+k,'y':y,'before':list(old),'after':list(new),'reason':why});out.putpixel((x+k,y),new)
 def erase(x0,y0,x1,y1,why):
  for y in range(y0,y1):row(x0,y,'.'*(x1-x0),why)
 if n==2:
  erase(62,69,69,75,'remove warped source crossing-contour filament outside actual calf')
  for x,y,s in [(41,50,'1331110'),(41,51,'1131180'),(42,52,'1112180'),(43,53,'000000')]:row(x,y,s,'redraw bent near wrist into closed palm with two attached claw tips')
  # Remove alpha pinhole at hip; preserve the near thigh overlay.
  row(45,56,'0444','pelvis side continuity behind bent wrist')
  row(47,60,'2000','connect far thigh shadow to pelvis')
  row(44,68,'2220','far calf taper without an outline spur')
  row(37,75,'11118180','lifted far paw: two separated tips and substantial toe bases')
  row(37,76,'44128200','lifted far paw underside')
  row(37,77,'0000000','lifted far sole angled after heel lift')
 elif n==4:
  erase(50,65,55,71,'remove source thigh boundary that warped into an isolated filament')
  row(32,65,'.','remove isolated tail/leg selection nib')
  row(36,68,'.','remove isolated calf contour nib')
  row(36,69,'.','clean outer calf stair')
  row(39,74,'3','fill false hock pinhole, preserve digitigrade notch')
  row(39,75,'3','hock volume above planted paw')
  row(40,76,'3','hock/ankle continuity')
  row(67,75,'112818180','far forward swing paw retains broad toes')
  row(68,76,'44282800','far swing underside turns down before contact')
 elif n==6:
  for x,y,s in [(44,51,'0440'),(44,52,'0444'),(44,53,'0444'),(44,54,'0444'),(44,55,'0444'),(44,56,'0444'),(44,57,'0444'),(44,58,'0044'),(44,59,'0004')]:row(x,y,s,'connect pelvis side behind far closed hand; remove selection slit')
  row(41,50,'12180','far wrist: attached pale tip on dark palm')
  row(41,51,'00000','close far palm outline')
  row(37,68,'333111140','near lifted calf: join fur plane to thigh without a notch')
  row(36,69,'433111100','near calf: continuous taper into raised hock')
  row(36,70,'4331100','near calf broad enough to carry source volume')
  row(35,71,'433110','near hock turn')
  row(36,75,'311818180','near lifted paw: restore separated bright tips')
  row(36,76,'441282800','near lifted paw toe bases')
 elif n==8:
  erase(50,64,56,75,'remove warped crossing contour filament from empty space between legs')
  row(44,63,'02222200','far trailing thigh joins calf with filled shadow plane')
  row(43,64,'02222200','far trailing knee width and continuous contour')
  row(41,65,'011122200','far trailing calf volume')
  row(40,66,'041111220','far trailing calf volume')
  row(40,67,'041111220','far trailing calf volume')
  row(40,68,'111112200','far trailing calf taper')
  row(40,69,'11122400','far hock turns back before paw')
  row(65,76,'4331110','near forward paw fills heel before landing')
  row(66,77,'11818180','near forward paw: three attached toe tips')
  row(67,78,'41282800','near forward paw angled sole')
  row(68,79,'000000','near forward sole ends above floor before next contact')
 # Extended hands use a deliberate coherent palm cluster, not warped isolated white pixels.
 # Source pose silhouettes supply the forearm; these rows repair only the small fist.
 starts={2:(67,49),4:(68,44),6:(70,47),8:(70,50)}
 x,y=starts[n]
 for dy,s in enumerate(['133340..','1113380.','0412200.','.011280.','..01100.','...80...','...00...']):row(x,y+dy,s,'redraw diagonal wrist/palm/claws after source-raster interpolation')
 # Outline nubs outside the compact fist are known sampling artifacts, not fingers.
 if n==2:
  erase(75,48,78,55,'remove detached old hand outline after wrist redraw')
 # Local artifact removal by explicit bounding regions only; never blanket-delete eye/claws.
 if n==4:row(71,50,'.','remove old claw outline after hand redraw')
 if n==8:row(61,54,'.','join thigh contour without detached outline nib')
 (D/f'inbetween-{n}-cleanup.json').write_text(json.dumps({'frame':n,'changes':changes},indent=2)+'\n')
 out.save(D/f'inbetween-{n}-cleanup-preview.png')
 print(n,len(changes))
