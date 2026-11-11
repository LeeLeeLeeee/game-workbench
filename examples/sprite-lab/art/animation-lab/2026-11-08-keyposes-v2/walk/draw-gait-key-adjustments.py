#!/usr/bin/env python3
"""Retouch only the two passing hocks/paws from the preserved Aseprite cels."""
from pathlib import Path
from PIL import Image, ImageDraw
import runpy

P = Path(__file__).resolve().parent
k = runpy.run_path(str(P / 'draw-keyposes.py'))
T, O, D, M, V, R = (k[x] for x in ('T', 'O', 'D', 'M', 'V', 'R'))


def adjusted_far_passing():
    im = Image.open(P / 'before-gait-revision/far-leg-f3.png').convert('RGBA')
    d = ImageDraw.Draw(im)
    d.rectangle((57, 68, 80, 79), fill=T)
    d.polygon([(64,66),(67,66),(68,68),(67,70),(65,71),(63,72),
               (63,73),(66,74),(69,74),(72,75),(73,76),(73,78),
               (69,78),(66,77),(62,77),(59,76),(58,74),(58,72),
               (59,70),(61,68)], fill=O)
    d.polygon([(63,67),(66,67),(67,68),(65,70),(63,71),(61,72),
               (61,73),(63,74),(66,75),(69,75),(71,76),(70,77),
               (66,76),(62,76),(60,75),(59,73),(60,71)], fill=D)
    d.polygon([(62,68),(64,68),(63,70),(61,72),(61,73),(63,74),
               (65,75),(62,75),(60,74),(59,72)], fill=V)
    k['base_paw'](im, (38,78,51,83), (60,72), (60,72,75,78))
    for pt in [(59,72),(59,73),(59,74),(60,72),(60,73)]: d.point(pt,fill=V)
    d.point((60,75), fill=V)
    d.point((59,76), fill=T)
    return im


def adjusted_near_passing():
    im = Image.open(P / 'before-gait-revision/near-leg-f7.png').convert('RGBA')
    d = ImageDraw.Draw(im)
    d.rectangle((55,68,80,79), fill=T)
    d.polygon([(64,66),(67,66),(67,68),(65,70),(62,71),(60,72),
               (59,73),(60,74),(63,75),(67,75),(70,76),(71,78),
               (68,79),(64,78),(60,78),(57,77),(55,75),(55,72),
               (57,70),(60,68)], fill=O)
    d.polygon([(63,67),(66,67),(65,69),(62,70),(60,71),(58,73),
               (59,74),(61,75),(64,76),(67,76),(69,77),(66,77),
               (62,77),(59,76),(57,75),(56,73),(58,71)], fill=M)
    d.polygon([(61,68),(63,68),(61,70),(59,72),(58,73),(59,75),
               (61,76),(59,76),(57,75),(57,73),(58,71)], fill=R)
    k['base_paw'](im, (60,78,75,83), (56,74), (56,74,74,79))
    d.point((56,74),fill=O); d.point((57,74),fill=R); d.point((58,74),fill=M)
    d.point((56,75), fill=R)
    return im


def main():
    for frame, layer, img in [('f3','far-leg',adjusted_far_passing()),
                               ('f7','near-leg',adjusted_near_passing())]:
        folder = P / 'keypose-layers' / frame
        img.save(folder / (layer + '.png'))
        names = ('tail','far-leg','torso','far-arm','near-leg','waist-fur','near-forearm')
        layers = [(name, Image.open(folder / (name + '.png')).convert('RGBA')) for name in names]
        k['compose'](layers).save(folder / 'flat.png')


if __name__ == '__main__':
    main()
