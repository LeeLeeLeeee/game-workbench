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
    a = w.body_warp(idle0, +2, +1, neck=42, waist=54)                     # settling low after the strike (head 2, chest 1)
    a = shear_rows(a, 0, 54, 20, 95, lambda y: int(round(3 * (54 - y) / 29)))    # still leaning over the front foot
    a = tail_shear(a, 50, 76, lambda x: +1 if x <= 27 else 0)             # tail tip settling
    a = shear_rows(a, 66, 81, 22, 40, lambda y: -int(round(2 * (y - 66) / 15)))  # rear foot 2 px toward the lunge stance (F5 -> F6 -> F7 steps of 3-5 px)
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


def arm_mask(k):
    """pixels of the strike arm in key 10 coordinates: everything right of the chest edge below the muzzle."""
    m = np.zeros((w.H, w.W), bool)
    m[44:57, 62:] = True
    m[43, 66:] = True
    return m


def split_arm(k):
    m = arm_mask(k)
    arm = np.zeros_like(k); arm[m] = k[m]
    body = k.copy(); body[m] = 0
    return body, arm


def pshear(arm, xs, xe, xw, s1, s2, y0=36, y1=62, he=0):
    """bend the strike arm: slope s1 shoulder->elbow, slope s2 elbow->wrist, hand rigid beyond xw, optional wrist cock `he` (TRANSFORM, per column)."""
    def dy(x):
        if x <= xs: return 0.0
        if x <= xe: return s1 * (x - xs)
        if x <= xw: return s1 * (xe - xs) + s2 * (x - xe)
        return s1 * (xe - xs) + s2 * (xw - xe) + he
    return vshear_cols(arm, y0, y1, 0, w.W - 1, lambda x: int(round(dy(x))))


def shift_layer(a, dx, dy):
    out = np.zeros_like(a)
    ys, xs = np.where(a[..., 3] > 0)
    for y, x in zip(ys, xs):
        ny, nx = y + dy, x + dx
        if 0 <= ny < w.H and 0 <= nx < w.W:
            out[ny, nx] = a[y, x]
    return out


def behind(body, layer):
    """composite `layer` BEHIND `body`: layer pixels only fill transparent body pixels (far arm stays behind head/chest)."""
    out = body.copy()
    ys, xs = np.where(layer[..., 3] > 0)
    for y, x in zip(ys, xs):
        if out[y, x, 3] == 0:
            out[y, x] = layer[y, x]
    return out


def fill_seam(a, y, x0=34, x1=95):
    """repeat a neighbouring row into an empty seam row (stretch) so a block shift leaves no see-through line."""
    out = a.copy()
    for x in range(x0, x1 + 1):
        if out[y, x, 3] == 0:
            if a[y + 1, x, 3]: out[y, x] = a[y + 1, x]
            elif a[y - 1, x, 3]: out[y, x] = a[y - 1, x]
    return out


# per-frame strike-arm recipes: (compress columns, xs, xe, xw, s1, s2) -- hand height / forearm direction change every frame
ARM_RECIPE = {
    3: dict(n=3, xs=62, xe=66, xw=73, s1=-0.4,  s2=-0.6),     # high-forward: long, low-slope forearm passes under the nose tip, claw ends HIGH (rev.2; rev.1 n=6/s1=-0.6/s2=-0.5 sat only 3 px above F2)
    4: dict(n=6, xs=62, xe=66, xw=70, s1=-0.25, s2=+1.0),     # contact: shorter, bent elbow, forearm sloping down, claw mid-height (hand y~51)
    5: dict(n=9, xs=62, xe=64, xw=67, s1=+0.9,  s2=+2.0),     # follow-through: short, steep, inward-down forearm (hand y~58)
}


def strike_arm(arm, recipe):
    a = compress_cols(arm, 43, 56, 66, 95, recipe['n'])
    return pshear(a, recipe['xs'], recipe['xe'], recipe['xw'], recipe['s1'], recipe['s2'], he=recipe.get('he', 0))


def base_F4(k10):
    body, arm = split_arm(k10)
    return behind(body, strike_arm(arm, ARM_RECIPE[4]))


def base_F3(k10):
    body, arm = split_arm(k10)
    mask = upper_mask()
    body = move_region(body, mask, -3, -1)                                 # torso/head partially uncoiled back toward the windup
    body = fill_seam(body, 58)
    body = w.body_warp(body, -2, 0, neck=42, waist=54)                     # head rears up 2 px more (clears the raised arm)
    body = shear_lower_leg(body, 66, 81, 22, 40, lambda y: int(round(4 * (y - 66) / 15)))   # rear leg: foot +4
    a = shift_layer(strike_arm(arm, ARM_RECIPE[3]), -3, -1)
    return behind(body, a)


def base_F5(k10):
    body, arm = split_arm(k10)
    body = w.body_warp(body, +2, +1, neck=42, waist=54)                    # head low, torso over the front foot, squashed at the waist
    body = shear_lower_leg(body, 66, 81, 22, 40, lambda y: int(round(4 * (y - 66) / 15)))
    a = shift_layer(strike_arm(arm, ARM_RECIPE[5]), -1, +2)
    return behind(body, a)


def harmonize(a):
    """colour consistency with the idle anchor (RECOLOUR, region-limited): keys 9/10 over-use rose 'o' on the near arm, tail and thighs
    (anchor/registered reference: o 3-6 %, r ~11-14 %).  near arm + tail: o->r (tan fur); thighs/legs: o->B.  Torso, head, mane untouched."""
    out = a.copy()
    def remap(x0, y0, x1, y1, src, dst):
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                if out[y, x, 3] and w.ch_at(out, x, y) == src:
                    w.set_ch(out, x, y, dst)
    remap(0, 50, 36, 74, 'o', 'r')       # tail
    remap(26, 43, 47, 57, 'o', 'r')      # near (tan) arm folded at the ribs
    remap(36, 58, 70, 81, 'o', 'B')      # thighs and legs
    return out


def base_F2(k9):
    """windup key: far claw raised near the shoulder -- forearm tilts up toward the hand (columns >= 55 shear upward, hand rigid)."""
    a = vshear_cols(k9, 44, 56, 55, 64, lambda x: -(0 if x <= 54 else (1 if x <= 56 else (2 if x <= 58 else 3))))
    return a


def shear_lower_leg(a, y0, y1, x0, x1, dxfun):
    return shear_rows(a, y0, y1, x0, x1, dxfun)


def build_bases(harm=True):
    H_ = harmonize if harm else (lambda a: a)
    F = w.cur('attack')
    idle0 = w.cur('idle')[0]
    k9 = clean(before(2))
    k10 = clean(before(4))
    T = [None] * 8
    T[0] = idle0.copy()
    T[7] = idle0.copy()
    T[2] = H_(base_F2(k9))
    T[4] = H_(base_F4(k10))
    T[1] = base_F1(idle0)
    T[3] = H_(base_F3(k10))
    T[5] = H_(base_F5(k10))
    T[6] = base_F6(idle0)
    return F, idle0, k9, k10, T


REASONS = {
    0: 'F0 = exact copy of the natural idle frame 0 (shared anchor); scaffold key 8 had lost the gold eye pixel',
    1: 'F1 anticipation base: idle anchor, chest+head crouch +1, torso rock-back shear (head -4 px, chest -1), tail tip raised 1-2 px, far arm lifted/tucked (-2,-4) behind the torso; neighbour-key ghost paws removed',
    2: 'F2 windup (key 9): neighbour-cell debris removed; far forearm+claw sheared up 3 px so the claw sits near the shoulder',
    3: 'F3 snap base from key 10: upper body shifted (-3,-1), head reared up 2 px, strike arm split off, shortened 6 columns and bent so the claw is HIGH-FORWARD (~y43); rear foot sheared +4',
    4: 'F4 impact (key 10): debris removed; strike arm split off, shortened 6 columns, bent at the elbow with the forearm sloping down so the claw lands at MID height (~y51) instead of the straight horizontal source arm',
    5: 'F5 follow-through base from key 10: head +2 / chest +1 squash, strike arm shortened 9 columns with a steep inward-down forearm, claw ~y58; rear foot sheared +4',
    6: 'F6 recoil base: idle anchor crouched (head +2, chest +1), forward-lean shear (head +3), tail tip +1, rear foot 2 px toward the lunge stance',
    7: 'F7 = exact copy of the natural idle frame 0 (same anchor as F0)',
}


def main():
    mode = sys.argv[1]
    F, idle0, k9, k10, T = build_bases()
    if mode == 'write':
        pdir = HERE / 'patches' / 'attack'; pdir.mkdir(parents=True, exist_ok=True)
        raw = build_bases(harm=False)[4]
        txt, n = '', 0
        for i in range(8):
            t, k = w.emit_px(f'base-F{i}', i, 'transform', REASONS[i], F[i], raw[i]); txt += t; n += k
        (pdir / 'attack-01-bases.patch.txt').write_text(txt)
        print('attack-01-bases.patch.txt', n, 'pixel ops')
        txt2, n2 = '', 0
        for i in (2, 3, 4, 5):
            t, k = w.emit_px(f'harmonize-F{i}', i, 'recolor',
                             f'F{i}: colour consistency with the idle anchor: rose o->r on near arm and tail, o->B on thighs (key 9/10 over-used o; anchor r~14 %, o~6 %)',
                             raw[i], T[i]); txt2 += t; n2 += k
        (pdir / 'attack-02-harmonize.patch.txt').write_text(txt2)
        print('attack-02-harmonize.patch.txt', n2, 'pixel ops')
        return
    if mode == 'preview':
        w.strip_png([T[0], T[1], T[2], T[3]], '/tmp/ww/atk_plan_a.png', zoom=4, crop=(0, 18, 96, 84), titles=['F0', 'F1 base', 'F2', 'F3 base'])
        w.strip_png([T[4], T[5], T[6], T[7]], '/tmp/ww/atk_plan_b.png', zoom=4, crop=(0, 18, 96, 84), titles=['F4', 'F5 base', 'F6 base', 'F7'])
        print('ok')


if __name__ == '__main__':
    main()
