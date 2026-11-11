#!/usr/bin/env python3
"""Draw attack inbetweens on the approved 96x84 pixel grid, with editable parts."""
from pathlib import Path
from PIL import Image, ImageDraw
import build_keyposes as k

HERE=Path(__file__).resolve().parent
NAMES=['tail','far_leg','far_arm','body','near_leg','near_arm']
OUT=HERE/'work'/'phase2'

def approved(folder):
    return {name:Image.open(HERE/'work'/folder/(name+'.png')).convert('RGBA') for name in NAMES}

def arm_f2():
    im=k.blank(); d=ImageDraw.Draw(im)
    # Elbow drops from the shoulder and the forearm folds toward the belly.
    d.polygon([(63,40),(65,39),(67,40),(68,43),(69,45),(71,47),(71,49),(70,51),(68,52),(66,52),(63,51),(61,51),(60,53),(58,54),(56,52),(56,49),(57,47),(59,47),(62,48),(65,49),(66,48),(65,46),(64,44)],fill=k.O)
    d.polygon([(64,41),(66,40),(67,42),(68,45),(70,48),(70,49),(68,50),(66,51),(63,50),(61,50),(59,51),(57,52),(57,49),(58,48),(60,48),(63,49),(65,50),(68,49),(66,47),(65,44)],fill=k.M)
    d.polygon([(64,41),(66,41),(67,43),(68,45),(69,47),(68,48),(66,46),(65,43)],fill=k.L)
    d.line([(59,48),(61,48),(64,49),(66,50)],fill=k.L)
    d.point((68,50),fill=k.R)
    # Broad down-facing palm, with three short attached tips.
    d.polygon([(57,48),(59,47),(61,48),(62,50),(61,52),(60,54),(58,54),(56,53),(55,51),(56,49)],fill=k.O)
    d.polygon([(57,49),(59,48),(60,49),(61,50),(60,52),(59,53),(57,52),(56,51)],fill=k.M)
    d.point((58,49),fill=k.L);d.point((59,50),fill=k.L)
    for x,y in [(56,54),(58,55),(60,54)]:
        d.line([(x,y-2),(x,y)],fill=k.O);d.point((x,y),fill=k.CREAM)
    return im

def arm_f5():
    im=k.blank();d=ImageDraw.Draw(im)
    # Entire arm follows the slash down; the wrist and palm turn with it.
    d.polygon([(63,40),(65,39),(68,39),(70,41),(72,43),(75,44),(78,45),(81,45),(84,45),(86,46),(87,48),(86,51),(84,52),(81,52),(78,52),(75,51),(72,50),(69,49),(67,47),(65,45),(63,44)],fill=k.O)
    d.polygon([(64,40),(66,40),(68,40),(70,42),(72,44),(75,45),(78,46),(81,46),(84,46),(85,47),(86,49),(85,50),(83,51),(80,51),(77,51),(74,50),(71,49),(69,48),(67,46),(65,44)],fill=k.M)
    d.polygon([(65,40),(67,40),(69,42),(71,44),(73,45),(71,46),(69,44),(67,43),(65,43)],fill=k.L)
    d.polygon([(73,46),(76,46),(79,47),(82,47),(84,47),(85,48),(82,49),(79,48),(76,48),(74,47)],fill=k.L)
    d.line([(70,48),(73,49),(76,50),(80,50),(82,50)],fill=k.D)
    d.point((72,46),fill=k.R)
    # Palm stays bulky as the fingers curl down and forward with the wrist.
    d.rectangle((84,52,94,58),fill=k.Z)
    d.polygon([(82,46),(85,45),(88,46),(90,47),(91,49),(90,51),(88,52),(85,52),(82,51),(81,49)],fill=k.O)
    d.polygon([(83,47),(85,46),(87,47),(89,48),(90,49),(89,50),(88,51),(85,51),(83,50),(82,49)],fill=k.M)
    d.polygon([(84,47),(86,47),(88,48),(88,49),(86,49),(85,50),(83,49)],fill=k.L)
    d.line([(85,51),(85,52)],fill=k.O);d.point((85,53),fill=k.CREAM)
    d.line([(87,51),(87,53)],fill=k.O);d.point((87,54),fill=k.CREAM)
    d.line([(89,50),(90,50),(90,52)],fill=k.O);d.point((90,53),fill=k.CREAM)
    # Existing midtone connects each cream tip visibly on a dark background.
    d.line([(85,51),(85,52)],fill=k.M)
    d.line([(87,51),(87,53)],fill=k.M)
    d.line([(90,50),(90,52)],fill=k.M)
    return im

def arm_f7():
    im=k.blank();d=ImageDraw.Draw(im)
    # Wrist, forearm, and compact palm recover together toward guard.
    d.polygon([(63,39),(65,38),(67,40),(68,43),(69,46),(71,48),(74,49),(77,50),(79,51),(80,53),(79,55),(77,56),(74,55),(71,54),(69,53),(67,51),(65,48),(63,44)],fill=k.O)
    d.polygon([(64,40),(65,39),(67,41),(68,44),(69,47),(71,49),(74,50),(77,51),(78,52),(79,53),(78,54),(76,55),(73,54),(70,53),(68,51),(66,48),(65,45)],fill=k.M)
    d.polygon([(64,40),(65,40),(66,42),(67,44),(68,47),(69,48),(67,48),(66,46),(65,43)],fill=k.L)
    d.line([(69,49),(71,50),(74,51),(76,51)],fill=k.L)
    d.line([(68,50),(71,53),(74,54),(76,54)],fill=k.D)
    d.rectangle((76,54,83,58),fill=k.Z)
    d.polygon([(75,51),(77,50),(79,50),(81,51),(82,52),(82,54),(81,55),(79,55),(77,54),(75,54)],fill=k.O)
    d.polygon([(76,51),(78,51),(80,52),(81,52),(81,54),(80,54),(78,54),(76,53)],fill=k.M)
    d.point((77,51),fill=k.L);d.point((78,52),fill=k.L)
    for x,y in [(77,56),(79,57),(81,56)]:
        d.line([(x,y-2),(x,y)],fill=k.O);d.point((x,y),fill=k.CREAM)
    d.line([(77,54),(77,55)],fill=k.M)
    d.line([(79,54),(79,56)],fill=k.M)
    d.line([(81,54),(81,55)],fill=k.M)
    return im

def frame2():
    layers=approved('01_guard')
    layers['body']=k.moved(k.parts['body'],0,1)
    layers['far_arm']=k.moved(k.parts['far_arm'],0,1)
    layers['tail']=k.moved(k.parts['tail'],0,1)
    layers['near_arm']=arm_f2()
    layers['near_leg']=k.redraw_knee_rows(k.parts['near_leg'],{63:1,64:1,65:1,66:1,67:1})
    layers['far_leg']=k.redraw_knee_rows(k.parts['far_leg'],{69:-1,70:-1,71:-1})
    k.recontour_near_thigh(layers['near_leg'],'coil')
    k.recontour_far_thigh(layers['far_leg'],'coil')
    return layers

def frame5():
    layers=approved('04_impact')
    layers['body']=k.moved(k.parts['body'],1,1)
    layers['near_arm']=arm_f5()
    return layers

def frame7():
    layers=approved('01_guard')
    layers['body']=k.moved(k.parts['body'],0,1)
    layers['far_arm']=k.moved(k.parts['far_arm'],0,1)
    layers['near_arm']=arm_f7()
    layers['near_leg']=k.redraw_knee_rows(k.parts['near_leg'],{64:1,65:1,66:1})
    k.recontour_near_thigh(layers['near_leg'],'recover')
    return layers

def main():
    frames=[approved('01_guard'),frame2(),approved('03_coil'),approved('04_impact'),frame5(),approved('06_recover'),frame7(),approved('01_guard')]
    sheet=Image.new('RGBA',(96*len(frames),84),(0,0,0,0))
    for i,layers in enumerate(frames,1):
        target=OUT/f'{i:02d}';target.mkdir(parents=True,exist_ok=True)
        for name,img in layers.items(): img.save(target/(name+'.png'))
        full=k.compose(layers);full.save(target/'flat.png')
        sheet.alpha_composite(full,((i-1)*96,0))
    # Keep authored-sheet.png unchanged: it is the exact clip.py import source.
    sheet.save(HERE/'authored-sheet-final.png')
    print('8 authored 96x84 frames; approved f1, f3, f4 and f6 reused from their editable layers')

if __name__=='__main__': main()
