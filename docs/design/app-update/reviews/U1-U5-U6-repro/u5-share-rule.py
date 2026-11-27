"""Try the suggested rule (a colour seen in both pure tiles goes to the material where its share is larger) without touching the worktree."""
import sys, json, shutil, re
from pathlib import Path
from collections import Counter
tools = sys.argv[1]; sys.path.insert(0, tools)
import numpy as np
from PIL import Image
import tileset
from pixel import load_rgba
from tileset_geometry import RULES, island_size, mask_at, position, tile_size
orig = tileset.material_colours
def by_share(tiles, lower, settings, d, interior):
    image = load_rgba(d/'04-touch/base.png'); w,h = tile_size(settings); cols,rows = island_size(settings); layout = settings['layout']
    full, empty = RULES['layouts'][str(layout)][-1], 0 if layout == 16 else None
    pure = {full: Counter(), empty: Counter()}
    for y in range(rows):
        for x in range(cols):
            m = mask_at(layout,x,y)
            if m in pure:
                px,py = position(settings,x,y); t = image[py:py+h,px:px+w][interior]; pure[m].update(map(tuple, t[t[...,3]==255,:3].tolist()))
    up, lo = pure[full], pure[empty]; ut, lt = sum(up.values()), sum(lo.values())
    U = {c for c in up if up[c]*lt > lo[c]*ut}; L = {c for c in lo if lo[c]*ut > up[c]*lt}
    ou, ol = orig(tiles, lower, settings, d, interior)   # keep the registered-only colours the original adds
    seen = up.keys() | lo.keys()
    return U | (ou - seen), L | (ol - seen)
def run(d, sample, label, mutate=None, patched=False):
    settings = json.loads((d/'spec.json').read_text())['tileset']
    img = load_rgba(sample).copy()
    if mutate: mutate(img, settings)
    Image.fromarray(img).save(d/'04-touch/base.png')
    tiles, lower = tileset.extract(img, settings)
    tileset.material_colours = by_share if patched else orig
    r = tileset.masks_check(tiles, lower, settings, d); iss = r.get('issues') or []
    n = len(re.findall(r'\d+|아래 바탕', r['detail'])) if not r['ok'] else 0
    print(f"{'share ' if patched else 'U5    '} {label:52s} ok={r['ok']} failing={n} issues={dict(Counter(i['material'] for i in iss))} lower-read={sorted({i['color'] for i in iss if i['material']=='lower'})[:6]}")
root = Path(sys.argv[2])
def fresh(name):
    shutil.rmtree(root/'w', ignore_errors=True); shutil.copytree(root/name, root/'w'); return root/'w'
dark = (0x0b,0x0a,0x0c)
def variant(img, s, stray=False, wrong=False):
    near = np.array([0x1f,0x1b,0x1f]); img[np.all(img[...,:3]==near,axis=2)&(img[...,3]==255), :3] = dark
    w,h = tile_size(s); cols,rows = island_size(s)
    cells = {}
    for y in range(rows):
        for x in range(cols): cells.setdefault(mask_at(s['layout'],x,y), []).append(position(s,x,y))
    if stray: px,py = cells[15][0]; img[py+10,px+10,:3] = dark
    if wrong: px,py = cells[3][0]; t = img[py:py+h//2, px+w//2:px+w]; t[t[...,3]==255,:3] = dark
for patched in (False, True):
    d = fresh('make')/'mine_tiles16'
    run(d, d/'04-touch/_attempt-2/base.png', 'mine_tiles16 first confirmed touch', None, patched)
    run(d, d/'04-touch/_attempt-2/base.png', '  one-black tunnel variant', lambda i,s: variant(i,s), patched)
    run(d, d/'04-touch/_attempt-2/base.png', '  variant + 1px tunnel black in a rock tile', lambda i,s: variant(i,s,True), patched)
    run(d, d/'04-touch/_attempt-2/base.png', '  variant + stray + real error (tile mask 3)', lambda i,s: variant(i,s,True,True), patched)
    d = fresh('m47')/'mine_tiles'
    run(d, d/'04-touch/_attempt-1/base.png', 'mine_tiles (47) first confirmed touch', None, patched)
