"""Motion check: does a planned / drawn animation obey the physical rules any motion of any rigged sprite must?
How the checks fit the part-rig process: tools/animate/PART_RIG.md (2026-11-21).

  python3 -B tools/animate/motion_check.py --rig <rig dir> --poses <poses.json> --original <png> --out <dir> [--frames <dir>]
                      [--keep "#rrggbb,..."] [--ms 90] [--loop]

poses.json  {poses: [{frame, note?, ms?, rot?, world?, move?, ik?, attach?, order?, air?, turn?}],
             loop?, travel?, ground?, hit?}
            one pose per frame 1..N in the format of clip.py pose. air: true = the body is off the ground; turn: true =
            the body turns in this frame (a limb may change sides of the torso).
            travel: cells per frame the body goes forward over the ground in an in-place loop (a planted point then
            moves -travel a frame); ground: "none" for flying or swimming bodies; hit: {frame, chain} the frame an
            IK chain's end strikes. --loop / --ms on the command line are used when the file does not say.
--frames    drawn frames frame-0..N-1.png on the rig canvas. Without it only the plan is checked (step 1).

Writes <out>/check.json, <out>/feedback.md (what to fix, plain Korean, frame by frame), <out>/sheet.png
(plan | drawn | changed cells, 4x; blue = ground row and planned top, red = planned contacts) and <out>/play.gif.
Exit 0 when no hard rule fails.

Nothing here names a motion or a character: the rules come from the rig (bones, parts, ground row) and the plan.
Whether the motion looks natural is judged first, by eye, by another model (clip.py look); these numbers come after it,
for the detail. Only what is physically wrong fails; how much of a part shows is an alert, since some motions rightly
hide most of a limb (2026-11-21, user).
  plan   reach       every IK end reaches its target (0.5 cell): a limb told to touch a point does touch it
         ground      a ground frame has its lowest cell on the ground row; a frame off it says air: true
         contact     a point of a part on the ground in two frames in a row stays where it was (-travel, 1 cell);
                     followed in the part's own coordinates, so a foot rolling onto its toe does not slide
         weight      on the ground the body's centre sits over the contacts, or the next frame takes the weight
                     (a new contact on that side, the centre going on falling that way, or a jump)
         arc         three or more air frames: the centre falls with a constant pull and keeps its sideways speed
         side        a limb drawn over the torso in the registered pose stays in front of it, one drawn under it stays
                     behind, wherever the two overlap, unless the frame says turn: true. Otherwise the limb went
                     through the body (2026-11-21: the near arm sent behind the torso to keep the chest core showing)
         (alerts)    visible: a must-keep colour (--keep: eyes, an emblem, a core) shows under half as much as in
                     the registered original (the parts drawn over it are named); limb: a limb (a chain hanging
                     from the root part, not the head) shows under half of what it showed in the registered pose,
                     of its cells or of its end (fist, hand, foot), for two frames or more in a row (it may read as
                     gone, then back; a spider's far legs show little even in the registered pose)
         (warnings)  two overlapping parts swapping front and back between frames (an arm going behind the body),
                     takeoff/landing without a crouch, a contact swap with no air between, a sudden change of the
                     centre's speed, a frame identical to its neighbour, a part with no overlap with itself in the
                     next frame, a hit that is not the fastest moment, a loop seam faster or slower than the rest,
                     a part turned by under 3 degrees whose texture changes over 5 % (reads as shimmer, not a turn;
                     not a part of an IK chain with a target in either frame, which cannot keep its angle),
                     a part that was half visible and is almost wholly hidden in the next frame (reads as cut off)
         twitch, limb and end alerts come one line per rule, every part and frame in it, so eight legs do not bury the rest
  drawn  (--profile repaint, the default, for frames painted over the posed picture; --profile generated for frames a
         picture model drew: placement and jitter 1 cell, and joints, shape, rigid, turned are not checked, since a
         redrawn picture is judged by what the eye reads, not by matching cells)
         placement   the planted contacts (in the air: the biggest part) are where the plan puts them (0 cells)
         ground      lowest cell on the ground row in ground frames
         height      top row within 1 cell of the plan
         joints      every visible part sits on the part it hangs from (0 cells)
         shape       every visible part covers 95 % of its planned cells; at most 10 cells outside the plan's outline
         rigid       a part the plan does not turn keeps 97 % of its exact colours (an edge cell redrawn in the
                     outline colour counts as kept)
         jitter      between frames no part moves beyond what the plan moves it (0 cells)
         same        frames the plan poses identically are drawn identically, cell for cell
         mass        each frame's painted area against frame 1 stays within 5 % of the plan's ratio (no swelling)
         (warning)   over 30 cells changed between frames where the plan, moved part by part, did not change
         keep        each must-keep colour has at least the cells the plan shows
         palette     no colour outside the rig's palette
         turned      a turned part keeps 95 % of the posed picture's inner colours (only its edge is redrawn), or,
                     when it turned under 3 degrees since the previous frame, 95 % of the previous drawn frame's
                     part moved by the plan (texture carried over so it does not shimmer);
                     one with under 20 inner cells may be redrawn, as a warning the verifier approves
         clean       each outline defect at most the original's + 2 (stray cells + 4): 2x2 clumps, stair corners,
                     thick lines, open outer line, holes punched into a planned part, single cells sticking out;
                     a gap the plan leaves between parts and the drawing shuts in is a warning for the verifier
A part is judged where at least 30 % of it (and 8 cells) shows.
"""
import argparse
import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import partcheck as pc  # noqa: E402

sys.path.insert(0, str(pc.REPO / 'tools/make'))
import clean as cleanup  # noqa: E402
import pixel  # noqa: E402
import quality  # noqa: E402

sys.path.append(str(HERE.parent))
from _common.image_ops import dilate as grow1  # noqa: E402

rig2d = pc.rig2d
# Part names in Korean by rule, word by word: the side first (leg1_far_lo -> 먼 1번 다리 아래, arm_near_up -> 가까운 팔 위).
SIDES = {'near': '가까운', 'far': '먼'}
WORDS = {'head': '머리', 'torso': '몸통', 'abdomen': '배', 'arm': '팔', 'leg': '다리', 'foot': '발', 'tail': '꼬리',
         'up': '위', 'lo': '아래'}
TOL = {'placement': 0, 'joints': 0, 'jitter': 0, 'height': 1, 'reach': rig2d.REACH_TOLERANCE, 'slide': 1, 'arc': 1}
MIN = {'limb': 0.5, 'shape': 0.95, 'rigid': 0.97, 'turned': 0.95, 'inner_cells': 20, 'seen_share': 0.3, 'seen_cells': 8}
MAX = {'outside': 10, 'mass': 0.05, 'inner_line': 8}
# outline defects: name -> (Korean, allowed over the original)
DEFECTS = {'clumps': ('2×2 외곽선 덩어리', 2), 'stray': ('둘레와 색이 다른 튀는 칸', 4), 'stairs': ('계단 모서리', 2),
           'thick': ('두꺼운 선', 2), 'open': ('외곽선이 끊긴 가장자리', 2), 'holes': ('부위 안에 뚫린 빈칸', 2),
           'spurs': ('혼자 튀어나온 칸', 2)}


def inner_line(a, line):
    """Outline-coloured cells inside the body: all 8 neighbours opaque (not on the silhouette)."""
    on = a[..., 3] > 0
    lin = on & (a[..., :3] == line).all(-1)
    p = np.pad(on, 1)
    inside = np.ones_like(on)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            inside &= p[1 + dy:1 + dy + on.shape[0], 1 + dx:1 + dx + on.shape[1]]
    return int((lin & inside).sum())


def ends_read(plan, f):
    """For each limb end (a part nothing hangs from, off the ground): share of its far half that shows, and share of
    that shown half's contour that meets the background rather than other parts."""
    out = {}
    hung = set(v for v in plan.hangs.values() if v)
    root = [n for n, up in plan.hangs.items() if up is None]
    for i, n in enumerate(f['names']):
        # a limb end: nothing hangs from it, it hangs from a part that itself hangs (not the head on the torso)
        if n in hung or n not in f['layers'] or n in f['touch'] or n not in f['xform'] or plan.hangs.get(n) in root:
            continue
        m = f['layers'][n]
        ys, xs = np.nonzero(m)
        if len(ys) < 30:
            continue
        piv = f['xform'][n][1]
        d = np.hypot(xs - piv[0], ys - piv[1])
        far = np.zeros_like(m)
        sel = d >= np.median(d)
        far[ys[sel], xs[sel]] = True
        shown = far & (f['owner'] == i)
        share = float(shown.sum() / max(1, far.sum()))
        p = np.pad(shown, 1)
        edge = shown & ~(p[:-2, 1:-1] & p[2:, 1:-1] & p[1:-1, :-2] & p[1:-1, 2:])
        ey, ex = np.nonzero(edge)
        bg = other = 0
        H, W = m.shape
        for y, x in zip(ey, ex):
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                yy, xx = y + dy, x + dx
                if not (0 <= yy < H and 0 <= xx < W) or f['owner'][yy, xx] == -1:
                    bg += 1
                elif f['owner'][yy, xx] != i:
                    other += 1
        out[n] = (round(share, 2), round(bg / max(1, bg + other), 2))
    return out


def defects(a, line, plan_on=None):
    """Where the outline is not clean: {name: [(y, x), ...]} (stray: count only). With the plan's silhouette, a hole
    shut inside the body counts only where the plan has a part (a hole punched into a part); a gap the plan itself
    leaves between parts goes to 'gaps' for the verifier to judge."""
    on = a[..., 3] > 0
    ys, xs = np.nonzero(on & (a[..., :3] == line).all(-1))
    p = np.pad(on, 1)
    n4 = p[:-2, 1:-1].astype(int) + p[2:, 1:-1] + p[1:-1, :-2] + p[1:-1, 2:]
    out = np.pad(~on, 1)
    reach = np.zeros_like(out)
    reach[0, :] = reach[-1, :] = reach[:, 0] = reach[:, -1] = True
    while True:
        g = reach.copy()
        g[1:] |= reach[:-1]; g[:-1] |= reach[1:]; g[:, 1:] |= reach[:, :-1]; g[:, :-1] |= reach[:, 1:]
        g &= out
        if (g == reach).all():
            break
        reach = g
    hole = (out & ~reach)[1:-1, 1:-1]
    gaps = hole & ~plan_on if plan_on is not None else np.zeros_like(hole)
    hole = hole & plan_on if plan_on is not None else hole
    clump = quality.outline_blocks(quality.colour_keys(a) == quality.line_key(line))
    return {'clumps': [tuple(v) for v in np.argwhere(clump)],
            'stray': quality.stray_pixels(a, line),
            'stairs': [(int(y), int(x)) for y, x in zip(ys, xs) if cleanup.stair_double(a, y, x, line)],
            'thick': [(int(y), int(x)) for y, x, _ in cleanup.inner_doubles(a, line)],
            'open': [tuple(v) for v in pixel.outline_gaps(a, line)],
            'holes': [tuple(int(v) for v in t) for t in np.argwhere(hole)],
            'gaps': [tuple(int(v) for v in t) for t in np.argwhere(gaps)],
            'spurs': [tuple(int(v) for v in t) for t in np.argwhere(on & (n4 <= 1))]}


def size(v):
    return v if isinstance(v, int) else len(v)


def ko(name):
    side, rest = [], []
    for w in name.split('_'):
        base = w.rstrip('0123456789')
        if w in SIDES:
            side.append(SIDES[w])
        elif base in WORDS:
            rest.append(WORDS[w] if w == base else f'{w[len(base):]}번 {WORDS[base]}')
        else:
            rest.append(w)
    return ' '.join(side + rest) if side or rest != name.split('_') else name


def josa(word, pair):
    c = ord(word[-1]) - 0xAC00
    return pair[0] if 0 <= c < 11172 and c % 28 else pair[1]


def ga(word):
    return word + josa(word, ('이', '가'))


def eun(word):
    return word + josa(word, ('은', '는'))


def wa(word):
    return word + josa(word, ('과', '와'))


def rgba(path):
    return np.array(Image.open(path).convert('RGBA'))


def hexes(a):
    return {'#%02x%02x%02x' % tuple(c) for c in a[a[..., 3] > 0][:, :3]}


def count(a, colour):
    c = tuple(bytes.fromhex(colour[1:]))
    return int(((a[..., :3] == c).all(-1) & (a[..., 3] > 0)).sum())


def rows_of(mask):
    ys = np.nonzero(mask.any(1))[0]
    return (int(ys.min()), int(ys.max())) if len(ys) else (None, None)


class Plan:
    """The rig posed for every frame: whole picture, each part's own shape, ground contacts, centre, IK ends."""

    def __init__(self, rig_dir, data):
        self.rig, self.parts = rig2d.load(Path(rig_dir))
        self.ground = None if data.get('ground') == 'none' else self.rig['ground_y']
        self.travel = float(data.get('travel', 0))
        self.bone = {b['name']: b for b in self.rig['bones']}
        slot_of = {b: s['name'] for s in self.rig['slots'] for b in s.get('bones', [s['bone']])}
        parent = {b['name']: b['parent'] for b in self.rig['bones']}
        self.hangs = {}
        for s in self.rig['slots']:
            b, up = s['bone'], None
            while parent[b] is not None and up is None:
                b = parent[b]
                if slot_of.get(b, s['name']) != s['name']:
                    up = slot_of[b]
            self.hangs[s['name']] = up
        setup = rig2d.compose(self.rig, self.parts, rig2d.SETUP)[0]
        self.stand_top, stand_bottom = rows_of(setup[..., 3] > 0)
        self.height = stand_bottom - self.stand_top + 1
        self.frames = [self.pose(p) for p in data['poses']]
        self.names = self.frames[0]['names']
        self.setup = self.pose({})   # the registered pose: what each limb shows before anything moves

    def pose(self, p):
        key = {k: p[k] for k in ('rot', 'world', 'move', 'ik', 'attach', 'order') if k in p}
        img, owner, names, angles, colours = pc.posed(self.rig, self.parts, key)
        s = rig2d.sample({'keys': [{'t': 0, **key}]}, 0)
        W = rig2d.solve(self.rig, s)
        Hd, Wd = img.shape[:2]
        layers, xform, z, paint = {}, {}, {}, {}
        order = sorted(enumerate(self.rig['slots']), key=lambda e: (s['order'].get(e[1]['name'], 0), e[0]))
        for rank, (_, sl) in enumerate(order):
            part = s['attach'].get(sl['name'], sl['part'])
            if part is None or sl.get('fx'):
                continue
            layer = np.zeros((Hd, Wd, 4), np.uint8)
            deg, pw = W[sl['bone']]
            sp = np.array(self.bone[sl['bone']]['pivot'], float)
            rig2d.draw(layer, part, self.parts[part], sp, pw, deg)
            layers[sl['name']] = layer[..., 3] > 0
            paint[sl['name']] = layer
            xform[sl['name']] = (float(deg), np.round(pw), sp)
            z[sl['name']] = rank
        on = img[..., 3] > 0
        top, bottom = rows_of(on)
        touch = {}
        if self.ground is not None:
            for n, m in layers.items():
                xs = np.nonzero(m[self.ground])[0]
                if len(xs):
                    touch[n] = xs
        ends = rig2d.ik_ends(self.rig, W)
        gaps = {chain: float(np.linalg.norm(at - s['ik'][chain]))
                for chain, at in ends.items() if chain in s['ik']}
        ys, xs = np.nonzero(on)
        return {'note': p.get('note', ''), 'air': bool(p.get('air')), 'turn': bool(p.get('turn')), 'ms': p.get('ms'), 'img': img, 'owner': owner,
                'names': names, 'angles': angles, 'colours': colours, 'layers': layers, 'paint': paint, 'xform': xform, 'z': z,
                'top': top, 'bottom': bottom, 'touch': touch, 'centre': np.array([xs.mean(), ys.mean()]),
                'ends': ends, 'gaps': gaps}

    def carry(self, f, g, name, xs):
        """Where the ground cells xs of part `name` in frame f are in frame g: (x, y) pixel centres."""
        deg, pw, sp = f['xform'][name]
        deg2, pw2, sp2 = g['xform'][name]
        P = np.stack([xs + 0.5, np.full(len(xs), self.ground + 0.5)], 1)
        L = [sp + 0.5 + rig2d.rot(q - pw - 0.5, -deg) for q in P]
        return np.array([pw2 + 0.5 + rig2d.rot(l - sp2 - 0.5, deg2) for l in L])


def margin(plan, share):
    return max(1.0, share * plan.height)


def check_visible(plan, keep, original):
    """Each must-keep colour shows in every plan frame at least half as much as in the registered original; else the
    parts drawn over it are named (an arm across the chest hides what makes the character recognisable)."""
    fails = []
    for c in keep:
        want = count(original, c)
        if not want:
            continue
        key = tuple(bytes.fromhex(c[1:]))
        for k, f in enumerate(plan.frames, 1):
            got = count(f['img'], c)
            if got * 2 >= want:
                continue
            under = np.zeros(f['owner'].shape, bool)
            for n, layer in f['paint'].items():
                under |= (layer[..., :3] == key).all(-1) & (layer[..., 3] > 0)
            by = {}
            for i, n in enumerate(f['names']):
                hid = int((under & (f['owner'] == i) & ~(f['paint'].get(n, np.zeros_like(f['img']))[..., :3] == key).all(-1)).sum())
                if hid:
                    by[n] = hid
            who = ', '.join(f'{ko(n)} {v}칸' for n, v in sorted(by.items(), key=lambda kv: -kv[1])[:3])
            fails.append({'frame': k, 'rule': 'visible', 'text': f"{k}번: 꼭 보일 색 {c}이 {got}칸만 보임(원본 {want}칸). 가리는 부위: {who or '없음(부위가 돌아 색이 줄어듦)'}"})
    return fails


def limb_chains(plan):
    """{limb top part: [it and every part hanging below it]}: arms and legs (a part hanging from the root part that has
    parts hanging from it), not the head."""
    root = {x for x, up in plan.hangs.items() if up is None}
    below = {}
    for x, up in plan.hangs.items():
        below.setdefault(up, []).append(x)

    def chain(x):
        return [x] + [y for c in below.get(x, []) for y in chain(c)]
    return {x: chain(x) for x, up in plan.hangs.items() if up in root and below.get(x)}


def limbs_seen(plan, frames=None):
    """{limb: [(frame index, share of the limb shown, share of its end shown) per frame]} over the plan's frames (or
    the given ones). A limb is a part hanging from the root part that has parts hanging from it (arm, leg; not the
    head), with everything below it."""
    root = {x for x, up in plan.hangs.items() if up is None}
    below = {}
    for x, up in plan.hangs.items():
        below.setdefault(up, []).append(x)
    tops = [x for x, up in plan.hangs.items() if up in root and below.get(x)]

    def chain(x):
        return [x] + [y for c in below.get(x, []) for y in chain(c)]
    out = {}
    for k, f in enumerate(plan.frames if frames is None else frames):
        ends = ends_read(plan, f)
        for top in tops:
            parts = [x for x in chain(top) if x in f['layers']]
            full = sum(int(f['layers'][x].sum()) for x in parts)
            shown = sum(int((f['owner'] == f['names'].index(x)).sum()) for x in parts)
            end = min((ends[x][0] for x in parts if x in ends), default=1.0)
            out.setdefault(top, []).append((k, shown / full if full else 1.0, end))
    return out


def limb_name(top):
    word = ko(top)
    return word[:-2] if word.endswith(' 위') else word


def grouped(rule, found, item, what, label=None):
    """One alert for every part and frame of a rule: {part: [(frame, ...values)]} -> "what — part 2번 30%, 3번 25% / …"."""
    frames = sorted({v[0] for hits in found.values() for v in hits})
    parts = ' / '.join(f"{(label or ko)(x)} {', '.join(item(*v) for v in hits)}" for x, hits in found.items())
    return {'frame': frames[0], 'frames': frames, 'rule': rule, 'text': f"{', '.join(map(str, frames))}번: {what} — {parts}"}


def check_plan(plan, loop, hit):
    fails, warns = [], []
    F, n = plan.frames, len(plan.frames)

    def fail(k, rule, text, transition=None):
        issue = {'frame': k, 'rule': rule, 'text': text}
        if transition:
            issue['transition'] = transition
        fails.append(issue)

    def warn(k, rule, text):
        warns.append({'frame': k, 'rule': rule, 'text': text})

    pairs = [(a, a + 1) for a in range(n - 1)] + ([(n - 1, 0)] if loop else [])
    bone_of = {sl['name']: sl['bone'] for sl in plan.rig['slots']}
    unread = {}   # limb end -> [(frame, share shown, share of its contour on the background)]
    twitch = {}   # part -> [(frame, frame before, degrees turned, share of its texture changed)]
    for k, f in enumerate(F, 1):
        for chain, gap in f['gaps'].items():
            if gap > TOL['reach']:
                fail(k, 'reach', f"{k}번: {chain} 끝이 목표에 {gap:.1f}칸 못 미침(팔다리 길이 밖). 목표를 당기거나 몸을 옮긴다")
        if plan.ground is None:
            continue
        if f['air'] and f['touch']:
            fail(k, 'ground', f"{k}번: 공중(air)인데 {ga(', '.join(ko(x) for x in f['touch']))} 바닥에 닿음")
        if not f['air'] and f['bottom'] != plan.ground:
            fail(k, 'ground', f"{k}번: 가장 낮은 칸이 {f['bottom']}행 (바닥 {plan.ground}행). 떠 있으면 air: true")
    if plan.ground is not None:
        for a, b in pairs:
            f, g = F[a], F[b]
            for x in set(f['touch']) & set(g['layers']):
                P = plan.carry(f, g, x, f['touch'][x])
                stay = np.floor(P[:, 1]).astype(int) == plan.ground
                if stay.any():
                    slide = np.abs(P[stay, 0] - (f['touch'][x][stay] + 0.5 - plan.travel))
                    if slide.max() > TOL['slide']:
                        fail(b + 1, 'contact', f"{a + 1}→{b + 1}번: 바닥에 닿은 {ko(x)}의 같은 점이 {slide.max():.1f}칸 미끄러짐. 디딘 동안은 제자리" + (f"(프레임당 {-plan.travel:+.0f}칸)" if plan.travel else ''), [a + 1, b + 1])
            if not f['air'] and not g['air'] and f['touch'] and g['touch'] and not set(f['touch']) & set(g['touch']):
                warn(b + 1, 'swap', f"{a + 1}→{b + 1}번: 함께 디딘 부위 없이 디딤이 바뀜. 사이에 공중(air)이나 두 발 디딤이 필요할 수 있음")
        m = margin(plan, 0.03)
        for k in range(n):
            f = F[k]
            if f['air'] or not f['touch']:
                continue
            xs = np.concatenate(list(f['touch'].values()))
            lo, hi, c = xs.min(), xs.max(), f['centre'][0]
            side = 1 if c > hi + m else -1 if c < lo - m else 0
            if not side:
                continue
            nxt = k + 1 if k + 1 < n else (0 if loop else None)
            if nxt is None:
                warn(k + 1, 'weight', f"{k + 1}번(마지막): 몸의 중심({c:.0f}열)이 디딘 곳({lo}~{hi}열) 밖에서 끝남. 넘어지는 동작이 아니면 받쳐 줄 발이 필요")
                continue
            g = F[nxt]
            ok = g['air'] or (side * (g['centre'][0] - c) > 0.5)
            for xs2 in g['touch'].values():
                ok = ok or (side > 0 and xs2.max() > hi) or (side < 0 and xs2.min() < lo)
            if not ok:
                fail(k + 1, 'weight', f"{k + 1}번: 몸의 중심({c:.0f}열)이 디딘 곳({lo}~{hi}열) {'앞' if side > 0 else '뒤'}로 {abs(c - (hi if side > 0 else lo)):.0f}칸 벗어났는데 {nxt + 1}번에서 받쳐 주는 발도, 계속 넘어지는 움직임도 없음", [k + 1, nxt + 1])
        runs, cur = [], []
        for k in range(n):
            if F[k]['air']:
                cur.append(k)
            elif cur:
                runs.append(cur); cur = []
        if cur:
            runs.append(cur)
        for run in runs:
            if len(run) >= 3:
                c = np.array([F[k]['centre'] for k in run])
                dd = np.diff(c, 2, axis=0)
                if (dd[:, 1] <= 0).any() or np.ptp(dd[:, 1]) > TOL['arc'] or np.abs(dd[:, 0]).max() > TOL['arc']:
                    fail(run[0] + 1, 'arc', f"{run[0] + 1}~{run[-1] + 1}번(공중): 중심이 포물선이 아님 (세로 가속 {', '.join(f'{v:+.1f}' for v in dd[:, 1])}, 가로 가속 {', '.join(f'{v:+.1f}' for v in dd[:, 0])}). 일정하게 떨어지고 옆 속도는 그대로", [k + 1 for k in run])
            for edge in (run[0] - 1, run[-1] + 1):
                if 0 <= edge < n and not F[edge]['air'] and F[edge]['top'] <= plan.stand_top:
                    warn(edge + 1, 'crouch', f"{edge + 1}번: 뛰기 직전·착지 직후인데 웅크림이 없음(맨 위 {F[edge]['top']}행, 선 자세 {plan.stand_top}행)")
    for a, b in pairs:
        f, g = F[a], F[b]
        names = [x for x in f['layers'] if x in g['layers']]
        for i, x in enumerate(names):
            for y in names[i + 1:]:
                if (f['layers'][x] & f['layers'][y]).sum() >= 3 and (g['layers'][x] & g['layers'][y]).sum() >= 3 \
                        and (f['z'][x] < f['z'][y]) != (g['z'][x] < g['z'][y]):
                    warn(b + 1, 'order', f"{a + 1}→{b + 1}번: 겹친 {wa(ko(x))} {ko(y)}의 앞뒤가 바뀜. 팔이 몸 뒤로 돌아가는 것처럼 의도한 것인지 확인")
        # an IK limb turns a degree or two whenever its end moves: it cannot keep its angle, so it is no twitch
        solved = {b for c in set(f['gaps']) | set(g['gaps']) for b in plan.rig['ik'][c]['bones']}
        for x in names:
            turn = abs(((g['xform'][x][0] - f['xform'][x][0] + 180) % 360) - 180)
            if not 0.05 < turn < 3 or bone_of[x] in solved:
                continue
            d = (g['xform'][x][1] - f['xform'][x][1]).astype(int)
            moved = pc.shifted(f['paint'][x], int(d[0]), int(d[1]))
            both = (moved[..., 3] > 0) | (g['paint'][x][..., 3] > 0)
            share = float(((moved != g['paint'][x]).any(-1) & both).sum() / max(1, both.sum()))
            if share > 0.05:
                twitch.setdefault(x, []).append((b + 1, a + 1, turn, share))
        for x in names:
            full_g = int(g['layers'][x].sum())
            shown_g = int((g['owner'] == g['names'].index(x)).sum())
            shown_f = int((f['owner'] == f['names'].index(x)).sum())
            if full_g >= 30 and shown_g < 0.15 * full_g and shown_f >= 0.5 * int(f['layers'][x].sum()):
                warn(b + 1, 'vanish', f"{b + 1}번: {ga(ko(x))} 거의 다 가려져 사라짐({shown_g}/{full_g}칸 보임, {a + 1}번은 {shown_f}칸). 몸 뒤로 가도 일부(팔꿈치·주먹)는 윤곽 밖으로 보이게")
        if np.array_equal(f['img'], g['img']):
            pass
        for x, (share, bgr) in ends_read(plan, g).items():
            if share < 0.5 or bgr < 0.6:
                unread.setdefault(x, []).append((b + 1, share, bgr))
        if np.array_equal(f['img'], g['img']):
            warn(b + 1, 'still', f"{a + 1}→{b + 1}번: 두 프레임이 완전히 같음(모든 부위 정지). 유지라면 한 프레임의 시간을 늘리는 편이 낫다")
        for x in names:
            if f['layers'][x].any() and g['layers'][x].any() and not (f['layers'][x] & g['layers'][x]).any():
                warn(b + 1, 'continuity', f"{a + 1}→{b + 1}번: {ga(ko(x))} 이웃 프레임과 한 칸도 겹치지 않음. 너무 빨라 끊겨 보일 수 있음")
    if twitch:
        warns.append(grouped('twitch', twitch, lambda k, j, turn, share: f"{j}→{k}번 {turn:.1f}도·{share:.0%}",
                             "3도 미만으로 도는데 무늬가 5% 넘게 달라짐(각도·바뀐 무늬). 눈에는 회전이 아니라 일렁임으로 보임 → 각도를 그대로 두고 옮기기만"))
    if unread:
        warns.append(grouped('end', unread, lambda k, share, bgr: f"{k}번 {share:.0%}·{bgr:.0%}",
                             "끝(주먹·손·발)이 덜 보이거나(앞 숫자: 보이는 양, 50% 미만) 윤곽이 배경에 덜 닿음(뒤 숫자, 60% 미만). 다른 부위에 붙거나 숨어 끝이 안 읽힘"))
    if plan.ground is not None:
        ground_k = [k for k in range(n) if not F[k]['air']]
        v = {k: F[k + 1]['centre'][0] - F[k]['centre'][0] for k in range(n - 1)}
        for k in range(1, n - 1):
            if k in v and k - 1 in v and k in ground_k and abs(v[k] - v[k - 1]) > margin(plan, 0.1):
                warn(k + 1, 'inertia', f"{k + 1}번: 몸 중심의 가로 속도가 {v[k - 1]:+.1f} → {v[k]:+.1f}칸으로 갑자기 바뀜(키의 10% = {margin(plan, 0.1):.0f}칸 넘음)")
    slot = {sl['name']: i for i, sl in enumerate(plan.rig['slots'])}
    for root in [x for x, up in plan.hangs.items() if up is None]:
        for top, parts in limb_chains(plan).items():
            for k, f in enumerate(F):
                if f['turn'] or root not in f['z']:
                    continue
                swapped = [x for x in parts if x in f['z'] and (f['layers'][x] & f['layers'][root]).sum() >= 3
                           and (f['z'][x] > f['z'][root]) != (slot[x] > slot[root])]
                if swapped:
                    was = '앞' if slot[swapped[0]] > slot[root] else '뒤'
                    fail(k + 1, 'side', f"{k + 1}번: {', '.join(ko(x) for x in swapped)} — 등록 자세에서는 {ko(root)} {was}에 그려지는데 "
                                        f"여기서는 {'뒤' if was == '앞' else '앞'}. 몸을 돌리지 않으면 팔다리가 몸을 통과한 것(몸 구조). "
                                        f"몸을 돌리는 프레임이면 그 자세에 \"turn\": true")
    rest = {top: seen[0][1:] for top, seen in limbs_seen(plan, [plan.setup]).items()}
    hidden = {}
    for top, seen in limbs_seen(plan).items():
        r_share, r_end = rest[top]
        low = [k for k, share, end in seen if share < MIN['limb'] * r_share or end < MIN['limb'] * r_end]
        for k, share, end in seen:
            if k not in low:
                continue
            around = [(k - 1) % n if loop or k > 0 else None, (k + 1) % n if loop or k < n - 1 else None]
            if not all(j is not None and j not in low for j in around):   # one frame between readable ones: a crossing
                hidden.setdefault(top, []).append((k + 1, share, end, share < MIN['limb'] * r_share, end < MIN['limb'] * r_end))
    if hidden:
        def shown(k, share, end, few, end_few):
            return f"{k}번 " + '·'.join([f"{share:.0%}"] * few + [f"끝 {end:.0%}"] * end_few)

        def label(top):
            r_share, r_end = rest[top]
            return f"{limb_name(top)}(등록 자세 {r_share:.0%}, 끝 {r_end:.0%})"
        warns.append(grouped('limb', hidden, shown, "등록 자세에서 보이던 양의 절반 미만으로 보이는 팔다리·끝(주먹·손·발). "
                             "여러 프레임 숨으면 팔다리가 사라졌다가 다시 나타나 보일 수 있음. 그 프레임을 보고 판단", label))
    if hit:
        h, chain = hit['frame'] - 1, hit['chain']
        speed = [float(np.linalg.norm(F[k]['ends'][chain] - F[k - 1]['ends'][chain])) for k in range(1, h + 1)]
        if speed and speed[-1] < max(speed):
            warn(h + 1, 'hit', f"{h + 1}번(맞는 순간): {chain} 끝이 들어오는 속도 {speed[-1]:.0f}칸이 그 전 최고 {max(speed):.0f}칸보다 느림. 맞기 직전에 가장 빠르게")
    if loop and n > 2:
        step = [float(np.linalg.norm(F[(k + 1) % n]['centre'] - F[k]['centre'])) for k in range(n)]
        mean = float(np.mean(step[:-1]))
        if np.array_equal(F[-1]['img'], F[0]['img']):
            fail(n, 'loop', f"{n}번이 1번과 같음. 반복하면 같은 그림이 두 번 나와 멈칫함", [n, 1])
        elif mean > 1 and not 0.5 * mean <= step[-1] <= 2 * mean:
            warn(n, 'loop', f"{n}→1번 이음매에서 몸이 {step[-1]:.1f}칸 움직임(다른 프레임 평균 {mean:.1f}칸). 반복이 튀거나 멈칫함")
    return fails, warns


def seen(f, name, rows):
    full = int(f['layers'][name].sum()) if name in f['layers'] else 0
    n = rows.get(name, {}).get('n', 0)
    return n >= max(MIN['seen_cells'], MIN['seen_share'] * full)


def edge_aware(f, frame, rows, line):
    """Per part, at its measured offset: colour match where a visible edge cell drawn in the outline colour counts as
    kept (a newly exposed edge gets a line), and the match of the inner cells alone (a turned part may redraw only its
    edge). An outline cell of the posed picture drawn in the part's colour is kept too: the 외곽선 기준 thins a doubled
    line or a joint seam that way (2026-11-24), which is no repainting."""
    H, W = frame.shape[:2]
    for i, n in enumerate(f['names']):
        r = rows.get(n)
        if not r:
            continue
        vis = f['owner'] == i
        p = np.pad(vis, 1)
        inner = vis & p[:-2, 1:-1] & p[2:, 1:-1] & p[1:-1, :-2] & p[1:-1, 2:]
        ys, xs = np.nonzero(vis)
        Y, X = ys + r['dy'], xs + r['dx']
        ok = (Y >= 0) & (Y < H) & (X >= 0) & (X < W)
        got = np.zeros((len(ys), 4), np.uint8)
        got[ok] = frame[Y[ok], X[ok]]
        same = (got == f['img'][ys, xs]).all(1) & (got[:, 3] > 0)
        same |= (f['img'][ys, xs, :3] == line).all(1) & (got[:, 3] > 0) & ~(got[:, :3] == line).all(1)
        lined = ~inner[ys, xs] & (got[:, :3] == line).all(1) & (got[:, 3] > 0)
        r['keep'] = round(float((same | lined).mean()), 3)
        ins = inner[ys, xs]
        r['inner_n'] = int(ins.sum())
        r['inner'] = round(float(same[ins].mean()), 3) if ins.any() else None


def carried(f, e, a, b, rows, prev_rows):
    """For parts turned by under 3 degrees from a neighbour frame (before or after): how much of the inner cells
    equal that neighbour's drawn part moved by the plan (the texture carried over instead of re-rotated); the best
    neighbour counts."""
    H, W = a.shape[:2]
    for i, n in enumerate(f['names']):
        r, q = rows.get(n), prev_rows.get(n)
        if not r or not q or n not in f['xform'] or n not in e['xform']:
            continue
        turn = abs(((f['xform'][n][0] - e['xform'][n][0] + 180) % 360) - 180)
        if not 0.05 < turn < 3:
            continue
        vis = f['owner'] == i
        p = np.pad(vis, 1)
        inner = vis & p[:-2, 1:-1] & p[2:, 1:-1] & p[1:-1, :-2] & p[1:-1, 2:]
        ys, xs = np.nonzero(inner)
        d = (f['xform'][n][1] - e['xform'][n][1]).astype(int)
        Y, X = ys + r['dy'], xs + r['dx']
        Y0, X0 = ys - d[1] + q['dy'], xs - d[0] + q['dx']
        ok = (Y >= 0) & (Y < H) & (X >= 0) & (X < W) & (Y0 >= 0) & (Y0 < H) & (X0 >= 0) & (X0 < W)
        if ok.sum():
            same = (a[Y[ok], X[ok]] == b[Y0[ok], X0[ok]]).all(-1) & (a[Y[ok], X[ok], 3] > 0)
            r['carried'] = max(r.get('carried', 0), round(float(same.mean()), 3))


def drawn_shimmer(plan, frames, rows, a, b):
    """Cells the drawing changed between frames a and b where the plan, moved part by part, did not change."""
    f, g = plan.frames[a], plan.frames[b]
    H, W = frames[a].shape[:2]
    total = 0
    for i, n in enumerate(f['names']):
        r, q = rows[a].get(n), rows[b].get(n)
        if not r or not q or n not in f['xform'] or n not in g['xform']:
            continue
        ys, xs = np.nonzero(f['owner'] == i)
        d = (g['xform'][n][1] - f['xform'][n][1]).astype(int)
        Y2, X2 = ys + d[1], xs + d[0]
        ok = (Y2 >= 0) & (Y2 < H) & (X2 >= 0) & (X2 < W)
        ys, xs, Y2, X2 = ys[ok], xs[ok], Y2[ok], X2[ok]
        still = (f['img'][ys, xs] == g['img'][Y2, X2]).all(-1) & (g['owner'][Y2, X2] == i)
        Ya, Xa, Yb, Xb = ys + r['dy'], xs + r['dx'], Y2 + q['dy'], X2 + q['dx']
        ok = still & (Ya >= 0) & (Ya < H) & (Xa >= 0) & (Xa < W) & (Yb >= 0) & (Yb < H) & (Xb >= 0) & (Xb < W)
        total += int((frames[a][Ya[ok], Xa[ok]] != frames[b][Yb[ok], Xb[ok]]).any(-1).sum())
    return total


def measure_frame(plan, f, frame, line, *, landmarks=None):
    rows = pc.measure(frame, f['img'], f['owner'], f['names'], f['angles'], line=line, landmarks=landmarks)
    edge_aware(f, frame, rows, line)
    for n, r in rows.items():
        r['seen'] = seen(f, n, rows)
    for n, r in rows.items():
        up = plan.hangs.get(n)
        while up and not rows.get(up, {}).get('seen'):
            up = plan.hangs.get(up)
        r['joint'] = up
        r['rel'] = [r['dx'] - rows[up]['dx'], r['dy'] - rows[up]['dy']] if up else [0, 0]
    return rows


PROFILES = {
    # repaint: the frames started from the posed picture and keep its cells (comparing-and-painting)
    'repaint': {'placement': 0, 'joints': 0, 'jitter': 0, 'cells': True, 'clean': 'fail', 'trust': 0.0},
    # generated: a picture model redrew every frame; only what the eye reads as physics or identity is checked
    # (outline defects are warnings: a redrawn picture has its own line style; jitter only on parts it matched well)
    'generated': {'placement': 1, 'joints': None, 'jitter': 1, 'cells': False, 'clean': 'warn', 'trust': 0.4},
}


def built_reference(plan, data_dir, palette_file):
    """The plan with each frame's picture replaced by the part rig as built (partrig data folder: the variants each
    frame really uses, at their positions and front-back order), so cell rules compare a drawing with the shape it
    was drawn on, not with a re-rotation the rig never uses. Contacts, ground and bone transforms stay the plan's."""
    import copy
    data_dir = Path(data_dir)
    P = json.loads((data_dir / 'parts/parts.json').read_text(encoding='utf-8'))
    names_hex = {}
    for line in Path(palette_file).read_text(encoding='utf-8').splitlines():
        bits = line.split()
        if len(bits) == 4 and all(b.isdigit() for b in bits[:3]):
            names_hex[bits[3]] = '#%02x%02x%02x' % tuple(int(b) for b in bits[:3])
    colour = {sym: (None if name == 'transparent' else tuple(bytes.fromhex(names_hex[name][1:])))
              for sym, name in P['symbols'].items()}
    layer = {L['part']: L['layer'] for L in P['layers']}
    motion = json.loads((data_dir / 'motions' / f"{P['base_tag']}.json").read_text(encoding='utf-8'))
    tiles = {}
    out = copy.copy(plan)
    out.frames = []
    H, W = plan.frames[0]['img'].shape[:2]
    for f, mf in zip(plan.frames, motion['frames']):
        img, owner = np.zeros((H, W, 4), np.uint8), np.full((H, W), -1)
        layers, angles = {}, {}
        for q in sorted(mf['parts'], key=lambda q: (layer[q['part']] + q.get('z', 0), q.get('z', 0))):
            key = (q['part'], q['variant'])
            if key not in tiles:
                rows = json.loads((data_dir / 'parts' / f'{key[0]}.{key[1]}.json').read_text(encoding='utf-8'))['rows']
                tiles[key] = rows
            m = np.zeros((H, W), bool)
            for y, row in enumerate(tiles[key]):
                for x, ch in enumerate(row):
                    c = colour.get(ch)
                    X, Y = q['pos'][0] + x, q['pos'][1] + y
                    if c is None or not (0 <= X < W and 0 <= Y < H):
                        continue
                    img[Y, X] = (*c, 255)
                    owner[Y, X] = f['names'].index(q['part'])
                    m[Y, X] = True
            layers[q['part']] = m
            v = q['variant']
            angles[q['part']] = 0.0 if v == 'base' else (1 if v[0] == 'p' else -1) * float(v[1:].replace('_', '.'))
        g = dict(f)
        on = img[..., 3] > 0
        g.update(img=img, owner=owner, layers=layers, angles=angles, top=rows_of(on)[0])
        out.frames.append(g)
    return out


# Outline defects counted against the original; a part-rig frame is held to the 외곽선 기준 instead (outline_rules.py).
OUTLINE_COUNTS = {'clumps', 'stairs', 'thick', 'open'}


def check_drawn(plan, frames, keep, palette, original, line, profile='repaint', outline_counts=True, *, landmarks=None):
    P = PROFILES[profile]
    fails, warns, record = [], [], []
    base = {k: size(v) for k, v in defects(original, line).items()}
    prev = None
    allrows = [measure_frame(plan, f, a, line, landmarks=landmarks) for f, a in zip(plan.frames, frames)]
    n_fr = len(frames)
    for k in range(n_fr):
        for j in (k - 1, k + 1):
            if 0 <= j < n_fr:
                carried(plan.frames[k], plan.frames[j], frames[k], frames[j], allrows[k], allrows[j])
    for k, (f, a) in enumerate(zip(plan.frames, frames), 1):
        rows = allrows[k - 1]
        on = a[..., 3] > 0
        top, bottom = rows_of(on)
        anchors = [n for n in f['touch'] if rows.get(n, {}).get('seen')]
        if not anchors:
            big = max((n for n in rows if rows[n]['seen']), key=lambda n: rows[n]['n'], default=None)
            anchors = [big] if big else []
        shift = [int(round(float(np.median([rows[n][d] for n in anchors])))) for d in ('dx', 'dy')] if anchors else [0, 0]
        plan_on = pc.shifted(f['img'][..., 3] > 0, shift[0], shift[1], False)
        outside = int((on & ~grow1(plan_on)).sum())
        found = defects(a, line, plan_on)
        rec = {'frame': k, 'parts': rows, 'top': top, 'bottom': bottom, 'planTop': f['top'], 'shift': shift,
               'anchors': anchors, 'outside': outside,
               'defects': {k: size(v) for k, v in found.items()},
               'planDefects': {k: size(v) for k, v in defects(f['img'], line, f['img'][..., 3] > 0).items()},
               'keep': {c: [count(a, c), min(count(f['img'], c), count(original, c))] for c in keep},
               'innerLine': inner_line(a, line), 'refInnerLine': inner_line(f['img'], line),
               'offPalette': sorted(hexes(a) - palette)}
        record.append(rec)

        def fail(rule, text):
            fails.append({'frame': k, 'rule': rule, 'text': f'{k}번: {text}'})

        if anchors and max(abs(shift[0]), abs(shift[1])) > P['placement']:
            where = ' · '.join(t for t in (f"{'오른쪽' if shift[0] > 0 else '왼쪽'} {abs(shift[0])}칸" if shift[0] else '',
                                          f"{'아래' if shift[1] > 0 else '위'} {abs(shift[1])}칸" if shift[1] else '') if t)
            what = '디딘 ' + ', '.join(ko(n) for n in anchors) if f['touch'] else ko(anchors[0])
            fail('placement', f"{ga(what)} 계획보다 {where}. 그림 전체를 계획 자리로")
        if plan.ground is not None and not f['air'] and bottom != plan.ground:
            fail('ground', f"가장 낮은 칸이 {bottom}행 (바닥 {plan.ground}행)")
        if top is not None and abs(top - (f['top'] + shift[1])) > TOL['height']:
            d = top - (f['top'] + shift[1])
            fail('height', f"키가 계획보다 {abs(d)}칸 {'작음' if d > 0 else '큼'} (맨 위 {top}행, 계획 {f['top'] + shift[1]}행). 부위 길이를 자세 그림대로")
        if P['cells'] and outside > MAX['outside']:
            fail('shape', f"계획 실루엣에서 1칸 넘게 벗어난 칸 {outside}개 (허용 {MAX['outside']})")
        for n, r in rows.items():
            if not r['seen']:
                continue
            off = max(abs(r['rel'][0]), abs(r['rel'][1]))
            if P['joints'] is not None and r['joint'] and off > P['joints']:
                fail('joints', f"{ga(ko(n))} {wa(ko(r['joint']))} {off}칸 어긋남 (가로 {r['rel'][0]:+d}, 세로 {r['rel'][1]:+d})")
            if P['cells'] and r['cover'] < MIN['shape']:
                fail('shape', f"{ko(n)} 모양이 계획 칸의 {r['cover']:.0%}만 덮음")
            if P['cells'] and abs(r['deg']) < 1 and r['keep'] < MIN['rigid']:
                fail('rigid', f"{eun(ko(n))} 돌지 않는 부위인데 원본 색과 {r['keep']:.0%}만 같음(가장자리를 외곽선으로 바꾼 칸은 같음으로 침) → 원본 칸 그대로")
            if P['cells'] and abs(r['deg']) >= 1 and r['inner_n'] >= MIN['inner_cells'] and r['inner'] < MIN['turned'] \
                    and r.get('carried', 0) < MIN['turned']:
                fail('turned', f"{eun(ko(n))} 돌린 부위인데 안쪽 칸({r['inner_n']}칸)이 자세 그림과 {r['inner']:.0%}만 같음 → 가장자리만 고치고 안쪽은 그대로")
            if P['cells'] and abs(r['deg']) >= 1 and r['inner_n'] < MIN['inner_cells'] and r['inner'] is not None and r['inner'] < MIN['turned']:
                warns.append({'frame': k, 'rule': 'turned', 'text': f"{k}번: {ko(n)}(안쪽 {r['inner_n']}칸, 작음){josa(ko(n), ('을', '를'))} 다시 칠함({r['inner']:.0%} 같음). 검증 담당이 승인"})
        for c, (got, want) in rec['keep'].items():
            if got < want:
                fail('keep', f"꼭 남길 색 {c}이 {got}칸 (계획·원본 중 작은 쪽 {want}칸)")
        if outline_counts and rec['innerLine'] > rec['refInnerLine'] + MAX['inner_line']:
            fail('clean', f"몸 안쪽 외곽선 색 칸이 {rec['refInnerLine']} → {rec['innerLine']}칸으로 늘어남(허용 +{MAX['inner_line']}). 틈을 선으로 두르거나 숫자를 맞추려 칠한 칸이 아닌지")
        if rec['offPalette']:
            fail('palette', f"팔레트 밖 색 {len(rec['offPalette'])}가지")
        if found['gaps']:
            warns.append({'frame': k, 'rule': 'gaps', 'text': f"{k}번: 계획에 있던 부위 사이 틈 {len(found['gaps'])}칸이 몸 안에 갇혀 배경이 비침 — 칸(x,y): " + ', '.join(f'({x},{y})' for y, x in found['gaps'][:6]) + ". 자세상 자연스러운지 검증 담당이 판단"})
        for name, (label, over) in DEFECTS.items():
            if not outline_counts and name in OUTLINE_COUNTS:
                continue
            got = rec['defects'][name]
            if got > base[name] + over:
                if P['clean'] == 'warn':
                    warns.append({'frame': k, 'rule': 'clean', 'text': f"{k}번: {label} {got}개 (원본 {base[name]})"})
                    continue
                where = '' if name == 'stray' else ' — 칸(x,y): ' + ', '.join(f'({x},{y})' for y, x in found[name][:8]) + (' …' if got > 8 else '')
                fail('clean', f"{label} {got}개 (원본 {base[name]}, 허용 {base[name] + over}){where}")
        if prev is not None:
            p_rows, p_shift = prev
            worst = None
            for n, r in rows.items():
                q = p_rows.get(n)
                if not r['seen'] or not q or not q['seen'] or min(r['match'], q['match']) < P['trust']:
                    continue
                j = max(abs((r['dx'] - shift[0]) - (q['dx'] - p_shift[0])), abs((r['dy'] - shift[1]) - (q['dy'] - p_shift[1])))
                if j > P['jitter'] and (worst is None or j > worst[1]):
                    worst = (n, j)
            if worst:
                fail('jitter', f"{k - 1}→{k}번 사이 {ga(ko(worst[0]))} 계획보다 {worst[1]}칸 더 움직임 (떨림)")
        prev = (rows, shift)
    area = [int((x[..., 3] > 0).sum()) for x in frames]
    plan_area = [int((f['img'][..., 3] > 0).sum()) for f in plan.frames]
    for k in range(1, n_fr):
        drawn_r, plan_r = area[k] / area[0], plan_area[k] / plan_area[0]
        record[k]['massRatio'] = [round(drawn_r, 3), round(plan_r, 3)]
        if abs(drawn_r - plan_r) > MAX['mass']:
            fails.append({'frame': k + 1, 'rule': 'mass', 'text': f"{k + 1}번: 몸집(칠한 칸)이 1번의 {drawn_r:.2f}배 (계획 {plan_r:.2f}배). 몸은 커지거나 줄지 않는다"})
    for i in range(n_fr):
        for j in range(i + 1, n_fr):
            if np.array_equal(plan.frames[i]['img'], plan.frames[j]['img']):
                diff = int((frames[i] != frames[j]).any(-1).sum())
                if diff:
                    fails.append({'frame': j + 1, 'rule': 'same', 'text': f"{i + 1}번과 {j + 1}번은 같은 자세인데 그림이 {diff}칸 다름. 같은 그림으로(이어지는 동작으로 넘어갈 때 튐)"})
    shimmer = []
    for a_ in range(n_fr - 1):
        c = drawn_shimmer(plan, frames, allrows, a_, a_ + 1)
        shimmer.append(c)
        if c > 30:
            warns.append({'frame': a_ + 2, 'rule': 'shimmer', 'text': f"{a_ + 1}→{a_ + 2}번: 계획상 그대로인 칸 중 그림만 바뀐 칸 {c}개. 가장자리 손질을 프레임마다 따로 하면 일렁임"})
    for r_ in record:
        r_['shimmerFromPrev'] = shimmer[r_['frame'] - 2] if r_['frame'] > 1 else None
    return fails, warns, record, base


def sheet(plan, frames, out):
    S, (W, H) = 4, plan.rig['canvas']
    rows = [[f['img'] for f in plan.frames]] + ([frames] if frames else [])
    if frames:
        diff = []
        for f, a in zip(plan.frames, frames):
            d = np.zeros_like(a)
            both = (a[..., 3] > 0) | (f['img'][..., 3] > 0)
            same = (a == f['img']).all(-1) & both
            d[both & ~same] = (220, 50, 50, 255)
            d[same] = (150, 150, 150, 255)
            diff.append(d)
        rows.append(diff)
    im = Image.new('RGBA', (len(plan.frames) * W * S, len(rows) * H * S), (232, 232, 232, 255))
    dr = ImageDraw.Draw(im)
    for j, row in enumerate(rows):
        for i, a in enumerate(row):
            x0, y0 = i * W * S, j * H * S
            im.alpha_composite(Image.fromarray(a).resize((W * S, H * S), Image.NEAREST), (x0, y0))
            f = plan.frames[i]
            dr.line([(x0, y0 + f['top'] * S), (x0 + 12, y0 + f['top'] * S)], fill=(60, 120, 200, 255), width=2)
            if plan.ground is None:
                continue
            gy = y0 + (plan.ground + 1) * S
            dr.line([(x0, gy), (x0 + W * S, gy)], fill=(60, 120, 200, 255), width=1)
            for xs in f['touch'].values():
                dr.line([(x0 + int(xs.min()) * S, gy + 2), (x0 + (int(xs.max()) + 1) * S, gy + 2)], fill=(200, 60, 40, 255), width=3)
    im.save(out / 'sheet.png')


def gif(frames, ms, out, scale=4):
    pics = []
    for a in frames:
        b = Image.new('RGBA', (a.shape[1], a.shape[0]), (232, 232, 232, 255))
        b.alpha_composite(Image.fromarray(a))
        pics.append(b.convert('RGB').resize((a.shape[1] * scale, a.shape[0] * scale), Image.NEAREST))
    pics[0].save(out / 'play.gif', save_all=True, append_images=pics[1:], duration=ms, loop=0)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--rig', required=True)
    ap.add_argument('--poses', required=True)
    ap.add_argument('--original', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--frames')
    ap.add_argument('--keep', default='')
    ap.add_argument('--ms', type=int, default=100)
    ap.add_argument('--loop', action='store_true')
    ap.add_argument('--fixed-frames', default='', help='app-approved frames whose transitions retain ground checks')
    ap.add_argument('--fixed-contact', type=json.loads, help='travel and loop from a previously reported fixed-pose conflict')
    ap.add_argument('--built', help='partrig data folder the frames were drawn on (compare cells with the rig as built)')
    ap.add_argument('--palette', help='the .gpl of that partrig character (with --built)')
    ap.add_argument('--profile', choices=sorted(PROFILES), default='repaint',
                    help='repaint: frames painted over the posed picture; generated: frames a picture model drew')
    ap.add_argument('--outline-standard', action='store_true',
                    help='leave the outline counts out: the caller holds the frames to the 외곽선 기준 (outline_rules.py)')
    a = ap.parse_args()
    data = json.loads(Path(a.poses).read_text(encoding='utf-8'))
    data['poses'] = sorted(data['poses'], key=lambda p: p['frame'])
    assert [p['frame'] for p in data['poses']] == list(range(1, len(data['poses']) + 1)), 'poses.json needs one entry per frame 1..N'
    loop = bool(data.get('loop', a.loop))
    plan = Plan(a.rig, data)
    ms = [p['ms'] or a.ms for p in plan.frames]
    palette = {c for c in plan.rig['symbols'].values() if c}
    line = tuple(bytes.fromhex(min(palette, key=lambda c: sum(bytes.fromhex(c[1:])))[1:]))
    keep = [c.strip().lower() for c in a.keep.split(',') if c.strip()]
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    fails, warns = check_plan(plan, loop, data.get('hit'))
    contact = {'travel': plan.travel, 'loop': loop}
    fixed_contact = a.fixed_contact or contact
    if a.fixed_frames and plan.rig['ground_y'] is not None and (plan.ground is None or fixed_contact != contact):
        fixed = {int(frame) for frame in a.fixed_frames.split(',')}
        grounded = Plan(a.rig, {**data, 'ground': None, 'travel': fixed_contact['travel']})
        ground_fails, _ = check_plan(grounded, fixed_contact['loop'], data.get('hit'))
        for issue in ground_fails:
            if issue['rule'] in ('contact', 'weight', 'arc') and fixed.issuperset(issue['transition']) and issue not in fails:
                fails.append(issue)
    warns += check_visible(plan, keep, rgba(a.original))   # an alert: hiding a feature for a moment can be right
    result = {'version': 1, 'frames': len(plan.frames), 'ground': plan.ground, 'travel': plan.travel, 'loop': loop,
              'standTop': plan.stand_top, 'height': plan.height, 'ms': ms,
              'plan': [{'frame': i + 1, 'note': f['note'], 'air': f['air'], 'top': f['top'],
                        'contacts': {n: [int(xs.min()), int(xs.max())] for n, xs in f['touch'].items()},
                        'centre': [round(float(v), 1) for v in f['centre']],
                        'reach': {c: round(g, 2) for c, g in f['gaps'].items()}} for i, f in enumerate(plan.frames)]}
    frames = None
    if a.frames:
        frames = [rgba(Path(a.frames) / f'frame-{i}.png') for i in range(len(plan.frames))]
        assert all(x.shape[:2] == plan.frames[0]['img'].shape[:2] for x in frames), 'frames must be on the rig canvas'
        ref = built_reference(plan, a.built, a.palette) if a.built else plan
        f2, w2, record, base = check_drawn(ref, frames, keep, palette, rgba(a.original), line, a.profile, not a.outline_standard)
        fails += f2
        warns += w2
        result['drawn'] = record
        result['originalQuality'] = base
    result['fails'], result['warnings'], result['pass'] = fails, warns, not fails
    (out / 'check.json').write_text(json.dumps(result, ensure_ascii=False, indent=1, default=lambda o: o.tolist() if hasattr(o, 'tolist') else str(o)), encoding='utf-8')
    lines = [f"# 검사 결과 v1: {'통과' if not fails else f'고칠 곳 {len(fails)}개'}", '']
    if fails:
        lines += ['## 고칠 곳 (꼭)', ''] + [f"- [{x['rule']}] {x['text']}" for x in fails] + ['']
    if warns:
        lines += ['## 볼 곳 (판단)', ''] + [f"- [{x['rule']}] {x['text']}" for x in warns] + ['']
    lines += ['## 프레임별 계획 (그릴 때 지킬 자리)', ''] + [
        f"- {p['frame']}번{' (공중)' if p['air'] else ''} · {ms[p['frame'] - 1]}ms: 맨 위 {p['top']}행, 바닥 닿는 곳 "
        + (', '.join(f'{ko(n)} {x0}~{x1}열' for n, (x0, x1) in p['contacts'].items()) or '없음') + (f" — {p['note']}" if p['note'] else '')
        for p in result['plan']]
    (out / 'feedback.md').write_text('\n'.join(lines) + '\n', encoding='utf-8')
    sheet(plan, frames, out)
    gif(frames or [f['img'] for f in plan.frames], ms, out)
    print(json.dumps({'pass': not fails, 'fails': len(fails), 'warnings': len(warns), 'out': str(out)}, ensure_ascii=False))
    sys.exit(0 if not fails else 1)


if __name__ == '__main__':
    main()
