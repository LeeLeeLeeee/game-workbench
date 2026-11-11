#!/usr/bin/env python3
"""Draw route B's eight explicitly described outlines from the locked pixel Base.

No rig, inverse kinematics, pose interpolation, scaling, or generated-image pixels.
The shapes below are the authored drawings, on the fixed 96x84 canvas.
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter
import json

HERE = Path(__file__).resolve().parent
BASE = Image.open(HERE.parent / 'shared/base.png').convert('RGBA')
W, H = BASE.size
O = (30, 23, 30, 255)
DARK = (62, 44, 41, 255)
MID = (97, 69, 59, 255)
LIGHT = (135, 101, 82, 255)
PURPLE = (78, 53, 69, 255)
ROSE = (129, 81, 93, 255)
CREAM = (240, 227, 189, 255)
T = (0, 0, 0, 0)

# Silhouettes, shadow/highlight masses, and paw placement are intentionally keyed
# as drawings. All polygons use integer pixel vertices in the same canvas.
POSES = {
 'front': {
  'outline': [(52,59),(55,57),(60,57),(64,60),(67,63),(68,65),(68,67),(66,69),(64,71),(62,73),(62,75),(64,77),(66,78),(66,80),(62,80),(60,78),(58,77),(57,75),(57,73),(59,70),(60,68),(57,67),(54,66),(52,64)],
  'shadow': [(52,59),(57,58),(56,64),(58,67),(61,68),(59,71),(58,75),(61,78),(62,80),(57,79),(55,74),(56,69),(53,66)],
  'light': [(58,58),(62,59),(65,62),(67,64),(66,66),(63,67),(59,65),(58,63)],
  'foot': (60,78),
 },
 'down': {
  'outline': [(52,60),(55,58),(60,58),(64,61),(66,63),(66,66),(64,68),(61,70),(59,72),(58,74),(58,76),(60,78),(60,80),(56,80),(54,78),(53,76),(53,73),(54,71),(56,69),(55,67),(52,66),(51,63)],
  'shadow': [(52,59),(57,59),(56,65),(58,68),(56,71),(54,74),(55,77),(57,79),(53,79),(51,74),(52,70),(53,67),(51,65)],
  'light': [(58,59),(62,60),(64,62),(65,65),(63,66),(60,66),(57,64)],
  'foot': (55,78),
 },
 'support': {
  'outline': [(51,59),(55,57),(59,58),(63,61),(64,64),(64,66),(62,68),(59,70),(56,72),(54,74),(54,77),(55,79),(54,80),(50,80),(49,78),(48,75),(49,72),(51,70),(53,68),(54,66),(52,64),(50,63)],
  'shadow': [(50,59),(55,58),(55,63),(57,66),(55,69),(52,72),(51,75),(52,79),(49,79),(47,75),(48,71),(51,68),(50,65)],
  'light': [(57,59),(60,60),(62,62),(63,64),(61,66),(58,66),(56,64)],
  'foot': (50,78),
 },
 'toe': {
  'outline': [(50,58),(54,57),(57,59),(56,62),(54,65),(52,67),(49,69),(47,71),(45,73),(44,75),(44,77),(46,79),(48,80),(47,82),(44,82),(41,80),(40,78),(40,75),(41,72),(43,69),(46,66),(48,63)],
  'shadow': [(49,59),(54,58),(53,63),(50,66),(47,69),(44,72),(42,76),(42,79),(46,81),(42,82),(39,79),(39,75),(41,71),(44,67),(47,63)],
  'light': [(51,59),(55,59),(54,63),(51,66),(48,68),(46,70),(44,70),(47,65)],
  'foot': (44,78),
 },
 'rear': {
  'outline': [(48,58),(53,58),(55,60),(54,63),(51,66),(48,68),(45,70),(42,72),(41,74),(41,77),(42,79),(41,80),(38,80),(37,77),(37,74),(38,71),(40,69),(42,67),(44,64),(46,61)],
  'shadow': [(48,58),(52,59),(51,63),(48,66),(45,68),(41,72),(39,75),(39,79),(37,80),(36,75),(38,71),(41,67),(44,64)],
  'light': [(48,60),(52,60),(51,63),(48,65),(45,67),(42,69),(41,69),(44,64)],
  'foot': (38,78),
 },
 'lift': {
  'outline': [(48,58),(53,59),(54,61),(52,64),(49,66),(46,68),(44,70),(43,72),(44,74),(46,75),(45,77),(42,77),(39,75),(38,73),(38,71),(40,68),(42,66),(44,64),(46,61)],
  'shadow': [(48,59),(52,60),(50,64),(47,66),(44,69),(41,72),(42,74),(45,76),(41,77),(38,75),(37,72),(39,68),(43,64)],
  'light': [(48,60),(51,60),(50,63),(47,65),(44,67),(42,69),(41,69),(44,64)],
  'foot': (40,74),
 },
 'passing': {
  'outline': [(50,58),(54,58),(58,60),(61,62),(62,64),(61,66),(58,68),(56,70),(55,71),(55,73),(57,74),(58,76),(54,77),(51,75),(49,73),(49,71),(50,69),(52,67),(53,66),(51,65),(49,63)],
  'shadow': [(49,58),(53,59),(53,64),(55,66),(53,69),(51,71),(51,73),(54,76),(50,76),(48,73),(48,70),(50,67),(49,64)],
  'light': [(55,59),(58,61),(60,63),(60,65),(58,66),(55,65),(54,63)],
  'foot': (49,72),
 },
 'advance': {
  'outline': [(50,58),(54,57),(59,59),(63,61),(65,63),(65,65),(63,67),(61,69),(59,71),(58,73),(59,75),(61,76),(63,78),(60,79),(57,77),(55,76),(54,74),(54,72),(55,70),(57,68),(56,67),(53,66),(50,64)],
  'shadow': [(50,58),(54,58),(54,64),(57,67),(55,70),(55,73),(57,76),(60,78),(56,78),(53,75),(52,72),(54,68),(51,65)],
  'light': [(56,59),(60,60),(63,62),(64,64),(62,66),(59,66),(56,64)],
  'foot': (55,74),
 },
}
# Near and far use the same pose vocabulary but retain their own original paw
# selections and deliberately different light/shadow masses; positions swapped.
FRAMES = [
 ('front','rear',0,0,0), ('down','lift',1,-1,1),
 ('support','passing',0,-1,1), ('toe','advance',-1,0,0),
 ('rear','front',0,0,0), ('lift','down',1,1,-1),
 ('passing','support',0,1,-1), ('advance','toe',-1,0,0),
]


def make_base_layers():
    tail=Image.new('RGBA',(W,H),T)
    torso=Image.new('RGBA',(W,H),T)
    cloth=Image.new('RGBA',(W,H),T)
    src=BASE.load(); t=tail.load(); b=torso.load(); c=cloth.load()
    # Upper pose and face stay untouched. Tail is a separate original selection.
    for y in range(H):
        for x in range(W):
            px=src[x,y]
            if px[3] == 0: continue
            if y <= 53: b[x,y]=px
            elif x <= 44 and y <= 67: t[x,y]=px
            elif y <= 56: b[x,y]=px
    # Keep the original ragged waistcloth in front of the keyed thighs.
    limits={57:(45,59),58:(45,58),59:(46,58),60:(47,57),61:(48,56),62:(49,56),63:(49,56),64:(49,56),65:(49,54)}
    for y,(lo,hi) in limits.items():
        for x in range(lo,hi+1):
            if src[x,y][3]: c[x,y]=src[x,y]
    return tail,torso,cloth

TAIL,TORSO,CLOTH=make_base_layers()
PAWS={'near':BASE.crop((60,78,75,83)), 'far':BASE.crop((38,78,51,83))}


def shift(im,dx,dy):
    result=Image.new('RGBA',(W,H),T)
    result.alpha_composite(im,(dx,dy))
    return result


def clipped_polygon(image, mask, points, color):
    m=Image.new('L',(W,H),0)
    ImageDraw.Draw(m).polygon(points,fill=255)
    import PIL.ImageChops
    m=PIL.ImageChops.multiply(m,mask)
    image.paste(color,(0,0,W,H),m)


def leg(which,kind):
    pose=POSES[kind]
    outer=Image.new('L',(W,H),0)
    ImageDraw.Draw(outer).polygon(pose['outline'],fill=255)
    inner=outer.filter(ImageFilter.MinFilter(3))
    result=Image.new('RGBA',(W,H),T)
    result.paste(O,(0,0,W,H),outer)
    result.paste(MID if which=='near' else DARK,(0,0,W,H),inner)
    clipped_polygon(result,inner,pose['shadow'],DARK if which=='near' else O)
    clipped_polygon(result,inner,pose['light'],LIGHT if which=='near' else MID)
    x,y=pose['foot']
    if kind=='toe':
        # A raised heel with toes still touching row 82, separately drawn.
        draw=ImageDraw.Draw(result)
        draw.polygon([(x-3,76),(x,76),(x+2,78),(x+4,79),(x+8,80),(x+11,80),(x+13,81),(x+13,82),(x+10,82),(x+9,81),(x+7,82),(x+5,81),(x+3,82),(x+1,81),(x-2,80)],fill=O)
        draw.polygon([(x-2,77),(x,77),(x+2,79),(x+5,80),(x+10,81),(x+8,81),(x+6,80),(x+3,81),(x,80),(x-2,79)],fill=MID if which=='near' else DARK)
        for dx in (5,8,11): draw.point((x+dx,81),fill=CREAM)
    else:
        # Paws retain their exact source pixels with integer translations only.
        result.alpha_composite(PAWS[which],(x,y))
    return result


def split_swing(torso,near_dx,far_dx):
    # Select the bent wrist/hand portions, not a skeleton. The small shifts
    # are keyed separately and the shoulder/upper arm remains the Base pixels.
    arr=torso.copy()
    near=Image.new('RGBA',(W,H),T)
    far=Image.new('RGBA',(W,H),T)
    a=arr.load(); n=near.load(); f=far.load()
    for y in range(43,56):
        for x in range(70,82):
            if a[x,y][3]: n[x,y]=a[x,y]; a[x,y]=T
    for y in range(47,53):
        for x in range(37,47):
            if a[x,y][3]: f[x,y]=a[x,y]; a[x,y]=T
    return arr,shift(near,near_dx,0),shift(far,far_dx,0)


def main():
    work=HERE/'working'; work.mkdir(exist_ok=True)
    composite=Image.new('RGBA',(W*8,H),T)
    for i,(near_kind,far_kind,bob,near_swing,far_swing) in enumerate(FRAMES):
        frame_dir=work/f'{i:02d}'; frame_dir.mkdir(exist_ok=True)
        torso,near_arm,far_arm=split_swing(TORSO,near_swing,far_swing)
        layers=[('tail',shift(TAIL,0,bob)),('far-leg',leg('far',far_kind)),
                ('torso',shift(torso,0,bob)),('far-wrist',shift(far_arm,0,bob)),
                ('near-leg',leg('near',near_kind)),('cloth',shift(CLOTH,0,bob)),
                ('near-wrist',shift(near_arm,0,bob))]
        flat=Image.new('RGBA',(W,H),T)
        for name,im in layers:
            im.save(frame_dir/f'{name}.png')
            flat.alpha_composite(im)
        flat.save(frame_dir/'flat.png')
        composite.alpha_composite(flat,(i*W,0))
    composite.save(HERE/'pre-cleanup.png')
    print(json.dumps({'frames':8,'output':str(HERE/'pre-cleanup.png')}))

if __name__=='__main__': main()
