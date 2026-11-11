"""Pixels hidden behind a front layer: drawn into the back layer so a part stays whole when the front one is
swapped or removed. The composite does not change, because every pixel written here lies under an opaque
pixel of a layer in front of it (pipeline.check_parts stacks the part strips and compares).

    python3 art/parts/fill_hidden.py          writes hidden/<layer>/<motion>.png, hidden/record.json and
                                              review/hidden-<motion>.png

shield.round  The shield is behind the body, so only its outer part was ever drawn. Each frame's ellipse spans
              the shield's top and bottom rows; its centre x and horizontal radius are fitted (least squares)
              to the visible left rim, x_left(y) = cx - rx * sqrt(1 - ((y - cy) / ry)^2). Inside that
              ellipse, every pixel covered by a front layer and not already shield is filled: within RIM px
              of the edge with the rim pixel mirrored across the centre line (else outline / light steel /
              dark steel by depth); inside with the mirrored wood pixel, else the nearest wood pixel to its
              left in the same row (no steel is copied inward, so the visible rivets do not come back as a
              mirrored pair); a 2 x 2 steel boss on the centre where it is hidden.
body.base     The head under the helmet. head/head-nohelmet-v2.png is a Codex image_gen redraw of idle frame 1
              without the helmet (request and prompt beside it). Its grid is recovered and its colours
              snapped to the palette with pipeline.detect_grid / nearest, and it is placed where its body
              matches idle 1 best (HEAD_ALIGN_FROM_ROW and below). The head patch is its pixels under idle 1's
              helmet. Each frame gets the patch moved by pipeline.align_helmet (the same offset the face
              stamp uses), written only where that frame's helmet is.

aseprite/split_parts.lua adds these pixels to the layer only where the label left it empty.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))
import label_parts as lp  # noqa: E402
import pipeline as pl  # noqa: E402

OUT = HERE / 'hidden'
LABEL = {part: k + 1 for k, part in enumerate(lp.PARTS)}
WOOD_MID = (0x8a, 0x5a, 0x36, 255)
RIM_BANDS = [(0x14, 0x12, 0x1a, 255), (0xa3, 0xab, 0xbb, 255), (0x3b, 0x42, 0x52, 255)]
BOSS = [(0xdd, 0xe3, 0xec, 255), (0xa3, 0xab, 0xbb, 255), (0xa3, 0xab, 0xbb, 255), (0x6b, 0x73, 0x85, 255)]
OUTLINE_STEEL = [int(h, 16) for h in ('14121a', '3b4252', '6b7385', 'a3abbb', 'dde3ec')]
HEAD_SOURCE = HERE / 'head' / 'head-nohelmet-v2.png'
HEAD_ALIGN_FROM_ROW = 30   # rows of idle 1 below the head, used to place the redraw
RIM = 2.5   # px from the ellipse edge that count as rim (outline + steel band)


def load_labels(motion):
    rgba = np.array(Image.open(HERE / 'labels' / f'{motion}.png').convert('RGBA'))
    lab = np.zeros(rgba.shape[:2], np.uint8)
    for part, rgb in lp.LABEL_RGB.items():
        lab[(rgba[..., 3] > 0) & (rgba[..., :3] == rgb).all(-1)] = LABEL[part]
    return lab


def shield_fill(f, lab):
    """(fill RGBA, ellipse) for one frame."""
    shield = lab == LABEL['shield']
    front = (lab != 0) & (lab != LABEL['shield'])
    sy, sx = np.nonzero(shield)
    top, bottom = sy.min(), sy.max() + 1
    cy, ry = (top + bottom) / 2, (bottom - top) / 2
    # left rim: x_left(y) = cx - rx * sqrt(1 - ((y + 0.5 - cy) / ry)^2), least squares over the visible rows
    rows = [y for y in range(top, bottom) if shield[y].any()]
    s = np.array([np.sqrt(max(0.0, 1 - ((y + 0.5 - cy) / ry) ** 2)) for y in rows])
    left = np.array([np.nonzero(shield[y])[0].min() for y in rows], float)
    (cx, rx), *_ = np.linalg.lstsq(np.stack([np.ones_like(s), -s], 1), left, rcond=None)
    cx += 0.5   # pixel centre of the left column -> its edge is at x_left, the centre line moves with it
    yy, xx = np.mgrid[0:lp.FH, 0:lp.FW]
    inside = ((xx + 0.5 - cx) / (rx + 0.5)) ** 2 + ((yy + 0.5 - cy) / ry) ** 2 <= 1
    rim_depth = (1 - np.sqrt(((xx + 0.5 - cx) / (rx + 0.5)) ** 2 + ((yy + 0.5 - cy) / ry) ** 2)) * min(rx + 0.5, ry)
    key = f[..., :3].astype(np.int64) @ np.array([65536, 256, 1])
    rim_colour = shield & np.isin(key, OUTLINE_STEEL)
    wood = shield & ~rim_colour
    out = np.zeros_like(f)
    for y, x in zip(*np.nonzero(inside & front)):
        mx = int(round(2 * cx - x - 1))
        if rim_depth[y, x] < RIM:   # rim: the mirrored rim pixel
            if 0 <= mx < lp.FW and rim_colour[y, mx]:
                out[y, x] = f[y, mx]
            else:   # outline on the outer ring, then a light and a dark steel band
                out[y, x] = RIM_BANDS[min(int(rim_depth[y, x]), 2)]
            continue
        if 0 <= mx < lp.FW and wood[y, mx]:   # wood: mirrored wood, else the nearest wood pixel to the left
            out[y, x] = f[y, mx]
            continue
        left = np.nonzero(wood[y, :x])[0]
        out[y, x] = f[y, left.max()] if left.size else WOOD_MID
    bx, by = int(cx - 1), int(cy - 1)   # 2 x 2 boss on the centre, where it is hidden
    for (dy, dx), colour in zip(((0, 0), (0, 1), (1, 0), (1, 1)), BOSS):
        if out[by + dy, bx + dx, 3]:
            out[by + dy, bx + dx] = colour
    return out, {'centre': [round(float(cx), 2), round(float(cy), 2)], 'radius': [round(float(rx), 2), round(float(ry), 2)],
                 'rightEdge': round(float(cx + rx), 1), 'filled': int((out[..., 3] > 0).sum())}


def head_patch():
    """(idle 1 frame, head patch RGBA on the idle 1 canvas, placement record)."""
    key = np.array(Image.open(lp.SRC / 'idle.png').convert('RGBA'))[:, :lp.FW]
    key_lab = load_labels('idle')[:, :lp.FW]
    logical, grid = pl.detect_grid(np.array(Image.open(HEAD_SOURCE).convert('RGBA')))
    op = logical[..., 3] == 255
    logical[op, :3] = pl.nearest(logical[op, :3], [pl.hex_rgb(h) for h in pl.DESIGN_24])
    h, w = logical.shape[:2]
    below = key.copy()
    below[:HEAD_ALIGN_FROM_ROW] = 0
    best = None
    for dy in range(-h + 1, lp.FH):
        for dx in range(-w + 1, lp.FW):
            placed = pl.window(logical, -dx, -dy, lp.FW - dx, lp.FH - dy, 0)
            placed[:HEAD_ALIGN_FROM_ROW] = 0
            same = int(((placed == below).all(-1) & (below[..., 3] == 255)).sum())
            if best is None or same > best[0]:
                best = (same, dx, dy)
    same, dx, dy = best
    placed = pl.window(logical, -dx, -dy, lp.FW - dx, lp.FH - dy, 0)
    patch = np.zeros_like(key)
    m = (key_lab == LABEL['helmet']) & (placed[..., 3] > 0)
    patch[m] = placed[m]
    return key, patch, {'source': str(HEAD_SOURCE.relative_to(HERE.parent.parent)), 'grid': grid['blockSize'],
                        'offset': [dx, dy], 'bodyPixelsEqual': same,
                        'bodyPixels': int((below[..., 3] == 255).sum()), 'patchPixels': int(m.sum())}


def head_fill(f, lab, key, patch):
    """The head patch moved onto this frame's helmet; only where this frame's helmet is."""
    al = pl.align_helmet(key, f)
    moved = pl.window(patch, -al['dx'], -al['dy'], lp.FW - al['dx'], lp.FH - al['dy'], 0)
    out = np.zeros_like(f)
    m = (lab == LABEL['helmet']) & (moved[..., 3] > 0)
    out[m] = moved[m]
    return out, {'offset': [al['dx'], al['dy']], 'helmetMatch': al['helmetMatch'], 'filled': int(m.sum()),
                 'helmetPixelsLeftEmpty': int(((lab == LABEL['helmet']) & ~m).sum())}


def run(motion, key, patch):
    strip = np.array(Image.open(lp.SRC / f'{motion}.png').convert('RGBA'))
    lab = load_labels(motion)
    fills = {'shield.round': [], 'body.base': []}
    rec = []
    for i in range(lp.COUNTS[motion]):
        cols = slice(i * lp.FW, (i + 1) * lp.FW)
        shield, rs = shield_fill(strip[:, cols], lab[:, cols])
        head, rh = head_fill(strip[:, cols], lab[:, cols], key, patch)
        fills['shield.round'].append(shield)
        fills['body.base'].append(head)
        rec.append({'frame': i + 1, 'shield': rs, 'head': rh})
    strips = {layer: np.concatenate(f, 1) for layer, f in fills.items()}
    for layer, a in strips.items():
        (OUT / layer).mkdir(parents=True, exist_ok=True)
        Image.fromarray(a, 'RGBA').save(OUT / layer / f'{motion}.png')
    review(motion, strip, lab, strips)
    return rec


def part_view(strip, lab, part, hidden):
    g = strip.copy()
    g[lab != LABEL[part]] = 0
    if hidden is not None:
        g[hidden[..., 3] > 0] = hidden[hidden[..., 3] > 0]
    return g


def review(motion, strip, lab, hidden):
    """Rows: shield before / after (new pixels tinted), body before / after, composite."""
    K, n = 6, lp.COUNTS[motion]
    names = ['방패 (전)', '방패 (채움, 분홍 = 새 픽셀)', '몸 (전)', '몸 (투구 밑 머리 채움)', '합친 그림 (변화 없음)']
    W, H = lp.FW * K + 8, lp.FH * K + 8
    sheet = Image.new('RGB', (110 + n * W, len(names) * H), (30, 30, 34))
    d = ImageDraw.Draw(sheet)
    kor = ImageFont.truetype('/System/Library/Fonts/AppleSDGothicNeo.ttc', 14)
    fill = hidden['shield.round']
    after = part_view(strip, lab, 'shield', fill)
    tint = lp.over(after, lp.checker(lp.FH, lp.FW * n)).astype(float)
    m = fill[..., 3] > 0
    tint[m] = tint[m] * 0.5 + np.array((255, 80, 200)) * 0.5
    bg = lp.checker(lp.FH, lp.FW * n)
    rows = [lp.over(part_view(strip, lab, 'shield', None), bg), tint.astype(np.uint8),
            lp.over(part_view(strip, lab, 'body', None), bg), lp.over(part_view(strip, lab, 'body', hidden['body.base']), bg),
            lp.over(strip, bg)]
    for r, (name, im) in enumerate(zip(names, rows)):
        d.text((6, r * H + H // 2), name, fill=(230, 230, 230), font=kor)
        for i in range(n):
            tile = Image.fromarray(im[:, i * lp.FW:(i + 1) * lp.FW]).resize((lp.FW * K, lp.FH * K), Image.NEAREST)
            sheet.paste(tile, (110 + i * W + 4, r * H + 4))
    sheet.save(HERE / 'review' / f'hidden-{motion}.png')


if __name__ == '__main__':
    key, patch, head = head_patch()
    record = {'head': head, 'frames': {motion: run(motion, key, patch) for motion in lp.COUNTS}}
    (OUT / 'record.json').write_text(json.dumps(record, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print(json.dumps(head))
    for motion, rows in record['frames'].items():
        print(motion, 'shield filled', [r['shield']['filled'] for r in rows], 'head filled', [r['head']['filled'] for r in rows])
