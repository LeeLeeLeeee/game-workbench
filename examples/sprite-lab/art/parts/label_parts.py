"""Which part (body, helmet, shield, sword, fx) each opaque pixel of the knight belongs to.

    python3 art/parts/label_parts.py                  all motions: labels/<motion>.png, review/<motion>-parts.png
    python3 art/parts/label_parts.py frame walk 3     one frame: label grid on stdout, review/walk-3.png
    python3 art/parts/label_parts.py colors walk 3    one frame: colour-class grid on stdout

Reads the pipeline frames art/aseprite/frames/<motion>.png (the same pixels as the exported strips).
aseprite/split_parts.lua turns the labels into the layers shield.round, body.base, helmet.iron, fx.slash,
sword.long (fx = the swing trail of attack frame 4, an effect rather than part of the sword).

Spec per frame, specs/<motion>/<n>.json (written by hand while looking at the grids and review images):
  {"helmet": [{"poly": [[x, y], ...], "colors": [...]}, ...], "shield": {...}, "sword": {...}, "fx": {...},
   "set": {<part>: [[x, y], ...]}}
  - Polygon vertices sit on pixel corners; pixel (x, y) is inside when its centre (x + 0.5, y + 0.5) is.
    A pixel inside a part's polygon whose colour class is in `colors` goes to that part. Default colors:
    helmet steel+brass, shield steel+leather+brass, sword steel+brass+leather, fx steel; ["any"] = every
    non-outline colour. {"flood": [x, y], "colors": [...]} instead of "poly" takes the 4-connected run of
    those colours that starts at (x, y) (the trail touches no other steel without an outline in between).
  - Regions apply in the order helmet, shield, sword, fx (a later part wins); "set" forces single pixels last.
  - Outline pixels (#14121a) not forced by "set" go to the part of the nearest non-outline pixel (4-connected
    steps through outline); a tie goes to the front layer (Z), so the front layer owns a shared outline:
    helmet owns the helmet/face line, body owns the shield/body line, sword owns the sword/hand and
    sword/trail lines.
  - Everything else is body.
  - {"rows_from": 1, "motion": "idle"}: idle 2-4 are idle 1 with bands moved down (pipeline step 4), so
    every row takes the labels of the idle 1 row it equals.
labels/sources.json records the sha256 of the frames the labels were made from; pipeline.py stops if the
frames change, because the specs would then label the wrong pixels.
"""
import hashlib
import json
import sys
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
SRC = HERE.parent / 'aseprite' / 'frames'
SETTINGS = json.loads((HERE.parents[1] / '.workbench' / 'settings.json').read_text(encoding='utf-8'))
LAYOUTS = json.loads((HERE.parents[1] / SETTINGS['characterDir'] / 'knight' / 'asset.json').read_text(encoding='utf-8'))['motions']
FW, FH = LAYOUTS['idle']['frameWidth'], LAYOUTS['idle']['frameHeight']
COUNTS = {m: v['frameCount'] for m, v in LAYOUTS.items()}
PARTS = ['body', 'helmet', 'shield', 'sword', 'fx']               # label = index + 1 (0 = transparent)
Z = {'shield': 0, 'body': 1, 'helmet': 2, 'fx': 3, 'sword': 4}     # back to front
LABEL_RGB = {'body': (128, 128, 128), 'helmet': (255, 0, 0), 'shield': (0, 0, 255), 'sword': (255, 255, 0),
             'fx': (255, 0, 255)}
TINT = {'body': None, 'helmet': (255, 70, 70), 'shield': (60, 170, 255), 'sword': (255, 220, 0), 'fx': (190, 90, 255)}
CLASSES = {
    'outline': ['14121a'], 'steel': ['3b4252', '6b7385', 'a3abbb', 'dde3ec'],
    'green': ['22301c', '3d5230', '5f7a45', '8ea26a'], 'trim': ['d9c99a'],
    'leather': ['2e1d14', '5a3622', '8a5a36', 'b98454'], 'brass': ['6e4f1e', 'b58a2e', 'e8c45a'],
    'skin': ['8a5040', 'c98a6a', 'f0c09a'], 'hair': ['4a1f14', '8a3a20', 'c0602e'], 'eye': ['2a5a7a'],
}
DEFAULT_COLORS = {'helmet': ['steel', 'brass'], 'shield': ['steel', 'leather', 'brass'],
                  'sword': ['steel', 'brass', 'leather'], 'fx': ['steel']}
FONT = ImageFont.truetype('/System/Library/Fonts/Menlo.ttc', 11)


def class_map(f):
    key = f[..., :3].astype(np.int64) @ np.array([65536, 256, 1])
    out = np.full(f.shape[:2], '', object)
    for name, hexes in CLASSES.items():
        for h in hexes:
            out[(key == int(h, 16)) & (f[..., 3] == 255)] = name
    unknown = (f[..., 3] > 0) & (out == '')
    if unknown.any():
        ys, xs = np.nonzero(unknown)
        raise SystemExit(f'colour outside the palette at {list(zip(xs, ys))[:5]}')
    return out


def in_poly(poly, shape):
    """Pixel centres inside the polygon (even-odd rule)."""
    h, w = shape
    ys, xs = np.mgrid[0:h, 0:w]
    px, py = xs + 0.5, ys + 0.5
    inside = np.zeros(shape, bool)
    n = len(poly)
    for i in range(n):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % n]
        if y1 == y2:
            continue
        cross = ((y1 > py) != (y2 > py)) & (px < (x2 - x1) * (py - y1) / (y2 - y1) + x1)
        inside ^= cross
    return inside


def flood(ok, x, y):
    """4-connected run of `ok` pixels that starts at (x, y)."""
    if not ok[y, x]:
        raise SystemExit(f'flood seed ({x}, {y}) is not one of the region colours')
    out = np.zeros(ok.shape, bool)
    out[y, x] = True
    q = deque([(y, x)])
    while q:
        v, u = q.popleft()
        for b, a in ((v - 1, u), (v + 1, u), (v, u - 1), (v, u + 1)):
            if 0 <= b < FH and 0 <= a < FW and ok[b, a] and not out[b, a]:
                out[b, a] = True
                q.append((b, a))
    return out


def label_frame(f, spec, frames=None):
    if 'rows_from' in spec:
        return rows_from(f, spec, frames)
    cls = class_map(f)
    opaque = f[..., 3] == 255
    if ((f[..., 3] > 0) & ~opaque).any():
        raise SystemExit('semi-transparent pixel')
    lab = np.where(opaque, PARTS.index('body') + 1, 0).astype(np.uint8)
    outline = cls == 'outline'
    for part in PARTS[1:]:
        regions = spec.get(part, [])
        for p in regions if isinstance(regions, list) else [regions]:
            colors = p.get('colors', DEFAULT_COLORS[part])
            ok = (~outline & opaque) if colors == ['any'] else np.isin(cls, colors)
            area = flood(ok, *p['flood']) if 'flood' in p else in_poly(p['poly'], lab.shape)
            lab[area & ok] = PARTS.index(part) + 1
    forced = np.zeros(lab.shape, bool)
    for part, pts in spec.get('set', {}).items():
        for x, y in pts:
            if not opaque[y, x]:
                raise SystemExit(f'set {part} at ({x}, {y}): transparent pixel')
            lab[y, x] = PARTS.index(part) + 1
            forced[y, x] = True
    # outline ownership: multi-source BFS from non-outline opaque pixels through outline pixels
    todo = outline & ~forced
    dist = np.full(lab.shape, -1, int)
    owner = np.zeros(lab.shape, np.uint8)
    q = deque()
    for y, x in zip(*np.nonzero(opaque & (~outline | forced))):
        dist[y, x] = 0
        owner[y, x] = lab[y, x]
        q.append((y, x))
    while q:
        y, x = q.popleft()
        for v, u in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
            if not (0 <= v < FH and 0 <= u < FW) or not todo[v, u]:
                continue
            cand = owner[y, x]
            if dist[v, u] == -1:
                dist[v, u] = dist[y, x] + 1
                owner[v, u] = cand
                q.append((v, u))
            elif dist[v, u] == dist[y, x] + 1 and Z[PARTS[cand - 1]] > Z[PARTS[owner[v, u] - 1]]:
                owner[v, u] = cand
    lab[todo] = owner[todo]
    lab[todo & (dist == -1)] = PARTS.index('body') + 1   # isolated outline islands
    return lab


def rows_from(f, spec, frames):
    """Labels of a breathing idle frame: every row equals a key-frame row moved down by 0-3 rows."""
    k = spec['rows_from']
    key = frames[k - 1]
    key_lab = label_frame(key, json.loads((HERE / 'specs' / spec['motion'] / f'{k}.json').read_text(encoding='utf-8')), frames)
    lab = np.zeros((FH, FW), np.uint8)
    for y in range(FH):
        for off in range(0, 4):
            if y - off >= 0 and np.array_equal(f[y], key[y - off]):
                lab[y] = key_lab[y - off]
                break
        else:
            raise SystemExit(f'rows_from {k}: row {y} matches no key row moved down by 0-3')
    for part, pts in spec.get('set', {}).items():
        for x, y in pts:
            lab[y, x] = PARTS.index(part) + 1
    return lab


def colour_grid(f):
    """Text view of the colour classes: '.' transparent, '#' outline, steel 1-4 (dark to light), brass b B Y,
    leather l L m M, green g G v V, trim t, skin k, hair h, eye e."""
    code = {'14121a': '#', 'd9c99a': 't', '2a5a7a': 'e'}
    for name, letters in (('steel', '1234'), ('brass', 'bBY'), ('leather', 'lLmM'), ('green', 'gGvV')):
        code.update(zip(CLASSES[name], letters))
    code.update({h: 'k' for h in CLASSES['skin']} | {h: 'h' for h in CLASSES['hair']})
    lines = ['    ' + ''.join(str(x // 10) if x % 10 == 0 else ' ' for x in range(FW)),
             '    ' + ''.join(str(x % 10) for x in range(FW))]
    for y in range(FH):
        row = ''.join('.' if f[y, x, 3] == 0 else code['%02x%02x%02x' % tuple(f[y, x, :3])] for x in range(FW))
        if row.strip('.'):
            lines.append(f'{y:3d} ' + row)
    return '\n'.join(lines)


def components8(mask):
    h, w = mask.shape
    seen = np.zeros_like(mask, bool)
    out = []
    for y0, x0 in zip(*np.nonzero(mask)):
        if seen[y0, x0]:
            continue
        q, comp = deque([(y0, x0)]), []
        seen[y0, x0] = True
        while q:
            y, x = q.popleft()
            comp.append((int(x), int(y)))
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    v, u = y + dy, x + dx
                    if 0 <= v < h and 0 <= u < w and mask[v, u] and not seen[v, u]:
                        seen[v, u] = True
                        q.append((v, u))
        out.append(comp)
    return out


def checker(h, w):
    bg = np.zeros((h, w, 3), np.uint8)
    bg[:] = (58, 58, 66)
    bg[(np.indices((h, w)).sum(0) // 1) % 2 == 0] = (70, 70, 80)
    return bg


def over(f, bg):
    a = f[..., 3:] / 255.0
    return (f[..., :3] * a + bg * (1 - a)).astype(np.uint8)


def render_one(motion, i, f, lab, K=6):
    names = ['원본', '부위 표시 (빨강 투구, 파랑 방패, 노랑 칼, 보라 이펙트)', '몸만', '투구만', '방패만', '칼만', '이펙트만']
    W, H = FW * K + 8, FH * K + 26
    sheet = Image.new('RGB', (4 * W, 2 * H), (30, 30, 34))
    d = ImageDraw.Draw(sheet)
    kor = ImageFont.truetype('/System/Library/Fonts/AppleSDGothicNeo.ttc', 14)
    for k, (name, im) in enumerate(zip(names, panels(f, lab))):
        x, y = (k % 4) * W, (k // 4) * H
        d.text((x + 4, y + 4), f'{motion} {i} · {name}', fill=(230, 230, 230), font=kor)
        sheet.paste(Image.fromarray(im).resize((FW * K, FH * K), Image.NEAREST), (x + 4, y + 22))
    return sheet


def panels(f, lab):
    bg = checker(FH, FW)
    imgs = [over(f, bg)]
    tinted = over(f, bg).astype(float)
    for part, col in TINT.items():
        if col is None:
            continue
        m = lab == PARTS.index(part) + 1
        tinted[m] = tinted[m] * 0.45 + np.array(col) * 0.55
    imgs.append(tinted.astype(np.uint8))
    for part in PARTS:
        g = f.copy()
        g[lab != PARTS.index(part) + 1] = 0
        imgs.append(over(g, bg))
    return imgs


def render(motion, frames, labels, K=6):
    n = len(frames)
    rows = ['원본', '부위 표시', '몸만', '투구만', '방패만', '칼만', '이펙트만']
    W, H, pad = FW * K + 8, FH * K + 8, 70
    sheet = Image.new('RGB', (pad + n * W, len(rows) * H + 20), (30, 30, 34))
    d = ImageDraw.Draw(sheet)
    kor = ImageFont.truetype('/System/Library/Fonts/AppleSDGothicNeo.ttc', 14)
    for r, name in enumerate(rows):
        d.text((6, 20 + r * H + H // 2), name, fill=(230, 230, 230), font=kor)
    for i, (f, lab) in enumerate(zip(frames, labels)):
        d.text((pad + i * W + 4, 2), f'{motion} {i + 1}', fill=(0, 255, 0), font=FONT)
        for r, im in enumerate(panels(f, lab)):
            big = Image.fromarray(im).resize((FW * K, FH * K), Image.NEAREST)
            sheet.paste(big, (pad + i * W + 4, 20 + r * H + 4))
    return sheet


def frame_spec(motion, i):
    p = HERE / 'specs' / motion / f'{i}.json'
    return json.loads(p.read_text(encoding='utf-8')) if p.exists() else {}


def label_grid(f, lab):
    """Text view: '.' transparent, '#' outline, then the part letter (b body, H helmet, S shield, W sword, F fx);
    an outline pixel shows its part in upper case only when it is not body."""
    cls = class_map(f)
    letters = {1: 'b', 2: 'H', 3: 'S', 4: 'W', 5: 'F'}
    lines = ['    ' + ''.join(str(x // 10) if x % 10 == 0 else ' ' for x in range(FW)),
             '    ' + ''.join(str(x % 10) for x in range(FW))]
    for y in range(FH):
        row = ''
        for x in range(FW):
            if lab[y, x] == 0:
                row += '.'
            elif cls[y, x] == 'outline':
                row += {1: '#', 2: 'h', 3: 's', 4: 'w', 5: 'f'}[lab[y, x]]
            else:
                row += letters[lab[y, x]]
        if row.strip('.'):
            lines.append(f'{y:3d} ' + row)
    return '\n'.join(lines)


def run(motion):
    spec = {'frames': {str(i): frame_spec(motion, i) for i in range(1, COUNTS[motion] + 1)}}
    strip = np.array(Image.open(SRC / f'{motion}.png').convert('RGBA'))
    n = COUNTS[motion]
    frames = [strip[:, i * FW:(i + 1) * FW] for i in range(n)]
    labels = [label_frame(f, spec['frames'].get(str(i + 1), {}), frames) for i, f in enumerate(frames)]
    lab_strip = np.concatenate(labels, 1)
    (HERE / 'labels').mkdir(exist_ok=True)
    (HERE / 'review').mkdir(exist_ok=True)
    sources = HERE / 'labels' / 'sources.json'
    rec = json.loads(sources.read_text(encoding='utf-8')) if sources.exists() else {}
    rec[motion] = hashlib.sha256((SRC / f'{motion}.png').read_bytes()).hexdigest()
    sources.write_text(json.dumps(rec, indent=2, sort_keys=True) + '\n', encoding='utf-8')
    rgba = np.zeros(lab_strip.shape + (4,), np.uint8)
    for k, part in enumerate(PARTS):
        rgba[lab_strip == k + 1] = LABEL_RGB[part] + (255,)
    Image.fromarray(rgba, 'RGBA').save(HERE / 'labels' / f'{motion}.png')
    render(motion, frames, labels).save(HERE / 'review' / f'{motion}-parts.png')
    report = []
    for i, lab in enumerate(labels):
        row = {'frame': i + 1}
        for part in PARTS:
            m = lab == PARTS.index(part) + 1
            comps = components8(m)
            small = [c for c in comps if len(c) < 4]
            row[part] = {'px': int(m.sum()), 'pieces': len(comps),
                         'specks': [c for c in small][:6]}
        report.append(row)
    return report


def one(motion, i):
    strip = np.array(Image.open(SRC / f'{motion}.png').convert('RGBA'))
    f = strip[:, (i - 1) * FW:i * FW]
    frames = [strip[:, k * FW:(k + 1) * FW] for k in range(COUNTS[motion])]
    lab = label_frame(f, frame_spec(motion, i), frames)
    (HERE / 'review').mkdir(exist_ok=True)
    sheet = render_one(motion, i, f, lab)
    sheet.save(HERE / 'review' / f'{motion}-{i}.png')
    print(label_grid(f, lab))
    for part in PARTS:
        m = lab == PARTS.index(part) + 1
        comps = components8(m)
        print(f'{part}: {int(m.sum())} px, {len(comps)} pieces' +
              ''.join(f'\n   piece of {len(c)} px at {c[:4]}' for c in sorted(comps, key=len)[:-1]))
    print('review image:', HERE / 'review' / f'{motion}-{i}.png')


if __name__ == '__main__':
    if sys.argv[1:2] == ['frame']:
        one(sys.argv[2], int(sys.argv[3]))
        sys.exit()
    if sys.argv[1:2] == ['colors']:
        strip = np.array(Image.open(SRC / f'{sys.argv[2]}.png').convert('RGBA'))
        print(colour_grid(strip[:, (int(sys.argv[3]) - 1) * FW:int(sys.argv[3]) * FW]))
        sys.exit()
    for motion in sys.argv[1:] or list(COUNTS):
        for row in run(motion):
            print(motion, row['frame'], '  '.join(
                f"{p}:{row[p]['px']}px/{row[p]['pieces']}pc" + (f" specks{row[p]['specks']}" if row[p]['specks'] else '')
                for p in PARTS))
