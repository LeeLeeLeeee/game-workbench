#!/usr/bin/env python3
"""Draw the four fixed key poses from the approved low-guard Base.

Pixel regions are drawing material, not a rig; every leg is composed and
recontoured for its own fixed pose. All coordinates are logical pixels.
"""
from pathlib import Path
from PIL import Image, ImageDraw

P = Path(__file__).resolve().parent
BASE = Image.open(P/'../shared/base.png').convert('RGBA')
W,H = BASE.size
T=(0,0,0,0)
O=(30,23,30,255); D=(62,44,41,255); M=(97,69,59,255)
L=(135,101,82,255); V=(78,53,69,255); R=(129,81,93,255)
B=(179,151,120,255); PINK=(176,126,131,255); C=(240,227,189,255)


def empty(): return Image.new('RGBA',(W,H),T)
def shift(im,x,y):
    out=empty(); out.alpha_composite(im,(x,y)); return out

def src_layers():
    body,tail,cloth,near,far=[empty() for _ in range(5)]
    bp,tp,cp,np,fp=[v.load() for v in (body,tail,cloth,near,far)]
    src=BASE.load()
    for y in range(H):
        for x in range(W):
            pixel=src[x,y]
            if not pixel[3]: continue
            if y<=53 or y<=56 and x>44 or y==57 and x>=70: bp[x,y]=pixel
            elif 54<=y<=67 and x<=44 and (x,y) not in {(42,67),(43,67),(44,66),(44,67)}: tp[x,y]=pixel
            if 57<=y<=65 and 45<=x<=59:
                limits={57:(45,59),58:(45,58),59:(46,58),60:(47,57),61:(48,56),62:(49,56),63:(49,56),64:(49,56),65:(49,54)}
                if limits[y][0]<=x<=limits[y][1]: cp[x,y]=pixel
            if y>=57 and 55<=x<=76 and (y>=68 or x<=70): np[x,y]=pixel
            if y>=57 and 35<=x<=54: fp[x,y]=pixel
    return body,tail,cloth,near,far
BODY,TAIL,CLOTH,NEAR_SOURCE,FAR_SOURCE=src_layers()


def base_paw(im, source_box, destination, clear_box):
    # Keep the Base's separated digit accents while each hock is redrawn.
    ImageDraw.Draw(im).rectangle(clear_box, fill=T)
    im.alpha_composite(BASE.crop(source_box), destination)


def far_passing():
    im=empty(); d=ImageDraw.Draw(im)
    # Foreshortened thigh, thick flexed calf/hock and forward lifted forefoot.
    d.polygon([(49,59),(53,57),(59,58),(64,59),(67,61),(69,63),(69,65),(68,67),(66,68),(65,69),(64,71),(64,72),(66,73),(69,74),(72,74),(75,75),(76,76),(76,78),(74,78),(73,77),(72,78),(70,77),(69,78),(67,77),(64,77),(62,76),(60,74),(59,72),(59,70),(60,68),(60,67),(57,67),(53,66),(50,64)],fill=O)
    d.polygon([(50,59),(54,58),(59,59),(64,60),(67,62),(68,64),(67,66),(65,67),(62,66),(59,65),(55,65),(52,64),(50,63)],fill=D)
    d.polygon([(54,59),(59,59),(63,60),(66,62),(67,64),(65,65),(61,64),(58,63),(55,63)],fill=M)
    d.polygon([(61,66),(65,67),(64,69),(63,71),(63,73),(65,74),(68,75),(72,75),(74,76),(74,77),(72,77),(70,76),(68,77),(65,76),(63,75),(61,73),(60,71)],fill=D)
    d.polygon([(62,68),(64,68),(63,70),(62,72),(64,74),(67,75),(68,76),(65,75),(63,74),(61,72)],fill=V)
    # Keep a visible calf behind the planted shin, with a broad hock-to-paw join.
    d.polygon([(64,67),(67,66),(68,67),(68,69),(67,71),(66,72),(64,72),(63,71)],fill=O)
    d.polygon([(65,68),(67,67),(67,69),(66,71),(65,71),(64,70)],fill=D)
    base_paw(im, (38,78,51,83), (63,72), (62,72,79,78))
    for pt in [(62,72),(62,73),(62,74),(62,75),(63,73),(63,74)]: d.point(pt,fill=V)
    d.point((63,72),fill=D)
    return im



def near_back():
    im=empty(); d=ImageDraw.Draw(im)
    d.polygon([(51,57),(56,57),(59,59),(59,62),(57,64),(54,66),(51,68),(48,70),(45,72),(43,74),(42,76),(42,78),(46,78),(49,78),(51,79),(52,80),(52,82),(50,82),(49,81),(48,82),(46,81),(45,82),(43,81),(42,82),(39,82),(37,80),(37,77),(37,74),(38,71),(40,69),(43,66),(46,63),(48,60)],fill=O)
    d.polygon([(50,58),(55,58),(58,60),(58,62),(56,64),(53,66),(50,68),(47,70),(44,72),(42,74),(41,76),(41,79),(45,79),(49,79),(51,80),(50,81),(47,80),(45,81),(43,80),(42,81),(39,80),(38,77),(38,74),(39,71),(42,68),(45,65),(48,62)],fill=M)
    d.polygon([(49,59),(54,59),(57,60),(57,62),(55,64),(52,66),(49,67),(46,69),(43,70),(41,71),(43,68),(47,64)],fill=L)
    d.polygon([(39,72),(41,72),(43,73),(41,75),(40,78),(42,79),(45,79),(44,80),(40,80),(38,78),(38,75)],fill=V)
    d.polygon([(40,72),(42,72),(43,73),(41,75),(40,77),(40,78),(39,78),(39,75)],fill=R)
    # Break the diagonal into a furred thigh and a distinct hock.
    d.polygon([(41,69),(42,67),(43,67),(42,69),(41,70)],fill=O)
    d.polygon([(44,68),(47,66),(49,65),(48,67),(46,68)],fill=M)
    d.polygon([(40,71),(42,71),(43,72),(42,73),(40,73)],fill=L)
    base_paw(im, (60,78,75,83), (38,78), (37,78,53,82))
    return im


def far_support():
    im=empty(); d=ImageDraw.Draw(im)
    d.polygon([(49,58),(54,57),(59,59),(61,61),(62,64),(61,66),(59,68),(57,70),(55,72),(54,74),(54,77),(56,78),(60,78),(63,79),(65,80),(65,82),(62,82),(61,81),(60,82),(58,81),(57,82),(55,81),(54,82),(50,82),(48,80),(47,77),(47,74),(48,71),(49,69),(51,66),(49,64),(48,61)],fill=O)
    d.polygon([(50,59),(54,58),(58,60),(60,62),(61,64),(60,66),(58,68),(56,70),(54,72),(53,74),(53,77),(54,79),(58,79),(61,79),(63,80),(64,81),(61,80),(59,81),(57,80),(55,81),(51,81),(49,79),(48,77),(48,74),(49,71),(51,68),(52,66),(50,63)],fill=D)
    d.polygon([(52,59),(55,59),(58,60),(60,62),(60,64),(58,65),(56,65),(53,64),(51,62)],fill=M)
    d.polygon([(51,68),(53,67),(55,68),(53,71),(51,74),(50,77),(51,79),(54,80),(51,80),(49,78),(49,75),(50,72)],fill=M)
    d.polygon([(49,74),(50,73),(51,74),(50,77),(51,79),(53,80),(51,80),(49,78)],fill=V)
    base_paw(im, (38,78,51,83), (51,78), (48,78,65,82))
    d.point((49,78),fill=O)
    d.point((50,78),fill=D)
    d.point((51,78),fill=V)
    return im


def near_passing():
    im=empty(); d=ImageDraw.Draw(im)
    # Bent knee, a tucked-back hock, then a lifted paw just before contact.
    d.polygon([(52,58),(56,57),(61,58),(65,59),(69,61),(70,63),
               (70,65),(69,67),(67,68),(65,69),(63,71),(62,72),
               (63,73),(66,74),(69,74),(72,75),(74,76),(74,78),
               (72,78),(70,77),(67,77),(64,77),(61,76),(59,74),
               (58,72),(59,70),(61,68),(62,67),(58,66),(54,65),
               (51,63)],fill=O)
    d.polygon([(53,58),(57,58),(61,59),(65,60),(68,62),(69,64),
               (68,66),(66,67),(64,67),(61,66),(58,65),(54,64),
               (52,62)],fill=M)
    d.polygon([(56,59),(60,59),(64,60),(67,62),(68,64),(67,65),
               (64,65),(61,64),(58,63),(55,62)],fill=L)
    d.polygon([(64,67),(67,67),(65,69),(63,71),(62,72),(63,74),
               (66,75),(69,75),(71,76),(71,77),(68,76),(65,76),
               (62,75),(60,73),(60,71),(61,69)],fill=M)
    d.polygon([(63,68),(64,68),(62,71),(61,72),(62,74),(64,75),
               (62,75),(60,73),(60,71),(61,69)],fill=R)
    d.polygon([(61,70),(60,72),(61,74),(63,75),(62,75),(60,74),
               (59,72)],fill=V)
    d.polygon([(63,59),(65,59),(66,60),(65,60),(64,61)],fill=O)
    d.polygon([(57,60),(59,60),(60,61),(59,62),(57,62)],fill=M)
    base_paw(im, (60,78,75,83), (59,74), (59,74,76,78))
    d.point((60,74),fill=M)
    d.point((61,74),fill=R)
    return im


def far_forward():
    # Re-use the Base's complete near limb as pixel material; recontour the
    # far-facing outline at knee/hock and paint separate shadow masses.
    im=empty(); out=im.load(); src=NEAR_SOURCE.load()
    recolor={L:M, M:D, R:V, PINK:R, B:L}
    for y in range(57,83):
        dx=0 if y<=60 else 1 if y<=64 else 2 if y<=68 else 3 if y<=72 else 4 if y<=76 else 5
        for x in range(55,77):
            v=src[x,y]
            if v[3]: out[x+dx,y]=recolor.get(v,v)
    d=ImageDraw.Draw(im)
    d.polygon([(61,59),(64,60),(66,62),(68,64),(68,65),(66,65),(64,63),(61,62)],fill=M)
    d.polygon([(63,70),(64,70),(64,72),(63,74),(62,75),(62,76),(61,75),(61,73)],fill=V)
    d.point((70,65),fill=O)
    return im


def body_and_near_arm(bob, swing, exposed_far=False, far_dx=0):
    body=BODY.copy(); fore=empty(); b=body.load(); a=fore.load()
    # Move the forearm together with the hand; join and digit contour are
    # redrawn below, without rotating an unchanged isolated hand.
    for y in range(49,58):
        for x in range(65,83):
            a[x,y]=b[x,y]; b[x,y]=T
    arm=shift(fore,swing,bob)
    # Retouch one wrist/knuckle colour and the forearm seam for each extreme.
    ad=ImageDraw.Draw(arm)
    if swing==-1:
        ad.point((73,bob+53),fill=R)
        ad.point((71,bob+51),fill=M)
    elif swing==1:
        ad.point((76,bob+54),fill=R)
        ad.point((71,bob+50),fill=L)
    if not exposed_far: return shift(body,0,bob),empty(),arm
    # Extend the Base's existing bent elbow into a compact forward-facing
    # wrist, then separate three downward-pointing claw tips.
    far=empty(); d=ImageDraw.Draw(far)
    d.polygon([(41,48),(44,48),(46,49),(47,50),(47,51),(48,52),
               (48,53),(47,54),(47,55),(46,56),(45,56),(44,55),
               (44,56),(43,57),(42,56),(41,56),(40,55),(40,53),
               (40,51)],fill=O)
    d.polygon([(41,49),(44,49),(46,50),(46,51),(47,52),(47,53),
               (46,54),(45,53),(44,54),(43,53),(42,54),(41,53),
               (41,51)],fill=M)
    d.polygon([(42,50),(44,50),(45,51),(46,52),(45,52),(44,51),
               (42,52)],fill=L)
    d.point((42,53),fill=R)
    # Each tip touches a separate coloured digit, never an isolated dot.
    for pt in [(41,54),(43,55),(46,54)]: d.point(pt,fill=M)
    for pt in [(41,55),(43,56),(46,55)]: d.point(pt,fill=C)
    return shift(body,0,bob),shift(far,far_dx,bob),arm


def compose(layers):
    out=empty()
    for _,image in layers: out.alpha_composite(image)
    return out


def main():
    root=P/'keypose-layers'; root.mkdir(exist_ok=True)
    poses=[
        # final frame, body bob, near forearm swing, far arm visible,
        # near limb, far limb, far hand x shift
        ('f1',0,-1,False,NEAR_SOURCE,FAR_SOURCE,0),
        ('f3',-1,0,False,shift(NEAR_SOURCE,-4,0),far_passing(),0),
        ('f5',0,1,True,near_back(),far_forward(),0),
        ('f7',-1,0,True,near_passing(),far_support(),1),
    ]
    preview=Image.new('RGBA',(W*4,H),T)
    for index,(name,bob,swing,exposed,near,far,far_dx) in enumerate(poses):
        torso,far_arm,near_arm=body_and_near_arm(bob,swing,exposed,far_dx)
        layers=[('tail',shift(TAIL,0,bob)),('far-leg',far),('torso',torso),
                ('far-arm',far_arm),('near-leg',near),('waist-fur',shift(CLOTH,0,bob)),
                ('near-forearm',near_arm)]
        pose=root/name; pose.mkdir(exist_ok=True)
        for layer,im in layers: im.save(pose/(layer+'.png'))
        flat=compose(layers); flat.save(pose/'flat.png')
        preview.alpha_composite(flat,(index*W,0))
    preview.save(P/'candidate.png')
    out=Image.new('RGB',(W*4*6,H*6),(225,215,200))
    big=preview.resize(out.size,Image.Resampling.NEAREST)
    out.paste(big,(0,0),big); out.save(P/'candidate-6x.png')

if __name__=='__main__': main()
