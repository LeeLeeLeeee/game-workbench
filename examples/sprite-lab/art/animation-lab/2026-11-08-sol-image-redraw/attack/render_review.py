"""Review boards and independent export evidence; does not rebuild Aseprite art."""
import hashlib
import json
import struct
import subprocess
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
from reduce_source import D, PALETTE

def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()

def composite(im, bg='#d4d1c9', scale=1):
    b=Image.new('RGBA',im.size,bg)
    b.alpha_composite(im)
    return b.convert('RGB').resize((im.width*scale,im.height*scale),Image.Resampling.NEAREST)

def boards():
    sheet=Image.open(D/'keyposes.png').convert('RGBA')
    original=Image.open(D.parent/'shared/original.png').convert('RGBA')
    width=384; row=366
    board=Image.new('RGB',(width*3,row*4+36),'#d4d1c9')
    dr=ImageDraw.Draw(board)
    dr.text((12,10),'EXACT SOURCE CROP (display 4/7)       |       ACTUAL ASEPRITE EXPORT 4x       |       REGISTERED ORIGINAL 4x',fill='#252530')
    labels=['COIL  /  240ms','FULL EXTENSION  /  80ms','DESCENDING FOLLOWTHROUGH  /  200ms','LOWGUARD RETURN  /  280ms']
    for i,label in enumerate(labels):
        y=36+i*row
        dr.text((12,y),f'{i+1}  {label}',fill='#252530')
        src=Image.open(D/f'source-crops/cut-{i+1}.png').convert('RGBA')
        # Display scaling only. The exact crop above is neither quantized nor repaired.
        src=src.resize((round(src.width*4/7),round(src.height*4/7)),Image.Resampling.NEAREST)
        panel=Image.new('RGBA',(width,336),'#d4d1c9');panel.alpha_composite(src,(0,0))
        board.paste(panel.convert('RGB'),(0,y+22))
        actual=sheet.crop((i*96,0,(i+1)*96,84))
        board.paste(composite(actual,scale=4),(width,y+22))
        board.paste(composite(original,scale=4),(width*2,y+22))
    board.save(D/'keypose-comparison.png')
    ab=Image.new('RGB',(1536,724),'#d4d1c9');dr=ImageDraw.Draw(ab)
    dr.text((10,8),'BEFORE: raster median reduction + request palette (not final art)',fill='black')
    dr.text((10,370),'AFTER: actual Aseprite exports with recorded local pixel cleanup',fill='black')
    for i in range(4):
        ab.paste(composite(Image.open(D/f'before/cut-{i+1}.png').convert('RGBA'),scale=4),(i*384,26))
        ab.paste(composite(sheet.crop((i*96,0,(i+1)*96,84)),scale=4),(i*384,388))
    ab.save(D/'before-after.png')
    # Representative detail crops at 12x; full original + source remain in main board.
    details=[('FACE',(48,18,70,35)),('NEAR ARM / HAND',(58,31,92,45)),
             ('FAR ARM / HAND',(25,36,43,50)),('LEGS / HOCKS',(25,55,68,83))]
    actual=sheet.crop((96,0,192,84))
    detail=Image.new('RGB',(1032,770),'#d4d1c9');dr=ImageDraw.Draw(detail)
    for n,(label,box) in enumerate(details):
        x=(n%2)*516;y=(n//2)*385
        dr.text((x+6,y+6),label+' / actual ASE cut 2, 12x',fill='black')
        detail.paste(composite(actual.crop(box),scale=12),(x,y+24))
    detail.save(D/'representative-details-12x.png')

def evidence():
    subprocess.run(['/opt/homebrew/bin/aseprite','-b',str(D/'keyposes.aseprite'),
        '--sheet-type','horizontal','--format','json-array','--sheet',str(D/'keyposes-independent.png'),
        '--data',str(D/'keyposes-independent.json')],check=True)
    a=np.array(Image.open(D/'keyposes.png').convert('RGBA'))
    b=np.array(Image.open(D/'keyposes-independent.png').convert('RGBA'))
    assert np.array_equal(a,b)
    data=json.loads((D/'keyposes-independent.json').read_text())
    durations=[x['duration'] for x in data['frames']]
    assert durations==[240,80,200,280]
    assert a.shape==(84,384,4)
    assert set(np.unique(a[:,:,3]))=={0,255}
    colors={tuple(bytes.fromhex(c[1:])) for c in PALETTE}
    used={tuple(c[:3]) for c in a.reshape(-1,4) if c[3]}
    assert used<=colors
    assert np.array_equal(a[:,96:192],np.array(Image.open(D/'representative.png').convert('RGBA')))
    boxes=[]
    for i in range(4):
        alpha=a[:,i*96:(i+1)*96,3]
        assert not alpha[0].any() and not alpha[-1].any() and not alpha[:,0].any() and not alpha[:,-1].any()
        yy,xx=np.where(alpha>0)
        boxes.append([int(xx.min()),int(yy.min()),int(xx.max()+1),int(yy.max()+1)])
        assert yy.max()==82
    raw=(D/'keyposes.aseprite').read_bytes()
    magic,frames,w,h,depth=struct.unpack_from('<5H',raw,4)
    assert (magic,frames,w,h,depth)==(0xA5E0,4,96,84,32)
    pos=128;chunks=[]
    for i in range(frames):
        size,fmagic,nchunks=struct.unpack_from('<IHH',raw,pos)
        assert fmagic==0xF1FA
        q=pos+16;types=[]
        while q<pos+size:
            csize,ctype=struct.unpack_from('<IH',raw,q);types.append(ctype);q+=csize
        assert types.count(0x2005)==1 # actual editable image cel in every frame
        chunks.append(types);pos+=size
    j=dict(stage=1,status='keyposes_saved_for_manager_review',motion='attack',
        dimensions=dict(width=96,height=84,frames=4,strip_width=384),color_mode='RGB / 32-bit RGBA',
        representative_index_1based=2,durations_ms=durations,loop=False,
        source_hashes=dict(reference_sheet=sha(D.parent/'references/attack-v1.png'),
                           registered_original=sha(D.parent/'shared/original.png'),
                           request=sha(D/'request.json'),crop_manifest=sha(D/'source-crops.json')),
        files={name:dict(path=str(D/name),sha256=sha(D/name)) for name in
               ['keyposes.aseprite','keyposes.png','keyposes-independent.png','representative.aseprite','representative.png']},
        source_method='Raster-derived common 7:1 median reduction, request-palette mapping, explicit local pixel redraw applied inside Aseprite Lua. Not wholly hand-drawn and no image generation in this session.',
        requested_runtime=dict(model='gpt-6.1-sol',model_reasoning_effort='high',service_tier='fast'),
        confirmed_billing_tier=None,bounds_xyxy_exclusive=boxes,floor_y=82,
        verification=dict(real_aseprite_save=True,independent_export_pixels_equal=True,
                          representative_equals_frame2=True,editable_image_cels=4,art_layers=1,
                          palette_only=True,binary_alpha=True,transparent_perimeter=True),
        motion_review='Not performed: four key poses only; no inbetweens or replay verdict.',
        provenance_files=['reduce_source.py','reduction.json','author_cleanup.py','cleanup.lua','keyposes-cleanup.json','before-after.png'])
    (D/'stage1.json').write_text(json.dumps(j,indent=2,ensure_ascii=False)+'\n')
    print(json.dumps(dict(bounds=boxes,durations=durations,ase_sha256=sha(D/'keyposes.aseprite'),export_sha256=sha(D/'keyposes.png')),indent=2))

if __name__=='__main__':
    evidence()
    boards()
