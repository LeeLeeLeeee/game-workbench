"""Explicit logical-pixel art decisions, applied by cleanup.lua in real Aseprite.

Color initials: O outline, D brown, S shadow, L fur light, P purple shadow,
H rose shadow, h tan, p rose light, c claw/chest ivory, B waist brown, Y eye.
"""
from pathlib import Path
import sys
import json
import subprocess
import numpy as np
from PIL import Image
from reduce_source import D, PALETTE

ASE='/opt/homebrew/bin/aseprite'
COLORS=dict(zip('ODSLPHhpcBY',[list(bytes.fromhex(c[1:]))+[255] for c in PALETTE]))
COLORS['.']=[0,0,0,0]

def make_frame(index, duration, edits):
    a=np.array(Image.open(D/f'before/cut-{index}.png').convert('RGBA'))
    patches=[]
    def pixel(x,y,color,reason):
        before=a[y,x].tolist();after=COLORS[color]
        if before==after:
            return
        patches.append(dict(x=x,y=y,before=before,after=after,reason=reason))
        a[y,x]=after
    # Generated sheet fringe underneath the sole is not part of the foot.
    for x in range(96):
        pixel(x,83,'.','Remove source fringe below shared floor y=82; transparent perimeter')
    for x,y,colors,reason in edits:
        for dx,c in enumerate(colors):
            pixel(x+dx,y,c,reason)
    return dict(cut=index,underlay=str(D/f'before/cut-{index}.png'),duration=duration,patches=patches)

REP_EDITS=[
    (64,27,'Y','Restore registered yellow eye lost during median reduction'),
    (63,26,'OO','Keep upper eyelid dark around the yellow eye'),
    (63,28,'hp','Separate eye from pale muzzle and rose nose'),
    (64,29,'SDD','Join muzzle bridge and dark nose, preserving original long muzzle'),
    (30,47,'c','Restore far-hand claw highlight lost to dark median'),
    (28,46,'c','Keep third far-hand digit separate from wrist shadow'),
    (28,82,'OOOOOOOOOO','Level far sole on shared floor; remove generated lower fringe'),
    (56,81,'DDcDDcDDDcO','Three near-foot toe tips, no fourth generated toe'),
]
REP_HAND=[
    '....OOOOO..',
    '..OOLDhDOO.',
    '..OLDDcO.O.',
    '.OLDDSO..O.',
    'OLDDSOOOO..',
    'LDDDDDhcDO.',
    'DDDDSOO.OO.',
    'DDDDDhcDO..',
    'DDDDOO.DO..',
    'ODDDO..OO..',
    '.ODcDO.....',
    '..OOO......',
]
REP_EDITS += [(80,32+y,row,'Local pixel redraw of source palm and digit clefts; registered three hooked fingers plus thumb')
              for y,row in enumerate(REP_HAND)]

COIL_EDITS=[
    (66,29,'Y','Restore single yellow eye; source sampling turned it brown'),
    (65,28,'OO','Dark upper eyelid, separated from muzzle'),
    (67,33,'c','Restore rear visible fang while retaining front source tooth'),
    (32,81,'cDDcDDDc','Three far-foot claws matching registered foot'),
    (60,80,'DSDDDO','Remove off-row generated toe highlights before cleaning toe row'),
    (56,81,'DDcDDcDDDcO','Three near-foot toes at shared floor, not extra generated tips'),
    (72,56,'c','Reveal tucked middle claw on curled near hand'),
    (34,49,'c','Restore far curled-hand claw lost during source reduction'),
]
FOLLOW_HAND=[
    'ODDDDDLO.',
    'OcDDDDDDO',
    'OOODDDDcO',
    '..OcODOOO',
    '..OOOcO..',
    '.....OO..',
]
FOLLOW_EDITS=[
    (66,29,'Y','Restore registered yellow eye instead of ivory median highlight'),
    (65,28,'OO','Dark eyelid above restored yellow eye'),
    (28,46,'c','Restore partially overlapped far-hand claw highlight'),
    (60,81,'cDDcDc','Clean three near-foot claw accents, no extra toes'),
    (55,82,'OOOOOOOOOOOO','Connect near sole to shared floor y=82'),
] + [(73,56+y,row,'Redraw descending source hand locally: diagonal palm and three downward fingers plus thumb, not a rotated idle hand')
     for y,row in enumerate(FOLLOW_HAND)]
RETURN_EDITS=[
    (72,54,'c','Restore partly curled middle claw without opening the lowguard palm'),
    (71,55,'c','Restore lowguard lower claw, retain foreshortened palm'),
    (37,49,'c','Far-hand tucked claw highlight, partly occluded by waist'),
    (55,82,'OOOOOOOOOOOOO','Connect near sole to shared floor y=82'),
]

def build(name, frames):
    job=dict(output=str(D/f'{name}.aseprite'),palette=PALETTE,frames=frames)
    p=D/f'{name}-cleanup.json';p.write_text(json.dumps(job,indent=2)+'\n')
    subprocess.run([ASE,'-b','--script-param',f'job={p}','--script',str(D/'cleanup.lua')],check=True)
    subprocess.run([ASE,'-b',str(D/f'{name}.aseprite'),'--sheet-type','horizontal','--format','json-array',
                    '--sheet',str(D/f'{name}.png'),'--data',str(D/f'{name}-export.json')],check=True)

if __name__=='__main__':
    if '--all' in sys.argv:
        build('keyposes',[make_frame(1,240,COIL_EDITS),make_frame(2,80,REP_EDITS),
                         make_frame(3,200,FOLLOW_EDITS),make_frame(4,280,RETURN_EDITS)])
    else:
        build('representative',[make_frame(2,80,REP_EDITS)])
