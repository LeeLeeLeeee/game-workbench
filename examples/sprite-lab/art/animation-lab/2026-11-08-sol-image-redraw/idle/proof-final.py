from PIL import Image,ImageDraw
from pathlib import Path
P=Path(__file__).resolve().parent
s=Image.open(P/'final-independent.png').convert('RGBA')
for name,bg in [('dark','#211d28'),('light','#dedcd0')]:
 out=Image.new('RGBA',s.size,bg);out.alpha_composite(s)
 out.resize((s.width*4,s.height*4),Image.Resampling.NEAREST).convert('RGB').save(P/f'final-4x-{name}.png')
 out.convert('RGB').save(P/f'final-1x-{name}.png')
# full poses in a 3 by 2 board, 8x for joint review
board=Image.new('RGBA',(96*3,84*2),'#dedcd0')
for i in range(6):board.alpha_composite(s.crop((i*96,0,(i+1)*96,84)),((i%3)*96,(i//3)*84))
board.resize((2304,1344),Image.Resampling.NEAREST).convert('RGB').save(P/'final-details-8x.png')
# Local review artifact, actual exported pixels, no interpolated colors or frames.
frames=[]
for i in range(6):
 f=Image.new('RGBA',(96,84),'#dedcd0');f.alpha_composite(s.crop((i*96,0,(i+1)*96,84)))
 frames.append(f.resize((192,168),Image.Resampling.NEAREST).convert('RGB'))
frames[0].save(P/'final-review-2x.gif',save_all=True,append_images=frames[1:],duration=140,loop=0,optimize=False,disposal=2)
frames[0].save(P/'final-review-slow-2x.gif',save_all=True,append_images=frames[1:],duration=420,loop=0,optimize=False,disposal=2)
