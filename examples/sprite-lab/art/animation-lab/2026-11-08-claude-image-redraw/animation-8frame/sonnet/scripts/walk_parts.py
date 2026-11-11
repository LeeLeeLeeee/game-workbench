"""Cut-out definitions (polygons / joints) for the four old walk poses.  Coordinates are pixel indices on the 96x84 canvas,
hand-placed from 14x grid views and ASCII tone maps of the old frames (overlays checked by eye: work/ov-*.png).

Per pose:  lit leg (right-hand leg: FL / RL) and shaded leg (left-hand leg: BL / SL), near arm (left, back-bent) and far arm (right).
Piece anatomy:  cap (stays in the body) + bar (thigh+shin, rotates about the hip, may be retracted) + foot (rotates about the ankle).
"""
from __future__ import annotations

import numpy as np

from lib import *
from rig import *

POLY = {
    # ---- W0: walk pose 1, near(lit) leg forward contact
    "W0_lit": [(48, 49), (57, 49), (60, 56), (63, 62), (66, 70), (74, 72), (74, 78), (57, 78), (55, 70), (50, 64), (47, 60), (47, 54)],
    "W0_dark": [(36, 57), (47, 58), (47, 63), (44, 70), (37, 74), (36, 78), (23, 78), (23, 71), (28, 66), (33, 62)],
    "W0_lit_foot": [(55, 72), (60, 70), (63, 70), (66, 72), (74, 72), (74, 78), (55, 78)],
    "W0_dark_foot": [(22, 71), (30, 70), (36, 71), (36, 78), (22, 78)],
    "W0_NA": [(31, 33), (37, 33), (40, 36), (40, 43), (41, 44), (41, 48), (36, 48), (30, 48), (26, 45), (26, 39), (29, 35)],
    "W0_FA": [(58, 37), (62, 37), (64, 41), (70, 44), (74, 46), (74, 53), (66, 53), (62, 49), (58, 45), (57, 40)],
    # ---- W1: walk pose 2, near leg raised (swing leg forward), far leg support
    "W1_dark": [(36, 57), (44, 57), (44, 59), (43, 61), (41, 64), (38, 67), (38, 70), (40, 72), (43, 73), (43, 76), (42, 78), (31, 78),
                (30, 72), (31, 66), (33, 62), (35, 59)],
    "W1_lit": [(47, 49), (58, 49), (58, 54), (55, 57), (53, 60), (52, 64), (55, 65), (56, 69), (53, 70), (47, 70), (46, 66), (46, 60),
               (45, 56), (46, 52)],
    "W1_dark_foot": [(30, 72), (44, 72), (44, 78), (30, 78)],
    "W1_lit_foot": [(45, 65), (57, 65), (57, 71), (45, 71)],
    "W1_NA": [(28, 34), (35, 33), (37, 36), (37, 44), (34, 46), (30, 46), (28, 43), (27, 38)],
    "W1_FA": [(55, 37), (59, 37), (61, 40), (64, 42), (66, 43), (67, 47), (63, 48), (60, 46), (56, 44), (54, 41)],
    # ---- W3: walk pose 4
    "W3_dark": [(35, 57), (44, 57), (43, 60), (40, 63), (37, 66), (35, 69), (35, 72), (41, 73), (42, 77), (43, 78), (30, 78), (29, 72),
                (30, 68), (31, 64), (33, 60)],
    "W3_lit": [(47, 50), (58, 50), (58, 55), (55, 58), (53, 61), (52, 64), (57, 64), (58, 68), (54, 69), (46, 69), (45, 64), (45, 60),
               (46, 56), (47, 52)],
    "W3_dark_foot": [(28, 72), (44, 72), (44, 78), (28, 78)],
    "W3_lit_foot": [(45, 63), (59, 63), (59, 70), (45, 70)],
    "W3_NA": [(27, 34), (35, 33), (37, 36), (36, 44), (33, 46), (29, 45), (27, 41), (26, 37)],
    "W3_FA": [(54, 38), (58, 38), (60, 39), (65, 39), (68, 40), (68, 46), (64, 46), (61, 45), (57, 44), (54, 42)],
}
# joints (hip, ankle) of every leg piece and shoulders
JOINT = {
    "W0_lit": ((53, 52), (60, 70)), "W0_dark": ((44, 58), (29, 70)),
    "W1_lit": ((51, 53), (50, 66)), "W1_dark": ((40, 56), (35, 72)),
    "W3_lit": ((51, 53), (51, 63)), "W3_dark": ((39, 56), (32, 71)),
}
SHOULDER = {"W0_NA": (38, 33), "W0_FA": (59, 38), "W1_NA": (35, 34), "W1_FA": (56, 39), "W3_NA": (35, 34), "W3_FA": (56, 39)}
# horizontal alignment of each source pose to the W0 pelvis (belt stud / loincloth), measured on the old frames
ALIGN = {"W0": 0, "W1": 2, "W2": 0, "W3": 3}
# tail region (shared between poses; cut-out by x/y band, excluding legs and arms)
TAIL_BAND = {"W0": (6, 46, 40, 63), "W1": (6, 44, 36, 62), "W2": (6, 46, 40, 63), "W3": (6, 44, 36, 62)}


class Leg:
    def __init__(self, frame, key, cap_len=5.0, overlap=(-3.0, 2.0), foot_up=2.0):
        a = alpha(frame)
        self.key = key
        self.region = poly_mask(POLY[key]) & a
        foot = poly_mask(POLY[key + "_foot"]) & self.region
        upper = self.region & ~foot
        self.hip, self.ankle = JOINT[key]
        d = np.array(self.ankle, float) - np.array(self.hip, float)
        self.len = float(np.hypot(*d))
        d /= self.len
        self.dir = d
        c = np.array(self.hip, float) + cap_len * d
        yy, xx = np.mgrid[0:H, 0:W]
        along = (xx - c[0]) * d[0] + (yy - c[1]) * d[1]
        self.cap = upper & (along < overlap[1])
        bar = upper & (along >= overlap[0])
        a_along = (xx - self.ankle[0]) * d[0] + (yy - self.ankle[1]) * d[1]
        foot_ext = foot | (upper & (a_along > -foot_up))
        self.bar = Piece(frame, bar, self.hip)
        self.foot = Piece(frame, foot_ext, self.ankle)
        self.erase = (bar & ~self.cap) | foot_ext
        cl = self.foot.claws
        self.ball = (float(np.mean([c[0] for c in cl])), float(np.mean([c[1] for c in cl]))) if cl else (self.ankle[0] + 8, self.ankle[1] + 6)

    def ankle_for_ball(self, ball, foot_angle):
        """ankle position such that the claw centroid lands on `ball` when the foot is rotated by foot_angle about the ankle"""
        off = (self.ball[0] - self.ankle[0], self.ball[1] - self.ankle[1])
        r = rot_pt((off[0], off[1]), (0, 0), foot_angle)
        return (ball[0] - r[0], ball[1] - r[1])

    def draw(self, dst, ankle_target, foot_angle=0.0, body_shift=(0, 0), tone=None, cap_circle=5.5, dbg=None):
        hip_new = (self.hip[0] + body_shift[0], self.hip[1] + body_shift[1])
        v_src = np.array(self.ankle, float) - np.array(self.hip, float)
        v_tgt = np.array(ankle_target, float) - np.array(hip_new, float)
        ang = math.degrees(math.atan2(v_tgt[1], v_tgt[0]) - math.atan2(v_src[1], v_src[0]))
        l_src, l_tgt = float(np.hypot(*v_src)), float(np.hypot(*v_tgt))
        u = v_tgt / l_tgt
        slide = u * (l_tgt - l_src)
        # bar: rotate about the source hip, translate so the hip lands on hip_new, then slide along the new axis
        bdx, bdy = body_shift[0] + slide[0], body_shift[1] + slide[1]
        bar = self.bar.interior_posed(ang, round(bdx), round(bdy))
        fdx, fdy = round(ankle_target[0] - self.ankle[0]), round(ankle_target[1] - self.ankle[1])
        foot = self.foot.interior_posed(foot_angle, fdx, fdy)
        fclaws = self.foot.claws_posed(foot_angle, fdx, fdy)
        if tone is not None:
            bar, foot = retone(bar, tone), retone(foot, tone)
        cap_sh = np.roll(np.roll(self.cap, body_shift[1], axis=0), body_shift[0], axis=1)
        draw_parts(dst, [(bar, []), (foot, fclaws)], open_circles=[(hip_new[0], hip_new[1], cap_circle)], skip_mask=cap_sh)
        if dbg is not None:
            dbg.append((self.key, round(ang, 1), round(l_src - l_tgt, 1)))
        return ankle_target


    def draw_rigid(self, dst, shift, foot_angle=0.0, tone=None):
        """whole leg (bar + foot) translated as one rigid piece (vertical support legs: top stays hidden under the pelvis/thigh cap)"""
        bar = self.bar.interior_posed(0.0, shift[0], shift[1])
        foot = self.foot.interior_posed(foot_angle, shift[0], shift[1])
        fclaws = self.foot.claws_posed(foot_angle, shift[0], shift[1])
        if tone is not None:
            bar, foot = retone(bar, tone), retone(foot, tone)
        draw_parts(dst, [(bar, []), (foot, fclaws)])


class Arm:
    def __init__(self, frame, key, cap_circle=5.0):
        self.region = poly_mask(POLY[key]) & alpha(frame)
        self.shoulder = SHOULDER[key]
        self.piece = Piece(frame, self.region, self.shoulder)
        self.cap_circle = cap_circle

    def draw(self, dst, angle=0.0, body_shift=(0, 0), tone=None):
        inter = self.piece.interior_posed(angle, body_shift[0], body_shift[1])
        claws = self.piece.claws_posed(angle, body_shift[0], body_shift[1])
        if tone is not None:
            inter = retone(inter, tone)
        sh = (self.shoulder[0] + body_shift[0], self.shoulder[1] + body_shift[1])
        draw_parts(dst, [(inter, claws)], open_circles=[(sh[0], sh[1], self.cap_circle)])
        return inter


import math  # noqa: E402  (used above in Leg.draw)


class Pose:
    """one old walk pose cut into body / legs / arms.  body = everything else (head, torso, pelvis, tail)."""

    def __init__(self, n):
        self.n = n
        self.name = f"W{n}"
        self.src = old_frame("walk", n)
        k = "W1" if n == 1 else ("W3" if n == 3 else "W0")
        self.k = k
        self.lit = Leg(self.src, k + "_lit")
        self.dark = Leg(self.src, k + "_dark")
        self.na = Arm(self.src, k + "_NA")
        self.fa = Arm(self.src, k + "_FA")
        body = self.src.copy()
        erase(body, self.lit.erase | self.dark.erase | self.na.region | self.fa.region)
        self.body = body
        lit_px = nonoutline_pixels(cut(self.src, self.lit.region))
        dark_px = nonoutline_pixels(cut(self.src, self.dark.region))
        self.to_dark = tone_map(lit_px, dark_px)      # lit (near) ramp -> shaded (far) ramp
        self.to_lit = tone_map(dark_px, lit_px)
