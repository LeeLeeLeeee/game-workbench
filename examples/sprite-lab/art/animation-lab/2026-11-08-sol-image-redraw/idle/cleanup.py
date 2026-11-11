"""Artist-authored logical-pixel corrections, applied to editable cels by cleanup.lua.
No source/base cutout is reused; before and after values are audited per pixel.
"""
from pathlib import Path
from PIL import Image
import json, sys, subprocess
D=Path(__file__).resolve().parent
PALETTE=json.loads((D/'request.json').read_text())['source']['palette']
CHARS=dict(zip('Odsmlrhpwby',PALETTE))
def patch_image(i, specs):
 im=Image.open(D/f'before/cut-{i}.png').convert('RGBA'); edits={}
 for x,y,rows,reason in specs:
  for dy,row in enumerate(rows):
   for dx,ch in enumerate(row):
    if ch==' ':continue
    xx,yy=x+dx,y+dy
    color=[0,0,0,0] if ch=='.' else [*bytes.fromhex(CHARS[ch][1:]),255]
    before=list(im.getpixel((xx,yy)))
    if before==color:continue
    edits[(xx,yy)]={'x':xx,'y':yy,'before':before,'after':color,'reason':reason}
 # Exactly one operation for each pixel, preserving its original before value.
 return list(edits.values())
SPECS={1:[
 (63,28,['y'],'Restore registered yellow eye lost during reduction'),
 (61,29,['hhppd'],'Separate broad pale muzzle plane from pink cheek; source-based face cleanup'),
 (61,30,['hhOddddO'],'Keep wolf nose and continuous dark mouth under broad muzzle'),
 (62,31,['sdwdwOO'],'Restore two distinct visible ivory teeth; avoid beige speckled mouth'),
 (71,52,['dmmOO.','dmmdwO','sdmmsO','OsdmwO','.OdwOO','..OOO.'],'Redraw source low near fist at logical resolution: solid palm, continuous wrist and three separated claw tips'),
 (40,49,['dmd'],'Connect far wrist into bent fist using existing source fur ramp'),
 (41,50,['mmm'],'Clarify far fist knuckle plane against dark waist'),
 (42,51,['dd'],'Keep far palm attached to inward forearm, no invented hidden fingers'),
 (37,80,['OsdddwdwdwOO.','.OssssssssOO.','.OOOOOOOOOOO.'],'Clean far toes into three distinct ivory tips embedded in the foot contour'),
 (60,81,['OOssddwOwOwOO.'],'Keep three near toe claws inside the continuous foot contour; remove detached highlight'),
 (48,65,['ds'],'Break false two-pixel outline wedge inside far upper thigh'),
 (52,40,['mm'],'Join shoulder fur plane where reduction created dark internal dither'),
],2:[
 (62,27,['y'],'Restore yellow eye at source cut 2 eye position'),
 (60,28,['hhppd'],'Keep broad muzzle and pink cheek at source cut 2 position'),
 (60,29,['hhOddddO'],'Connect muzzle into continuous dark mouth'),
 (61,30,['sdwdwOO'],'Resolve the two ivory teeth at the source mouth height'),
 (71,52,['dmmOO.','dmmdwO','sdmmsO','OsdmwO','.OdwOO','..OOO.'],'Rebuild reduced low fist clusters: continuous brown wrist, solid palm, three ivory tips'),
 (40,49,['dmd'],'Join source far wrist into fist'),
 (41,50,['mmm'],'Connect far knuckle midtone plane'),
 (42,51,['dd'],'Keep far fist volume attached to wrist'),
 (37,80,['OsdddwdwdwOO.','.OssssssssOO.','.OOOOOOOOOOO.'],'Resolve far toe highlights as three connected tips'),
 (60,81,['OOssddwOwOwOO.'],'Resolve near toes inside foot outline, remove false outline holes'),
],3:[
 (62,26,['y'],'Restore source cut 3 yellow eye without moving the head'),
 (60,27,['hhppd'],'Preserve cut 3 raised broad muzzle and cheek'),
 (60,28,['hhOddddO'],'Keep nose and broad muzzle continuous'),
 (61,29,['sdwdwOO'],'Preserve two teeth at cut 3 mouth height'),
 (70,52,['dmmOO.','dmmdwO','sdmmsO','OsdmwO','.OdwOO','..OOO.'],'Repair cut 3 fist at its own inward silhouette; attached wrist and distinct claws'),
 (40,49,['dmd'],'Connect cut 3 bent far wrist through the knuckle plane'),
 (41,50,['mmm'],'Clarify cut 3 far hand volume'),
 (39,51,['d'],'Remove false internal outline notch inside far hand'),
 (37,80,['OsdddwdwdwOO.','.OssssssssOO.','.OOOOOOOOOOO.'],'Restore three far toe tips on the common floor'),
 (60,81,['OssddwOwOwOO.'],'Restore three near toe tips within cut 3 narrower foot contour'),
],4:[
 (63,27,['y'],'Restore source cut 4 yellow eye at its actual higher row'),
 (61,28,['hhppd'],'Rebuild broad muzzle/cheek separation lost in raster sampling'),
 (61,29,['hhOddddO'],'Reconnect broad muzzle and dark mouth plane'),
 (62,30,['sdwdwOO'],'Restore the same two visible teeth without morphing face identity'),
 (71,52,['dmmOO.','dmmdwO','sdmmsO','OsdmwO','.OdwOO','..OOO.'],'Resolve cut 4 low near fist from source: brown palm, attached wrist, three ivory tips'),
 (42,50,['mmm','sdd'],'Connect far wrist/knuckle planes without outlining hidden digits'),
 (37,80,['OsdddwdwdwOO.','.OssssssssOO.','.OOOOOOOOOOO.'],'Clean far foot shadow and three claw tips; remove sampled outline noise'),
 (60,81,['OOssddwOwOwOO.'],'Keep all near claw highlights attached inside the foot silhouette'),
]}
if __name__=='__main__':
 i=int(sys.argv[1]); edits=patch_image(i,SPECS[i]); dest=D/('representative.aseprite' if i==1 else f'clean/cut-{i}.aseprite')
 dest.parent.mkdir(exist_ok=True)
 job={'input':str(D/f'before/cut-{i}.png'),'output':str(dest),'export':str(D/('representative.png' if i==1 else f'clean/cut-{i}.png')),'palette':PALETTE,'edits':edits}
 f=D/f'cleanup-cut-{i}.json';f.write_text(json.dumps(job,indent=2))
 subprocess.run(['/opt/homebrew/bin/aseprite','-b','--script-param',f'job={f}','--script',str(D/'cleanup.lua')],check=True)
 print('Aseprite pixel edits',len(edits),'saved',dest)
