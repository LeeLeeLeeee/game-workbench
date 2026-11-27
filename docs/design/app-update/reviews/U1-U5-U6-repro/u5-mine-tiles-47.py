import sys, json, shutil
from pathlib import Path
from collections import Counter
tools, d = sys.argv[1], Path(sys.argv[2]); sys.path.insert(0, tools)
import numpy as np
from PIL import Image
import tileset
from pixel import load_rgba
from tileset_geometry import RULES, island_size, mask_at, position, tile_size, tile_mask, entries
settings = json.loads((d/'spec.json').read_text())['tileset']
shutil.copy(d/'04-touch/_attempt-1/base.png', d/'04-touch/base.png')
sample = load_rgba(d/'04-touch/base.png'); tiles, lower = tileset.extract(sample, settings)
r = tileset.masks_check(tiles, lower, settings, d)
import re
bad = re.findall(r'\d+|아래 바탕', r['detail']); print(Path(tools).parts[-3], 'failing', len(bad), bad)
hx = lambda c: '#%02x%02x%02x' % tuple(c)
if hasattr(tileset,'material_colours'):
    w,h = tile_size(settings); interior = tile_mask(settings).copy()
    for direction in ("right","bottom"):
        ay,ax,by,bx = tileset.edge_pairs(settings, direction); interior[ay,ax]=False; interior[by,bx]=False
    U,L = tileset.material_colours(tiles, lower, settings, d, interior)
    print(' upper set', sorted(map(hx,U))); print(' lower set', sorted(map(hx,L)))
    cols,rows = island_size(settings); layout=settings['layout']; full=RULES['layouts'][str(layout)][-1]
    cnt={}
    for y in range(rows):
        for x in range(cols):
            m=mask_at(layout,x,y)
            if m in (full,None):
                px,py=position(settings,x,y); t=sample[py:py+h,px:px+w][interior]
                cnt.setdefault(m,Counter()).update(map(tuple,t[t[...,3]==255,:3].tolist()))
    for m,c in cnt.items(): print('  pure', m, [(hx(k),v) for k,v in c.most_common(10)])
    iss=r.get('issues') or []
    by={} 
    for i in iss: by.setdefault(i['tile'],[]).append((i['color'],i['material']))
    for t in sorted(by)[:6]: print('  tile idx',t,'bitmask',next((e['bitmask'] for e in entries(settings) if e['index']==t),None), by[t])
    # save a 6x picture of the sheet with tile numbers for looking
    sh = tileset.sheet(tiles); Image.fromarray(sh).resize((sh.shape[1]*4, sh.shape[0]*4), Image.NEAREST).save(d.parent/'sheet-4x.png')
    Image.fromarray(lower).resize((w*4,h*4), Image.NEAREST).save(d.parent/'lower-4x.png')
