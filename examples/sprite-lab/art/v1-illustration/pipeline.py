"""Sprite Lab knight: turn the recorded raw pose sheets into workbench strips.

    python3 art/v1-illustration/pipeline.py      (from examples/sprite-lab)

HISTORICAL (rejected v1 set). Moved here from art/ when the native-grid pipeline
(../pipeline.py) replaced it. Paths were re-pointed so a re-run reads ../raw/ and
writes only inside this folder (strips/, sprite-lab-v1.gpl, out/, review/,
results.json); it never touches the shipped assets or palettes/.

Adapted from game-technique-atlas tools/pixel-workshop/motion/pipeline.py.
It never generates or edits raw images. It only reads art/raw/, follows the
hand-made art/annotations.json, and writes:

  art/out/pre-quant/<motion>.png          strips before alpha/palette steps
  assets/characters/knight/<motion>.png   final strips (binary alpha, shared palette)
  palettes/sprite-lab.gpl                 the shared palette (GIMP Palette)
  art/results.json                        hashes, scales, bounds, counts
  art/review/                             review images (not used by the game)

Steps per frame: crop the annotated cell -> sample it onto the 64x64 canvas
with one clip-wide scale so sourcePivot lands on (pivotX, groundY) -> sample
the shared sword straight from its raw image with ONE affine transform
(scale + rotation, nearest) so its grip lands on the fist -> composite.
Then for the whole set: alpha >= 128 becomes 255, anything lower becomes 0
(the workbench rejects semi-transparent pixels) -> median cut over every
opaque pixel of every clip (<= 32 colours) -> nearest-colour mapping.
"""
import hashlib
import json
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ART = Path(__file__).resolve().parent
SRC = ART.parent  # art/: raw/ lives there
GAME = ART.parent.parent
OUT_PRE = ART / 'out' / 'pre-quant'
OUT_CHAR = ART / 'strips'
PALETTE_PATH = ART / 'sprite-lab-v1.gpl'
REVIEW = ART / 'review'
RESULTS = ART / 'results.json'
LIGHT, DARK = (0xe8, 0xe8, 0xe8), (0x10, 0x10, 0x10)


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def load_rgba(path):
    return np.array(Image.open(path).convert('RGBA'))


def sample(src, out_w, out_h, src_origin, dst_origin, scale, angle=0.0, clip_rect=None):
    """Nearest-neighbour inverse affine sampling.

    The continuous point dst_origin on the output maps to src_origin in the
    source; one output pixel spans 1/scale source pixels, rotated by `angle`
    degrees clockwise on screen. Pixel centres are sampled (x + 0.5).
    Samples outside clip_rect [x0, y0, x1) or the image are transparent.
    """
    if scale <= 0:
        raise ValueError('scale must be positive')
    t = math.radians(angle)
    c, s = math.cos(t), math.sin(t)
    ys, xs = np.mgrid[0:out_h, 0:out_w]
    dx = xs + 0.5 - dst_origin[0]
    dy = ys + 0.5 - dst_origin[1]
    # Inverse of screen rotation R(t) = [[c, -s], [s, c]] is [[c, s], [-s, c]].
    u = np.floor(src_origin[0] + (c * dx + s * dy) / scale).astype(int)
    v = np.floor(src_origin[1] + (-s * dx + c * dy) / scale).astype(int)
    x0, y0, x1, y1 = clip_rect or (0, 0, src.shape[1], src.shape[0])
    x0, y0 = max(x0, 0), max(y0, 0)
    x1, y1 = min(x1, src.shape[1]), min(y1, src.shape[0])
    inside = (u >= x0) & (u < x1) & (v >= y0) & (v < y1)
    out = np.zeros((out_h, out_w, 4), np.uint8)
    out[inside] = src[v[inside], u[inside]]
    return out


def over(top, bottom):
    """Straight-alpha 'top over bottom', rounded deterministically by Pillow."""
    return np.array(Image.alpha_composite(Image.fromarray(bottom), Image.fromarray(top)))


def binarize(rgba, threshold):
    out = rgba.copy()
    opaque = out[..., 3] >= threshold
    out[..., 3] = np.where(opaque, 255, 0)
    out[~opaque, :3] = 0
    return out


def median_cut(colors, counts, max_colors):
    """Deterministic median cut on unique colours weighted by pixel count."""
    boxes = [(colors, counts)]
    while len(boxes) < max_colors:
        best, best_range = None, 0
        for i, (c, _) in enumerate(boxes):
            if len(c) < 2:
                continue
            r = int((c.max(0) - c.min(0)).max())
            if r > best_range:
                best, best_range = i, r
        if best is None:
            break
        c, n = boxes.pop(best)
        ch = int(np.argmax(c.max(0) - c.min(0)))
        order = np.lexsort((c[:, (ch + 2) % 3], c[:, (ch + 1) % 3], c[:, ch]))
        c, n = c[order], n[order]
        cum = np.cumsum(n)
        cut = int(np.searchsorted(cum, cum[-1] / 2, side='right'))
        cut = min(max(cut, 1), len(c) - 1)
        boxes[best:best] = [(c[:cut], n[:cut]), (c[cut:], n[cut:])]
    palette = [tuple(int(round(v)) for v in (c * n[:, None]).sum(0) / n.sum()) for c, n in boxes]
    return sorted(set(palette))


def nearest(rgb, palette):
    pal = np.array(palette, dtype=np.int64)
    d = ((rgb[:, None, :].astype(np.int64) - pal[None, :, :]) ** 2).sum(-1)
    return pal[np.argmin(d, axis=1)].astype(np.uint8)


def bounds(rgba):
    ys, xs = np.nonzero(rgba[..., 3] > 0)
    if len(xs) == 0:
        return None
    return [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1]


def strip(frames):
    return np.concatenate(frames, axis=1)


def save_png(array, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(array).save(path, optimize=False)


def build_frames(cfg):
    w, h = cfg['frameWidth'], cfg['frameHeight']
    target = (cfg['pivotX'] + 0.5, cfg['groundY'] + 0.5)
    wcfg = cfg['weapon']
    weapon_src = load_rgba(SRC / wcfg['source'])
    ws = wcfg['scale']
    weapon_grip = (wcfg['grip'][0] + 0.5, wcfg['grip'][1] + 0.5)
    clips = {}
    for name, clip in cfg['clips'].items():
        sheet = load_rgba(SRC / clip['source'])
        scale = clip['scale']
        frames, records = [], []
        for i, fr in enumerate(clip['frames']):
            x0, y0, x1, y1 = fr['cell']
            if not (0 <= x0 < x1 <= sheet.shape[1] and 0 <= y0 < y1 <= sheet.shape[0]):
                raise ValueError(f'{name}:{i} cell outside source')
            src = sheet.copy()
            for ex in fr.get('exclude', []):
                src[ex[1]:ex[3], ex[0]:ex[2], 3] = 0
            sp = (fr['sourcePivot'][0] + 0.5, fr['sourcePivot'][1] + 0.5)
            body = sample(src, w, h, sp, target, scale, 0, fr['cell'])
            gx = target[0] + scale * (fr['grip'][0] - fr['sourcePivot'][0])
            gy = target[1] + scale * (fr['grip'][1] - fr['sourcePivot'][1])
            angle = fr['weaponAngle']
            sword = sample(weapon_src, w, h, weapon_grip, (gx, gy), ws, angle)
            if fr.get('weaponInFront'):
                frame = over(sword, body)
                # The fist stays on top of the hilt so the grip passes through it.
                r = fr.get('fistRadius', 0) * scale
                ys, xs = np.mgrid[0:h, 0:w]
                fist = ((xs + 0.5 - gx) ** 2 + (ys + 0.5 - gy) ** 2 <= r * r) & (body[..., 3] >= cfg['alphaThreshold'])
                frame[fist] = body[fist]
            else:
                frame = over(body, sword)

            def land(p):
                t = math.radians(angle)
                dx, dy = (p[0] - wcfg['grip'][0]) * ws, (p[1] - wcfg['grip'][1]) * ws
                return [gx + math.cos(t) * dx - math.sin(t) * dy, gy + math.sin(t) * dx + math.cos(t) * dy]
            guard, tip = land(wcfg['guard']), land(wcfg['tip'])
            frames.append(frame)
            records.append({'frame': i + 1, 'cell': fr['cell'], 'sourcePivot': fr['sourcePivot'],
                            'sourceGrip': fr['grip'], 'grip': [round(gx, 2), round(gy, 2)],
                            'weaponAngle': angle, 'weaponInFront': bool(fr.get('weaponInFront')),
                            'guard': [round(v, 2) for v in guard], 'tip': [round(v, 2) for v in tip],
                            'bladeLength': round(math.dist(guard, tip), 3)})
        clips[name] = {'frames': frames, 'records': records}
    return clips


def write_gpl(palette, path):
    lines = ['GIMP Palette', 'Name: sprite-lab', 'Columns: 8', '#']
    lines += [f'{r:3d} {g:3d} {b:3d}\t#{r:02x}{g:02x}{b:02x}' for r, g, b in palette]
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text('\n'.join(lines) + '\n', encoding='utf-8')


# ---------------------------------------------------------------- review ---

def flatten(rgba, bg):
    base = Image.new('RGBA', (rgba.shape[1], rgba.shape[0]), bg + (255,))
    base.alpha_composite(Image.fromarray(rgba))
    return base.convert('RGB')


def zoom(img, k):
    return img.resize((img.width * k, img.height * k), Image.Resampling.NEAREST)


def review_strip(frames, bg, k, gap=4):
    w, h = frames[0].shape[1], frames[0].shape[0]
    g = gap * k if k > 1 else gap
    sheet = Image.new('RGB', (len(frames) * (w * k + g) + g, h * k + 2 * g), (0x80, 0x80, 0x80))
    for i, f in enumerate(frames):
        sheet.paste(zoom(flatten(f, bg), k), (g + i * (w * k + g), g))
    return sheet


def write_reviews(cfg, clips, pre):
    REVIEW.mkdir(parents=True, exist_ok=True)
    k = 4
    for name, clip in clips.items():
        fr = clip['frames']
        for bg, tag in [(LIGHT, 'light'), (DARK, 'dark')]:
            review_strip(fr, bg, 1).save(REVIEW / f'{name}-1x-{tag}.png')
            review_strip(fr, bg, k).save(REVIEW / f'{name}-4x-{tag}.png')
        # Onion skin: frame i (red silhouette, 50%) under frame i+1, wraps for loops.
        pairs = [(i, (i + 1) % len(fr)) for i in range(len(fr) if cfg['clips'][name]['loop'] else len(fr) - 1)]
        onion = []
        for a, b in pairs:
            ghost = np.zeros_like(fr[a]); m = fr[a][..., 3] > 0
            ghost[m] = (230, 40, 40, 128)
            onion.append(over(fr[b], ghost))
        review_strip(onion, LIGHT, k).save(REVIEW / f'{name}-onion-4x.png')
        # Pre-quant (top) vs final (bottom) at 4x on the light background.
        top = review_strip(pre[name], LIGHT, k); bottom = review_strip(fr, LIGHT, k)
        cmp_img = Image.new('RGB', (top.width, top.height * 2), (0x80, 0x80, 0x80))
        cmp_img.paste(top, (0, 0)); cmp_img.paste(bottom, (0, top.height))
        cmp_img.save(REVIEW / f'{name}-prequant-vs-final-4x.png')
        # GIF at the clip fps (GIF stores centiseconds), flattened on light grey.
        ms = int(round(1000 / cfg['clips'][name]['fps'] / 10)) * 10
        gif = [zoom(flatten(f, LIGHT), k) for f in fr]
        gif[0].save(REVIEW / f'{name}-4x.gif', save_all=True, append_images=gif[1:],
                    duration=ms, loop=0, disposal=1)
    # Contact sheet: every clip at the same 4x scale, light and dark rows per clip.
    rows = []
    for name, clip in clips.items():
        rows.append(review_strip(clip['frames'], LIGHT, k))
        rows.append(review_strip(clip['frames'], DARK, k))
    label_h = 18
    width = max(r.width for r in rows)
    sheet = Image.new('RGB', (width, sum(r.height for r in rows) + label_h * len(clips)), (0x80, 0x80, 0x80))
    d = ImageDraw.Draw(sheet); y = 0
    for i, name in enumerate(clips):
        d.text((8, y + 3), f'{name}  ({len(clips[name]["frames"])} frames, 4x, light / dark)', fill=(255, 255, 255))
        y += label_h
        for r in rows[2 * i:2 * i + 2]:
            sheet.paste(r, (0, y)); y += r.height
    sheet.save(REVIEW / 'contact-4x.png')


# ------------------------------------------------------------------ main ---

def run(config_path=ART / 'annotations.json'):
    cfg = json.loads(Path(config_path).read_text(encoding='utf-8'))
    w, h = cfg['frameWidth'], cfg['frameHeight']
    thr = cfg['alphaThreshold']
    clips = build_frames(cfg)

    pre = {}
    for name, clip in clips.items():
        pre[name] = clip['frames']
        save_png(strip(clip['frames']), OUT_PRE / f'{name}.png')

    # Binary alpha, then one palette from every opaque pixel of every clip.
    binary = {name: [binarize(f, thr) for f in clip['frames']] for name, clip in clips.items()}
    allpx = np.concatenate([f[f[..., 3] == 255][:, :3] for fs in binary.values() for f in fs])
    colors, counts = np.unique(allpx, axis=0, return_counts=True)
    palette = median_cut(colors.astype(np.int64), counts, cfg['palette']['maxColors'])
    lut = {tuple(c): tuple(m) for c, m in zip(colors.tolist(), nearest(colors, palette).tolist())}
    used = set(lut.values())
    palette = [p for p in palette if p in used]
    write_gpl(palette, PALETTE_PATH)

    report = {'configurationSha256': sha(config_path), 'frameSize': [w, h],
              'pivot': [cfg['pivotX'], cfg['groundY']], 'alphaThreshold': thr,
              'palette': {'file': 'art/v1-illustration/sprite-lab-v1.gpl', 'colors': len(palette),
                          'sourceUniqueColors': int(len(colors)), 'sha256': sha(PALETTE_PATH)},
              'weapon': {'source': cfg['weapon']['source'], 'sourceSha256': sha(SRC / cfg['weapon']['source']),
                         'scale': cfg['weapon']['scale'],
                         'length': round(math.dist(cfg['weapon']['pommelEnd'], cfg['weapon']['tip']) * cfg['weapon']['scale'], 3),
                         'bladeLength': round(math.dist(cfg['weapon']['guard'], cfg['weapon']['tip']) * cfg['weapon']['scale'], 3)},
              'clips': {}}
    for name, clip in clips.items():
        ccfg = cfg['clips'][name]
        final = []
        for f in binary[name]:
            out = f.copy(); m = out[..., 3] == 255
            out[m, :3] = np.array([lut[tuple(p)] for p in out[m, :3].tolist()], np.uint8).reshape(-1, 3)
            final.append(out)
        for i, f in enumerate(final):
            a = f[..., 3]
            edge = int((a[0] > 0).sum() + (a[-1] > 0).sum() + (a[:, 0] > 0).sum() + (a[:, -1] > 0).sum())
            if edge:
                raise ValueError(f'{name}:{i + 1} touches the 1px border ({edge} px)')
        clip['frames'] = final
        out_path = OUT_CHAR / f'{name}.png'
        save_png(strip(final), out_path)
        for rec, f in zip(clip['records'], final):
            b = bounds(f)
            rec['bounds'] = b
            rec['groundOffset'] = b[3] - 1 - cfg['groundY']
            rec['height'] = b[3] - b[1]
        report['clips'][name] = {
            'source': ccfg['source'], 'sourceSha256': sha(SRC / ccfg['source']),
            'preQuant': f'art/v1-illustration/out/pre-quant/{name}.png', 'preQuantSha256': sha(OUT_PRE / f'{name}.png'),
            'output': f'art/v1-illustration/strips/{name}.png', 'outputSha256': sha(out_path),
            'scale': ccfg['scale'], 'helmetWidthSource': ccfg['helmetWidth'],
            'helmetWidthOutput': round(ccfg['helmetWidth'] * ccfg['scale'], 3),
            'fps': ccfg['fps'], 'loop': ccfg['loop'], 'frames': clip['records'],
            'uniqueRasters': len({hashlib.sha256(f.tobytes()).hexdigest() for f in final}),
            'uniquePreQuantRasters': len({hashlib.sha256(f.tobytes()).hexdigest() for f in pre[name]})}
    write_reviews(cfg, clips, pre)
    RESULTS.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({n: {'frames': len(c['frames']), 'sha256': report['clips'][n]['outputSha256'][:12]}
                      for n, c in report['clips'].items()} | {'paletteColors': len(palette)}))
    return report


if __name__ == '__main__':
    run()
