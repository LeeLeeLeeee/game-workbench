"""Finalize one zombie clip: replay pixel-edits.json over before/ frames and prove it equals the Aseprite export, write the summary
(redrawn vs transformed vs cleanup), and render the proof images (strips, onion, before/after, diff maps).
usage: finalize.py CLIP"""
import json, sys, collections
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE / 'lib')); sys.path.insert(0, str(HERE))
import lib, tool
asset = 'zombie_sheet'
clip = sys.argv[1]
D = lib.CLIPS[asset][clip]
print(tool.export(asset, clip))
final = tool.frames(asset, clip)
before = []
for i in range(8):
    a = np.array(Image.open(D / 'before' / f'frame-{i}.png').convert('RGBA')); a[a[..., 3] == 0] = 0; before.append(a)
log = json.loads((D / 'pixel-edits.json').read_text())
work = [b.copy() for b in before]
last_kind = [dict() for _ in range(8)]
ev = collections.Counter(); mism = 0
for r in log['records']:
    f, x, y = r['frame'], r['x'], r['y']
    cur = [int(v) for v in work[f][y, x]] if work[f][y, x][3] else [0, 0, 0, 0]
    if cur != r['before']:
        mism += 1
    work[f][y, x] = r['after'] if r['after'][3] else [0, 0, 0, 0]
    last_kind[f][(x, y)] = r['kind']
    ev[(f, r['kind'])] += 1
ok = all(np.array_equal(work[i], final[i]) for i in range(8))
print('replay chain mismatches (before-values):', mism, '| replayed frames == Aseprite export:', ok)
assert mism == 0 and ok, 'pixel-edits.json does not reproduce the final frames'
# net attribution
net = {}
summary_frames = []
for f in range(8):
    diff = np.any(before[f] != final[f], axis=2)
    ys, xs = np.where(diff)
    kinds = collections.Counter(last_kind[f].get((int(x), int(y)), 'unattributed') for x, y in zip(xs, ys))
    summary_frames.append({'frame': f, 'netChangedPixels': int(diff.sum()), 'netByLastKind': dict(kinds),
                           'recordsByKind': {k: v for (ff, k), v in ev.items() if ff == f}})
patches = collections.OrderedDict()
for r in log['records']:
    p = patches.setdefault(r['patch'], {'patch': r['patch'], 'frame': r['frame'], 'kind': r['kind'], 'reason': r['reason'], 'pixels': 0, 'xs': [], 'ys': []})
    p['pixels'] += 1; p['xs'].append(r['x']); p['ys'].append(r['y'])
regions = []
for p in patches.values():
    regions.append({'patch': p['patch'], 'frame': p['frame'], 'kind': p['kind'], 'pixelsChanged': p['pixels'],
                    'bbox': [min(p['xs']), min(p['ys']), max(p['xs']), max(p['ys'])], 'reason': p['reason']})
tot = collections.Counter(r['kind'] for r in log['records'])
log['summary'] = {
    'note': ('frame index is 0-based. kinds: redraw = pixels I decided/drew by hand (ASCII/pixel patches applied with Image:drawPixel); '
             'transform = pixels moved/copied from key frames, the registered identity face, or the idle anchor (not hand-drawn); '
             'cleanup = debris/old-head clearing. Records are Lua output (apply_patch.lua) chained step by step; replay of all records over '
             'before/frame-N.png reproduces the Aseprite export exactly (verified by finalize.py).'),
    'recordEventsByKind': dict(tot), 'totalRecords': len(log['records']),
    'replayVerified': True, 'replayBeforeValueMismatches': mism,
    'perFrame': summary_frames, 'regions': regions,
}
(D / 'pixel-edits.json').write_text(json.dumps(log))
print('summary written:', dict(tot))
for s in summary_frames:
    print(' F%d net=%d byLastKind=%s' % (s['frame'], s['netChangedPixels'], s['netByLastKind']))
# ---------- proof images ----------
out = D / 'proof'; out.mkdir(exist_ok=True)
def strip(frames_, zoom, bg, path, crop=None, labels=True):
    W, H = lib.W, lib.H
    x0, y0, x1, y1 = crop or (0, 0, W, H)
    cw, ch = (x1 - x0) * zoom, (y1 - y0) * zoom
    img = Image.new('RGB', (cw * len(frames_) + 4 * (len(frames_) - 1), ch + (12 if labels else 0)), (255, 255, 255))
    for k, a in enumerate(frames_):
        t = Image.new('RGBA', (W, H), bg + (255,)); t.alpha_composite(Image.fromarray(a))
        t = t.crop((x0, y0, x1, y1)).resize((cw, ch), Image.NEAREST).convert('RGB')
        img.paste(t, (k * (cw + 4), 12 if labels else 0))
        if labels: ImageDraw.Draw(img).text((k * (cw + 4) + 2, 1), f'F{k}', fill=(0, 0, 0))
    img.save(path)
# bounding box over all frames for tight crops
allop = np.zeros((lib.H, lib.W), bool)
for a in final + before: allop |= a[..., 3] == 255
ys, xs = np.where(allop)
crop = (max(0, xs.min() - 2), max(0, ys.min() - 2), min(lib.W, xs.max() + 3), min(lib.H, ys.max() + 3))
for name, bg in (('light', (200, 200, 200)), ('dark', (32, 34, 40))):
    strip(final, 1, bg, out / f'strip-1x-{name}.png', crop=(0, 0, lib.W, lib.H), labels=False)
    strip(final, 4, bg, out / f'strip-4x-{name}.png', crop=crop)
strip(before, 4, (200, 200, 200), out / 'before-strip-4x-light.png', crop=crop)
# before/after pairs
pair = Image.new('RGB', ((crop[2] - crop[0]) * 3 * 8 + 28, ((crop[3] - crop[1]) * 3) * 2 + 24), (255, 255, 255))
for k in range(8):
    for row, src in enumerate((before, final)):
        t = Image.new('RGBA', (lib.W, lib.H), (200, 200, 200, 255)); t.alpha_composite(Image.fromarray(src[k]))
        t = t.crop(crop).resize(((crop[2] - crop[0]) * 3, (crop[3] - crop[1]) * 3), Image.NEAREST).convert('RGB')
        pair.paste(t, (k * ((crop[2] - crop[0]) * 3 + 4), 12 + row * ((crop[3] - crop[1]) * 3 + 8)))
ImageDraw.Draw(pair).text((2, 1), 'row 1 = before/ (scaffold from Codex keys)   row 2 = final (after Aseprite drawing)', fill=(0, 0, 0))
pair.save(out / 'before-vs-after-3x.png')
# onion: each frame blended with previous (red) and next (blue), current in colour
for k in range(8):
    pass
on = []
for k in range(8):
    p, c, n = final[(k - 1) % 8], final[k], final[(k + 1) % 8]
    base = np.zeros((lib.H, lib.W, 4), np.uint8); base[...] = (200, 200, 200, 255)
    def tint(a, col, alpha):
        m = a[..., 3] == 255
        base[m] = (np.array(col) * alpha + base[m][:, :3].tolist().__class__ and 0 or 0)  # placeholder replaced below
    img = Image.new('RGBA', (lib.W, lib.H), (200, 200, 200, 255))
    for a, col in ((p, (230, 60, 60)), (n, (60, 90, 230))):
        t = Image.fromarray(a); arr = np.array(t); m = arr[..., 3] == 255
        ov = np.zeros_like(arr); ov[m] = (*col, 110); img.alpha_composite(Image.fromarray(ov))
    img.alpha_composite(Image.fromarray(c))
    on.append(np.array(img.convert('RGBA')))
strip(on, 4, (200, 200, 200), out / 'onion-4x.png', crop=crop)
# diff maps: orange = redraw, cyan = transform, grey = cleanup/other (net last-kind)
dm = []
for f in range(8):
    img = np.array(Image.new('RGBA', (lib.W, lib.H), (255, 255, 255, 255)))
    m = final[f][..., 3] == 255; img[m] = (*[int(v * .35 + 255 * .65) for v in (0, 0, 0)], 255)
    for (x, y), k in last_kind[f].items():
        if np.any(before[f][y, x] != final[f][y, x]) and final[f][y, x][3]:
            img[y, x] = {'redraw': (255, 120, 0, 255), 'transform': (0, 170, 200, 255)}.get(k, (150, 150, 150, 255))
    dm.append(img)
strip(dm, 4, (255, 255, 255), out / 'diff-map-4x.png', crop=crop)
print('proof images in', out)
