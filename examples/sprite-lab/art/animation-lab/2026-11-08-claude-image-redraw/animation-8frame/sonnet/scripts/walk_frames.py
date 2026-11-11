"""The eight walk frames (roles 1..8).  Parameters = planted-ball schedule, foot angles, arm angles, bob.  Explicit pixel patches go in PATCH."""
import sys
from lib import *
from rig import *
from build_walk import *

P0, P1, P3 = pose(0), pose(1), pose(3)
LB, DB = P0.lit.ball[0], P0.dark.ball[0]      # contact extremes of the planted ball in the old pose 1 (front / back)
GY = P0.lit.ball[1]                           # ball row on the ground
STEP = (LB - DB) / 4.0                        # planted-foot travel per frame (px)
PATCH = {i: [] for i in range(1, 9)}
OL = '#181317'
PATCH[3] += [(35, 60, None), (36, 60, None), (35, 61, None), (36, 61, None), (37, 61, None), (37, 60, OL), (38, 61, OL)]   # orphaned stub of the old support-leg cap -> removed, exposed fur pixels -> contour
PATCH[4] += [(56, 57, OL)]
PATCH[7] += [(59, 51, OL)]
PATCH[8] += [(59, 51, OL)]


def stance(k):                                # k = frames since the foot was planted in front (0..4)
    return LB - STEP * k


SPEC = {
    # role: (pose index, swap, lit ball, lit foot angle, dark ball, dark foot angle, near arm angle, far arm angle, bob)
    1: (0, False, (stance(0), GY - 1.0), -8, (DB, GY), 6, 0, 0, 0),     # heel-strike: toes up 8 deg, heel on the ground row
    2: (0, False, (stance(1), GY), 0, (DB, GY), 28, -2, 3, 1),
    3: (1, True, (53.0, 69.5), 8, ("rigid", 9, 0), 0, -5, 18, 0),     # lit piece = far passing leg (bar turned slightly back), dark piece = near support leg (rigid +9 px: foot under the body)
    4: (1, True, ("rigid", 0, 0), 0, ("rigid", 0, 0), 0, -9, 22, 0),   # far leg reaching forward-up, near leg late stance behind the body
    5: (0, True, (stance(0), GY - 1.0), -8, (DB, GY), 12, -12, 14, 0),   # opposite-leg contact (the representative): far leg heel-strike, near leg heel lifting
    6: (0, True, (stance(1), GY), 0, (DB, GY), 28, -9, 11, 1),
    7: (3, False, (56.0, 68.5), 6, ("rigid", 9, 0), 0, -19, 25, 0),
    8: (3, False, ("rigid", 0, 0), 0, ("rigid", 0, 0), 0, -16, 21, 0),   # old pose 4 legs untouched (raised near leg forward, far support behind)
}


def build(role, dbg=None):
    n, swap, lb, lf, db, df, na, fa, bob = SPEC[role]
    f = compose(n, swap, lb, lf, db, df, na, fa, body_dy=bob, dbg=dbg)
    apply_patch(f, PATCH[role])
    return f


if __name__ == "__main__":
    frames = []
    for r in range(1, 9):
        dbg = []
        frames.append(build(r, dbg))
        print(r, dbg, 'components', [int(c.sum()) for c in components(alpha(frames[-1]), diag=True)])
    contact(frames, scale=6, cols=4, crop=(8, 8, 82, 80)).save(str(OUT / "work" / "walk-draft-sheet.png"))
    for r, f in enumerate(frames, 1):
        save(f, OUT / "work" / f"walk-draft-{r}.png")
