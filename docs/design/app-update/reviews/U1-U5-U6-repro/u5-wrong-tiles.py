import sys, json, shutil
from pathlib import Path
tools, src = sys.argv[1], Path(sys.argv[2]); sys.path.insert(0, tools); sys.path.insert(0, str(Path(__file__).parent))
import numpy as np
from collections import Counter
from PIL import Image
import tileset
from pixel import load_rgba
from tileset_geometry import RULES, island_size, mask_at, position, tile_size, tile_mask
run = src.parent.parent/'run'
def fresh():
    shutil.rmtree(run, ignore_errors=True); shutil.copytree(src.parent, run); return run/'mine_tiles16'
d = fresh(); settings = json.loads((d/'spec.json').read_text())['tileset']
w,h = tile_size(settings); cols,rows = island_size(settings); layout = settings['layout']
cells = {}
for y in range(rows):
    for x in range(cols): cells.setdefault(mask_at(layout,x,y), []).append(position(settings,x,y))
print('masks present', {m: len(p) for m,p in sorted(cells.items())})
base = load_rgba(d/'04-touch/_attempt-2/base.png')
def cols_of(img, m):
    c = Counter()
    for px,py in cells[m]:
        t = img[py:py+h, px:px+w]; c.update(map(tuple, t[t[...,3]==255,:3].tolist()))
    return c
hx = lambda c: '#%02x%02x%02x' % tuple(c)
up, lo = cols_of(base, 15), cols_of(base, 0)
print('pure upper', [(hx(c),n) for c,n in up.most_common()])
print('pure lower', [(hx(c),n) for c,n in lo.most_common()])
print('shared', [hx(c) for c in up.keys() & lo.keys()])
if hasattr(tileset, 'material_colours'):
    interior = tile_mask(settings).copy()
    for direction in ("right","bottom"):
        ay,ax,by,bx = tileset.edge_pairs(settings, direction); interior[ay,ax]=False; interior[by,bx]=False
    shutil.copy(d/'04-touch/_attempt-2/base.png', d/'04-touch/base.png')
    t,l = tileset.extract(base, settings)
    U,L = tileset.material_colours(t,l,settings,d,interior)
    print('new upper set', sorted(map(hx,U))); print('new lower set', sorted(map(hx,L)))
def case(label, mutate):
    d = fresh(); img = base.copy(); mutate(img)
    Image.fromarray(img).save(d/'04-touch/base.png')
    t,l = tileset.extract(img, settings)
    r = tileset.masks_check(t,l,settings,d)
    print(f'{label:58s} ok={r["ok"]} {r["detail"][:50]} {(r.get("issues") or [])[:4]}')
def fill(img, m, colour, region=None, which=0):
    px,py = cells[m][which]; t = img[py:py+h, px:px+w]
    sel = np.ones((h,w),bool) if region is None else region
    t[sel & (t[...,3]==255), :3] = colour
dark = np.array(lo.most_common(1)[0][0]); rock = np.array(up.most_common(1)[0][0])
yy,xx = np.mgrid[:h,:w]
tl = (yy<h//2)&(xx<w//2); tr=(yy<h//2)&(xx>=w//2); bl=(yy>=h//2)&(xx<w//2); br=(yy>=h//2)&(xx>=w//2)
case('0 unchanged', lambda i: None)
# mask bit 1=TL 2=TR 4=BR 8=BL (from the weight formula)
case('A tile mask=1 (TL upper): TL painted tunnel dark', lambda i: fill(i,1,dark,tl))
case('A2 tile mask=14: TL (should be tunnel) painted rock', lambda i: fill(i,14,rock,tl))
case('A3 tile mask=3 (top upper): TR painted tunnel dark', lambda i: fill(i,3,dark,tr))
case('D full tile painted all tunnel dark', lambda i: fill(i,15,dark))
case('E empty tile painted all rock', lambda i: fill(i,0,rock))
def stray(i, n=1):
    px,py = cells[15][0]
    for k in range(n): i[py+10+k, px+10, :3] = dark
case('C stray 1px dark in full tile only', lambda i: stray(i))
case('C+A stray 1px dark in full tile + A', lambda i: (stray(i), fill(i,1,dark,tl)))
case('C+A3 stray 1px dark in full tile + A3', lambda i: (stray(i), fill(i,3,dark,tr)))
case('C+D2 stray + half of full tile dark', lambda i: (stray(i), fill(i,15,dark,tl|tr)))
print('--- variant: tunnel has no near-black second shade (2px of #1f1b1f repainted #0b0a0c)')
near = np.array([0x1f,0x1b,0x1f])
plain = base.copy(); plain[np.all(plain[...,:3]==near,axis=2) & (plain[...,3]==255), :3] = dark
base = plain
case('V0 variant unchanged', lambda i: None)
case('V-A3 variant + A3 (tunnel where rock expected)', lambda i: fill(i,3,dark,tr))
case('V-C variant + 1px tunnel black inside one rock tile', lambda i: stray(i))
case('V-C+A3 variant + stray + A3', lambda i: (stray(i), fill(i,3,dark,tr)))
case('V-C+A variant + stray + A (TL of mask1 tunnel)', lambda i: (stray(i), fill(i,1,dark,tl)))
case('V-C+D variant + stray + another full tile all tunnel', lambda i: (stray(i), fill(i,15,dark,None,3)))
