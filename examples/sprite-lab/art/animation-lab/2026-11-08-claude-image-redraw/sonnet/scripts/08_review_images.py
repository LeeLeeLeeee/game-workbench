"""08: review evidence images built from the ACTUAL Aseprite exports (<motion>/frames/NN.png) and the source crops.

review/
  pair-<m>-<n>.png          source 1x | export nearest x7 (whole pose)
  strip-<m>-<scale>x-<light|dark>.png   the 4 exported frames side by side (1x native and 4x nearest) on light / dark
  onion-<m>.png             the 4 frames overlaid in 4 colours (x4): planted feet / body drift
  hands-<m>.png             near + far hand of every pose, source x4 | export x30
  legs-<m>.png              both legs of every pose, source x2 | export x15
  faces-<m>.png             eye / muzzle / teeth of every pose, source x4 | export x30
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import numpy as np
from PIL import Image, ImageDraw

import compare as C
import cclib
from common import MOTIONS, OUT, log_command, read_json

LIGHT, MID, DARK = (226, 226, 230), (118, 118, 128), (22, 22, 26)
REV = OUT / "review"


def frame(m, n):
    return Image.open(OUT / m / "frames" / f"{n:02d}.png").convert("RGBA")


def source(m, n):
    return Image.open(OUT / "crops" / f"{m}-{n}.png").convert("RGBA")


def on(im, bg):
    return C.comp(im, bg)


def strips(m):
    frames = [frame(m, n) for n in range(4)]
    for scale in (1, 4):
        for name, bg in (("light", LIGHT), ("mid", MID), ("dark", DARK)):
            w, h = frames[0].size
            sheet = Image.new("RGB", (w * scale * 4 + 3 * 6, h * scale), (120, 120, 120))
            for n, f in enumerate(frames):
                sheet.paste(on(f.resize((w * scale, h * scale), Image.NEAREST), bg), (n * (w * scale + 6), 0))
            sheet.save(REV / f"strip-{m}-{scale}x-{name}.png")


def onion(m):
    cols = [(255, 70, 70), (70, 200, 255), (255, 220, 60), (120, 255, 120)]
    w, h = 96, 84
    k = 4
    base = Image.new("RGB", (w * k, h * k), DARK)
    acc = np.zeros((h, w, 3), np.float32)
    cnt = np.zeros((h, w), np.int32)
    for n in range(4):
        a = np.array(frame(m, n))
        mask = a[..., 3] > 0
        for c in range(3):
            acc[..., c] += mask * cols[n][c]
        cnt += mask
    out = np.zeros((h, w, 3), np.uint8)
    for c in range(3):
        out[..., c] = np.where(cnt > 0, acc[..., c] / np.maximum(cnt, 1), DARK[c]).astype(np.uint8)
    # pixels covered by all 4 frames show white
    out[cnt == 4] = (245, 245, 245)
    im = Image.fromarray(out).resize((w * k, h * k), Image.NEAREST)
    d = ImageDraw.Draw(im)
    C.label(d, (4, 4), f"{m}: frames 1..4 = red, cyan, yellow, green; white = opaque in all 4; x4 nearest", size=12)
    im.save(REV / f"onion-{m}.png")


def clusters(a):
    """Ivory claw clusters (x0, y0, x1, y1, n) in an exported frame."""
    R, G, B, A = [a[..., k].astype(int) for k in range(4)]
    iv = (R > 215) & (G > 200) & (B > 170) & (A > 0)
    d = iv.copy()
    for _ in range(3):
        d2 = d.copy()
        d2[1:] |= d[:-1]; d2[:-1] |= d[1:]; d2[:, 1:] |= d[:, :-1]; d2[:, :-1] |= d[:, 1:]
        d = d2
    lab, nl = cclib.label(d, 8)
    out = []
    for k in range(1, nl + 1):
        yy, xx = np.nonzero((lab == k) & iv)
        if len(xx):
            out.append((int(xx.min()), int(yy.min()), int(xx.max()), int(yy.max()), len(xx)))
    return out


def hands(m, pl):
    rows = []
    for n in range(4):
        a = np.array(frame(m, n))
        cl = [c for c in clusters(a) if c[4] <= 4 and c[3] < 70]          # claw groups, not chest, not feet
        cl = [c for c in cl if not (c[1] < 40 and c[0] > 48 and c[4] <= 2)]  # drop the two teeth
        near = max(cl, key=lambda c: c[0]) if cl else None
        far = min(cl, key=lambda c: c[0]) if cl else None
        panels = []
        for tag, c in (("near hand", near), ("far hand", far)):
            if c is None:
                continue
            cx, cy = (c[0] + c[2]) // 2, (c[1] + c[3]) // 2
            box = (max(0, cx - 8), max(0, cy - 7), min(96, cx + 8), min(84, cy + 7))
            sp, rp, sb = C.detail_pair(source(m, n), frame(m, n), box, pl[f"{m}-{n}"], 4)
            panels.append((tag, box, sp, rp))
        rows.append((n, panels))
    pw = max(p[2].width for _, ps in rows for p in ps)
    ph = max(p[2].height for _, ps in rows for p in ps)
    sheet = Image.new("RGB", (4 * pw + 3 * 8, len(rows) * (ph + 22)), (18, 18, 22))
    d = ImageDraw.Draw(sheet)
    for r, (n, ps) in enumerate(rows):
        y = r * (ph + 22)
        for i, (tag, box, sp, rp) in enumerate(ps):
            x0 = i * 2 * (pw + 8)
            C.label(d, (x0 + 2, y + 2), f"{m} pose {n + 1} {tag}: SOURCE x4  canvas box {box}", size=11)
            C.label(d, (x0 + pw + 10, y + 2), f"EXPORT x30", size=11)
            sheet.paste(sp, (x0, y + 20))
            sheet.paste(rp, (x0 + pw + 8, y + 20))
    sheet.save(REV / f"hands-{m}.png")


def legs(m, pl):
    box = (18, 46, 82, 79)
    rows = []
    for n in range(4):
        sp, rp, sb = C.detail_pair(source(m, n), frame(m, n), box, pl[f"{m}-{n}"], 2)
        rows.append((n, sp, rp))
    w, h = rows[0][1].size
    sheet = Image.new("RGB", (2 * w + 8, len(rows) * (h + 22)), (18, 18, 22))
    d = ImageDraw.Draw(sheet)
    for r, (n, sp, rp) in enumerate(rows):
        y = r * (h + 22)
        C.label(d, (2, y + 2), f"{m} pose {n + 1} legs: SOURCE x2 (canvas box {box})", size=11)
        C.label(d, (w + 10, y + 2), "EXPORT x15", size=11)
        sheet.paste(sp, (0, y + 20))
        sheet.paste(rp, (w + 8, y + 20))
    sheet.save(REV / f"legs-{m}.png")


def eye_px(a):
    """Yellow eye pixel of an exported frame (head region = upper quarter of the body)."""
    R, G, B, A = [a[..., k].astype(int) for k in range(4)]
    ys = np.nonzero((A > 0).any(axis=1))[0]
    top, bottom = ys.min(), ys.max()
    m = (R > 200) & (G > 180) & (B < 190) & (R - B > 40) & (A > 0)
    m[int(top + 0.28 * (bottom - top)):] = False
    yy, xx = np.nonzero(m)
    return None if len(xx) == 0 else (int(xx[0]), int(yy[0]))


def faces(m, pl):
    rows = []
    for n in range(4):
        a = np.array(frame(m, n))
        e = eye_px(a)
        box = (e[0] - 14, e[1] - 8, e[0] + 8, e[1] + 8)
        sp, rp, sb = C.detail_pair(source(m, n), frame(m, n), box, pl[f"{m}-{n}"], 4)
        rows.append((n, e, box, sp, rp))
    w, h = rows[0][3].size
    sheet = Image.new("RGB", (2 * w + 8, len(rows) * (h + 22)), (18, 18, 22))
    d = ImageDraw.Draw(sheet)
    for r, (n, e, box, sp, rp) in enumerate(rows):
        y = r * (h + 22)
        C.label(d, (2, y + 2), f"{m} pose {n + 1} face: SOURCE x4  (eye px {e}, canvas box {box})", size=11)
        C.label(d, (w + 10, y + 2), "EXPORT x30", size=11)
        sheet.paste(sp, (0, y + 20))
        sheet.paste(rp, (w + 8, y + 20))
    sheet.save(REV / f"faces-{m}.png")


def pairs(m):
    for n in range(4):
        A = C.comp(source(m, n))
        B = C.comp(frame(m, n).resize((96 * 7, 84 * 7), Image.NEAREST))
        s = Image.new("RGB", (A.width + B.width + 10, max(A.height, B.height)), (0, 0, 0))
        s.paste(A, (0, 0)); s.paste(B, (A.width + 10, 0))
        s.save(REV / f"pair-{m}-{n}.png")


def main():
    log_command(["python", "scripts/08_review_images.py"], "review images from actual exports")
    REV.mkdir(exist_ok=True)
    pl = read_json(OUT / "analysis" / "placement.json")["cells"]
    for m in MOTIONS:
        strips(m)
        onion(m)
        pairs(m)
        hands(m, pl)
        legs(m, pl)
        faces(m, pl)
        print("review images for", m)


if __name__ == "__main__":
    main()
