"""Attack, 8 roles.  Keys A0 guard, A1 impact (arm extended), A2 follow-through, A3 recovery.  The striking (right/far) arm is the same hand throughout."""
import math, sys
from lib import *
from rig import *
from limbs import *
from arm_polys import *

K = [old_frame("attack", i) for i in range(4)]
PATCH = {i: [] for i in range(1, 9)}
OL = "#181317"
# role 3: the rotated arm left the deltoid empty and the edge clean-up turned the gap edge into a black bar -> paint shoulder fur back in (explicit pixels)
PATCH[3] += [(59, 34, "#866557"), (60, 34, "#866557"), (61, 33, "#6a4c44"), (59, 35, "#72544a"), (60, 35, "#866557"), (59, 36, "#634941"), (60, 36, "#6a4c44")]


def lean_amount(y, y_top, y_bot, dx_top):
    t = 1.0 if y <= y_top else (0.0 if y > y_bot else 1.0 - (y - y_top) / float(y_bot - y_top + 1))
    return int(math.floor(abs(dx_top) * t + 0.5)) * (1 if dx_top >= 0 else -1)


def tail_mask(f):
    yy, xx = np.mgrid[0:H, 0:W]
    return alpha(f) & (yy >= 50) & (yy <= 66) & (xx <= 32)


def arm_of(key):
    poly, sh = ATK_RA[key]
    return RArm(K[key], poly, sh)


def make(key, lean_cfg=None, del_row=None, arm_angle=0.0, tail=0, arm_key=None):
    """body of key (right arm cut out) -> optional crouch (row delete) / lean / tail sway -> same key's right arm re-posed about its shoulder"""
    arm = arm_of(key)
    f = K[key].copy()
    erase(f, arm.region)
    sh_y = arm.shoulder[1]
    dy = 0
    if del_row is not None:
        for r in ([del_row] if isinstance(del_row, int) else del_row):
            f = delete_row(f, r)
            dy += 1 if sh_y <= r else 0
    dx = 0
    if lean_cfg is not None:
        y_top, y_bot, dx_top = lean_cfg
        f = lean(f, y_top, y_bot, dx_top, ymin=10)
        dx = lean_amount(sh_y, y_top, y_bot, dx_top)
    if tail:
        f = shear_tail(f, tail_mask(f), tail, x_ref=30, x_tip=11)
    arm.draw(f, arm_angle, (dx, dy))
    zone = np.roll(np.roll(dilate(dilate(arm.region)), dy, axis=0), dx, axis=1)
    for m in TOUCHED:
        zone |= dilate(m)
    TOUCHED.clear()
    clean_limb_edges(f, zone)
    return f


FOOT_SEAM = 73
REAR_DX = {0: 0, 1: 2, 2: 4, 3: 1}      # re-anchor the rear foot of every key to old pose 1 (the old keys slid it 1-4 px)

SPEC = {
    1: dict(kind="key", key=0),
    2: dict(kind="new", key=0, lean_cfg=(34, 50, -3), del_row=[41, 34], arm_angle=14.0),          # load: coil back and down, striking hand pulled back to the hip
    3: dict(kind="new", key=1, lean_cfg=(34, 50, -1), del_row=36, arm_angle=25.0),          # accelerate: arm half-way up/forward
    4: dict(kind="key", key=1),
    5: dict(kind="key", key=2),
    6: dict(kind="new", key=3, lean_cfg=(34, 50, 2), arm_angle=10.0),                       # retract: leaning forward still, hand pulled back from the swing
    7: dict(kind="key", key=3),
    8: dict(kind="new", key=3, lean_cfg=(34, 50, -1), del_row=40, arm_angle=22.0, tail=-1), # held guard: lower, arm resting nearer the body, tail settled
}


def build(role):
    s = SPEC[role]
    if s["kind"] == "key":
        f = K[s["key"]].copy()
    else:
        f = make(s["key"], s.get("lean_cfg"), s.get("del_row"), s.get("arm_angle", 0.0), s.get("tail", 0))
    f = align_rear_foot(f, REAR_DX[s["key"]])
    f[FOOT_SEAM:] = K[0][FOOT_SEAM:]          # both planted feet pixel-identical to old pose 1 in every frame
    for x, y, c in PATCH[role]:
        clear(f, x, y) if c is None else px(f, x, y, c)
    return f, s["key"]


if __name__ == "__main__":
    fr = []
    for r in range(1, 9):
        f, key = build(r)
        fr.append(f)
        print(r, 'key', key, 'components', [int(c.sum()) for c in components(alpha(f), diag=True)], 'diff vs key', diff_count(f, K[key]))
        save(f, OUT / 'work' / f'attack-draft-{r}.png')
    contact(fr, scale=5, cols=4, crop=(6, 8, 92, 80)).save(str(OUT / 'work' / 'attack-draft-sheet.png'))
