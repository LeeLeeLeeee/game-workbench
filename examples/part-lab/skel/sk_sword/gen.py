import json, math, sys
sys.path.insert(0, "/Users/iyeonghyeon/agent-lab/game-workbench/tools/make")
sys.dont_write_bytecode = True
from pathlib import Path
import rig2d
D = Path("/Users/iyeonghyeon/agent-lab/game-workbench/examples/part-lab/skel/sk_sword")
A = D / "anims"; A.mkdir(exist_ok=True)
GY = {"far": 142, "near": 143}  # walk: near sole on the ground row (setup near sole is row 150; with 142 frames 2-4 have nothing on row 151)
ANK = {"far": (49, 142), "near": (78, 142)}
TOE = {"far": (10, 9), "near": (18, 8)}   # toe-bottom corner from the ankle
HEEL = {"far": (-9, 9), "near": (-7, 8)}

def raise_for(side, deg):
    """How far the ankle must rise so the rotated foot's lowest corner sits on the sole row."""
    base = TOE[side][1]
    best = base
    for cx, cy in (TOE[side], HEEL[side]):
        r = math.radians(deg)
        best = max(best, -cx * math.sin(r) + cy * math.cos(r))
    return best - base

def foot(side, x, lift=0.0, deg=0.0, gy=None):
    return [x, (gy or GY[side]) - lift - raise_for(side, deg)], deg

def key(t, root=(0, 0), feet=None, rot=None, world=None, move=None, curve="ease", **kw):
    k = {"t": t, "curve": curve, "rot": dict(rot or {}), "world": {"head": 0}, "move": {"root": list(root)}, "ik": {}}
    k["move"].update(move or {})
    feet = feet or {"far": ([49, 142], 0), "near": ([78, 142], 0)}
    for s, (tgt, deg) in feet.items():
        k["ik"][f"leg_{s}"] = [round(tgt[0], 2), round(tgt[1], 2)]
        k["world"][f"foot_{s}"] = deg
    k["world"].update(world or {})
    k.update(kw)
    return k

# ---------------- idle
idle = {"tag": "idle", "loop": True, "length_ms": 900,
        "frames": [{"t": 0, "ms": 250}, {"t": 250, "ms": 250}, {"t": 500, "ms": 250}, {"t": 750, "ms": 150, "note": "blink"}],
        "keys": [key(0, curve="step"), key(250, move={"torso": [0, 1]}, curve="step"),
                 key(500, move={"torso": [0, 1]}, curve="step"), key(750, curve="step", attach={"eye": "eye_closed"})]}
for k in idle["keys"]:
    k["ik"] = {}   # legs stay at the setup pixels; only the torso (arms, head) sinks 1 px

# ---------------- walk
HIP = {"far": 64, "near": 71}     # hips pulled 5 px together (HIPMOVE) so the legs stride, not stack
HIPMOVE = {"leg_far_up": [5, 0], "leg_near_up": [-5, 0]}
FRONT = {"far": 13, "near": 9}   # planted-foot x at contact, relative to its hip
S = 28                            # slide per half cycle (7 px / frame)
BOB = [2, 3, 1, 0, 2, 3, 1, 0]
def leg_state(side, i):
    """i = frame 0..7; near is front at frame 0, far is front at frame 4."""
    ph = (i - (0 if side == "near" else 4)) % 8
    x0 = HIP[side] + FRONT[side]
    if ph <= 4:                     # planted, sliding back evenly
        x = x0 - S * ph / 4
        deg = {0: 8, 3: -14, 4: -22}.get(ph, 0)   # trailing foot tips toe-down as it pushes off
        if deg < 0:   # keep the toe (the ground contact) on the sliding track, not the ankle
            tx, ty = TOE[side]; r = math.radians(deg)
            x += tx - (tx * math.cos(r) + ty * math.sin(r))
        return foot(side, x, 0, deg)
    # swing: from back (ph 4) to front (ph 8)
    u = (ph - 4) / 4
    x = x0 - S + S * u
    lift = {5: 5, 6: 9, 7: 4}[ph]
    deg = {5: -22, 6: -6, 7: 4}[ph]
    return foot(side, x, lift, deg)

def arms(i, amp_far=16, amp_near=12):
    w = lambda j: math.cos(2 * math.pi * j / 8)
    r = {}
    for side, amp, sgn in (("far", amp_far, 1), ("near", amp_near, -1)):
        up = sgn * amp * w(i)
        lo_world = sgn * amp * w(i - 1)          # forearm trails one frame behind
        r[f"arm_{side}_up"] = round(up, 1)
        r[f"arm_{side}_lo"] = round(lo_world - up + 4, 1)
    return r

walk = {"tag": "walk", "loop": True, "length_ms": 800,
        "frames": [{"t": 100 * i, "ms": 100} for i in range(8)],
        "keys": [key(100 * i, (0, BOB[i]), {s: leg_state(s, i) for s in ("far", "near")}, arms(i), move=HIPMOVE, curve="linear") for i in range(8)]}
for i, k in enumerate(walk["keys"]):
    if i in (0, 1, 7): k["order"] = {"arm_far_lo": 1}   # forward-swung far hand shows over belt and skirt
    k["world"]["sword"] = [-1, -3, -1, 1, 4, 6, 4, 1][i]  # blade held nearly level, not a pendulum
for i, f in enumerate(walk["frames"]):
    f["note"] = ["contact", "down", "passing", "up"][i % 4]

# ---------------- attack
N = lambda x, lift=0, deg=0: foot("near", x, lift, deg, 142)  # attack keeps the idle sole row
F = lambda x, lift=0, deg=0: foot("far", x, lift, deg)
def arm(up, lo, sw):
    return {"arm_near_up": up, "arm_near_lo": lo, "sword": sw}
FRONTZ = {"order": {"sword": 1, "arm_near_lo": 2, "arm_near_up": 3}}
attack = {"tag": "attack", "loop": False, "length_ms": 900,
  "frames": [{"t": 0, "ms": 120, "note": "anticipation"}, {"t": 120, "ms": 160, "note": "wind-up"},
             {"t": 280, "ms": 70, "note": "strike"}, {"t": 350, "ms": 90, "note": "impact"},
             {"t": 440, "ms": 140, "note": "follow-through"}, {"t": 580, "ms": 160, "note": "recover"}],
  "keys": [
    key(0, (-1, 2), {"far": F(49), "near": N(78)}, {**arm(-18, 6, -4), "arm_far_up": 6, "arm_far_lo": 6}),
    key(120, (-3, 2), {"far": F(49), "near": N(80, 4, -4)}, {**arm(-51, -64, -45), "arm_far_up": 30, "arm_far_lo": 20, "torso": 4},
        order={"arm_far_up": 1, "arm_far_lo": 1}),   # low back-swing: blade behind the hip, off arm forward
    key(280, (5, 3), {"far": F(49, 0, 0), "near": N(91)}, {**arm(88, -14, -24), "arm_far_up": -30, "arm_far_lo": 10, "torso": -6}, **FRONTZ),
    key(350, (7, 3), {"far": F(49, 0, 0), "near": N(91)}, {**arm(62, -16, -44), "arm_far_up": -36, "arm_far_lo": 12, "torso": -6}, **FRONTZ,
        attach={"fx_slash": "fx_slash_impact"}),
    key(440, (6, 3), {"far": F(49), "near": N(91)}, {**arm(34, -12, -46), "arm_far_up": -24, "arm_far_lo": 8, "torso": -5}, **FRONTZ),
    key(580, (2, 1), {"far": F(49), "near": N(84, 3, -6)}, {**arm(14, 2, -12), "arm_far_up": -6, "arm_far_lo": 4, "torso": -2}),
  ]}
attack["keys"][2]["attach"] = {"fx_slash": "fx_slash_strike"}

for a in (idle, walk, attack):
    (A / f"{a['tag']}.json").write_text(json.dumps(a, indent=1))

# reach report: where the ankles actually land
rig, parts = rig2d.load(D)
bones = {b["name"]: b for b in rig["bones"]}
for a in (idle, walk, attack):
    for i, fr in enumerate(a["frames"], 1):
        p = rig2d.sample(a, fr["t"])
        W = rig2d.solve(rig, p)
        out = []
        for s in ("far", "near"):
            if f"leg_{s}" not in p["ik"]: continue
            tgt = p["ik"][f"leg_{s}"]
            got = W[f"foot_{s}"][1]
            err = math.hypot(*(got - tgt))
            out.append(f"{s} tgt({tgt[0]:.1f},{tgt[1]:.1f}) got({got[0]:.1f},{got[1]:.1f})" + (f" MISS {err:.1f}" if err > 0.5 else ""))
        print(f"{a['tag']}:{i}", " | ".join(out))

# ---------------- slash effect: thin crescent trailing the blade tip
import numpy as np
TIP = np.array([124.0, 137.0])   # blade tip in the setup pose
def tip_and_center(a, t):
    p = rig2d.sample(a, t)
    W = rig2d.solve(rig, p)
    deg, grip = W["sword"]
    tip = grip + rig2d.rot(TIP - np.array(bones["sword"]["pivot"], float), deg)
    return tip, W["arm_near_up"][1], np.array(p["move"].get("root", [0, 0]), float)

def crescent(name, t, span, peak):
    tip, c, root = tip_and_center(attack, t)
    R = float(np.linalg.norm(tip - c)) - 1
    a_tip = math.degrees(math.atan2(-(tip - c)[1], (tip - c)[0]))
    H, Wd = 160, 192
    gy, gx = np.mgrid[0:H, 0:Wd]
    dx, dy = gx + 0.5 - (c[0] + 0.5), gy + 0.5 - (c[1] + 0.5)
    r = np.hypot(dx, dy)
    th = np.degrees(np.arctan2(-dy, dx))
    u = (th - (a_tip + 1.5)) / span          # 0 at the tip end, 1 at the tail
    inside_ang = (u >= 0) & (u <= 1)
    prof = np.where(inside_ang, np.sin(np.pi * np.clip(u, 0, 1) ** 0.6), 0)   # thickest near the tip end
    half = peak / 2 * prof
    d = R - r                                # crescent hangs inside the tip path
    core = inside_ang & (d >= -0.5) & (d <= 2 * half - 0.5) & (half > 0.35)
    fill = core & (d <= 2 * half - 1.5)
    out = np.full((H, Wd), ".")
    out[core] = "m"        # inner edge: soft, no outline
    out[fill] = "n"
    m = core.copy()
    grow = np.zeros_like(m)
    for oy in (-1, 0, 1):
        for ox in (-1, 0, 1):
            grow |= np.roll(np.roll(m, oy, 0), ox, 1)
    out[grow & ~m & (d <= np.maximum(half, 0.5))] = "1"   # outline the outer side only
    ys, xs = np.nonzero(out != ".")
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    at = [int(x0 - round(root[0])), int(y0 - round(root[1]))]
    rows = ["".join(r) for r in out[y0:y1, x0:x1]]
    (D / "parts" / f"{name}.json").write_text(json.dumps({"at": at, "rows": rows}))
    print(name, "R", round(R, 1), "tip", tip.round(1), "box", x1 - x0, y1 - y0)

crescent("fx_slash_strike", 280, 50, 7)
crescent("fx_slash_impact", 350, 42, 5.5)
