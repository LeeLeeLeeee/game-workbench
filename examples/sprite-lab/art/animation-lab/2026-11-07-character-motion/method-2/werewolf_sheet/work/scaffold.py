"""Build the INITIAL frames (before/) for one clip from the Codex key poses, and save the first draft.aseprite
through the real Aseprite helper (tools/make/aseprite_io.build_animation).

Scaffold rule (documented in before/scaffold.json, NOT counted as drawing):
  * slot -> nearest key (in-between slots start as a copy of the nearest key; they are redrawn afterwards)
  * each key gets ONE whole-frame vertical translation so its lowest grounded row sits on the common ground y=81
    (the Codex sheet floats the feet at y77..80).  No scaling, no per-frame bbox fitting, no horizontal shift.
  * debris (ghost feet of the row above, neighbour-cell bleed) is NOT removed here; it is removed by Lua step 01.
"""
import json, sys, shutil
from pathlib import Path
import numpy as np
from PIL import Image
sys.path.insert(0, str(Path(__file__).parent / 'lib'))
import lib
sys.path.insert(0, str(lib.REPO / 'tools/make'))
import aseprite_io

GROUND = 81
# slot -> key offset within clip (0..3); in-between slots copy the nearest key
SLOT_KEY = {
    'idle':   [0, 0, 1, 1, 2, 2, 2, 3],
    'walk':   [0, 0, 1, 1, 2, 2, 3, 3],
    'attack': [0, 0, 1, 1, 2, 2, 3, 3],
}
# rows of the key that are debris-only (top rows y<=7 for keys 4..11) are ignored when finding the ground
def body_bottom(arr, key_index):
    op = arr[..., 3] == 255
    if key_index >= 4:
        op = op.copy(); op[:8] = False
    ys, _ = np.where(op)
    return int(ys.max())

def shift_down(arr, dy):
    out = np.zeros_like(arr)
    if dy >= 0:
        out[dy:] = arr[:arr.shape[0]-dy]
    else:
        out[:dy] = arr[-dy:]
    return out

def build(asset, clip):
    D = lib.CLIPS[asset][clip]
    keys = lib.KEYS[clip]
    before = D / 'before'
    before.mkdir(exist_ok=True)
    info = {'asset': asset, 'clip': clip, 'ground': GROUND, 'slots': [], 'note':
            'scaffold = nearest-key copy + whole-frame vertical shift to the common ground; not drawing.'}
    cache = {}
    for off in set(SLOT_KEY[clip]):
        k = keys[off]
        arr = lib.load_png(lib.M2 / asset / 'keys' / f'{k:02d}.png')
        dy = GROUND - body_bottom(arr, k)
        cache[off] = (k, dy, shift_down(arr, dy))
    paths = []
    for slot, off in enumerate(SLOT_KEY[clip]):
        k, dy, arr = cache[off]
        p = before / f'frame-{slot}.png'
        Image.fromarray(arr).save(p)
        paths.append(p)
        info['slots'].append({'frame': slot, 'key': k, 'keyFile': f'method-2/{asset}/keys/{k:02d}.png', 'dy': dy})
    strip = Image.new('RGBA', (lib.W*8, lib.H))
    for i, p in enumerate(paths):
        strip.paste(Image.open(p), (i*lib.W, 0))
    strip.save(before / 'strip.png')
    (before / 'scaffold.json').write_text(json.dumps(info, indent=2, ensure_ascii=False))
    pal = lib.palette(asset)
    draft_init = before / 'draft-initial.aseprite'
    aseprite_io.build_animation(draft_init, paths, pal, lib.DURATIONS[(asset, clip)])
    draft = D / 'draft.aseprite'
    if draft.exists():
        raise SystemExit(f'{draft} already exists; refusing to overwrite hand-edited work')
    shutil.copyfile(draft_init, draft)
    print(asset, clip, 'scaffold done', [(s['frame'], s['key'], s['dy']) for s in info['slots']])

if __name__ == '__main__':
    asset, clip = sys.argv[1], sys.argv[2]
    build(asset, clip)
