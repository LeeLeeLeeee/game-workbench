"""IDLE plan for werewolf_sheet (method 2).  Builds the target frames in memory, writes patch text for tool.py apply.

  python3 idle_plan.py preview            -> /tmp/ww/idle_plan_*.png (nothing written into the draft)
  python3 idle_plan.py write              -> patches/idle/idle-01-warp.patch.txt (+ idle-02-redraw.patch.txt)
Then:  python3 tool.py apply werewolf_sheet idle patches/idle/idle-01-warp.patch.txt   (Aseprite Lua applies + journals)
"""
import sys
from pathlib import Path
import numpy as np
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import wwlib as w

# schedule per frame -------------------------------------------------------------
TD   = [0, +1, +1, +1, 0, -1, -1, 0]          # chest / shoulders (+ = down)
HD   = [0, 0, +1, +1, +1, 0, -1, -1]          # head (+ = down)
TAIL = [0, 0, -1, -1, -1, 0, +1, +1]          # tail tip block, counter-move with 1 frame lag
FARH = [0, 0, +1, +1, +1, 0, -1, 0]           # far-hand block (claws) follows the chest with a 1 frame lag
EARS = ['base', 'half', 'back', 'half', 'half', 'base', 'tall', 'base']   # F3 changed from 'back' by idle-04 (was a pixel duplicate of F2)
PATCH = ['base', 'm2', 'm4', 'm2', 'base', 'p2', 'p6', 'p3']   # F3 changed from 'm4' by idle-04

# chest patch edits relative to base coordinates (x, base_y, char) -- hand authored (REDRAW)
PATCH_EDITS = {
    'base': [],
    'm2': [(57, 42, 't'), (60, 45, 't')],
    'm4': [(57, 42, 't'), (60, 45, 't'), (55, 47, 't'), (57, 48, 't')],
    'p2': [(54, 45, 'W'), (58, 47, 'W')],
    'p3': [(54, 45, 'W'), (58, 47, 'W'), (60, 46, 'W')],
    'p6': [(54, 45, 'W'), (58, 47, 'W'), (60, 46, 'W'), (54, 46, 'W'), (58, 43, 'W'), (56, 48, 'W')],
}


def transform_stage(F0):
    out = []
    for i in range(8):
        a = w.body_warp(F0, HD[i], TD[i], neck=42, waist=54)
        a = w.shift_block(a, (0, 52, 27, 74), 0, TAIL[i], src=a)          # tail tip block
        if FARH[i]:
            b = a.copy()
            a = w.shift_block(a, (60, 61, 69, 67), 0, FARH[i], src=b)
            if FARH[i] > 0:                                              # vacated wrist row: repeat the row above
                for x in range(60, 70):
                    if a[61, x, 3] == 0 and b[60, x, 3]:
                        a[61, x] = b[60, x]
        out.append(a)
    return out


def ear_edit(a, hd, mode):
    """Hand-authored ear shapes (REDRAW): lean back / half lean / one row taller. y relative to the head offset hd."""
    if mode == 'base':
        return a
    a = a.copy()
    def row(y):  return y + hd
    if mode in ('back', 'half'):
        left_rows = [25, 26, 27] if mode == 'back' else [25, 26]
        right_rows = [26, 27] if mode == 'back' else [26]
        for y in left_rows:
            seg = [(x, a[row(y), x].copy()) for x in range(53, 59) if a[row(y), x, 3]]
            for x, _ in seg: a[row(y), x] = 0
            for x, px in seg: a[row(y), x - 1] = px
        for y in right_rows:
            seg = [(x, a[row(y), x].copy()) for x in range(59, 64) if a[row(y), x, 3]]
            for x, _ in seg: a[row(y), x] = 0
            for x, px in seg: a[row(y), x - 1] = px
    elif mode == 'tall':
        b = a.copy()
        # left ear: rows 25..28 move up one row, row 28 is repeated (ear is one row taller)
        for y in (25, 26, 27, 28):
            for x in range(53, 60):
                a[row(y) - 1, x] = b[row(y), x]
        for x in range(53, 60):
            a[row(28), x] = b[row(28), x]
        # far ear: rows 26..28 up one, row 28 repeated
        for y in (26, 27, 28):
            for x in range(59, 64):
                a[row(y) - 1, x] = b[row(y), x]
        for x in range(59, 64):
            a[row(28), x] = b[row(28), x]
        # left & far ear columns only; clear spill: the top row copy must not leave pixels outside the ear columns
    return a


def redraw_stage(T):
    out = []
    for i in range(8):
        a = T[i].copy()
        a = ear_edit(a, HD[i], EARS[i])
        for x, y, c in PATCH_EDITS[PATCH[i]]:
            w.set_ch(a, x, y + TD[i], c)
        out.append(a)
    return out


def main():
    mode = sys.argv[1]
    F = w.cur('idle')
    F0 = F[0]
    T = transform_stage(F0)
    R = redraw_stage(T)
    if mode == 'preview':
        w.strip_png([F0] + T[1:5], '/tmp/ww/idle_plan_T_a.png', zoom=6, crop=(14, 18, 76, 76), titles=['F0'] + [f'T{i}' for i in range(1, 5)])
        w.strip_png(T[5:], '/tmp/ww/idle_plan_T_b.png', zoom=6, crop=(14, 18, 76, 76), titles=[f'T{i}' for i in range(5, 8)])
        w.strip_png([F0] + R[1:5], '/tmp/ww/idle_plan_R_a.png', zoom=6, crop=(14, 18, 76, 76), titles=['F0'] + [f'R{i}' for i in range(1, 5)])
        w.strip_png(R[5:], '/tmp/ww/idle_plan_R_b.png', zoom=6, crop=(14, 18, 76, 76), titles=[f'R{i}' for i in range(5, 8)])
        # head close-ups of the redraw stage
        w.strip_png([R[i] for i in (0, 2, 5, 6)], '/tmp/ww/idle_plan_head.png', zoom=12, crop=(46, 20, 74, 52), titles=['F0', 'F2', 'F5', 'F6'])
        print('preview written')
    elif mode == 'write':
        pdir = HERE / 'patches' / 'idle'; pdir.mkdir(parents=True, exist_ok=True)
        txt1, n1 = '', 0
        for i in range(1, 8):
            t, n = w.emit_px(f'warp-F{i}', i, 'transform',
                             f'F{i}: rebuilt on the K0 anchor: head dy={HD[i]:+d}, chest dy={TD[i]:+d} (seam rows squash/stretch), tail-tip block dy={TAIL[i]:+d}, far-claw block dy={FARH[i]:+d}',
                             F[i], T[i])
            txt1 += t; n1 += n
        (pdir / 'idle-01-warp.patch.txt').write_text(txt1)
        print('idle-01-warp.patch.txt', n1, 'pixel ops')
        txt2, n2 = '', 0
        for i in range(1, 8):
            t, n = w.emit_px(f'redraw-F{i}', i, 'redraw',
                             f'F{i}: hand-drawn ear shape ({EARS[i]}) and cream chest-patch pixels ({PATCH[i]}) for the breathing phase',
                             T[i], R[i])
            txt2 += t; n2 += n
        (pdir / 'idle-02-redraw.patch.txt').write_text(txt2)
        print('idle-02-redraw.patch.txt', n2, 'pixel ops')


if __name__ == '__main__':
    main()
