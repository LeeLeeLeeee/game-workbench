"""ATTACK plan for werewolf_sheet (method 2).  Stage 1 = TRANSFORM bases (anchor copy, debris clear, shears), stage 2 = hand-drawn arms etc.

  python3 attack_plan.py preview     -> /tmp/ww/atk_plan_*.png  (nothing written)
  python3 attack_plan.py write       -> patches/attack/attack-01-bases.patch.txt
"""
import sys
from pathlib import Path
import numpy as np
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import wwlib as w
import lib

D = lib.CLIPS[w.ASSET]['attack']


def before(n):
    a = lib.load_png(D / 'before' / f'frame-{n}.png')
    a[a[..., 3] == 0] = 0
    return a


def clean(a):
    """remove neighbour-cell debris only: row-above ghost paws (y<=12) and edge fragments; never touches the wolf."""
    a = a.copy()
    a[0:13, :] = 0
    a[:, 93:] = 0      # right-edge bleed of the next key
    a[:, :3] = 0       # left-edge bleed of the previous key
    return a


def shear_rows(a, y0, y1, x0, x1, dxfun):
    """horizontal shift of each row y in [y0,y1] by dxfun(y) inside columns [x0,x1] (TRANSFORM)."""
    out = a.copy()
    for y in range(y0, y1 + 1):
        d = dxfun(y)
        if d == 0:
            continue
        seg = [(x, a[y, x].copy()) for x in range(x0, x1 + 1) if a[y, x, 3]]
        for x, _ in seg: out[y, x] = 0
        for x, px in seg:
            if 0 <= x + d < w.W: out[y, x + d] = px
    return out


def tail_shear(a, y0, y1, dyfun, xmax=33):
    """vertical shift of the tail columns x<=xmax by dyfun(x) (TRANSFORM)."""
    out = a.copy()
    for x in range(0, xmax + 1):
        d = dyfun(x)
        if d == 0:
            continue
        col = [(y, a[y, x].copy()) for y in range(y0, y1 + 1) if a[y, x, 3]]
        for y, _ in col: out[y, x] = 0
        for y, px in col:
            if 0 <= y + d < w.H: out[y + d, x] = px
    return out


def move_region(a, mask, dx, dy):
    """move the pixels selected by boolean mask (H,W) by (dx,dy); vacated pixels become transparent (TRANSFORM)."""
    out = a.copy()
    out[mask] = 0
    ys, xs = np.where(mask & (a[..., 3] > 0))
    for y, x in zip(ys, xs):
        ny, nx = y + dy, x + dx
        if 0 <= ny < w.H and 0 <= nx < w.W:
            out[ny, nx] = a[y, x]
    return out


def upper_mask(xtail=34, ywaist=53, ytail_end=58):
    m = np.zeros((w.H, w.W), bool)
    m[:ywaist + 1, :] = True
    m[ywaist + 1:ytail_end + 1, xtail:] = True
    return m


def far_arm_up(a, dx, dy):
    """lift/tuck the whole far arm (x>=56, y>=53, isolated from the torso below y=55) and composite it BEHIND the torso."""
    out = a.copy()
    m = np.zeros((w.H, w.W), bool); m[55:70, 56:72] = True          # purely arm pixels (torso ends at x<=53 for y>=55)
    arm = np.zeros_like(a); arm[m] = a[m]
    out[m] = 0
    ys, xs = np.where(arm[..., 3] > 0)
    for y, x in zip(ys, xs):
        ny, nx = y + dy, x + dx
        if 0 <= ny < w.H and 0 <= nx < w.W and out[ny, nx, 3] == 0:   # only into empty pixels: the arm stays behind the body
            out[ny, nx] = arm[y, x]
    return out


def base_F1(idle0):
    a = w.body_warp(idle0, +1, +1, neck=42, waist=54)                     # crouch: chest + head drop 1 px
    a = shear_rows(a, 0, 54, 20, 95, lambda y: -int(round(4 * (54 - y) / 29)))   # rock back: rows above the waist lean away from the target
    a = tail_shear(a, 50, 76, lambda x: -2 if x <= 24 else (-1 if x <= 30 else 0))  # tail starts to raise
    a = far_arm_up(a, -2, -4)                                              # far arm lifts and tucks
    return a


def base_F6(idle0):
    a = w.body_warp(idle0, +1, +1, neck=42, waist=54)                     # settling low after the strike
    a = tail_shear(a, 50, 76, lambda x: +1 if x <= 27 else 0)
    return a


def compress_cols(a, y0, y1, xa, xb, n):
    """remove n columns [xa, xa+n) inside rows y0..y1 and pull everything right of them left (forearm foreshortening, TRANSFORM)."""
    out = a.copy()
    for y in range(y0, y1 + 1):
        row = a[y].copy()
        out[y, xa:] = 0
        out[y, xa:xb - n + 1] = row[xa + n:xb + 1]
        out[y, xb - n + 1:xb + 1] = 0
    return out


def vshear_cols(a, y0, y1, x0, x1, dyfun):
    """vertical shift of each column x in [x0,x1] by dyfun(x) inside rows y0..y1 (TRANSFORM) -- sweeps an arm downward."""
    out = a.copy()
    for x in range(x0, x1 + 1):
        d = dyfun(x)
        if d == 0:
            continue
        col = [(y, a[y, x].copy()) for y in range(y0, y1 + 1) if a[y, x, 3]]
        for y, _ in col: out[y, x] = 0
        for y, px in col:
            if 0 <= y + d < w.H: out[y + d, x] = px
    return out


def base_F3(k10):
    a = move_region(k10, upper_mask(), -3, -1)                             # torso/head partially uncoiled back toward the windup
    a = compress_cols(a, 38, 56, 66, 95, 10)                               # strike arm only half extended (forearm foreshortened)
    a = shear_lower_leg(a, 66, 81, 22, 40, lambda y: int(round(4 * (y - 66) / 15)))   # rear leg: foot +4
    return a


def base_F5(k10):
    a = move_region(k10, upper_mask(), 0, +1)                              # torso over the front foot, head low
    a = vshear_cols(a, 38, 62, 63, 95, lambda x: int(round(7 * (x - 62) / 24)))    # the claw sweeps down and through
    a = shear_lower_leg(a, 66, 81, 22, 40, lambda y: int(round(4 * (y - 66) / 15)))
    return a


def shear_lower_leg(a, y0, y1, x0, x1, dxfun):
    return shear_rows(a, y0, y1, x0, x1, dxfun)


def build_bases():
    F = w.cur('attack')
    idle0 = w.cur('idle')[0]
    k9 = clean(before(2))
    k10 = clean(before(4))
    T = [None] * 8
    T[0] = idle0.copy()
    T[7] = idle0.copy()
    T[2] = k9
    T[4] = k10
    T[1] = base_F1(idle0)
    T[3] = base_F3(k10)
    T[5] = base_F5(k10)
    T[6] = base_F6(idle0)
    return F, idle0, k9, k10, T


def main():
    mode = sys.argv[1]
    F, idle0, k9, k10, T = build_bases()
    if mode == 'preview':
        w.strip_png([T[0], T[1], T[2], T[3]], '/tmp/ww/atk_plan_a.png', zoom=4, crop=(0, 18, 96, 84), titles=['F0', 'F1 base', 'F2', 'F3 base'])
        w.strip_png([T[4], T[5], T[6], T[7]], '/tmp/ww/atk_plan_b.png', zoom=4, crop=(0, 18, 96, 84), titles=['F4', 'F5 base', 'F6 base', 'F7'])
        print('ok')


if __name__ == '__main__':
    main()
