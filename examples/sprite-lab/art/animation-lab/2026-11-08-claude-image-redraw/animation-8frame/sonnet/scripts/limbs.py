"""Small shared edits used by idle and attack: arm piece re-pose, row insert/delete (chest/shoulder breathing, crouch), row lean, tail shear."""
import math
from lib import *
from rig import *


class RArm:
    """right (far / striking) arm cut from one key with a polygon; re-posed by a small rotation about the shoulder"""
    def __init__(self, frame, poly, shoulder):
        self.region = poly_mask(poly) & alpha(frame)
        self.shoulder = shoulder
        self.piece = Piece(frame, self.region, shoulder)

    def draw(self, dst, angle=0.0, shift=(0, 0)):
        inter = self.piece.interior_posed(angle, shift[0], shift[1])
        claws = self.piece.claws_posed(angle, shift[0], shift[1])
        draw_parts(dst, [(inter, claws)])
        return dst


def insert_row(f, y0, x0=0, x1=W):
    """rows above y0 move up 1 px, row y0 is duplicated (chest/shoulders+head rise, everything below stays)"""
    out = f.copy()
    out[0:y0, x0:x1] = f[1:y0 + 1, x0:x1]
    return out


def delete_row(f, y0, x0=0, x1=W):
    """rows above y0 move down 1 px, row y0 is overwritten (upper body sinks, everything below stays)"""
    out = f.copy()
    out[1:y0 + 1, x0:x1] = f[0:y0, x0:x1]
    out[0, x0:x1] = 0
    return out


def lean(f, y_top, y_bot, dx_top, x0=0, x1=W, ymin=0):
    """horizontal lean: rows <= y_top shift by dx_top, rows y_top..y_bot shift linearly to 0 (integer rounding), rows > y_bot untouched"""
    out = f.copy()
    for y in range(ymin, y_bot + 1):
        t = 1.0 if y <= y_top else 1.0 - (y - y_top) / float(y_bot - y_top + 1)
        s = int(math.floor(dx_top * t + 0.5)) if dx_top >= 0 else -int(math.floor(-dx_top * t + 0.5))
        if s == 0:
            continue
        row = f[y, x0:x1].copy()
        out[y, x0:x1] = 0
        if s > 0:
            out[y, x0 + s:x1] = row[:x1 - x0 - s]
        else:
            out[y, x0:x1 + s] = row[-s:]
    return out


def shear_tail(f, tail_mask, amp, x_ref=30, x_tip=11):
    """tail sway: columns left of x_ref move vertically by round(amp * (x_ref-x)/(x_ref-x_tip)); base stays attached"""
    out = f.copy()
    layer = cut(f, tail_mask)
    out[tail_mask] = 0
    for x in range(W):
        if not layer[:, x, 3].any():
            continue
        s = int(math.floor(abs(amp) * max(0.0, (x_ref - x)) / float(x_ref - x_tip) + 0.5)) * (1 if amp >= 0 else -1)
        ys = np.nonzero(layer[:, x, 3])[0]
        for y in ys:
            ny = y + s
            if 0 <= ny < H:
                out[ny, x] = layer[y, x]
    return out


def unify_below(f, ref, y_min=58):
    """take rows >= y_s from ref, y_s = first row (>= y_min) from which the silhouettes of f and ref are identical down to the ground"""
    a, b = alpha(f), alpha(ref)
    ys = y_min
    for y in range(H - 1, y_min - 1, -1):
        if not (a[y] == b[y]).all():
            ys = y + 1
            break
    out = f.copy()
    out[ys:] = ref[ys:]
    return out, ys


def align_rear_foot(f, dx, y0=63, y1=72, x0=20, x1=46):
    """re-anchor the rear (support) foot: rows >= y1 move by dx, rows y0+1..y1-1 ramp from 0 to dx (a small shear of the shin), rows <= y0 untouched"""
    if dx == 0:
        return f
    out = f.copy()
    for y in range(y0 + 1, H):
        s = dx if y >= y1 else int(round(dx * (y - y0) / float(y1 - y0)))
        if s == 0:
            continue
        row = f[y, x0:x1].copy()
        out[y, x0:x1] = 0
        if s > 0:
            out[y, x0 + s:x1] = row[:x1 - x0 - s]
        else:
            out[y, x0:x1 + s] = row[-s:]
    return out
