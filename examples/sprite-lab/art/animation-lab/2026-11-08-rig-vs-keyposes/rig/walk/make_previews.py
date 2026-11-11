from pathlib import Path
from PIL import Image, ImageDraw
import sys
r = Path(__file__).resolve().parent
sheet = Image.open(r / sys.argv[1]).convert('RGBA')
frames = [sheet.crop((96*i, 0, 96*(i+1), 84)) for i in range(8)]
for name, bg in [('dark',(32,35,42)),('light',(232,232,232))]:
    for scale in (1,4):
        out = Image.new('RGB', (384*scale,168*scale), bg)
        for i, frame in enumerate(frames):
            im = frame.resize((96*scale,84*scale), Image.Resampling.NEAREST)
            out.paste(im, ((i%4)*96*scale,(i//4)*84*scale), im.getchannel('A'))
        out.save(r / f'contact-{name}-{scale}x.png')
    loop = Image.new('RGB', (5*96*4,92*4), bg)
    d = ImageDraw.Draw(loop)
    for i, n in enumerate([6,7,0,1,2]):
        im = frames[n].resize((384,336),Image.Resampling.NEAREST)
        loop.paste(im,(384*i,32),im.getchannel('A'))
        d.text((384*i+4,4),str(n),fill='white' if name=='dark' else 'black')
    loop.save(r/f'loop-boundary-{name}-4x.png')
    flat=[]
    for frame in frames:
        back=Image.new('RGBA', frame.size, (*bg,255));back.alpha_composite(frame)
        flat.append(back.convert('RGB').resize((384,336),Image.Resampling.NEAREST))
    flat[0].save(r/f'walk-preview-{name}.gif',save_all=True,append_images=flat[1:],duration=100,loop=0,disposal=2,optimize=False)
