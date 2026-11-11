"""Display proofs and artifact audit from real Aseprite exports; never modifies art."""
from pathlib import Path
from PIL import Image, ImageDraw
import hashlib, json, struct
import numpy as np
D=Path(__file__).resolve().parent
LIGHT='#dedbd1'; DARK='#24232b'
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def back(im,bg):
 b=Image.new('RGBA',im.size,bg);b.alpha_composite(im);return b
sheet=Image.open(D/'keyposes.png').convert('RGBA')
independent=Image.open(D/'keyposes-independent.png').convert('RGBA')
assert sheet.size==(384,84) and np.array_equal(np.array(sheet),np.array(independent))
meta=json.loads((D/'keyposes-export.json').read_text())
assert len(meta['frames'])==4 and all(f['duration']==140 for f in meta['frames'])
header=(D/'keyposes.aseprite').read_bytes()
assert struct.unpack_from('<HHHHH',header,4)==(0xA5E0,4,96,84,32)
frames=[sheet.crop((i*96,0,(i+1)*96,84)) for i in range(4)]
expected=[D/'representative.png']+[D/f'clean/cut-{i}.png' for i in (2,3,4)]
for i,(im,path) in enumerate(zip(frames,expected),1):
 assert np.array_equal(np.array(im),np.array(Image.open(path).convert('RGBA')))
 alpha=np.array(im)[:,:,3]
 assert not alpha[0].any() and not alpha[-1].any() and not alpha[:,0].any() and not alpha[:,-1].any()
for name,bg in [('light',LIGHT),('dark',DARK)]:
 back(sheet,bg).resize((1536,336),Image.Resampling.NEAREST).save(D/f'keyposes-4x-{name}.png')
original=Image.open(D.parent/'shared/original.png').convert('RGBA')
comparison=Image.new('RGBA',(800,1832),LIGHT);draw=ImageDraw.Draw(comparison)
draw.text((8,8),'Registered original (4x) - appearance / palette reference',fill='black')
comparison.alpha_composite(original.resize((384,336),Image.Resampling.NEAREST),(0,24))
for j,text in enumerate(['IDLE / STAGE 1 - FOUR KEY POSES','Source: exact idle-v1.png raster','One common reduction factor: 7.75','Only per-cut source layout translations','96 x 84 RGB; four frames at 140 ms','Source-derived reduction + Aseprite pixel cleanup','Reference display resampling is NOT pixel art','No inbetweens or motion approval in this stage']):
 draw.text((410,40+j*26),text,fill='black')
source_data=json.loads((D/'source-crops.json').read_text())
for i,im in enumerate(frames):
 top=360+i*368
 draw.text((8,top+8),f'CUT {i+1}: source raster / common aligned display scale',fill='black')
 draw.text((408,top+8),'Actual Aseprite export / nearest 4x',fill='black')
 crop=Image.open(D/f'source-crops/cut-{i+1}.png').convert('RGBA')
 tx,ty=source_data['cuts'][i]['sourcePixelTranslation']
 src=crop.transform((384,336),Image.Transform.AFFINE,(7.75/4,0,-6.4*7.75-tx,0,7.75/4,-14.2*7.75-ty),Image.Resampling.BICUBIC)
 comparison.alpha_composite(src,(0,top+28))
 comparison.alpha_composite(im.resize((384,336),Image.Resampling.NEAREST),(400,top+28))
comparison.convert('RGB').save(D/'keypose-comparison.png')
comparison.crop((0,0,800,728)).convert('RGB').save(D/'representative-comparison.png')
before=Image.new('RGBA',(384,84))
for i in range(4):before.alpha_composite(Image.open(D/f'before/cut-{i+1}.png').convert('RGBA'),(96*i,0))
before.save(D/'before/reduced-strip.png')
proof=Image.new('RGBA',(1536,736),LIGHT);draw=ImageDraw.Draw(proof)
draw.text((8,8),'BEFORE: raster reduction + palette mapping (not final art)',fill='black')
proof.alpha_composite(before.resize((1536,336),Image.Resampling.NEAREST),(0,24))
draw.text((8,368),'AFTER: pixel corrections in real Aseprite cels / independently exported',fill='black')
proof.alpha_composite(sheet.resize((1536,336),Image.Resampling.NEAREST),(0,392))
proof.convert('RGB').save(D/'before-after.png')
details=Image.new('RGBA',(1024,740),LIGHT);draw=ImageDraw.Draw(details)
for i,im in enumerate(frames):
 x=i*256;draw.text((x+8,8),f'CUT {i+1} / actual export',fill='black')
 for label,box,scale,y in [('Face',(52,23,71,34),12,35),('Near fist',(68,47,78,59),12,210),('Far fist / elbow',(36,43,48,54),10,400),('Feet / ankle',(36,70,74,84),6,600)]:
  draw.text((x+8,y-15),label,fill='black');c=im.crop(box);details.alpha_composite(c.resize((c.width*scale,c.height*scale),Image.Resampling.NEAREST),(x+8,y))
details.convert('RGB').save(D/'details-export.png')
colors=set(json.loads((D/'request.json').read_text())['source']['palette'])
for im in frames:
 assert {('#%02x%02x%02x'%tuple(p[:3])) for p in np.array(im).reshape(-1,4) if p[3]} <= colors
result={
 'stage':1,'state':'awaiting_manager_keypose_review','motion':'idle','canvas':[96,84],'colorMode':'RGB','asepriteColorDepth':32,
 'frameCount':4,'durationsMs':[140]*4,'futureRequestFrameCount':6,'representativeIndexOneBased':1,
 'source':{'file':str(D.parent/'references/idle-v1.png'),'sha256':source_data['sha256'],'size':source_data['size'],'cropManifest':'source-crops.json'},
 'registeredAppearanceReference':{'file':str(D.parent/'shared/original.png'),'sha256':sha(D.parent/'shared/original.png')},
 'provenance':'Actual generated reference raster -> common-scale opaque-window median reduction -> request palette mapping -> artist-authored logical-pixel cleanup applied inside Aseprite editable RGB cels. Not wholly hand-drawn original art.',
 'commonReductionFactor':7.75,'targetOffset':[6.4,14.2],'sourcePixelTranslations':[c['sourcePixelTranslation'] for c in source_data['cuts']],
 'occupiedBoundsXYXYExclusive':[list(im.getbbox()) for im in frames],'commonFloorLastOpaqueY':82,
 'requestedRuntime':{'model':'gpt-6.1-sol','model_reasoning_effort':'high','service_tier':'fast','actualRuntimeAndBillingTierVerified':False},
 'artifacts':{n:{'sha256':sha(D/n)} for n in ['representative.aseprite','representative.png','keyposes.aseprite','keyposes.png','keyposes-independent.png','keypose-comparison.png','keyposes-4x-dark.png','keyposes-4x-light.png']},
 'verification':{'independentAsepriteExportPixelMatch':True,'individualCleanedCelPixelMatch':True,'transparentOnePixelPerimeter':True,'paletteMatch':True,'four140msFrames':True},
 'notVerified':['inbetweens','continuous playback','six-frame loop','hidden far fingers / rear body surfaces'],
}
(D/'stage1.json').write_text(json.dumps(result,indent=2,ensure_ascii=False)+'\n')
print(json.dumps({'dimensions':[96,84],'frames':4,'durationMs':140,'asepriteSHA256':result['artifacts']['keyposes.aseprite']['sha256'],'exportSHA256':result['artifacts']['keyposes.png']['sha256'],'independentExport':'pixel-exact','perimeter':'transparent'},indent=2))
