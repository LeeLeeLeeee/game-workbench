from pathlib import Path
import json, sys
from PIL import Image, ImageDraw
import numpy as np

D=Path(__file__).resolve().parent
ROOT=D.parent

def save(p, obj):
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(obj, ensure_ascii=False, indent=2)+'\n')

ramps={
 'skin':['#50592a','#8b9540','#b3bc62','#d8dc91'],
 'moss':['#415737','#60794a','#829e61','#aebc80'],
 'leather':['#614535','#8b6044','#b5875d','#d8ad7a'],
 'trousers':['#4d4c58','#6e6c79','#96939c'],
 'gold':['#89652b','#c79d4d','#f3d993'],
}
outline='#3b3430'
material_order=list(ramps)
allsyms='.123456789abcdefghijklmnopqrstuvwxyz'
symbols={'.':'transparent','1':'outline'}
for k in ramps:
 for i in range(len(ramps[k])):
  symbols[allsyms[len(symbols)]]=f'{k}.{i}'
sym={v:k for k,v in symbols.items()}
C=lambda ramp,step: sym[f'{ramp}.{step}']
body=['skin','moss','leather','trousers','gold']
legs=['trousers','leather']
P={
 'quiver':([14,23],'torso','back', [8,16],['leather','gold'],['base']),
 'cloak':([15,21],'torso','cape', [7,4],['moss'],['base']),
 'arm_far':([20,15],'torso','shoulder_far',[6,1],['skin','moss','leather'],['down','fwd_half','fwd','back']),
 'leg_far':([26,18],'torso','hip_far',[12,1],legs,['stand','reach','plant','push','back','trail','pass','swing']),
 'leg_near':([26,18],'torso','hip_near',[12,1],legs,['stand','reach','plant','push','back','trail','pass','swing']),
 'torso':([18,17],None,None,[0,0],body,['base']),
 'head':([27,16],'torso','neck',[14,13],['skin'],['side']),
 'eye':([3,3],'head','eye',[0,0],['skin','gold'],['open','closed']),
 'mouth':([3,2],'head','mouth',[0,0],['skin','gold'],['closed']),
 'hood':([24,18],'head','crown',[14,2],['moss'],['base']),
 'arm_near':([14,15],'torso','shoulder_near',[7,1],['skin','moss','leather'],['down','fwd','back_half','back']),
 'weapon':([19,27],'arm_near','wrist',[5,13],['leather','gold'],['bow']),
 'hand_near':([5,5],'weapon','grip',[2,1],['skin'],['fist']),
}
anchors={
 'torso':{'back':[2,7],'cape':[2,3],'shoulder_far':[8,4],'shoulder_near':[8,4], 'hip_far':[7,13], 'hip_near':[7,13], 'neck':[9,0]},
 'head':{'eye':[17,6], 'mouth':[17,11], 'crown':[14,0], 'nape':[9,12]},
 'weapon':{'grip':[5,13]},
}
armwrist={'down':[7,11],'fwd':[8,11],'back_half':[6,11],'back':[5,11]}
# Bounds allow ordinary changes of silhouette, but not arbitrary tile growth.
leg_budget={'dw':[-2,9],'dh':[-4,0],'dpx':[-30,30]}
arm_budget={'dw':[-4,12],'dh':[-5,1],'dpx':[-30,35]}
eye_budget={'dw':[-2,1],'dh':[-2,1],'dpx':[-8,2]}

def scaffold():
 colors={'outline':outline,'ramps':ramps,'material_order':material_order,
         'parts':{p:v[4] for p,v in P.items()},'grey_ramps':['trousers'],'fx_parts':[]}
 save(D/'gob_archer.colors.json',colors)
 pal=['GIMP Palette','Name: gob_archer','Columns: 8','#','  0   0   0\ttransparent']
 for name,h in [('outline',outline)]+[(f'{k}.{i}',h) for k in ramps for i,h in enumerate(ramps[k])]:
  rgb=[int(h[j:j+2],16) for j in (1,3,5)]
  pal.append('%3d %3d %3d\t%s'%(*rgb,name))
 (ROOT/'palettes').mkdir(exist_ok=True)
 (ROOT/'palettes/gob_archer.gpl').write_text('\n'.join(pal)+'\n')
 layers=[]
 for i,(p,(size,par,att,ref,allowed,variants)) in enumerate(P.items(),1):
  budget=leg_budget if p.startswith('leg_') else arm_budget if p.startswith('arm_') else eye_budget if p=='eye' else None
  layer={'layer':i,'part':p,'tile_size':size,'parent':par,'attach':att,'slack':1 if par is not None else 0,
   'base_variant':variants[0],'budget':budget,'kind':'equip' if p=='weapon' else 'body','variants':variants}
  layers.append(layer)
  for v in variants:
   a=anchors.get(p,{})
   if p=='arm_near': a={'wrist':armwrist[v]}
   data={'part':p,'variant':v,'tile_size':size,'ref':ref,'anchors':a,'open_region':[], 'budget':None,'ramps':allowed,'rows':None}
   if p=='leg_far':
    data.pop('rows'); data.pop('open_region'); data['from']='leg_near.'+v
    data['remap']=[{'from':C(r,j),'to':C(r,j-1)} for r in legs for j in range(1,len(ramps[r]))]
   save(D/f'parts/{p}.{v}.json',data)
 rules=[{'type':'one_variant','parts':['torso','head','mouth','hood','cloak','quiver','weapon','hand_near']},
        {'type':'variants','part':'eye','allow':['open','closed']},
        {'type':'inside','part':'eye','of':'head'}, {'type':'inside','part':'mouth','of':'head'},
        {'type':'not_cover','part':'hood','target':'eye'},{'type':'not_cover','part':'hood','target':'mouth'},
        {'type':'hang','part':'hand_near','of':'arm_near','target':'torso'}]
 # Layer order is a structural invariant for every potentially overlapping pair.
 for i,a in enumerate(P):
  for b in list(P)[:i]: rules.append({'type':'above','part':a,'target':b})
 spec={'char':'gob_archer','canvas':[64,64],'ground_y':61,'base_tag':'idle','airborne_tags':[],
       'facing':'right','palette':'palettes/gob_archer.gpl','colors':'gob_archer/gob_archer.colors.json',
       'symbols':symbols,'layers':layers,'groups':{'upper':[p for p in P if not p.startswith('leg_')], 'legs':['leg_far','leg_near']},'rules':rules}
 save(D/'parts/parts.json',spec)
 def frame(tag,n,variants,y,leg_off,ms,note):
  root=[25,y]; placed={}; qs=[]
  def calc(p):
   if p in placed:return placed[p]
   size,par,att,ref,_,_=P[p]; v=variants.get(p,P[p][5][0])
   if par is None: pos=root; q={'part':p,'variant':v,'at':pos,'z':0,'pos':pos}
   else:
    pp=calc(par); pa=anchors.get(par,{})
    if par=='arm_near': pa={'wrist':armwrist[variants.get('arm_near','down')]}
    ax,ay=pa[att]; off=[0,leg_off if p.startswith('leg_') else 0]
    pos=[pp[0]+ax-ref[0]+off[0],pp[1]+ay-ref[1]+off[1]]
    q={'part':p,'variant':v,'anchor':par+'.'+att,'offset':off,'z':0,'pos':pos}
   placed[p]=pos; qmap[p]=q; return pos
  qmap={}
  for p in P: calc(p)
  return {'label':f'{tag}:{n}','ms':ms,'note':note,'parts':[qmap[p] for p in P]}
 idle=[]
 for n in range(1,5):
  v={'leg_near':'stand','leg_far':'stand','arm_near':'down','arm_far':'down','eye':'closed' if n==4 else 'open'}
  y=34 if n in (2,3) else 33
  idle.append(frame('idle',n,v,y,-1 if n in (2,3) else 0,[250,250,250,150][n-1],['rest','breathe down','breathe down','blink'][n-1]))
 ns=['reach','plant','stand','push','back','trail','pass','swing']
 fs=['back','trail','pass','swing','reach','plant','stand','push']
 na=['back','back','back_half','down','fwd','fwd','down','back_half']
 fa=['fwd','fwd','fwd_half','down','back','back','down','fwd_half']
 walk=[]
 for n in range(1,9):
  v={'leg_near':ns[n-1],'leg_far':fs[n-1],'arm_near':na[n-1],'arm_far':fa[n-1],'eye':'open'}
  walk.append(frame('walk',n,v,34 if n in (1,2,5,6) else 33,0,100,['near contact','down','far passing','up','far contact','down','near passing','up'][n-1]))
 for tag,frames in [('idle',idle),('walk',walk)]: save(D/f'motions/{tag}.json',{'tag':tag,'direction':'forward','repeat':0,'formula':'pos = parent pos + parent anchor - ref + offset; root uses at','frames':frames})

if __name__=='__main__' and sys.argv[1]=='scaffold': scaffold()

def draw():
 from PIL import Image, ImageDraw
 def canvas(p):
  w,h=P[p][0]; im=Image.new('L',(w,h)); return im,ImageDraw.Draw(im)
 def draw_mask(p,shape,base,paints):
  mask,md=canvas(p); shape(md)
  w,h=mask.size
  pix=Image.new('L',(w,h),allsyms.index(base)); dr=ImageDraw.Draw(pix)
  paints(dr)
  m=np.asarray(mask)>0; a=np.asarray(pix).copy(); a[~m]=0
  pad=np.pad(m,1); edge=m & ~(pad[:-2,1:-1]&pad[2:,1:-1]&pad[1:-1,:-2]&pad[1:-1,2:]); a[edge]=1
  return a
 def poly(d,pts,c):d.polygon(pts,fill=allsyms.index(c))
 def rect(d,box,c):d.rectangle(box,fill=allsyms.index(c))
 def line(d,pts,c,w=1):d.line(pts,fill=allsyms.index(c),width=w,joint='curve')
 sk=lambda i:C('skin',i); mo=lambda i:C('moss',i); le=lambda i:C('leather',i); tr=lambda i:C('trousers',i); go=lambda i:C('gold',i)
 tiles={}
 # Hooded mantle flows behind the vest and legs.
 tiles['cloak','base']=draw_mask('cloak',lambda d:d.polygon([(7,0),(13,3),(12,11),(10,18),(7,20),(6,18),(3,20),(2,18),(0,19),(2,9),(3,4)],fill=255),mo(1),lambda d:(
  poly(d,[(4,4),(7,2),(10,4),(8,9),(3,17),(2,16)],mo(2)),
  poly(d,[(9,4),(12,5),(10,15),(7,18),(8,10)],mo(0)),
  line(d,[(4,12),(3,17)],mo(3),2)))
 # Quiver and three pale fletchings.
 def quiver_shape(d):
  d.polygon([(3,8),(11,7),(12,18),(9,21),(5,21),(3,18)],fill=255)
  d.line([(4,10),(1,3)],fill=255,width=2); d.line([(6,9),(4,1)],fill=255,width=2); d.line([(8,9),(8,0)],fill=255,width=3)
  d.polygon([(0,3),(3,3),(4,7),(2,6)],fill=255); d.polygon([(3,1),(6,1),(7,5),(5,5)],fill=255); d.polygon([(7,0),(10,1),(10,4),(8,4)],fill=255)
 tiles['quiver','base']=draw_mask('quiver',quiver_shape,le(1),lambda d:(
  poly(d,[(4,8),(10,7),(11,11),(4,12)],le(2)),rect(d,(5,12,10,18),le(0)),
  line(d,[(1,3),(3,6)],go(2),2),line(d,[(4,1),(6,5)],go(2),2),line(d,[(8,1),(9,4)],go(1),2),
  line(d,[(5,10),(10,9)],le(3),2)))
 # Leather vest with separate sash, buckle and lit shoulder.
 def torso_shape(d):d.polygon([(4,0),(12,0),(15,3),(16,8),(15,14),(13,16),(3,16),(1,13),(1,5)],fill=255)
 def torso_paint(d):
  poly(d,[(2,4),(6,1),(11,1),(8,8),(3,12),(2,11)],le(2)); poly(d,[(11,1),(14,3),(15,8),(14,13),(10,15),(9,8)],le(1))
  poly(d,[(2,4),(5,1),(8,1),(7,4),(3,7)],mo(1)); line(d,[(3,5),(7,2)],mo(2),2)
  line(d,[(4,10),(12,3)],le(0),2); line(d,[(5,10),(12,4)],le(3),1)
  rect(d,(3,11,14,12),le(0));rect(d,(10,10,13,13),go(0));rect(d,(11,10,13,13),go(1));rect(d,(12,11,13,12),go(2))
  rect(d,(5,13,8,15),le(1));line(d,[(5,13),(8,13)],le(3),1)
 tiles['torso','base']=draw_mask('torso',torso_shape,le(1),torso_paint)
 # Full hidden head beneath the hood; ear and hooked profile extend beyond it.
 def head_shape(d):
  d.polygon([(10,2),(17,2),(19,3),(20,6),(22,7),(24,9),(24,11),(21,10),(21,12),(19,12),(19,14),(11,14),(9,12),(8,10),(4,9),(0,6),(8,7),(9,4)],fill=255)
 def head_paint(d):
  poly(d,[(1,6),(8,7),(10,9),(9,10),(5,9)],sk(2)); line(d,[(3,7),(8,8)],sk(3),1)
  poly(d,[(11,3),(17,3),(19,5),(19,8),(22,8),(23,10),(19,9),(18,12),(12,12),(10,10)],sk(2))
  poly(d,[(10,5),(13,3),(17,3),(16,5),(12,8),(11,11),(9,9)],sk(1))
  line(d,[(15,11),(19,11)],sk(1),2);line(d,[(20,8),(22,9)],sk(3),2)
 tiles['head','side']=draw_mask('head',head_shape,sk(1),head_paint)
 # Eye and mouth are inset features, with the pupil and catchlight at a fixed position.
 tiles['eye','open']=np.array([[allsyms.index(go(2)),allsyms.index(go(1)),allsyms.index(go(1))],[allsyms.index(go(1)),allsyms.index(sk(0)),allsyms.index(go(1))],[0,0,0]],dtype=np.uint8)
 tiles['eye','closed']=np.array([[0,0,0],[allsyms.index(sk(0))]*3,[0,0,0]],dtype=np.uint8)
 tiles['mouth','closed']=np.array([[allsyms.index(sk(0))]*3,[0,0,0]],dtype=np.uint8)
 # Hood with the face and ear kept open; a rim wraps the forehead and jaw.
 def hood_shape(d):
  d.polygon([(3,8),(4,4),(7,1),(14,0),(19,2),(21,5),(20,7),(18,7),(16,5),(13,5),(11,7),(10,10),(10,14),(12,16),(9,17),(4,15),(3,12)],fill=255)
  d.polygon([(0,8),(8,8),(10,9),(10,11),(3,11)],fill=0)
 def hood_paint(d):
  poly(d,[(4,6),(6,3),(9,1),(14,1),(18,3),(19,5),(16,4),(11,4),(8,7)],mo(2))
  poly(d,[(4,6),(6,3),(9,2),(13,1),(11,3),(7,6)],mo(3)); poly(d,[(12,5),(16,4),(19,6),(17,6),(14,6),(11,10),(10,13),(9,13),(9,9)],mo(0))
  line(d,[(5,13),(7,15),(10,16)],mo(2),2)
 tiles['hood','base']=draw_mask('hood',hood_shape,mo(1),hood_paint)
 # Legs maintain a constant-width limb and a constant-size boot.
 spec={'stand':((12,7),(12,12),16),'reach':((15,6),(18,11),15),'plant':((14,7),(15,11),15),
       'push':((10,7),(9,12),16),'back':((9,6),(6,11),15),'trail':((9,6),(8,9),13),
       'pass':((10,6),(12,9),13),'swing':((14,6),(15,9),13)}
 for name,(knee,ankle,sole) in spec.items():
  ax,ay=ankle
  def shape(d,knee=knee,ankle=ankle,ax=ax,ay=ay,sole=sole):
   d.line([(12,0),knee,(ax,ay-1)],fill=255,width=6,joint='curve'); d.ellipse((knee[0]-2,knee[1]-2,knee[0]+2,knee[1]+2),fill=255)
   d.polygon([(ax-3,ay-2),(ax+2,ay-2),(ax+2,sole-3),(ax+4,sole-3),(ax+5,sole-2),(ax+5,sole),(ax-3,sole)],fill=255)
  def paint(d,knee=knee,ankle=ankle,ax=ax,ay=ay,sole=sole):
   line(d,[(11,0),(knee[0]-1,knee[1]),(ax-1,ay-2)],tr(2),3)
   line(d,[(13,0),(knee[0]+1,knee[1]),(ax+1,ay-2)],tr(0),2)
   poly(d,[(ax-3,ay-2),(ax+2,ay-2),(ax+2,sole-3),(ax+4,sole-3),(ax+5,sole-2),(ax+5,sole),(ax-3,sole)],le(1))
   rect(d,(ax-2,ay-2,ax+1,ay-1),le(2)); line(d,[(ax-2,sole-1),(ax+4,sole-1)],le(0),1)
   line(d,[(ax,sole-2),(ax+3,sole-2)],le(2),1)
  tiles['leg_near',name]=draw_mask('leg_near',shape,tr(1),paint)
 # Sleeve and wrist stay close to their own shoulder; the hand carries the bow.
 for name,wx in [(n,armwrist[n][0]) for n in armwrist]:
  mid=(round((7+wx)/2),6)
  def near_shape(d,wx=wx,mid=mid):d.line([(7,1),mid,(wx,11)],fill=255,width=6,joint='curve')
  def near_paint(d,wx=wx,mid=mid):
   line(d,[(6,1),(mid[0]-1,6),(wx-1,10)],sk(2),3)
   line(d,[(8,1),(mid[0]+1,6),(wx+1,10)],sk(0),2)
   line(d,[(mid[0],7),(wx,10)],le(1),5);line(d,[(mid[0]-1,7),(wx-1,10)],le(2),2)
  tiles['arm_near',name]=draw_mask('arm_near',near_shape,sk(1),near_paint)
 for name in P['arm_far'][5]:
  end={'down':(8,11),'fwd_half':(11,10),'fwd':(18,7),'back':(4,10)}[name]
  elbow={'down':(7,6),'fwd_half':(9,6),'fwd':(12,7),'back':(5,6)}[name]
  def far_shape(d,end=end,elbow=elbow):
   d.line([(6,1),elbow,end],fill=255,width=5,joint='curve'); d.ellipse((end[0]-2,end[1]-2,end[0]+2,end[1]+2),fill=255)
  def far_paint(d,end=end,elbow=elbow):
   line(d,[(6,1),elbow,end],mo(1),3); d.ellipse((end[0]-2,end[1]-2,end[0]+2,end[1]+2),fill=allsyms.index(sk(1)))
   line(d,[(end[0]-1,end[1]),(end[0]+1,end[1])],sk(2),1)
  tiles['arm_far',name]=draw_mask('arm_far',far_shape,mo(0),far_paint)
 # The bow has one fixed drawing; the hand is a child of its grip.
 def bow_shape(d):
  d.line([(15,0),(12,4),(8,8),(5,11),(5,15),(8,19),(12,23),(15,26)],fill=255,width=4,joint='curve')
  d.line([(15,0),(15,26)],fill=255,width=1)
 def bow_paint(d):
  line(d,[(14,1),(12,4),(8,8),(5,11),(5,15),(8,19),(12,23),(14,25)],le(2),2)
  line(d,[(5,11),(5,15)],le(3),1); line(d,[(15,2),(15,24)],go(1),1)
 tiles['weapon','bow']=draw_mask('weapon',bow_shape,le(1),bow_paint)
 def hand_shape(d):d.polygon([(1,0),(3,0),(4,1),(4,3),(3,4),(1,4),(0,3),(0,1)],fill=255)
 def hand_paint(d):rect(d,(1,1,3,3),sk(2));line(d,[(1,1),(3,1)],sk(3),1);line(d,[(2,3),(3,3)],sk(1),1)
 tiles['hand_near','fist']=draw_mask('hand_near',hand_shape,sk(1),hand_paint)
 # Write hand-drawn tiles. Only remove an outline at an overlap that is covered in every use.
 motions=[json.loads((D/f'motions/{t}.json').read_text()) for t in ('idle','walk')]
 layer=list(P)
 for name in P['leg_far'][5]:
  a=tiles['leg_near',name].copy()
  for r in legs:
   for j in range(1,len(ramps[r])): a[tiles['leg_near',name]==allsyms.index(C(r,j))]=allsyms.index(C(r,j-1))
  tiles['leg_far',name]=a
 for (p,v),a in list(tiles.items()):
  if p=='leg_far':continue
  mask=a>0; pad=np.pad(mask,1); edge=mask&~(pad[:-2,1:-1]&pad[2:,1:-1]&pad[1:-1,:-2]&pad[1:-1,2:]); safe=edge.copy(); seen=False
  relevant=[(p,v)] + ([('leg_far',v)] if p=='leg_near' else [])
  for m in motions:
   for fr in m['frames']:
    placements={q['part']:q for q in fr['parts']}
    for pp,vv in relevant:
     q=placements[pp]
     if q['variant']!=vv:continue
     seen=True; x,y=q['pos']; covered=np.zeros_like(mask)
     for other in layer[:layer.index(pp)]:
      qo=placements[other]; o=tiles[other,qo['variant']]; ox,oy=qo['pos']
      x0=max(x,ox); y0=max(y,oy); x1=min(x+a.shape[1],ox+o.shape[1]); y1=min(y+a.shape[0],oy+o.shape[0])
      if x1>x0 and y1>y0:covered[y0-y:y1-y,x0-x:x1-x] |= o[y0-oy:y1-oy,x0-ox:x1-ox]>0
     composite=np.zeros((64,64),dtype=bool)
     for other in layer:
      qo=placements[other]; o=tiles[other,qo['variant']]; ox,oy=qo['pos']
      x0=max(0,ox); y0=max(0,oy); x1=min(64,ox+o.shape[1]); y1=min(64,oy+o.shape[0])
      if x1>x0 and y1>y0:composite[y0:y1,x0:x1] |= o[y0-oy:y1-oy,x0-ox:x1-ox]>0
     for yy,xx in zip(*np.where(covered)):
      wx=x+xx; wy=y+yy
      if not (0<wx<63 and 0<wy<63 and composite[wy-1,wx] and composite[wy+1,wx] and composite[wy,wx-1] and composite[wy,wx+1]):covered[yy,xx]=False
     safe &= covered
  # Features are wholly inside the face by construction. All other exemptions are true overlaps.
  regs=[]
  for yy in range(a.shape[0]):
   xs=np.where(safe[yy])[0].tolist(); runs=[]
   for xx in xs:
    if not runs or xx>runs[-1][-1]+1:runs.append([xx])
    else:runs[-1].append(xx)
   for run in runs:regs.append([run[0],yy,len(run),1])
  for yy,xx in zip(*np.where(safe & (a==1))):
   neighbours=[int(a[y2,x2]) for y2,x2 in ((yy-1,xx),(yy+1,xx),(yy,xx-1),(yy,xx+1)) if 0<=y2<a.shape[0] and 0<=x2<a.shape[1] and a[y2,x2]>1]
   if neighbours:
    step=symbols[allsyms[neighbours[0]]].split('.')[0]; a[yy,xx]=allsyms.index(C(step,0))
   else:a[yy,xx]=allsyms.index(C(P[p][4][0],0))
  f=D/f'parts/{p}.{v}.json'; obj=json.loads(f.read_text());obj['rows']=[''.join(allsyms[int(c)] for c in row) for row in a];obj['open_region']=regs;save(f,obj)
 # Copy variants inherit their near limb's regions, including the edits above.

if __name__=='__main__' and sys.argv[1]=='draw': draw()
