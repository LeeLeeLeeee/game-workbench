"""Source-key raster inbetweens; dense landmark remapping, never color crossfades.
Explicit cleanup is applied as pixel edits in Aseprite. No polygon anatomy.
"""
from pathlib import Path
import hashlib,json,subprocess
import numpy as np
from PIL import Image,ImageDraw
D=Path(__file__).resolve().parent
ASE='/opt/homebrew/bin/aseprite'
PAL=json.loads((D/'request.json').read_text())['source']['palette']
COLORS=dict(zip('ODSLPHhpcBY',[list(bytes.fromhex(c[1:]))+[255] for c in PAL]));COLORS['.']=[0,0,0,0]
DUR=[160,120,60,60,80,140,160,220]
ROLES=['coil','loaded windup','launch / elbow opening','extended impact','downward strike transition','descending followthrough','recoil / guard approach','lowguard settle']
KEYS={1:1,4:2,6:3,8:4}

def digest(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def read(i):return np.array(Image.open(D/f'keypose-{i}.png').convert('RGBA'))
def tps(src,dst):
    # Inverse thin-plate raster correspondence: a discrete palette sample per destination pixel.
    p=np.asarray(dst,float);q=np.asarray(src,float);n=len(p)
    def basis(a,b):
        r=((a[:,None]-b[None,:])**2).sum(2)
        return r*np.log(np.maximum(r,1e-12))
    z=np.c_[np.ones(n),p]
    mat=np.block([[basis(p,p)+np.eye(n)*1e-5,z],[z.T,np.zeros((3,3))]])
    coef=np.linalg.solve(mat,np.r_[q,np.zeros((3,2))])
    yy,xx=np.mgrid[:84,:96];v=np.c_[xx.ravel(),yy.ravel()]
    v=np.c_[basis(v,p),np.ones(len(v)),v]@coef
    return np.rint(v).astype(int).reshape(84,96,2)

def remap(i,controls,face_shift):
    src=read(i);c=list(controls)
    # Head is translated coherently with the shoulder, rather than resampled feature by feature.
    hx,hy=face_shift
    for x,y in [(50,18),(61,18),(70,24),(70,33),(58,33),(50,29)]:c.append(((x,y),(x+hx,y+hy)))
    # Transparent perimeter and scene floor pin the field, not individual body bbox fitting.
    for p in [(0,0),(95,0),(0,83),(95,83),(48,0),(0,42),(95,70)]:c.append((p,p))
    m=tps([p for p,q in c],[q for p,q in c]);xx=m[:,:,0];yy=m[:,:,1]
    valid=(xx>=0)&(xx<96)&(yy>=0)&(yy<84)
    out=np.zeros_like(src);out[valid]=src[yy[valid],xx[valid]]
    # Protect all head clusters as the same raster translation. Neck remains in the smooth field.
    out[17+hy:35+hy,49+hx:72+hx]=src[17:35,49:72]
    out[[0,83],:]=0;out[:,[0,95]]=0
    return out

def addhand(c,center,move,angle=0):
    x,y=center;dx,dy=move;r=np.deg2rad(angle)
    for a,b in [(0,0),(-4,-4),(4,-4),(-4,5),(4,5)]:
        c.append(((x+a,y+b),(x+dx+a*np.cos(r)-b*np.sin(r),y+dy+a*np.sin(r)+b*np.cos(r))))

# Frame 2: deeper coil; chest/pelvis draw back, elbow folds and claw retracts.
c2=[((46,40),(45,41)),((58,39),(56,40)),((50,49),(48,50)),((46,57),(45,58)),
    ((36,38),(35,39)),((31,46),(30,47)),((38,52),(37,53)),
    ((62,48),(59,49)),((38,65),(38,66)),((60,64),(59,65)),
    ((31,77),(31,77)),((35,81),(35,81)),((54,75),(54,75)),((61,81),(61,81)),
    ((16,62),(15,63)),((28,57),(27,58))]
addhand(c2,(72,55),(-4,-1));
# Frame 3: all upper-body weight and elbow/wrist advance toward the impact, open claw rising.
c3=[((46,37),(46,38)),((58,36),(58,38)),((49,47),(49,48)),((47,55),(47,56)),
    ((36,39),(37,39)),((30,46),(31,47)),((69,40),(67,45)),((75,40),(71,45)),
    ((40,66),(41,66)),((59,63),(60,63)),((29,77),(31,77)),((34,81),(36,81)),
    ((54,75),(54,75)),((61,81),(61,81)),((17,63),(16,63)),((30,56),(30,57))]
addhand(c3,(85,38),(-7,8),-10)
# Frame 5: torso commits forward; the entire near arm arcs down from shoulder through elbow.
c5=[((46,37),(47,38)),((59,36),(60,38)),((50,47),(51,48)),((47,55),(47,56)),
    ((36,39),(36,39)),((30,46),(30,46)),((70,40),(69,44)),((76,40),(75,48)),
    ((40,66),(39,66)),((59,63),(60,63)),((29,77),(29,77)),((34,81),(34,81)),
    ((54,75),(54,75)),((61,81),(61,81)),((17,63),(16,63)),((30,56),(30,56))]
addhand(c5,(85,38),(-2,11),28)
# Frame 7: broad source arm bends inward while torso rises toward guard, no detached hand.
c7=[((46,38),(46,38)),((60,40),(59,39)),((50,48),(50,47)),((47,56),(48,55)),
    ((35,39),(36,39)),((27,46),(30,47)),((68,49),(65,48)),((73,54),(70,51)),
    ((39,66),(40,66)),((60,64),(61,64)),((28,77),(30,77)),((33,81),(35,81)),
    ((54,75),(55,75)),((61,81),(62,81)),((15,63),(16,63)),((29,56),(30,56))]
addhand(c7,(78,58),(-5,-4),-10)
IB={2:(1,c2,(-1,1)),3:(2,c3,(0,1)),5:(2,c5,(0,0)),7:(3,c7,(-1,0))}

def build():
    (D/'phase2-before').mkdir(exist_ok=True)
    jobs=[];records=[]
    for f in range(1,9):
        if f in KEYS:
            key=KEYS[f];a=read(key);controls=[];shift=[0,0]
        else:
            key,controls,shift=IB[f];a=remap(key,controls,shift)
        underlay=D/'phase2-before'/f'frame-{f}.png';Image.fromarray(a).save(underlay)
        patches=[]
        def pixel(x,y,s,reason):
            before=a[y,x].tolist();after=COLORS[s]
            if before==after:return
            patches.append(dict(x=x,y=y,before=before,after=after,reason=reason));a[y,x]=after
        # Subsequent inspected contour/feature cleanup lives here, then is applied by real Aseprite Lua.
        for x,y,row,reason in EDITS.get(f,[]):
            for dx,s in enumerate(row):pixel(x+dx,y,s,reason)
        jobs.append(dict(underlay=str(underlay),duration=DUR[f-1],patches=patches))
        records.append(dict(frame=f,role=ROLES[f-1],duration_ms=DUR[f-1],keypose_frame=KEYS.get(f),
            raster_source_keypose=key,landmarks=controls,face_translation=shift,pixel_edits=patches))
    job=dict(output=str(D/'draft.aseprite'),palette=PAL,frames=jobs)
    (D/'phase2-cleanup.json').write_text(json.dumps(job,indent=2)+'\n')
    subprocess.run([ASE,'-b','--script-param',f'job={D/"phase2-cleanup.json"}','--script',str(D/'cleanup.lua')],check=True)
    subprocess.run([ASE,'-b',str(D/'draft.aseprite'),'--sheet-type','horizontal','--format','json-array','--sheet',str(D/'final-export.png'),'--data',str(D/'final-export.json')],check=True)
    (D/'phase2-frames.json').write_text(json.dumps(records,indent=2)+'\n')
    render()

def render():
    sheet=Image.open(D/'final-export.png').convert('RGBA')
    for name,color in [('light','#d4d1c8'),('dark','#262631')]:
        b=Image.new('RGBA',sheet.size,color);b.alpha_composite(sheet)
        b.convert('RGB').save(D/f'final-1x-{name}.png')
        b.resize((sheet.width*4,sheet.height*4),Image.Resampling.NEAREST).convert('RGB').save(D/f'final-4x-{name}.png')
    # Review only. Last-frame pause is not the production duration or loop flag.
    gif=[]
    for f in range(8):
        im=Image.new('RGBA',(96,84),'#d4d1c8');im.alpha_composite(sheet.crop((f*96,0,(f+1)*96,84)))
        gif.append(im.resize((192,168),Image.Resampling.NEAREST).convert('RGB'))
    gif[0].save(D/'review-2x.gif',save_all=True,append_images=gif[1:],duration=DUR[:-1]+[DUR[-1]+500],loop=0,disposal=2)

# Logical-pixel redraw after inspecting remapped hands: remove stretched duplicate
# tips and rebuild connected palms/three hooked branches plus lower thumb.
def region(x,y,rows,reason):return [(x,y+i,row,reason) for i,row in enumerate(rows)]
EDITS={
3: region(75,39,['.'*11]*14,'Erase stretched source-hand sampling footprint before local redraw') + region(75,40,[
    '...OOOOO...', '..OLhDDOO..', '..OLDDcO.O.', '.OLDDSO..O.', 'OLDDSOOOO..',
    'LDDDDDhcDO.', 'DDDDSOO.OO.', 'DDDDDhcDO..', 'DDDDOO.DO..', 'ODDDO..OO..',
    '.ODcDO.....', '..OOO......'], 'Redraw launch palm and distinct claw clefts; remove doubled lower tip'),
5: region(80,43,['.'*11]*12,'Remove jagged remapped digit outline and detached source-edge spur') + region(80,44,[
    '..OOOO....', '.OLDDDO...', 'OLDDhhcO..', 'LDDDDS.O..', 'DDDDDOOO..',
    'DDDDDhcO..', 'ODDSOO.O..', '.ODDhcO...', '..ODO.O...', '...OcO....',
    '....OO....'], 'Redraw turning palm with three hooked tips and lower thumb; wrist continues forearm plane'),
7: region(68,52,['.'*10]*7,'Replace compressed descending hand footprint') + region(68,52,[
    'DDDDDDLO.', 'OcDDDDDDO', 'OOODDDDcO', '..OcODOOO', '..OOOcO..', '.....OO..'],
    'Redraw recovery hand at its diagonal angle with connected palm and downward claws'),
}
if __name__=='__main__':build()
