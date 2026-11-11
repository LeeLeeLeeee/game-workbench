from pathlib import Path
from PIL import Image,ImageDraw
D=Path(__file__).resolve().parent
N=Image.Resampling.NEAREST

def composite(im,bg):
 p=Image.new('RGBA',im.size,(*bg,255));p.alpha_composite(im);return p.convert('RGB')
def representative():
 before=Image.open(D/'representative-before.png').convert('RGBA');after=Image.open(D/'representative.png').convert('RGBA');orig=Image.open(D.parent/'shared/original.png').convert('RGBA')
 panel=Image.new('RGB',(1152,840),(34,32,39));dr=ImageDraw.Draw(panel)
 for col,(label,im) in enumerate([('Registered original',orig),('Source reduction BEFORE',before),('Aseprite AFTER: key 4',after)]):
  dr.text((col*384+8,8),label,fill='white')
  panel.paste(composite(im,(211,208,199)).resize((384,336),N),(col*384,30))
  panel.paste(composite(im,(32,29,37)).resize((384,336),N),(col*384,380))
  panel.paste(composite(im,(211,208,199)),(col*384+144,742))
 panel.save(D/'representative-review.png')
 # actual source crop next to detailed full-scale export regions.
 src=Image.open(D/'source-crops/cut-2.png').convert('RGBA')
 panel=Image.new('RGB',(1056,720),(208,205,196));dr=ImageDraw.Draw(panel)
 panel.paste(composite(src,(208,205,196)),(0,30));dr.text((10,10),'Exact cut 2 / source pixels',fill='black')
 for j,(name,box) in enumerate([('face / chest',(54,23,73,43)),('rear wrist',(38,39,51,53)),('front wrist',(65,44,79,56)),('legs / ankle',(40,52,69,82))]):
  x=680+(j%2)*180;y=30+(j//2)*340
  crop=after.crop(box);crop=crop.resize((crop.width*5,crop.height*5),N)
  panel.paste(composite(crop,(32,29,37)),(x,y+20));dr.text((x,y),name,fill='black')
 panel.save(D/'representative-details.png')
if __name__=='__main__':representative()

def keyposes():
 sheet=Image.open(D/'keyposes.png').convert('RGBA')
 for theme,bg in [('dark',(32,29,37)),('light',(211,208,199))]:
  composite(sheet,bg).resize((1536,336),N).save(D/f'keyposes-4x-{theme}.png')
 # Four exact source cuts downscaled solely for the display comparison, not extraction.
 panel=Image.new('RGB',(1210,1116),(43,40,47));dr=ImageDraw.Draw(panel)
 orig=Image.open(D.parent/'shared/original.png').convert('RGBA')
 for i in range(4):
  y=i*279
  dr.text((10,y+8),f'Key {i+1} / exact source cut {[1,4,3,2][i]} display at 0.4x',fill='white')
  src=Image.open(D/f'source-crops/cut-{[1,4,3,2][i]}.png').convert('RGBA')
  src=src.resize((round(src.width*.4),round(src.height*.4)),Image.Resampling.LANCZOS)
  panel.paste(composite(src,(211,208,199)),(10,y+28))
  key=sheet.crop((i*96,0,(i+1)*96,84))
  dr.text((300,y+8),'Aseprite export 3x + true 1x',fill='white')
  panel.paste(composite(key,(211,208,199)).resize((288,252),N),(300,y+27))
  panel.paste(composite(key,(32,29,37)).resize((288,252),N),(600,y+27))
  panel.paste(composite(key,(211,208,199)),(910,y+60))
  dr.text((1010,y+8),'Registered original 2x',fill='white')
  panel.paste(composite(orig,(211,208,199)).resize((192,168),N),(1010,y+60))
 panel.save(D/'keypose-comparison.png')
 # A/B evidence of depth correction in final two keys.
 p=Image.new('RGB',(1152,672),(211,208,199));dr=ImageDraw.Draw(p)
 for row,i in enumerate([3,2]):
  for col,im in enumerate([Image.open(D/f'underlays/cut-{[1,4,3,2][i-1]}-reduced.png').convert('RGBA'),sheet.crop(((i-1)*96,0,i*96,84))]):
   p.paste(composite(im,(211,208,199)).resize((384,336),N),(col*576,row*336))
 p.save(D/'depth-correction-before-after.png')
if __name__=='__main__' and (D/'keyposes.png').exists():keyposes()
