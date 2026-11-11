"""Idle, 8 roles.  Keys I0..I3 = old idle poses (low, low, high, high by chest height: 0,3 low / 1,2 high)."""
import sys
from lib import *
from rig import *
from limbs import *
from arm_polys import *

K = [old_frame("idle", i) for i in range(4)]
PATCH = {i: [] for i in range(1, 9)}
OL = "#181317"
SEAM = 66          # rows >= SEAM (shins/feet) are copied from old idle pose 1 in all eight frames


def tail_mask(f):
    yy, xx = np.mgrid[0:H, 0:W]
    return alpha(f) & (yy >= 49) & (yy <= 64) & (xx <= 33)


def best_row(f, lo=36, hi=43):
    """row in [lo,hi] whose duplicate is least visible: smallest difference to its neighbour over the torso columns"""
    best, by = None, lo
    for y in range(lo, hi + 1):
        d = int((f[y, 38:62] != f[y + 1, 38:62]).any(axis=1).sum())
        if best is None or d < best:
            best, by = d, y
    return by


def right_arm(frame):
    return RArm(frame, IDLE_RA, IDLE_RA_SH)


def build(role, info=None):
    I0 = K[0]
    if role == 1:
        f, key = I0.copy(), 0
    elif role == 3:
        f, key = unify_below(K[1], I0)[0], 1
    elif role == 4:
        f, key = unify_below(K[2], I0)[0], 2
    elif role == 6:
        f, key = unify_below(K[3], I0)[0], 3
    elif role == 2:      # inhale begins: chest/shoulders/head +1 (row inserted below the chest), hands and legs stay
        key = 0
        y = best_row(I0)
        f = insert_row(I0, y)
        if info is not None: info["row"] = y
    elif role == 5:      # exhale begins (from the high key): upper body sinks 1, right arm drifts forward with delay, tail stays high
        key = 2
        base, _ = unify_below(K[2], I0)
        y = best_row(base, 35, 42)
        ra = right_arm(base)
        f = base.copy(); erase(f, ra.region)
        f = delete_row(f, y)
        ra.draw(f, -3.0)
        clean_limb_edges(f, dilate(dilate(ra.region)))
        if info is not None: info["row"] = y
    elif role == 7:      # settle undershoot: upper body 1 px below rest, tail tip starts down, right hand a touch back/down
        key = 3
        base, _ = unify_below(K[3], I0)
        y = best_row(base, 37, 44)
        ra = right_arm(base)
        f = base.copy(); erase(f, ra.region)
        f = delete_row(f, y)
        f = shear_tail(f, tail_mask(f), +1)
        ra.draw(f, +2.0)
        clean_limb_edges(f, dilate(dilate(ra.region)) | dilate(tail_mask(base)))
        if info is not None: info["row"] = y
    elif role == 8:      # follow-through return: rest height, tail tip lifts late (opposite of 7), right hand eases forward
        key = 3
        base, _ = unify_below(K[3], I0)
        ra = right_arm(base)
        f = base.copy(); erase(f, ra.region)
        f = shear_tail(f, tail_mask(f), -1)
        ra.draw(f, -2.0)
        clean_limb_edges(f, dilate(dilate(ra.region)) | dilate(tail_mask(base)))
    f[SEAM:] = I0[SEAM:]          # planted legs/feet: pixel-identical to pose 1 in every frame (no colour-noise flicker)
    for x, y, c in PATCH[role]:
        clear(f, x, y) if c is None else px(f, x, y, c)
    if info is not None: info["key"] = key
    return f, key


if __name__ == "__main__":
    fr = []
    for r in range(1, 9):
        info = {}
        f, key = build(r, info)
        fr.append(f)
        print(r, 'key', key, info, 'components', [int(c.sum()) for c in components(alpha(f), diag=True)], 'diff vs key', diff_count(f, K[key]))
        save(f, OUT / 'work' / f'idle-draft-{r}.png')
    contact(fr, scale=6, cols=4, crop=(8, 8, 80, 80)).save(str(OUT / 'work' / 'idle-draft-sheet.png'))
