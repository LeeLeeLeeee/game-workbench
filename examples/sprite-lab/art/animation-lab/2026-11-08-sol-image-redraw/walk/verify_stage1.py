"""Artifact integrity checks; these are not an aesthetic/motion verdict."""
from pathlib import Path
from PIL import Image
import numpy as np,json,hashlib,struct
D=Path(__file__).resolve().parent
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
req=json.loads((D/'request.json').read_text());cropmeta=json.loads((D/'source-crops.json').read_text())
sheet=Image.open(D/'keyposes.png').convert('RGBA');other=Image.open(D/'independent-export.png').convert('RGBA')
assert sheet.size==(384,84) and np.array_equal(sheet,other)
a=np.array(sheet);palette={tuple(bytes.fromhex(s[1:])) for s in req['source']['palette']}
assert set(map(tuple,a[a[:,:,3]>0][:,:3]))<=palette
assert set(np.unique(a[:,:,3]))=={0,255}
info=[]
for i in range(4):
 frame=sheet.crop((i*96,0,(i+1)*96,84));f=np.array(frame)
 assert not f[0,:,3].any() and not f[-1,:,3].any() and not f[:,0,3].any() and not f[:,-1,3].any()
 frame.save(D/f'key-{i+1}-after.png')
 info.append({'index':i+1,'role':['contact-near','passing-near-support-far-swing','contact-far','passing-far-support-near-swing'][i],'sourceCut':[1,4,3,2][i],'bbox':list(frame.getbbox()),'durationMs':200,'png':f'key-{i+1}-after.png','sha256':sha(D/f'key-{i+1}-after.png')})
assert np.array_equal(sheet.crop((288,0,384,84)),Image.open(D/'representative.png').convert('RGBA'))
exp=json.loads((D/'keyposes-export.json').read_text());assert [f['duration'] for f in exp['frames']]==[200]*4
raw=(D/'keyposes.aseprite').read_bytes();size,magic,n,w,h,depth=struct.unpack_from('<IHHHHH',raw)
assert (magic,n,w,h,depth)==(0xA5E0,4,96,84,32)
# Inspect the saved ASE chunks: four actual editable RGB image cels, not linked references.
pos=128;celtypes=[];layers=[]
for i in range(n):
 fs,fm,nchunks=struct.unpack_from('<IHH',raw,pos);assert fm==0xF1FA
 q=pos+16
 for j in range(nchunks):
  cs,ct=struct.unpack_from('<IH',raw,q)
  if ct==0x2004:
   length=struct.unpack_from('<H',raw,q+22)[0];layers.append(raw[q+24:q+24+length].decode())
  if ct==0x2005:celtypes.append(struct.unpack_from('<H',raw,q+13)[0])
  q+=cs
 pos+=fs
assert len(celtypes)==4 and all(t in [0,2] for t in celtypes)
source=Image.open(cropmeta['source']).convert('RGBA')
for cut in cropmeta['cuts']:
 x,y,w,h=cut['rect'];exact=source.crop((x,y,x+w,y+h));actual=Image.open(D/f"source-crops/cut-{cut['index']}.png").convert('RGBA');assert np.array_equal(exact,actual)
assert sha(cropmeta['source'])==cropmeta['sha256']
assert sha(D.parent/'shared/original.png')==req['source']['sha256']
meta={'stage':1,'status':'awaiting-manager-keypose-review','motion':'walk','requestedExecution':{'model':'gpt-6.1-sol','model_reasoning_effort':'high','service_tier':'fast'},'confirmedBillingTier':None,'canvas':[96,84],'colorMode':'RGB','aseColorDepth':32,'frameCount':4,'durationsMs':[200]*4,'representativeIndexOneBased':4,'floorLogicalY':81,'commonSourcePixelsPerLogicalPixel':7.75,'sourceHashes':{'walk-v1.png':cropmeta['sha256'],'original.png':sha(D.parent/'shared/original.png'),'request.json':sha(D/'request.json')},'sourceCropsManifest':'source-crops.json','artworkMethod':'Exact source raster crops, shared-scale palette-vote reduction; artist-authored pixel and occlusion edits applied to actual Aseprite RGB cels by Lua. Not a wholly hand-drawn original. No new image generation; no previous Terra builder/base rig used.','sourceOrderCaveat':'Cuts 1/3 repeat forward near-leg contact silhouette; cuts 2/4 repeat near-leg swing silhouette. Source cuts 3/4 are reinterpreted with far/near tone planes and redrawn thigh seams. Final order is source cuts 1,4,3,2: near contact, near support/far swing, far contact, far support/near swing. Raster source order is not chronological.','outputs':{name:{'sha256':sha(D/name)} for name in ['keyposes.aseprite','keyposes.png','representative.aseprite','representative.png','independent-export.png','keypose-comparison.png','keyposes-4x-dark.png','keyposes-4x-light.png']},'frames':info,'artifactChecks':{'independentExportPixelMatch':True,'representativeMatchesKey4':True,'paletteAndBinaryAlpha':True,'transparentPerimeter':True,'exactLosslessCrops':True,'editableImageCelTypes':celtypes,'layers':layers,'protectedInputHashesUnchanged':True},'aestheticVerdict':'See visual-review.md; metadata checks are not an aesthetic verdict.','notPerformed':['inbetweens','motion replay','loop seam evaluation','approval','registration'],'phase2Target':{'frameCount':8,'durationsMs':[100]*8,'created':False}}
(D/'stage1.json').write_text(json.dumps(meta,indent=2)+'\n')
print(json.dumps({'checks':'artifact integrity verified','frames':info,'layers':layers,'celTypes':celtypes,'aseSHA256':sha(D/'keyposes.aseprite'),'exportSHA256':sha(D/'keyposes.png')},indent=2))
