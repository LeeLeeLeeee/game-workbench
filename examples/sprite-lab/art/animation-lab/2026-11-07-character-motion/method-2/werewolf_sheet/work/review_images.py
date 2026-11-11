"""Review pictures for one clip, built from frames exported by Aseprite (tool.export -> cur/).
   python3 review_images.py idle|attack OUTDIR
Writes: strip-1x-light/dark.png, strip-4x-light/dark.png (two rows of 4), onion-4x-light.png, onion-4x-dark.png, motion-points.png (attack only)."""
import sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import wwlib as w

LIGHT = (214, 214, 214, 255)
DARK = (34, 36, 44, 255)


def comp(a, bg):
    base = Image.new('RGBA', (w.W, w.H), bg)
    base.alpha_composite(Image.fromarray(a.astype(np.uint8), 'RGBA'))
    return base


def strip(frames, bg, zoom, cols):
    rows = (len(frames) + cols - 1) // cols
    out = Image.new('RGBA', (cols * w.W * zoom, rows * w.H * zoom), bg)
    for i, f in enumerate(frames):
        im = comp(f, bg).resize((w.W * zoom, w.H * zoom), Image.NEAREST)
        out.paste(im, ((i % cols) * w.W * zoom, (i // cols) * w.H * zoom))
    return out.convert('RGB')


def onion(frames, bg, zoom, order=None):
    """every frame ghosted into one picture: earlier frames cool blue, later frames warm orange, the last frame solid."""
    order = order or list(range(len(frames)))
    out = Image.new('RGBA', (w.W, w.H), bg)
    n = len(order)
    for k, i in enumerate(order):
        a = frames[i].astype(np.float32)
        t = k / max(n - 1, 1)
        tint = np.array([60 + 195 * t, 140, 255 - 195 * t], np.float32)
        ghost = a.copy()
        op = a[..., 3] > 0
        ghost[op, :3] = 0.45 * a[op, :3] + 0.55 * tint
        ghost[..., 3] = np.where(op, 70 if k < n - 1 else 255, 0)
        if k == n - 1:
            ghost = a
        out.alpha_composite(Image.fromarray(ghost.astype(np.uint8), 'RGBA'))
    return out.resize((w.W * zoom, w.H * zoom), Image.NEAREST).convert('RGB')


def main():
    clip, outdir = sys.argv[1], Path(sys.argv[2])
    outdir.mkdir(parents=True, exist_ok=True)
    fr = w.cur(clip)
    strip(fr, LIGHT, 1, 8).save(outdir / 'strip-1x-light.png')
    strip(fr, DARK, 1, 8).save(outdir / 'strip-1x-dark.png')
    strip(fr, LIGHT, 4, 4).save(outdir / 'strip-4x-light.png')
    strip(fr, DARK, 4, 4).save(outdir / 'strip-4x-dark.png')
    onion(fr, LIGHT, 5).save(outdir / 'onion-4x-light.png')
    onion(fr, DARK, 5).save(outdir / 'onion-4x-dark.png')
    if clip == 'attack':
        # claw path: mark the centre of the strike hand's cream/tan claw pixels in F2..F5 on top of an onion of F2..F5
        im = onion(fr, LIGHT, 5, order=[2, 3, 4, 5]).convert('RGBA')
        d = ImageDraw.Draw(im)
        pts = []
        for i, (x0, y0, x1, y1) in {2: (55, 42, 66, 54), 3: (66, 36, 80, 50), 4: (70, 44, 84, 58), 5: (63, 52, 80, 66)}.items():
            ys, xs = np.where((fr[i][y0:y1 + 1, x0:x1 + 1, 3] > 0) & (np.all(fr[i][y0:y1 + 1, x0:x1 + 1, :3] == (0xf0, 0xe3, 0xbd), axis=2)))
            if len(xs):
                pts.append((i, (xs.mean() + x0 + .5) * 5, (ys.mean() + y0 + .5) * 5))
        for k in range(len(pts) - 1):
            d.line([pts[k][1:], pts[k + 1][1:]], fill=(220, 30, 30, 255), width=2)
        for i, x, y in pts:
            d.ellipse([x - 5, y - 5, x + 5, y + 5], outline=(220, 30, 30, 255), width=2)
            d.text((x + 7, y - 6), f'F{i}', fill=(0, 0, 0, 255))
        im.convert('RGB').save(outdir / 'claw-path.png')
        print('claw centres (frame, x, y px):', [(i, round(x / 5, 1), round(y / 5, 1)) for i, x, y in pts])
    print('saved to', outdir)


if __name__ == '__main__':
    main()
