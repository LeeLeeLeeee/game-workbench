#!/usr/bin/env python3
"""Draw the four walk inbetweens as fixed pixel poses, preserving key poses."""
from pathlib import Path
from PIL import Image, ImageDraw
import runpy

P = Path(__file__).resolve().parent
k = runpy.run_path(str(P / 'draw-keyposes.py'))
empty, shift, base_paw = k['empty'], k['shift'], k['base_paw']
BASE, T = k['BASE'], k['T']
O, D, M, L, V, R, C = (k[x] for x in ('O', 'D', 'M', 'L', 'V', 'R', 'C'))


def angled_paw(im, box, dest_x, heel_lift):
    """Tip pixels keep their Base shape while the heel is raised toward toe-off."""
    left, top, right, bottom = box
    px = BASE.load()
    out = im.load()
    for x in range(left, right):
        lift = max(0, (left + 9 - x + 2) // 3)
        lift = min(heel_lift, lift)
        for y in range(top, bottom):
            if px[x, y][3]:
                out[dest_x + x - left, y - lift] = px[x, y]


def f2_far_lift():
    im = empty(); d = ImageDraw.Draw(im)
    # Carry the paw into the crossing; the calf folds back under a full thigh.
    d.polygon([(48,58),(53,58),(58,59),(61,61),(63,63),(63,65),
               (61,67),(58,68),(54,69),(51,70),(49,71),(48,70),
               (48,68),(52,66),(51,65),(48,63)], fill=O)
    d.polygon([(49,59),(53,59),(58,60),(61,62),(62,64),(61,65),
               (59,66),(57,67),(54,68),(51,69),(49,69),(50,68),
               (53,66),(53,65),(50,63)], fill=D)
    d.polygon([(51,60),(55,60),(58,61),(60,62),(61,64),(59,65),
               (57,65),(55,66),(53,65),(51,63)], fill=M)
    d.polygon([(52,67),(56,66),(57,67),(54,68),(51,69),(49,69),
               (50,68)], fill=V)
    base_paw(im, (38,78,51,83), (48,71), (45,71,65,79))
    d.polygon([(48,68),(51,67),(54,67),(54,69),(52,71),(51,72),
               (49,72),(47,71),(46,70)], fill=O)
    d.polygon([(49,68),(52,68),(53,69),(51,71),(50,72),(48,72),
               (47,71),(47,70)], fill=V)
    d.point((51,70), fill=D)
    return im


def f4_near_toe_off():
    im = empty(); d = ImageDraw.Draw(im)
    d.polygon([(51,58),(55,57),(59,59),(59,62),(57,65),(54,67),
               (51,69),(49,71),(49,73),(50,75),(53,76),(56,77),
               (60,79),(64,80),(66,81),(66,82),(62,82),(60,81),
               (57,81),(54,80),(51,79),(48,78),(46,76),(45,73),
               (46,70),(48,67),(49,64),(49,61)], fill=O)
    d.polygon([(51,59),(55,58),(58,60),(58,62),(56,64),(53,66),
               (50,69),(48,71),(48,73),(49,75),(52,77),(56,78),
               (60,80),(63,81),(59,80),(56,80),(53,79),(50,78),
               (48,76),(46,73),(47,70),(49,67),(50,64)], fill=M)
    d.polygon([(52,59),(55,59),(57,60),(57,62),(55,64),(52,66),
               (50,68),(48,69),(50,65)], fill=L)
    d.polygon([(47,71),(49,70),(50,71),(49,73),(50,75),(53,76),
               (52,77),(49,76),(47,74)], fill=V)
    d.polygon([(48,71),(49,71),(49,73),(50,74),(49,75),(48,74)], fill=R)
    d.rectangle((49,75,67,82), fill=T)
    angled_paw(im, (60,78,75,83), 49, 3)
    d.point((48,75), fill=O); d.point((49,75), fill=D); d.point((50,75), fill=M)
    d.point((49,76), fill=D); d.point((49,77), fill=O); d.point((50,77), fill=D)
    return im


def f4_far_landing():
    im = k['far_passing'](); d = ImageDraw.Draw(im)
    d.rectangle((0,68,95,83), fill=T)
    d.polygon([(64,66),(67,66),(69,67),(69,69),(68,71),(67,73),
               (67,75),(70,76),(74,76),(77,77),(77,79),(74,80),
               (71,79),(67,79),(65,78),(63,76),(62,74),(62,72),
               (63,69)], fill=O)
    d.polygon([(64,67),(67,67),(68,68),(67,71),(66,73),(66,75),
               (68,77),(72,77),(74,78),(71,78),(68,78),(65,77),
               (64,75),(63,73),(63,71)], fill=D)
    d.polygon([(64,69),(66,68),(66,70),(65,72),(65,74),(66,76),
               (68,77),(66,77),(64,75),(63,73)], fill=V)
    base_paw(im, (38,78,51,83), (64,76), (64,76,78,81))
    d.point((64,76),fill=V); d.point((65,76),fill=D)
    return im


def f6_far_support():
    im = empty(); d = ImageDraw.Draw(im)
    # Broad supporting thigh and hock, approaching the reviewed f7 dark mass.
    d.polygon([(50,58),(55,57),(60,59),(63,61),(64,63),(64,65),
               (63,67),(62,69),(61,71),(60,73),(60,76),(61,78),
               (65,78),(68,79),(71,80),(71,82),(67,82),(65,81),
               (62,82),(59,81),(56,82),(54,80),(53,77),(53,74),
               (54,71),(55,69),(56,67),(54,65),(51,63)], fill=O)
    d.polygon([(51,59),(55,58),(59,60),(62,62),(63,64),(62,66),
               (61,68),(60,70),(59,73),(59,76),(60,79),(63,79),
               (66,79),(69,80),(69,81),(65,80),(62,81),(59,80),
               (56,80),(54,78),(54,75),(55,72),(57,68),(58,66),
               (56,64),(53,63)], fill=D)
    d.polygon([(53,59),(56,59),(59,60),(61,62),(62,64),(60,65),
               (57,65),(54,63),(52,62)], fill=M)
    d.polygon([(56,68),(58,67),(61,68),(59,71),(58,73),(57,76),
               (58,78),(60,79),(57,79),(55,77),(55,73)], fill=M)
    d.polygon([(55,73),(57,72),(58,73),(57,76),(58,78),(60,79),
               (57,79),(54,77)], fill=V)
    base_paw(im, (38,78,51,83), (58,78), (53,78,72,82))
    d.point((54,78),fill=O); d.point((55,78),fill=D); d.point((56,78),fill=V)
    d.point((57,78),fill=D); d.point((58,78),fill=V)
    return im


def f6_near_lift():
    im = empty(); d = ImageDraw.Draw(im)
    # The foreground hock folds beneath the knee before the lifted paw advances.
    d.polygon([(51,58),(55,57),(59,59),(62,61),(63,63),(63,65),
               (61,67),(58,68),(54,69),(51,70),(49,71),(47,70),
               (47,68),(50,67),(51,65),(49,63)], fill=O)
    d.polygon([(51,59),(55,58),(59,60),(61,62),(62,64),(61,65),
               (58,66),(55,67),(52,68),(49,69),(48,69),(49,68),
               (52,66),(50,63)], fill=M)
    d.polygon([(52,59),(55,59),(58,60),(60,62),(61,63),(60,64),
               (58,65),(55,65),(53,66),(51,64)], fill=L)
    d.polygon([(50,67),(54,66),(55,67),(52,68),(49,69),(48,69),
               (49,68)], fill=R)
    base_paw(im, (60,78,75,83), (46,71), (44,71,65,79))
    d.polygon([(47,68),(50,67),(53,67),(53,69),(51,71),(50,72),
               (47,72),(45,71),(45,70)],fill=O)
    d.polygon([(48,68),(51,68),(52,69),(50,71),(49,72),(47,72),
               (46,71),(46,70)],fill=R)
    d.point((50,70),fill=M)
    return im


def f8_far_toe_off():
    im = empty(); d = ImageDraw.Draw(im)
    d.polygon([(49,58),(54,58),(58,59),(59,62),(58,64),(56,66),
               (53,68),(50,70),(48,72),(47,74),(47,76),(49,77),
               (53,78),(56,79),(58,81),(58,82),(54,82),(52,81),
               (49,81),(46,80),(44,78),(43,76),(43,73),(44,70),
               (46,67),(48,64)], fill=O)
    d.polygon([(49,59),(53,59),(57,60),(58,62),(57,64),(55,65),
               (52,67),(49,70),(47,72),(46,74),(46,76),(48,78),
               (51,79),(54,79),(56,81),(53,80),(50,80),(47,79),
               (45,77),(44,75),(44,73),(45,70),(47,67),(49,64)], fill=D)
    d.polygon([(50,59),(53,59),(56,60),(57,62),(56,63),(54,64),
               (52,66),(50,68),(48,69),(47,69),(49,65)], fill=M)
    d.polygon([(45,70),(48,69),(50,70),(49,72),(47,74),(47,76),
               (49,78),(47,78),(45,77),(44,75),(44,72)], fill=V)
    d.rectangle((44,75,59,82),fill=T)
    angled_paw(im, (38,78,51,83), 44, 3)
    d.point((43,75),fill=O); d.point((44,75),fill=D); d.point((45,75),fill=V)
    return im


def f8_near_advance():
    im = k['near_passing'](); d = ImageDraw.Draw(im)
    d.rectangle((0,68,95,83),fill=T)
    d.polygon([(64,66),(67,66),(69,67),(68,69),(66,71),(65,73),
               (65,75),(67,76),(71,76),(74,77),(76,78),(76,80),
               (72,80),(69,79),(66,79),(63,78),(61,76),(60,74),
               (61,72),(62,69)],fill=O)
    d.polygon([(64,67),(67,67),(68,68),(66,70),(64,72),(63,74),
               (64,76),(66,77),(70,77),(73,78),(73,79),(69,78),
               (66,78),(63,77),(62,75),(61,73),(62,71)],fill=M)
    d.polygon([(63,69),(65,68),(64,71),(63,73),(63,75),(65,77),
               (64,77),(62,76),(61,74),(62,71)],fill=R)
    base_paw(im, (60,78,75,83), (61,76), (61,76,77,81))
    d.point((61,76),fill=O); d.point((62,76),fill=R); d.point((63,76),fill=M)
    return im


def f2_near_support():
    im = shift(k['NEAR_SOURCE'], -2, 0)
    d = ImageDraw.Draw(im)
    # A compressed hip edge and knee break, not a separately shifted paw.
    d.point((55,59), fill=M); d.point((56,60),fill=L)
    d.point((62,67),fill=D); d.point((61,68),fill=R)
    return im


def main():
    root=P/'inbetween-layers'; root.mkdir(exist_ok=True)
    poses = [
        ('f2', 1, -1, False, 0, f2_near_support(), f2_far_lift()),
        ('f4', 0, 0, True, 0, f4_near_toe_off(), f4_far_landing()),
        ('f6', 1, 1, True, 0, f6_near_lift(), f6_far_support()),
        ('f8', 0, 0, True, 0, f8_near_advance(), f8_far_toe_off()),
    ]
    for name,bob,swing,exposed,far_dx,near,far in poses:
        torso,far_arm,near_arm=k['body_and_near_arm'](bob,swing,exposed,far_dx)
        if name in ('f4', 'f8'):
            # Let the hand emerge from or return toward the bent elbow.
            # Retouch the wrist join and palm while keeping the three tips.
            far_arm=shift(far_arm,0,-2)
            hand=ImageDraw.Draw(far_arm)
            hand.point((41,46),fill=D); hand.point((42,46),fill=M)
            hand.point((43,47),fill=L); hand.point((45,49),fill=M)
        layers=[('tail',shift(k['TAIL'],0,bob)), ('far-leg',far), ('torso',torso),
                ('far-arm',far_arm), ('near-leg',near), ('waist-fur',shift(k['CLOTH'],0,bob)),
                ('near-forearm',near_arm)]
        dest=root/name; dest.mkdir(exist_ok=True)
        for layer,im in layers: im.save(dest/(layer+'.png'))
        k['compose'](layers).save(dest/'flat.png')
    sheet=empty().resize((96*8,84))
    for i in range(1,9):
        d=(P/'keypose-layers' if i%2 else root)/f'f{i}'/'flat.png'
        sheet.alpha_composite(Image.open(d).convert('RGBA'),((i-1)*96,0))
    # The original import source remains untouched for its recorded hash.
    sheet.save(P/'authored-final.png')
    bg=Image.new('RGB',(96*8*6,84*6),(226,217,204))
    big=sheet.resize(bg.size,Image.Resampling.NEAREST); bg.paste(big,(0,0),big)
    bg.save(P/'inbetweens-preview-6x.png')

if __name__ == '__main__': main()
