"""Build a low-poly Sprite Lab knight with an 8-frame in-place walk.

Run (headless):
    /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \
        --python art/blender-lab/build_knight.py

Writes art/blender-lab/knight.blend (next to this script) and nothing else.

Units: 1 Blender unit = 1 game pixel. Knight local frame: +X forward
(screen right), +Y = knight's left = far side, +Z up. The sole of a
planted foot is at z = 1.0, so with render.py's camera the boot sits on
row 60 and the 1 px outline added by post.py lands on row 61.

Rig: parented empties (no skinning, every mesh is rigid). Hierarchy:
root > hips > torso > head / arm.R > forearm.R > hand.R (sword)
                        / arm.L > forearm.L (buckler)
             hips > thigh.R > shin.R > foot.R  (and .L)
.R = near side (camera side, sword), .L = far side (buckler).
The head never rotates; hips move only in whole-pixel z steps, so the
face renders with identical pixels in every frame.
"""
import math
import os
import sys

import bmesh
import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
OUT_BLEND = os.path.join(HERE, "knight.blend")

# ---------------------------------------------------------------- palette
PALETTE = [
    "14121a", "3b4252", "6b7385", "a3abbb", "dde3ec",  # 0 outline, 1-4 steel
    "22301c", "3d5230", "5f7a45", "8ea26a",            # 5-8 green
    "d9c99a",                                          # 9 cream
    "2e1d14", "5a3622", "8a5a36", "b98454",            # 10-13 leather
    "6e4f1e", "b58a2e", "e8c45a",                      # 14-16 brass
    "8a5040", "c98a6a", "f0c09a",                      # 17-19 skin
    "4a1f14", "8a3a20", "c0602e",                      # 20-22 auburn
    "2a5a7a",                                          # 23 eye
]

# material name -> (toon ramp dark/mid/light palette indices, albedo index, line group)
# Line groups: post.py draws an internal 1 px ink line where two different
# groups meet with a depth jump. Parts in the same group never get lines.
MATS = {
    "steel":       ((2, 3, 4), 3, None),
    "crest":       ((14, 15, 16), 15, None),
    "skin":        ((18, 19, 19), 19, None),  # 17 made the chin read dirty at this size
    "eye":         ((23, 23, 23), 23, None),
    "sclera":      ((4, 4, 4), 4, None),
    "lid":         ((0, 0, 0), 0, None),
    "brow":        ((10, 10, 10), 10, None),
    "hair":        ((20, 21, 22), 21, None),
    "tunic":       ((5, 6, 7), 6, None),
    "trim":        ((13, 9, 9), 9, None),
    "belt":        ((10, 11, 12), 11, None),
    "brass":       ((14, 15, 16), 15, None),
    "leather":     ((11, 12, 13), 12, None),
    "trousers":    ((10, 11, 12), 11, None),
    "wood":        ((11, 12, 13), 12, None),
    "blade":       ((2, 3, 4), 3, None),
    # far side (knight's left, away from camera): one ramp step darker
    "steel_far":   ((1, 2, 3), 2, None),
    "tunic_far":   ((5, 5, 6), 5, None),
    "leather_far": ((10, 11, 12), 11, None),
    "trousers_far": ((10, 10, 11), 10, None),
}

# ---------------------------------------------------------------- walk data
FPS = 11                      # knight/walk fps in .workbench/judgments.json
HIP_CONTACT_Z = 16.0
BOB = [0, 1, 2, 1, 0, 1, 2, 1]  # whole pixels: lowest on contact, highest on passing
THIGH, SHIN = 8.0, 7.0
ANKLE_H = 2.5                 # ankle joint above the sole
GROUND = 1.0                  # sole z of a planted foot
HIP_Y = 2.4
# foot box in the foot's local frame (ankle at origin)
FOOT_X0, FOOT_X1 = -1.8, 5.0
FOOT_Z0, FOOT_Z1 = -ANKLE_H, 0.7

# per frame: (near/R foot, far/L foot); each = (ankle x, lift or None, pitch deg)
# lift None = foot on the ground (ankle z solved from pitch so the lowest
# sole point is at GROUND). pitch > 0 = toe down / heel up.
S = 7.0
NEAR_HALF = [
    (+S, None, 0),        # contact: front, planted
    (+S / 2, None, 0),    # down
    (0.0, None, 0),       # passing: planted under the hip
    (-S / 2, None, 15),   # up: heel lifts
]
SWING_HALF = [
    (-S, None, 15),       # contact: back foot, toe on ground, heel up
    (-6.0, 6.5, 35),      # down: toe-off, foot lifted
    (+0.5, 7.0, 10),      # passing: swings past the planted leg
    (+5.5, 5.0, -12),     # up: reaching forward, toe up
]
# frames 1-4: near (R) is the planted/front leg; 5-8: far (L) takes over
LEG_KEYS = [(NEAR_HALF[i], SWING_HALF[i]) for i in range(4)] + \
           [(SWING_HALF[i], NEAR_HALF[i]) for i in range(4)]
# arm swing, -1 = near arm back. Opposite to the near leg.
SWING = [-1, -0.5, 0, 0.5, 1, 0.5, 0, -0.5]
ARM_R_BASE, ARM_R_AMP, FORE_R_BEND = 20.0, 12.0, 65.0
ARM_L_BASE, ARM_L_AMP, FORE_L_BEND = -55.0, 8.0, -25.0

SHOULDER = (0.2, 5.0, 28.5)   # y mirrored for R (-) / L (+)
UPPER_ARM, FOREARM = 6.0, 5.5
HEAD_JOINT = (0.5, 0.0, 33.0)
FACE_C, FACE_R = (2.4, 0.0, 37.0), (6.0, 6.1, 4.7)


# ---------------------------------------------------------------- math helpers
def v_add(a, b):
    return tuple(x + y for x, y in zip(a, b))


def v_sub(a, b):
    return tuple(x - y for x, y in zip(a, b))


def v_scale(a, s):
    return tuple(x * s for x in a)


def v_norm(a):
    n = math.sqrt(sum(x * x for x in a))
    return tuple(x / n for x in a)


def v_cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def rot_y(v, a_deg):
    """Blender Euler Y rotation of vector v (positive swings -Z toward -X)."""
    a = math.radians(a_deg)
    x, y, z = v
    return (x * math.cos(a) + z * math.sin(a), y, -x * math.sin(a) + z * math.cos(a))


def fwd_dir(phi_deg):
    """Unit vector in the XZ plane, phi measured from straight down toward +X."""
    p = math.radians(phi_deg)
    return (math.sin(p), 0.0, -math.cos(p))


# ---------------------------------------------------------------- mesh helpers
def _basis(axis):
    a = v_norm(axis)
    ref = (0.0, 1.0, 0.0) if abs(a[1]) < 0.9 else (1.0, 0.0, 0.0)
    u = v_norm(v_cross(ref, a))
    w = v_cross(a, u)
    return a, u, w


def ellipsoid(center, radii, segs=14, rings=9, keep=None):
    """UV ellipsoid. keep(x, y, z) -> bool drops faces with any vertex outside."""
    verts = [(center[0], center[1], center[2] - radii[2])]
    for r in range(1, rings):
        th = math.pi * r / rings - math.pi / 2
        for s in range(segs):
            ph = 2 * math.pi * s / segs
            verts.append((center[0] + radii[0] * math.cos(th) * math.cos(ph),
                          center[1] + radii[1] * math.cos(th) * math.sin(ph),
                          center[2] + radii[2] * math.sin(th)))
    verts.append((center[0], center[1], center[2] + radii[2]))
    top = len(verts) - 1
    faces = []
    for s in range(segs):
        faces.append((0, 1 + (s + 1) % segs, 1 + s))
    for r in range(rings - 2):
        a0 = 1 + r * segs
        a1 = a0 + segs
        for s in range(segs):
            s1 = (s + 1) % segs
            faces.append((a0 + s, a0 + s1, a1 + s1, a1 + s))
    last = 1 + (rings - 2) * segs
    for s in range(segs):
        faces.append((last + s, last + (s + 1) % segs, top))
    if keep is not None:
        faces = [f for f in faces if all(keep(*verts[i]) for i in f)]
    return verts, faces


def loft(p0, p1, rings, segs=12):
    """Tube along p0->p1. rings = [(t, ru, rw)], t in 0..1, radii across the axis.
    Capped at both ends."""
    a, u, w = _basis(v_sub(p1, p0))
    length = math.dist(p0, p1)
    verts, faces = [], []
    for t, ru, rw in rings:
        c = v_add(p0, v_scale(a, t * length))
        for s in range(segs):
            ph = 2 * math.pi * s / segs
            verts.append(v_add(c, v_add(v_scale(u, ru * math.cos(ph)), v_scale(w, rw * math.sin(ph)))))
    for r in range(len(rings) - 1):
        for s in range(segs):
            s1 = (s + 1) % segs
            faces.append((r * segs + s, r * segs + s1, (r + 1) * segs + s1, (r + 1) * segs + s))
    faces.append(tuple(reversed(range(segs))))
    n = (len(rings) - 1) * segs
    faces.append(tuple(n + s for s in range(segs)))
    return verts, faces


def zloft(rings, segs=14):
    """Vertical loft. rings = [(z, cx, rx, ry)]."""
    verts, faces = [], []
    for z, cx, rx, ry in rings:
        for s in range(segs):
            ph = 2 * math.pi * s / segs
            verts.append((cx + rx * math.cos(ph), ry * math.sin(ph), z))
    for r in range(len(rings) - 1):
        for s in range(segs):
            s1 = (s + 1) % segs
            faces.append((r * segs + s, r * segs + s1, (r + 1) * segs + s1, (r + 1) * segs + s))
    faces.append(tuple(reversed(range(segs))))
    n = (len(rings) - 1) * segs
    faces.append(tuple(n + s for s in range(segs)))
    return verts, faces


def box(center, axes, half):
    """Oriented box: axes = 3 unit vectors, half = half sizes along them."""
    verts = []
    for sx in (-1, 1):
        for sy in (-1, 1):
            for sz in (-1, 1):
                p = center
                for ax, h, sg in zip(axes, half, (sx, sy, sz)):
                    p = v_add(p, v_scale(ax, h * sg))
                verts.append(p)
    faces = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    return verts, faces


def card(center, right, up, w, h):
    """Flat quad facing right x up (i.e. toward the viewer when right/up are screen axes)."""
    hw, hh = w / 2, h / 2
    verts = [v_add(center, v_add(v_scale(right, sx * hw), v_scale(up, sy * hh)))
             for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    return verts, [(0, 1, 2, 3)]


def arc_tube(center, rx, rz, a0, a1, tube, steps=24, segs=8):
    """Tube following an ellipse arc in the XZ plane (y = center y)."""
    verts, faces = [], []
    for i in range(steps + 1):
        th = math.radians(a0 + (a1 - a0) * i / steps)
        c = (center[0] + rx * math.cos(th), center[1], center[2] + rz * math.sin(th))
        out = v_norm((math.cos(th) * rz, 0.0, math.sin(th) * rx))  # ellipse normal
        side = (0.0, 1.0, 0.0)
        for s in range(segs):
            ph = 2 * math.pi * s / segs
            verts.append(v_add(c, v_add(v_scale(out, tube * math.cos(ph)), v_scale(side, tube * math.sin(ph)))))
    for i in range(steps):
        for s in range(segs):
            s1 = (s + 1) % segs
            faces.append((i * segs + s, i * segs + s1, (i + 1) * segs + s1, (i + 1) * segs + s))
    faces.append(tuple(reversed(range(segs))))
    n = steps * segs
    faces.append(tuple(n + s for s in range(segs)))
    return verts, faces


# ---------------------------------------------------------------- scene helpers
COLL = None
MATERIALS = {}
EMPTIES = {}
REST_WORLD = {}  # empty name -> rest world position (no rotations at rest)


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def make_materials():
    for name, (ramp, albedo, _) in MATS.items():
        m = bpy.data.materials.new(name)
        m["ramp"] = list(ramp)
        m["albedo"] = albedo
        hexc = PALETTE[albedo]
        rgb = [srgb_to_linear(int(hexc[i:i + 2], 16) / 255) for i in (0, 2, 4)]
        m.diffuse_color = (*rgb, 1.0)
        nt = m.node_tree
        nt.nodes.clear()
        em = nt.nodes.new("ShaderNodeEmission")
        em.inputs["Color"].default_value = (*rgb, 1.0)
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        nt.links.new(em.outputs[0], out.inputs["Surface"])
        MATERIALS[name] = m


def empty(name, parent, local):
    o = bpy.data.objects.new(name, None)
    o.empty_display_type = "PLAIN_AXES"
    o.empty_display_size = 2.0
    o.rotation_mode = "XYZ"
    COLL.objects.link(o)
    if parent is not None:
        o.parent = EMPTIES[parent]
        REST_WORLD[name] = v_add(REST_WORLD[parent], local)
    else:
        REST_WORLD[name] = local
    o.location = local
    EMPTIES[name] = o
    return o


def part(name, geo, parent, mat, group, smooth=True):
    """geo = (verts, faces) in rest world coordinates."""
    verts, faces = geo
    origin = REST_WORLD[parent]
    local = [v_sub(v, origin) for v in verts]
    me = bpy.data.meshes.new(name)
    me.from_pydata(local, [], faces)
    me.validate()
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    me.polygons.foreach_set("use_smooth", [smooth] * len(me.polygons))
    me.materials.append(MATERIALS[mat])
    o = bpy.data.objects.new(name, me)
    o["line_group"] = group
    COLL.objects.link(o)
    o.parent = EMPTIES[parent]
    return o


# ---------------------------------------------------------------- the knight
def build_rig():
    empty("root", None, (0.0, 0.0, 0.0))
    empty("hips", "root", (0.0, 0.0, HIP_CONTACT_Z))
    empty("torso", "hips", (0.0, 0.0, 0.0))
    empty("head", "torso", v_sub(HEAD_JOINT, (0.0, 0.0, HIP_CONTACT_Z)))
    for side, sy in (("R", -1), ("L", 1)):
        sh = (SHOULDER[0], sy * SHOULDER[1], SHOULDER[2] - HIP_CONTACT_Z)
        empty(f"arm.{side}", "torso", sh)
        empty(f"forearm.{side}", f"arm.{side}", (0.0, 0.0, -UPPER_ARM))
        empty(f"hand.{side}", f"forearm.{side}", (0.0, 0.0, -FOREARM))
        empty(f"thigh.{side}", "hips", (0.0, sy * HIP_Y, 0.0))
        empty(f"shin.{side}", f"thigh.{side}", (0.0, 0.0, -THIGH))
        empty(f"foot.{side}", f"shin.{side}", (0.0, 0.0, -SHIN))


# Pose used to place hand-held props (sword, buckler) in rest space:
# props are modelled where they should be at this pose, then rotated back.
REF_ARM_R = (ARM_R_BASE, FORE_R_BEND)
REF_ARM_L = (ARM_L_BASE, FORE_L_BEND)

# camera yaw used only to orient the face cards toward the viewer;
# render.py must use the same value (it reads scene["camera_yaw_deg"]).
CAMERA_YAW_DEG = 20.0


def build_head():
    hc = (0.3, 0.0, 40.8)                  # helmet dome center
    dome_r = (9.3, 9.0, 9.2)               # 18-19 px wide, top z 50.0
    cut = lambda x, y, z: z >= 40.4 + 0.14 * (x - hc[0])  # back of the rim lower than the front
    part("helmet", ellipsoid(hc, dome_r, segs=18, rings=12, keep=cut), "head", "steel", 1)
    # brass crest: raised band over the midline, 2 px thick, pokes 0.7 px above the dome
    part("crest", arc_tube(hc, dome_r[0] - 0.2, dome_r[2] - 0.3, -8, 196, 1.0), "head", "crest", 1)
    part("face", ellipsoid(FACE_C, FACE_R), "head", "skin", 2)
    part("hair", ellipsoid((-3.0, 0.0, 37.6), (6.2, 6.5, 5.2)), "head", "hair", 3)

    # Eye: flat cards facing the fixed camera, integer px sizes so they always
    # cover the same number of pixel centers (2x2 iris, 1 px lid/sclera/brow).
    yaw = math.radians(CAMERA_YAW_DEG)
    right = (math.cos(yaw), math.sin(yaw), 0.0)
    to_cam = (math.sin(yaw), -math.cos(yaw), 0.0)
    up = (0.0, 0.0, 1.0)
    beta = math.radians(40.0)               # 40 deg from forward toward the near side
    surf = (FACE_C[0] + FACE_R[0] * math.cos(beta), -FACE_R[1] * math.sin(beta), 37.0)
    base = v_add(surf, v_scale(to_cam, 1.2))
    at = lambda dx, dz: v_add(base, v_add(v_scale(right, dx), v_scale(up, dz)))
    part("eye", card(at(0.0, 0.0), right, up, 2.0, 2.0), "head", "eye", 2, smooth=False)
    part("sclera", card(at(-1.5, 0.0), right, up, 1.0, 2.0), "head", "sclera", 2, smooth=False)
    part("lid", card(at(-0.5, 1.5), right, up, 3.0, 1.0), "head", "lid", 2, smooth=False)
    part("brow", card(at(-0.5, 2.6), right, up, 3.0, 1.0), "head", "brow", 2, smooth=False)


def build_torso():
    part("tunic", zloft([(11.3, 0.2, 7.8, 6.2), (16.0, 0.25, 6.0, 5.1), (20.5, 0.3, 4.4, 4.0),
                         (25.0, 0.4, 4.6, 4.4), (29.0, 0.4, 4.2, 4.6), (31.5, 0.5, 2.6, 3.2),
                         (32.3, 0.5, 0.8, 1.0)]), "torso", "tunic", 4)
    part("hem_trim", zloft([(11.15, 0.2, 7.95, 6.35), (12.4, 0.2, 7.6, 6.1)]), "torso", "trim", 4)
    part("belt", zloft([(19.8, 0.3, 4.85, 4.45), (22.0, 0.3, 4.7, 4.4)]), "torso", "belt", 4)
    part("buckle", box((4.95, 0.0, 20.9), ((1, 0, 0), (0, 1, 0), (0, 0, 1)), (0.6, 1.0, 1.1)),
         "torso", "brass", 4, smooth=False)
    part("neck", loft((0.5, 0.0, 30.0), (0.5, 0.0, 34.0), [(0, 1.9, 1.9), (1, 1.9, 1.9)]), "torso", "skin", 4)
    part("pauldron.R", ellipsoid((0.2, -4.8, 29.3), (4.1, 3.0, 3.3)), "torso", "steel", 5)
    part("pauldron.L", ellipsoid((0.2, 4.8, 29.3), (4.1, 3.0, 3.3)), "torso", "steel_far", 6)


def arm_points(side, upper_phi, fore_bend):
    sy = -1 if side == "R" else 1
    sh = (SHOULDER[0], sy * SHOULDER[1], SHOULDER[2])
    elbow = v_add(sh, v_scale(fwd_dir(upper_phi), UPPER_ARM))
    wrist = v_add(elbow, v_scale(fwd_dir(upper_phi + fore_bend), FOREARM))
    return sh, elbow, wrist


def build_arms():
    for side in ("R", "L"):
        far = side == "L"
        sy = -1 if side == "R" else 1
        sh = (SHOULDER[0], sy * SHOULDER[1], SHOULDER[2])
        elbow = v_add(sh, (0, 0, -UPPER_ARM))
        wrist = v_add(elbow, (0, 0, -FOREARM))
        grp = 7 if not far else 8
        part(f"upperarm.{side}", loft(sh, elbow, [(0, 1.5, 1.5), (1, 1.4, 1.4)]),
             f"arm.{side}", "tunic_far" if far else "tunic", grp)
        part(f"gauntlet.{side}", loft(elbow, wrist, [(0, 1.45, 1.45), (0.55, 1.6, 1.6), (1, 1.9, 1.9)]),
             f"forearm.{side}", "leather_far" if far else "leather", grp)
        part(f"fist.{side}", ellipsoid(v_add(wrist, (0, 0, -1.2)), (1.6, 1.5, 1.5), segs=10, rings=6),
             f"hand.{side}", "leather_far" if far else "leather", grp)

    # sword in the near hand: modelled at the reference pose, rotated back to rest
    a_hand = -(REF_ARM_R[0] + REF_ARM_R[1])          # Blender Y angle of the hand at the ref pose
    hand_rest = REST_WORLD["hand.R"]
    grip_c = v_add(hand_rest, (0.0, 0.0, -1.2))       # fist center (rest)

    def ref_to_rest(p_rel):  # vector relative to the fist, ref pose -> rest
        return v_add(grip_c, rot_y(p_rel, -a_hand))

    d = fwd_dir(90 - 25)                              # forward, 25 deg below horizontal
    e = v_norm(v_cross((0.0, 1.0, 0.0), d))           # edge direction (in XZ plane)
    e = e if e[2] > 0 else v_scale(e, -1)
    side_ax = (0.0, 1.0, 0.0)
    rd, re = rot_y(d, -a_hand), rot_y(e, -a_hand)

    def piece(name, geo_fn, mat, smooth=False):
        part(name, geo_fn(), "hand.R", mat, 9, smooth=smooth)

    piece("grip", lambda: loft(ref_to_rest(v_scale(d, -2.2)), ref_to_rest(v_scale(d, 1.8)),
                               [(0, 0.8, 0.8), (1, 0.8, 0.8)], segs=8), "leather")
    piece("pommel", lambda: ellipsoid(ref_to_rest(v_scale(d, -2.6)), (1.0, 1.0, 1.0), segs=8, rings=5), "brass", True)
    piece("guard", lambda: box(ref_to_rest(v_scale(d, 2.3)), (rd, side_ax, re), (0.6, 0.7, 3.2)), "brass")
    blade_len = 18.0
    b0 = v_scale(d, 2.9)
    tip = v_add(b0, v_scale(d, blade_len))
    # blade: 2 px wide (edge direction), 0.6 thick (sideways), last 2 px tapered to a point
    hw, ht = 1.0, 0.3
    pts = []
    for t, w in ((0.0, hw), (blade_len - 2.0, hw)):
        c = v_add(b0, v_scale(d, t))
        for se, ss in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            pts.append(v_add(c, v_add(v_scale(e, se * w), v_scale(side_ax, ss * ht))))
    pts.append(tip)
    pts = [ref_to_rest(p) for p in pts]
    faces = [(0, 1, 2, 3), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0),
             (4, 8, 5), (5, 8, 6), (6, 8, 7), (7, 8, 4)]
    part("blade", (pts, faces), "hand.R", "blade", 9, smooth=False)

    # buckler on the far forearm: modelled at the reference pose
    a_fore_l = -(REF_ARM_L[0] + REF_ARM_L[1])
    sh_l, elbow_l, wrist_l = arm_points("L", *REF_ARM_L)
    fore_rest_origin = REST_WORLD["forearm.L"]
    elbow_ref = elbow_l

    def ref_to_rest_l(p):  # world point at ref pose -> rest
        return v_add(fore_rest_origin, rot_y(v_sub(p, elbow_ref), -a_fore_l))

    mid = v_add(v_scale(v_add(elbow_l, wrist_l), 0.5), (-1.5, -1.2, 0.0))
    n = v_norm((-0.49, -0.87, 0.08))                  # faces back and toward the camera
    a, u, w = _basis(n)
    # disc = short tube along n; rim = slightly larger short tube (steel)
    def disc(c, r, t, segs=16):
        return loft(v_sub(c, v_scale(a, t / 2)), v_add(c, v_scale(a, t / 2)), [(0, r, r), (1, r, r)], segs=segs)
    rim_v, rim_f = disc(mid, 7.0, 1.0)
    wood_v, wood_f = disc(mid, 5.7, 1.5)
    boss_v, boss_f = ellipsoid((0, 0, 0), (1.7, 1.7, 1.1), segs=10, rings=6)
    # orient the boss along n
    boss_v = [v_add(mid, v_add(v_add(v_scale(u, p[0]), v_scale(w, p[1])), v_scale(a, p[2]))) for p in boss_v]
    tr = lambda geo: ([ref_to_rest_l(p) for p in geo[0]], geo[1])
    part("buckler_rim", tr((rim_v, rim_f)), "forearm.L", "steel", 10, smooth=False)
    part("buckler_wood", tr((wood_v, wood_f)), "forearm.L", "wood", 10, smooth=False)
    part("buckler_boss", tr((boss_v, boss_f)), "forearm.L", "steel", 10)


def build_legs():
    for side in ("R", "L"):
        far = side == "L"
        sy = -1 if side == "R" else 1
        hip = (0.0, sy * HIP_Y, HIP_CONTACT_Z)
        knee = v_add(hip, (0, 0, -THIGH))
        ankle = v_add(knee, (0, 0, -SHIN))
        grp = 11 if not far else 12
        sfx = "_far" if far else ""
        part(f"thigh.{side}", loft(hip, knee, [(0, 2.0, 2.0), (1, 1.75, 1.75)]),
             f"thigh.{side}", "trousers" + sfx, grp)
        part(f"kneeguard.{side}", ellipsoid(v_add(knee, (0.55, 0, 0.1)), (2.0, 2.25, 1.75), segs=12, rings=7),
             f"thigh.{side}", "steel" + sfx, grp)
        part(f"boot.{side}", loft(v_add(knee, (0, 0, -0.8)), ankle,
                                  [(0, 2.15, 2.15), (0.22, 2.15, 2.15), (0.24, 1.85, 1.85), (1, 1.75, 1.75)]),
             f"shin.{side}", "leather" + sfx, grp)
        # foot: sloped toe (top drops toward the toe)
        y0, y1 = sy * HIP_Y - 1.7, sy * HIP_Y + 1.7
        ax, az = ankle[0], ankle[2]
        x0, x1, z0, z1 = ax + FOOT_X0, ax + FOOT_X1, az + FOOT_Z0, az + FOOT_Z1
        zt = az - 0.6
        verts = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
                 (x0, y0, z1), (x1 - 1.2, y0, zt), (x1 - 1.2, y1, zt), (x0, y1, z1),
                 (x1, y0, z0 + 1.2), (x1, y1, z0 + 1.2)]
        faces = [(0, 3, 2, 1), (0, 1, 8, 5, 4), (3, 7, 6, 9, 2), (4, 5, 6, 7), (5, 8, 9, 6),
                 (1, 2, 9, 8), (0, 4, 7, 3)]
        part(f"foot.{side}", (verts, faces), f"foot.{side}", "leather" + sfx, grp, smooth=False)


# ---------------------------------------------------------------- animation
def leg_ik(hip_z, ankle_x, ankle_z):
    """2-bone IK in the XZ plane, knee bends forward. Returns absolute
    angles phi (from straight down toward +X) of thigh and shin."""
    dx, dz = ankle_x, ankle_z - hip_z
    d = math.hypot(dx, dz)
    d = min(d, THIGH + SHIN - 1e-3)
    phi_d = math.degrees(math.atan2(dx, -dz))
    alpha = math.degrees(math.acos((THIGH ** 2 + d ** 2 - SHIN ** 2) / (2 * THIGH * d)))
    phi1 = phi_d + alpha
    kx = THIGH * math.sin(math.radians(phi1))
    kz = -THIGH * math.cos(math.radians(phi1))
    phi2 = math.degrees(math.atan2(dx - kx, -(dz - kz)))
    return phi1, phi2


def foot_low_point(pitch):
    """Lowest z of the sole relative to the ankle for a given pitch."""
    pts = [(FOOT_X0, 0.0, FOOT_Z0), (FOOT_X1, 0.0, FOOT_Z0)]
    return min(rot_y(p, pitch)[2] for p in pts)


def animate():
    scn = bpy.context.scene
    bpy.context.preferences.edit.keyframe_new_interpolation_type = "CONSTANT"
    log = []
    for f in range(8):
        frame = f + 1
        hip_z = HIP_CONTACT_Z + BOB[f]
        hips = EMPTIES["hips"]
        hips.location = (0.0, 0.0, hip_z)
        hips.keyframe_insert("location", frame=frame)
        entry = {"frame": frame, "hipZ": hip_z}
        for side, (ax, lift, pitch) in zip(("R", "L"), LEG_KEYS[f]):
            az = GROUND - foot_low_point(pitch) if lift is None else lift
            phi1, phi2 = leg_ik(hip_z, ax, az)
            a1, a2, a3 = -phi1, -phi2, pitch          # absolute Blender Y angles
            for name, ang in ((f"thigh.{side}", a1), (f"shin.{side}", a2 - a1), (f"foot.{side}", a3 - a2)):
                o = EMPTIES[name]
                o.rotation_euler = (0.0, math.radians(ang), 0.0)
                o.keyframe_insert("rotation_euler", frame=frame)
            entry[side] = {"ankle": [round(ax, 2), round(az, 2)], "pitch": pitch,
                           "thighPhi": round(phi1, 2), "shinPhi": round(phi2, 2),
                           "planted": lift is None}
        w = SWING[f]
        for side, base, amp, bend in (("R", ARM_R_BASE, ARM_R_AMP, FORE_R_BEND),
                                      ("L", ARM_L_BASE, -ARM_L_AMP, FORE_L_BEND)):
            upper = base + amp * w
            EMPTIES[f"arm.{side}"].rotation_euler = (0.0, math.radians(-upper), 0.0)
            EMPTIES[f"forearm.{side}"].rotation_euler = (0.0, math.radians(-bend), 0.0)
            EMPTIES[f"arm.{side}"].keyframe_insert("rotation_euler", frame=frame)
            EMPTIES[f"forearm.{side}"].keyframe_insert("rotation_euler", frame=frame)
            entry[f"arm.{side}"] = round(upper, 2)
        log.append(entry)
    scn.frame_start, scn.frame_end = 1, 8
    scn.render.fps = FPS
    scn["walk_log"] = str(log)
    return log


def main():
    global COLL
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scn = bpy.context.scene
    COLL = bpy.data.collections.new("knight")
    scn.collection.children.link(COLL)
    scn["camera_yaw_deg"] = CAMERA_YAW_DEG
    scn["palette"] = PALETTE
    make_materials()
    build_rig()
    build_head()
    build_torso()
    build_arms()
    build_legs()
    log = animate()
    for e in log:
        print("walk", e["frame"], "hipZ", e["hipZ"], "R", e["R"]["ankle"], "L", e["L"]["ankle"],
              "armR", e["arm.R"], "armL", e["arm.L"])
    bpy.context.preferences.filepaths.save_version = 0  # no knight.blend1 backup
    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
    print("saved", OUT_BLEND)


if __name__ == "__main__":
    main()
