"""2D bone rig for pixel-art sprites: parts on bones, a few key poses, eased in-betweens, RotSprite-style rotation.

  python3 tools/make/rig2d.py render <char_dir> [tag ...]   frames, previews and checks (JSON on stdout)
  python3 tools/make/rig2d.py build <char_dir>              <char>.aseprite (RGB, layers body + fx.<slot>) and strips

<char_dir>/rig.json
  char, canvas [w, h], ground_y, base (png the setup pose must equal), symbols {sym: "#rrggbb" | null}
  bones [{name, parent, pivot [x, y]}]  parents first; pivot = the joint pixel in the setup pose
  slots [{name, bone, part, fx?}]       draw order, back to front; part = default attachment (null = hidden)
  ik {chain: {bones [upper, lower], end [x, y], bend 1 | -1}}
      end = the setup pixel the lower bone must reach (ankle, wrist); bend 1 puts the middle joint on the
      +angle side of the upper->end line (a knee in front for a right-facing sprite), -1 behind (an elbow)
  Other keys are ignored: skeleton.json's bone radius and part, slot bones, rest {pivots, ends} (toward() turns the
  setup pose to them), and 05's tips and edits.
<char_dir>/parts/<part>.json  {at [x, y], rows [...]}  drawn where it sits in the setup pose
<char_dir>/anims/<tag>.json
  {tag, loop, length_ms, frames [{t, ms, note?}],
   keys [{t, curve ease|linear|step, rot {bone: deg}, world {bone: deg}, move {bone: [dx, dy]},
          ik {chain: [x, y]}, attach {slot: part | null}, order {slot: z}}]}
  Every key is a whole pose: a bone it does not name is at its setup angle. Degrees, + = counter-clockwise on
  screen, so a hanging limb swings forward for a right-facing sprite. rot/world/move/ik ease from a key to the
  next one (world and ik only where both keys name them); attach and order hold the earlier key's value.
  world sets a bone's screen angle (0 = as in the setup pose), e.g. to keep a foot flat. order: higher z is
  drawn later; slots without one keep z 0 and their rig order.
"""
import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image

import aseprite_io

sys.path.append(str(Path(__file__).resolve().parents[1]))
from _common.image_ops import connected_components, fill_holes

UP = 8  # RotSprite: three Scale2x passes, then nearest-neighbour rotation
_up = {}


def rgb(h):
    return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))


def load(d):
    _up.clear()   # upscaled parts are cached by name: a new load may hold other images under the same names
    rig = json.loads((d / "rig.json").read_text(encoding="utf-8"))
    raw = {f.stem: json.loads(f.read_text(encoding="utf-8")) for f in sorted((d / "parts").glob("*.json"))}
    try:
        parts = decode_parts(rig, raw)
    except ValueError as error:
        sys.exit(str(error))
    return rig, parts


def decode_parts(rig, raw):
    sym = {k: (None if v is None else rgb(v)) for k, v in rig["symbols"].items()}
    parts = {}
    for name, p in raw.items():
        rows = p["rows"]
        a = np.zeros((len(rows), max(map(len, rows)), 4), np.uint8)
        for y, r in enumerate(rows):
            for x, c in enumerate(r):
                if c not in sym:
                    raise ValueError(f"{name}.json row {y}: unknown symbol {c!r}")
                if sym[c]:
                    a[y, x] = (*sym[c], 255)
        parts[name] = {"at": p["at"], "img": a}
    names = {b["name"] for b in rig["bones"]}
    for s in rig["slots"]:
        if s["bone"] not in names or (s["part"] is not None and s["part"] not in parts):
            raise ValueError(f"slot {s['name']}: bone {s['bone']!r} or part {s['part']!r} missing")
    return parts


def rot(v, deg):
    """Counter-clockwise on screen (y grows down)."""
    c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
    return np.array([v[0] * c + v[1] * s, -v[0] * s + v[1] * c])


def ang(v):
    return math.degrees(math.atan2(-v[1], v[0]))


def scale2x(k):
    p = np.pad(k, 1)
    b, d, e, f, h = p[:-2, 1:-1], p[1:-1, :-2], p[1:-1, 1:-1], p[1:-1, 2:], p[2:, 1:-1]
    c = (b != h) & (d != f)
    out = np.empty((k.shape[0] * 2, k.shape[1] * 2), k.dtype)
    out[0::2, 0::2] = np.where(c & (d == b), d, e)
    out[0::2, 1::2] = np.where(c & (b == f), f, e)
    out[1::2, 0::2] = np.where(c & (d == h), d, e)
    out[1::2, 1::2] = np.where(c & (h == f), f, e)
    return out


def keyed(img):
    a = img.astype(np.int64)
    return np.where(img[..., 3] > 0, (a[..., 0] << 16 | a[..., 1] << 8 | a[..., 2]) + 1, 0)


def upscaled(name, img, cache=None):
    if cache is None:
        cache = _up
    if name not in cache:
        k = keyed(img)
        for _ in range(3):
            k = scale2x(k)
        cache[name] = k
    return cache[name]


def lerp(a, b, u):
    return a + (b - a) * u


def sample(anim, t):
    """The pose at time t: {rot, world, move, ik, attach, order}."""
    keys = anim["keys"]
    i = max(j for j, k in enumerate(keys) if k["t"] <= t) if t >= keys[0]["t"] else 0
    a = keys[i]
    if i + 1 < len(keys):
        b, tb = keys[i + 1], keys[i + 1]["t"]
    elif anim.get("loop"):
        b, tb = keys[0], anim["length_ms"] + keys[0]["t"]
    else:
        b, tb = a, a["t"] + 1
    u = min(1.0, max(0.0, (t - a["t"]) / max(1e-9, tb - a["t"])))
    curve = a.get("curve", "ease")
    u = 0.0 if curve == "step" else u * u * (3 - 2 * u) if curve == "ease" else u
    out = {"attach": a.get("attach", {}), "order": a.get("order", {})}
    for ch, zero in (("rot", 0.0), ("move", [0, 0])):
        ka, kb = a.get(ch, {}), b.get(ch, {})
        out[ch] = {n: lerp(np.array(ka.get(n, zero), float), np.array(kb.get(n, zero), float), u) for n in {*ka, *kb}}
    for ch in ("world", "ik"):
        ka, kb = a.get(ch, {}), b.get(ch, {})
        out[ch] = {n: lerp(np.array(ka[n], float), np.array(kb.get(n, ka[n]), float), u) for n in ka}
    return out


def solve(rig, p):
    """World angle and float pivot for every bone."""
    bones = {b["name"]: b for b in rig["bones"]}
    ik_of = {c["bones"][0]: (n, c) for n, c in rig.get("ik", {}).items() if n in p["ik"]}
    forced = {}
    W = {}
    for b in rig["bones"]:
        n, sp = b["name"], np.array(b["pivot"], float)
        mv = p["move"].get(n, np.zeros(2))
        if b["parent"] is None:
            pw, aw = sp + mv, 0.0
        else:
            pa, ppw = W[b["parent"]]
            pw, aw = ppw + rot(sp - np.array(bones[b["parent"]]["pivot"], float), pa) + mv, pa
        aw = forced.get(n, aw + float(p["rot"].get(n, 0.0)))
        if n in p["world"]:
            aw = float(p["world"][n])
        if n in ik_of:
            chain, c = ik_of[n]
            mid, end = np.array(bones[c["bones"][1]]["pivot"], float), np.array(c["end"], float)
            l1, l2 = np.linalg.norm(mid - sp), np.linalg.norm(end - mid)
            d = p["ik"][chain] - pw
            dist = min(l1 + l2 - 1e-6, max(abs(l1 - l2) + 1e-6, np.linalg.norm(d)))
            cos_a = (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist)
            upper = ang(d) + c.get("bend", 1) * math.degrees(math.acos(max(-1.0, min(1.0, cos_a))))
            knee = pw + l1 * np.array([math.cos(math.radians(upper)), -math.sin(math.radians(upper))])
            reach = pw + dist * d / max(1e-9, np.linalg.norm(d))
            aw = upper - ang(mid - sp)
            forced[c["bones"][1]] = ang(reach - knee) - ang(end - mid)
        W[n] = (aw, pw)
    return W


def draw(canvas, name, part, sp, pw, deg, cache=None, *, bottom_rows=None):
    """Paint part (setup position) moved so its bone pivot sp lands on pw (rounded) and turned by deg."""
    img, (ax, ay) = part["img"], part["at"]
    h, w = img.shape[:2]
    pivot_y = pw[1]
    pw = np.round(pw)
    H, W = canvas.shape[:2]
    clipped = 0
    if abs(((deg + 180) % 360) - 180) < 1e-6:
        dx, dy = int(pw[0] - sp[0]), int(pw[1] - sp[1])
        ys, xs = np.nonzero(img[..., 3])
        X, Y = xs + ax + dx, ys + ay + dy
        if bottom_rows is not None and Y.size:
            bottom_rows.append((int(Y.max()), float(pw[1] - pivot_y)))
        ok = (X >= 0) & (X < W) & (Y >= 0) & (Y < H)
        canvas[Y[ok], X[ok]] = img[ys[ok], xs[ok]]
        return int((~ok).sum())
    k = upscaled(name, img, cache)
    corners = [np.array([ax + x, ay + y], float) for x in (0, w) for y in (0, h)]
    cw = [pw + rot(c - sp, deg) for c in corners]
    x0, y0 = (int(math.floor(min(c[i] for c in cw))) - 1 for i in (0, 1))
    x1, y1 = (int(math.ceil(max(c[i] for c in cw))) + 1 for i in (0, 1))
    gy, gx = np.mgrid[y0:y1, x0:x1]
    c, s = math.cos(math.radians(-deg)), math.sin(math.radians(-deg))
    rx, ry = gx + 0.5 - (pw[0] + 0.5), gy + 0.5 - (pw[1] + 0.5)
    lx = (sp[0] + 0.5 + rx * c + ry * s) - ax
    ly = (sp[1] + 0.5 - rx * s + ry * c) - ay
    ux, uy = np.floor(lx * UP).astype(int), np.floor(ly * UP).astype(int)
    inside = (ux >= 0) & (ux < w * UP) & (uy >= 0) & (uy < h * UP)
    val = np.zeros(gx.shape, np.int64)
    val[inside] = k[uy[inside], ux[inside]]
    hit = val > 0
    if bottom_rows is not None:
        rows = gy[hit]
        if rows.size:
            bottom_rows.append((int(rows.max()), float(pw[1] - pivot_y)))
    ok = hit & (gx >= 0) & (gx < W) & (gy >= 0) & (gy < H)
    v = val[ok] - 1
    canvas[gy[ok], gx[ok]] = np.stack([v >> 16 & 255, v >> 8 & 255, v & 255, np.full_like(v, 255)], -1)
    return int((hit & ~ok).sum())


def compose(rig, parts, p, *, world=None, cache=None, bottom_rows=None):
    """(body, {fx slot: image}, clipped px), optionally recording body bottoms before clipping."""
    Wd, Hd = rig["canvas"]
    W = solve(rig, p) if world is None else world
    bones = {b["name"]: b for b in rig["bones"]}
    body, fx, clipped = np.zeros((Hd, Wd, 4), np.uint8), {}, 0
    order = sorted(enumerate(rig["slots"]), key=lambda e: (p["order"].get(e[1]["name"], 0), e[0]))
    for _, s in order:
        name = p["attach"].get(s["name"], s["part"])
        if name is None:
            continue
        if name not in parts:
            sys.exit(f"attach {s['name']}: no part {name!r}")
        target = body
        if s.get("fx"):
            target = fx.setdefault(s["name"], np.zeros((Hd, Wd, 4), np.uint8))
        deg, pw = W[s["bone"]]
        clipped += draw(target, name, parts[name], np.array(bones[s["bone"]]["pivot"], float), pw, deg, cache,
                        bottom_rows=bottom_rows if target is body else None)
    return body, fx, clipped


REACH_TOLERANCE = 0.5

SETUP = {"rot": {}, "world": {}, "move": {}, "ik": {}, "attach": {}, "order": {}}


def pose_channels(pose):
    """Read an individual plan pose using the same defaults as the animation sampler."""
    key = {k: pose[k] for k in SETUP if k in pose}
    return sample({"keys": [{"t": 0, **key}]}, 0)


def ik_ends(rig, world):
    pivots = {b["name"]: b["pivot"] for b in rig["bones"]}
    ends = {}
    for chain, c in rig.get("ik", {}).items():
        lower = c["bones"][1]
        deg, at = world[lower]
        ends[chain] = at + rot(np.subtract(c["end"], pivots[lower], dtype=float), deg)
    return ends


def heading(rig, pivots, ends, name):
    """Screen vector from a bone's joint to its IK end (a lower bone) or its first child's joint; None if 0 px long."""
    end = next((ends[k] for k, c in rig.get("ik", {}).items() if c["bones"][1] == name and k in ends), None)
    if end is None:
        end = next((pivots[b["name"]] for b in rig["bones"] if b["parent"] == name and b["name"] in pivots), None)
    if end is None or name not in pivots:
        return None
    v = np.subtract(end, pivots[name], dtype=float)
    return v if v.any() else None


def toward(rig, pivots, ends):
    """The pose that turns each bone from the setup pose to the way it points in other joints {bone: [x, y]},
    {ik chain: [x, y]} (skeleton.json "rest"), lengths kept: world angles. A bone with no child and no IK end (head,
    foot, weapon) keeps its screen angle; one that points nowhere (a girdle, 0 px long from the side) turns with its
    parent."""
    setup = {b["name"]: b["pivot"] for b in rig["bones"]}
    setup_ends = {k: c["end"] for k, c in rig.get("ik", {}).items()}
    lower = {c["bones"][1] for c in rig.get("ik", {}).values()}
    parents = {b["parent"] for b in rig["bones"]}
    world = {}
    for b in rig["bones"]:
        n = b["name"]
        a, z = heading(rig, setup, setup_ends, n), heading(rig, pivots, ends, n)
        if a is not None and z is not None:
            world[n] = ang(z) - ang(a)
        elif n not in parents and n not in lower:
            world[n] = 0.0
    return {**SETUP, "world": world}


def labels(mask):
    """8-connected component sizes and the count of enclosed transparent pixels."""
    sizes = sorted((len(piece) for piece in connected_components(mask, 8)), reverse=True)
    return sizes, int((fill_holes(mask) & ~mask).sum())


def stats(body):
    m = body[..., 3] > 0
    ys = np.nonzero(m.any(1))[0]
    sizes, holes = labels(m)
    return {"top": int(ys.min()), "bottom": int(ys.max()), "pieces": len(sizes), "small_pieces": sum(1 for s in sizes if s < 6),
            "holes": holes, "px": int(m.sum())}


def sheet(frames, path, scale, bg=(232, 232, 232, 255)):
    """Frames side by side, cropped to their shared bbox (+4 px)."""
    m = np.zeros(frames[0].shape[:2], bool)
    for f in frames:
        m |= f[..., 3] > 0
    ys, xs = np.nonzero(m)
    y0, y1, x0, x1 = max(0, ys.min() - 4), ys.max() + 5, max(0, xs.min() - 4), xs.max() + 5
    tiles = [Image.fromarray(np.ascontiguousarray(f[y0:y1, x0:x1])) for f in frames]
    tw, th = tiles[0].size
    out = Image.new("RGBA", (tw * scale * len(tiles) + 2 * (len(tiles) - 1), th * scale), bg)
    for i, t in enumerate(tiles):
        out.alpha_composite(t.resize((tw * scale, th * scale), Image.NEAREST), (i * (tw * scale + 2), 0))
    out.save(path)
    return (x0, y0, x1, y1)


def onion(frames, path, scale):
    m = np.zeros(frames[0].shape[:2], bool)
    for f in frames:
        m |= f[..., 3] > 0
    ys, xs = np.nonzero(m)
    y0, y1, x0, x1 = max(0, ys.min() - 4), ys.max() + 5, max(0, xs.min() - 4), xs.max() + 5
    acc = Image.new("RGBA", (x1 - x0, y1 - y0), (255, 255, 255, 255))
    for f in frames:
        t = f[y0:y1, x0:x1].copy()
        t[..., 3] = (t[..., 3] > 0) * 70
        acc.alpha_composite(Image.fromarray(t))
    acc.resize(((x1 - x0) * scale, (y1 - y0) * scale), Image.NEAREST).save(path)


def flat(body, fx):
    out = Image.fromarray(body)
    for f in fx.values():
        out.alpha_composite(Image.fromarray(f))
    return np.array(out)


def render(d, tags):
    rig, parts = load(d)
    out = d / "build"
    out.mkdir(exist_ok=True)
    report = {"setup": {}, "tags": {}}
    body, fx, clipped = compose(rig, parts, SETUP)
    base0 = stats(body)
    report["setup"] = {**base0, "clipped": clipped}
    if rig.get("base"):
        base = np.array(Image.open(d / rig["base"]).convert("RGBA"))
        a, b = base[..., 3] > 0, body[..., 3] > 0
        both = a & b
        report["setup"]["iou"] = round(float(both.sum() / max(1, (a | b).sum())), 6)
        report["setup"]["rgb_diff_px"] = int((base[both, :3] != body[both, :3]).any(-1).sum())
    Image.fromarray(body).save(out / "setup.png")
    tags = tags or sorted(f.stem for f in (d / "anims").glob("*.json"))
    for tag in tags:
        anim = json.load(open(d / "anims" / f"{tag}.json"))
        frames, flats, rows = [], [], []
        for i, fr in enumerate(anim["frames"], 1):
            p = sample(anim, fr["t"])
            body, fx, clipped = compose(rig, parts, p)
            Image.fromarray(body).save(out / f"{tag}-{i}.png")
            for k, f in fx.items():
                Image.fromarray(f).save(out / f"{tag}-{i}.fx.{k}.png")
            s = stats(body)
            row = {"frame": f"{tag}:{i}", "top": s["top"], "bottom": s["bottom"], "pieces": s["pieces"],
                   "holes": s["holes"], "fx": sorted(fx)}
            problems = []
            if clipped:
                problems.append(f"FAIL {clipped} px off the canvas")
            if s["bottom"] != rig["ground_y"] and not fr.get("air"):
                problems.append(f"FAIL lowest pixel on row {s['bottom']}, ground is {rig['ground_y']}")
            if s["pieces"] > base0["pieces"]:
                problems.append(f"FAIL {s['pieces']} separate pieces (setup {base0['pieces']}): a part came off its joint")
            if s["holes"] > base0["holes"] + 2:
                problems.append(f"WARN {s['holes']} enclosed transparent px (setup {base0['holes']}): a gap at a joint?")
            if problems:
                row["problems"] = problems
            rows.append(row)
            frames.append(body)
            flats.append(flat(body, fx))
        sheet(flats, out / f"{tag}-sheet-4x.png", 4)
        sheet(flats, out / f"{tag}-sheet-1x.png", 1)
        sheet(flats, out / f"{tag}-sheet-4x-dark.png", 4, (52, 56, 64, 255))
        onion(frames, out / f"{tag}-onion-4x.png", 4)
        crop = sheet(flats, out / f"{tag}-sheet-2x.png", 2)
        x0, y0, x1, y1 = crop
        gif = [Image.fromarray(np.ascontiguousarray(f[y0:y1, x0:x1])).resize(((x1 - x0) * 4, (y1 - y0) * 4), Image.NEAREST) for f in flats]
        bgd = [Image.alpha_composite(Image.new("RGBA", g.size, (232, 232, 232, 255)), g).convert("P", palette=Image.ADAPTIVE) for g in gif]
        bgd[0].save(out / f"{tag}-4x.gif", save_all=True, append_images=bgd[1:], duration=[f["ms"] for f in anim["frames"]], loop=0)
        report["tags"][tag] = rows
    print(json.dumps(report, indent=1))


def build(d):
    rig, _ = load(d)
    out = d / "build"
    tags = [json.load(open(d / "anims" / f"{t}.json")) for t in ("idle", "walk", "attack") if (d / "anims" / f"{t}.json").exists()]
    fx_names = [s["name"] for s in rig["slots"] if s.get("fx")]
    frames, tag_rows, n = [], [], 0
    strips = d.parent.parent / "assets" / "characters" / rig["char"]
    strips.mkdir(parents=True, exist_ok=True)
    for a in tags:
        imgs = []
        for i, fr in enumerate(a["frames"], 1):
            body = out / f"{a['tag']}-{i}.png"
            if not body.exists():
                sys.exit(f"{body.name} missing: run render first")
            frames.append({"ms": fr["ms"], "body": str(body),
                           "fx": {k: str(out / f"{a['tag']}-{i}.fx.{k}.png") for k in fx_names if (out / f"{a['tag']}-{i}.fx.{k}.png").exists()}})
            imgs.append(flat(np.array(Image.open(body)), {k: np.array(Image.open(p)) for k, p in frames[-1]["fx"].items()}))
        tag_rows.append({"name": a["tag"], "from": n + 1, "to": n + len(a["frames"])})
        n += len(a["frames"])
        strip = Image.new("RGBA", (imgs[0].shape[1] * len(imgs), imgs[0].shape[0]))
        for i, im in enumerate(imgs):
            strip.paste(Image.fromarray(im), (i * im.shape[1], 0))
        strip.save(strips / f"{a['tag']}.png")
    palette = sorted({v for v in rig["symbols"].values() if v})
    file = d / f"{rig['char']}.aseprite"
    job = {"file": str(file), "canvas": rig["canvas"], "palette": palette, "frames": frames, "tags": tag_rows, "fx": fx_names}
    (out / "build.json").write_text(json.dumps(job))
    aseprite_io.build_rig(file, job)
    print(json.dumps({"aseprite": str(file), "frames": n, "tags": tag_rows, "strips": str(strips)}))


if __name__ == "__main__":
    cmd, d = sys.argv[1], Path(sys.argv[2]).resolve()
    if cmd == "render":
        render(d, sys.argv[3:])
    elif cmd == "build":
        build(d)
    else:
        sys.exit(__doc__)
