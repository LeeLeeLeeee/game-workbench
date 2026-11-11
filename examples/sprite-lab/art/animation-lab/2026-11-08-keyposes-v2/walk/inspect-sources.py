from PIL import Image, ImageDraw, ImageFont
from pathlib import Path
from hashlib import sha256
import json
P=Path(__file__).resolve().parent
base=Image.open(P/'../shared/base.png').convert('RGBA')
raw=Image.open(P/'../references/walk-v1.png').convert('RGBA')
font=ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial.ttf',11)
out=Image.new('RGB',(96*9+60,84*9+60),'#e3d9ca'); d=ImageDraw.Draw(out)
out.paste(base.resize((864,756),Image.Resampling.NEAREST),(48,36),base.resize((864,756),Image.Resampling.NEAREST).getchannel('A'))
for x in range(0,96,5):
 d.line((48+x*9,36,48+x*9,792),fill='#9c9185',width=1); d.text((48+x*9,19),str(x),fill='#24242b',font=font)
for y in range(0,84,5):
 d.line((48,36+y*9,912,36+y*9),fill='#9c9185',width=1); d.text((5,36+y*9),str(y),fill='#24242b',font=font)
out.save(P/'base-grid.png')
(P/'reference-crops').mkdir(exist_ok=True)
boxes=[(0,0,670,586),(670,0,1340,586),(0,586,670,1172),(670,586,1340,1172)]
data=[]
for i,b in enumerate(boxes,1):
 c=raw.crop(b); p=P/'reference-crops'/f'walk-cell-{i}.png'; c.save(p)
 data.append({'cell':i,'box_xywh':[b[0],b[1],b[2]-b[0],b[3]-b[1]],'sha256':sha256(p.read_bytes()).hexdigest()})
print(json.dumps({'raw_size':raw.size,'discarded_last_column_and_row_alpha_bbox':{'last_column':raw.crop((1340,0,1341,1173)).getchannel('A').getbbox(),'last_row':raw.crop((0,1172,1341,1173)).getchannel('A').getbbox()},'cells':data},indent=2))
