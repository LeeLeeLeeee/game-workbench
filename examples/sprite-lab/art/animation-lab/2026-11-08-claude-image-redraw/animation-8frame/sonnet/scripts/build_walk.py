"""Walk frames for the 8-frame cycle.  Each frame = one old pose cut into body/legs/arms (walk_parts.Pose) + re-posed pieces
+ explicit pixel patches (PATCH[frame]) that repair joints, contours and exposed surfaces.  Frame numbers are 1-based roles."""
from __future__ import annotations

import sys

from lib import *
from rig import *
from walk_parts import *

POSES = {}


def pose(n):
    if n not in POSES:
        POSES[n] = Pose(n)
    return POSES[n]


def compose(n, swap, lit_ball, lit_foot, dark_ball, dark_foot, na_angle, fa_angle, body_dy=0, dbg=None):
    """n: old pose index (0..3); swap: draw the lit piece as the far (shaded) leg and the shaded piece as the near (lit) leg."""
    P = pose(n)
    TOUCHED.clear()
    dx = ALIGN[P.name]
    shift = (dx, body_dy)
    f = blank()
    # body (head, torso, pelvis, tail) with the static caps tone-swapped when needed
    body = P.body.copy()
    if swap:
        body[P.lit.cap] = retone(cut(P.src, P.lit.cap), P.to_dark)[P.lit.cap]
        body[P.dark.cap] = retone(cut(P.src, P.dark.cap), P.to_lit)[P.dark.cap]
    paste(f, body, dx, body_dy)
    lit_tone, dark_tone = (P.to_dark, P.to_lit) if swap else (None, None)
    def target(leg, ball, foot):
        return ball if (isinstance(ball, tuple) and ball and ball[0] == "rigid") else leg.ankle_for_ball(ball, foot)
    order = [("lit", P.lit, target(P.lit, lit_ball, lit_foot), lit_foot, lit_tone),
             ("dark", P.dark, target(P.dark, dark_ball, dark_foot), dark_foot, dark_tone)]
    if not swap:
        order = order[::-1]            # near leg = lit piece must be drawn last (in front)
    for _, leg, ank, fa, tone in order:
        if isinstance(ank, tuple) and ank and ank[0] == "rigid":
            leg.draw_rigid(f, (ank[1], ank[2]), fa, tone)
        else:
            leg.draw(f, ank, fa, shift, tone, dbg=dbg)
    P.fa.draw(f, fa_angle, shift)
    P.na.draw(f, na_angle, shift)
    # explicit edge repair around every re-posed limb (cut edges -> contour, 1-px spurs out, pinholes filled)
    zone = dilate(dilate(P.lit.erase | P.dark.erase | P.na.region | P.fa.region))
    zone = np.roll(np.roll(zone, body_dy, axis=0), dx, axis=1)
    for m in TOUCHED:
        zone |= dilate(m)
    clean_limb_edges(f, zone)
    return f


def apply_patch(f, patch):
    """patch: list of (x, y, '#rrggbb' | None)  -- explicit pixel painting"""
    for x, y, c in patch:
        if c is None:
            clear(f, x, y)
        else:
            px(f, x, y, c)
    return f


if __name__ == "__main__":
    P = pose(0)
    dbg = []
    # F5: far-leg-forward contact.  swap tones; near (shaded->lit) piece goes back, far (lit->shaded) piece forward
    f5 = compose(0, True, P.lit.ball, -8, P.dark.ball, 12, na_angle=-12, fa_angle=14, dbg=dbg)
    print(dbg)
    save(f5, OUT / "work" / "f5-raw.png")
    for name, box in (("shoulders", (24, 24, 70, 54)),):
        grid_view(f5, box, scale=16).save(str(OUT / "work" / f"f5-raw-{name}.png"))
    grid_view(f5, (20, 44, 78, 80), scale=14).save(str(OUT / "work" / "f5-raw-legs.png"))
