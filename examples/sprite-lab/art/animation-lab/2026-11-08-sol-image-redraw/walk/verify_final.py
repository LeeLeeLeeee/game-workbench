from pathlib import Path
from PIL import Image
import numpy as np,json,hashlib,struct
D=Path(__file__).resolve().parent
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
load=lambda n:json.loads((D/n).read_text())
stage=load('stage1.json');request=load('request.json');result=load('result.json')
keys=np.array(Image.open(D/'keyposes.png').convert('RGBA'))
sheet=np.array(Image.open(D/'sheet.png').convert('RGBA'))
assert sheet.shape==(84,768,4)
assert np.array_equal(sheet,np.array(Image.open(D/'draft-inspection.png').convert('RGBA')))
assert result['durations']==[100]*8 and request['loop'] is True
assert sha(D/'draft.aseprite')==result['asepriteSha256']
assert sha(D/'sheet.png')==result['pngSha256']
protected={n:sha(D/n)==v['sha256'] for n,v in stage['outputs'].items()}
assert all(protected.values())
source_checks={
 'walk-v1.png':sha(D.parent/'references/walk-v1.png')==stage['sourceHashes']['walk-v1.png'],
 'original.png':sha(D.parent/'shared/original.png')==stage['sourceHashes']['original.png'],
 'request.json':sha(D/'request.json')==stage['sourceHashes']['request.json']}
assert all(source_checks.values())
pal={tuple(bytes.fromhex(c[1:])) for c in request['source']['palette']}
a=sheet[:,:,3]
assert set(np.unique(a))=={0,255}
assert set(map(tuple,sheet[:,:,:3][a==255])).issubset(pal)
frames=[]
roles=['contact-near','down-near-support','passing-near-support-far-swing','up-near-toe-off-far-forward','contact-far','down-far-support','passing-far-support-near-swing','up-far-toe-off-near-forward']
under={j['frame']:j for j in load('inbetween-underlays.json')}
patches=load('final-corrections.json')['changes']
for n in range(1,9):
 im=sheet[:,(n-1)*96:n*96];alpha=im[:,:,3]
 assert not any([alpha[0].any(),alpha[-1].any(),alpha[:,0].any(),alpha[:,-1].any()])
 ki=(n+1)//2
 original=keys[:,(ki-1)*96:ki*96]
 diff=(im!=original).any(axis=2);ys,xs=np.where(diff)
 bbox=[int(xs.min()),int(ys.min()),int(xs.max()+1),int(ys.max()+1)] if len(xs) else None
 edits=[]
 if n%2==0:edits=load(f'inbetween-{n}-cleanup.json')['changes']
 edits=edits+[p for p in patches if p['frame']==n]
 if n%2:
  assert len(xs)==(3 if n==1 else 0)
  alteration='Only x=77,y=53..55 outer hand spur deleted.' if n==1 else 'Exact phase-1 key pixels.'
 else:
  alteration='Source raster region sampling for thigh/calf/hock/paw and forearm/rear arm; torso/head/tail shift by one logical pixel; artist cel cleanup. No per-frame scale or alpha blending.'
 frames.append(dict(index=n,role=roles[n-1],kind='key' if n%2 else 'inbetween',durationMs=100,originalKeyposeFrame=ki,sourceCut=stage['frames'][ki-1]['sourceCut'],actualSource=f'key-{ki}-after.png' if n%2==0 else 'keyposes.aseprite cel '+str(ki),keyDeltaPixelCount=int(diff.sum()) if n%2 else None,sourceToFinalChangedPixelCount=int(diff.sum()),sourceToFinalChangedBoundsExclusive=bbox,alteredPixelRegions=alteration,cleanupPixelWrites=len(edits),cleanupReasons=sorted({p['reason'] for p in edits}),cleanupRecord=f'inbetween-{n}-cleanup.json' if n%2==0 else ('final-corrections.json' if n==1 else None),landmarkRecord='inbetween-underlays.json' if n%2==0 else None))
# Inspect actual ASE header and compressed image cel chunks, not just PNG metadata.
b=(D/'draft.aseprite').read_bytes();sz,magic,count,w,h,depth=struct.unpack_from('<I5H',b)
assert sz==len(b) and magic==0xA5E0 and (count,w,h,depth)==(8,96,84,32)
off=128;celtypes=[];asedurations=[]
for n in range(count):
 size,fmagic,nchunks,duration=struct.unpack_from('<I3H',b,off);assert fmagic==0xF1FA;asedurations.append(duration);p=off+16
 types=[]
 for j in range(nchunks):
  cs,ct=struct.unpack_from('<IH',b,p)
  if ct==0x2005:types.append(struct.unpack_from('<H',b,p+13)[0])
  p+=cs
 assert types==[2];celtypes.append(types);off+=size
assert asedurations==[100]*8
with Image.open(D/'review-loop-2x.gif') as gif:
 assert gif.size==(192,168) and gif.n_frames==8 and gif.info['loop']==0
 gd=[]
 for n in range(gif.n_frames):gif.seek(n);gd.append(gif.info['duration'])
 assert gd==[100]*8
out=dict(version=1,motion='walk',stage=2,status='manager-review',canvas=[96,84],colorMode='RGB',aseColorDepth=32,frameCount=8,durationsMs=[100]*8,loop=True,floorLogicalY=81,sourceCutOrderForKeys=[1,4,3,2],requestedExecution=stage['requestedExecution'],confirmedBillingTier=None,artworkMethod='Actual phase-1 source-derived raster shapes, nonrigid landmark sampling underlays and artist-authored opaque pixel corrections applied inside Aseprite RGB cels by Lua. Not wholly hand-drawn original; no new image generation.',buildOrder=['phase2_build.py','phase2_cleanup.py','phase2_final_patch.py','phase2_aseprite.lua','independent Aseprite CLI export','phase2_panels.py','clip.py review --notes review.md','verify_final.py'],sourceHashes=stage['sourceHashes'],preservedPhase1Hashes={n:stage['outputs'][n]['sha256'] for n in ['keyposes.aseprite','keyposes.png','representative.aseprite','representative.png']},frames=frames,finalCorrections=patches,checks=dict(independentExportPixelMatch=True,clipReviewSucceeded=True,sourcePaletteAndBinaryAlpha=True,transparentPerimeter=True,editableCompressedImageCelTypes=celtypes,phase1HashesUnchanged=protected,protectedSourceHashesUnchanged=source_checks,localGifDimensions=[192,168],localGifDurationsMs=gd),visualReview=dict(observed='Actual independent ASE export: all phases on light/dark at 1x and 4x; feet and upper body enlargements; 7,8,1,2 seam sequence.',realtimePlaybackObserved=False,playbackLimitation='Shared Aseprite UI was in use by another motion worker; did not interfere. Static full sequence reviewed. Local 100ms and 300ms GIF artifacts saved; motion-speed toe skating and subtle popping remain unverified.',remainingLimitations=['Low far-leg contrast on dark background','Small source-key face/chest and rear-hand shape differences','Small arm counter-swing','Hidden joints cannot be verified'],notes='review.md'),outputs={n:dict(sha256=sha(D/n)) for n in ['draft.aseprite','sheet.png','result.json','review.md','final-4x-dark.png','final-4x-light.png','review-loop-2x.gif','review-loop-slow-2x.gif','draft-inspection.png']})
(D/'final.json').write_text(json.dumps(out,ensure_ascii=False,indent=2)+'\n')
print(json.dumps({'ok':True,'frames':count,'canvas':[w,h],'durations':asedurations,'keyChangedPixels':[f['keyDeltaPixelCount'] for f in frames if f['kind']=='key'],'draftSha256':sha(D/'draft.aseprite'),'sheetSha256':sha(D/'sheet.png'),'phase1Preserved':all(protected.values())},ensure_ascii=False))
