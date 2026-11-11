"""Author the gob_sword palette, rig data, and deliberate pixel clusters."""
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent


def save(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")


RAMPS = {
    "skin": ["#505a35", "#788348", "#a4aa62", "#c9c78a"],
    "leather": ["#684838", "#916345", "#b88a5c", "#d4ad78"],
    "linen": ["#85775e", "#b5a58a", "#d8c9aa", "#eee5ce"],
    "cloth": ["#454f5d", "#65707b", "#8d9080"],
    "iron": ["#545d68", "#8898a5", "#bdcbd0", "#e5eff0"],
    "hair": ["#4b4146", "#6c575c", "#957b80"],
    "gold": ["#a47b32", "#d5b65a", "#f1dfa0"],
}
SYMBOLS = {".": "transparent", "1": "outline"}
for sym, name in zip("23456789abcdefghijklmnopq", [f"{r}.{i}" for r, colors in RAMPS.items() for i in range(len(colors))]):
    SYMBOLS[sym] = name
FLOOR = {s: next(k for k, v in SYMBOLS.items() if v == n.split(".")[0] + ".0")
         for s, n in SYMBOLS.items() if "." in n}

LEGS = ["stand", "reach", "plant", "push", "back", "trail", "pass", "swing"]
DECL = [
    ("arm_far", [27, 18], "torso", "shoulder_far", [9, 3], "down", ["down", "fwd_half", "fwd", "back"], ["skin", "linen"]),
    ("leg_far", [26, 18], "torso", "hip_far", [11, 2], "stand", LEGS, ["skin", "cloth", "leather"]),
    ("leg_near", [26, 18], "torso", "hip_near", [11, 2], "stand", LEGS, ["skin", "cloth", "leather"]),
    ("torso", [17, 21], None, None, [8, 3], "base", ["base"], ["skin", "leather", "linen", "gold"]),
    ("head", [30, 20], "torso", "neck", [15, 16], "base", ["base"], ["skin", "leather"]),
    ("eye", [5, 3], "head", "eye", [0, 0], "open", ["open", "closed"], ["skin", "hair", "gold"]),
    ("mouth", [5, 2], "head", "mouth", [0, 0], "base", ["base"], ["skin", "leather", "linen"]),
    ("hair", [17, 9], "head", "crown", [7, 3], "base", ["base"], ["hair"]),
    ("arm_near", [24, 18], "torso", "shoulder_near", [9, 3], "down", ["down", "fwd", "back_half", "back"], ["skin", "linen"]),
    ("hand_near", [7, 7], "arm_near", "wrist", [2, 1], "grip", ["grip"], ["skin"]),
    ("weapon", [24, 16], "hand_near", "grip", [2, 2], "base", ["base"], ["iron", "leather"]),
]
META = {p: dict(tile_size=wh, parent=par, attach=att, ref=ref, base=base, variants=variants, ramps=ramps)
        for p, wh, par, att, ref, base, variants, ramps in DECL}
ANCHORS = {
    "torso": {"neck": [8, 3], "shoulder_near": [8, 6], "shoulder_far": [6, 6], "hip_near": [9, 15], "hip_far": [6, 15]},
    "head": {"eye": [17, 6], "mouth": [17, 13], "crown": [15, 1], "nape": [12, 13]},
    "hand_near": {"grip": [4, 3]},
}
WRISTS = {
    "arm_near": {"down": [10, 12], "fwd": [16, 10], "back_half": [9, 12], "back": [8, 12]},
    "arm_far": {"down": [10, 12], "fwd_half": [20, 10], "fwd": [22, 9], "back": [9, 12]},
}
ZERO = {"dw": [0, 0], "dh": [0, 0], "dpx": [0, 0]}
BUDGET = {"dw": [-2, 8], "dh": [-4, 1], "dpx": [-22, 25]}


def part_budget(part):
    if part.startswith("arm_"):
        return {"dw": [-1, 12], "dh": [-4, 1], "dpx": [-12, 15]}
    if part.startswith("leg_"):
        return BUDGET
    return ZERO


def variant_meta(part, name):
    m = META[part]
    anchors = ANCHORS.get(part, {}).copy()
    if part in WRISTS:
        anchors["wrist"] = WRISTS[part][name]
    return dict(part=part, variant=name, tile_size=m["tile_size"], ref=m["ref"],
                anchors=anchors, open_region=[], budget=part_budget(part),
                ramps=m["ramps"])


def frame(tag, number, variants, dy, ms):
    placed = {}

    def place(part):
        if part in placed:
            return placed[part]
        m = META[part]
        name = variants.get(part, m["base"])
        q = dict(part=part, variant=name, offset=[0, 0], z=0)
        if m["parent"] is None:
            q["at"] = [23, 33 + dy]
            q["pos"] = q["at"].copy()
            placed[part] = q
            return q
        parent = place(m["parent"])
        v = variant_meta(m["parent"], parent["variant"])
        a = v["anchors"][m["attach"]]
        if part.startswith("leg_") and (tag == "idle" or name in ["stand", "pass"]):
            q["offset"][1] = -dy
        q["anchor"] = m["parent"] + "." + m["attach"]
        q["pos"] = [parent["pos"][i] + a[i] - m["ref"][i] + q["offset"][i] for i in range(2)]
        placed[part] = q
        return q

    for part in META:
        place(part)
    notes = ["near contact", "down", "passing; far foot raised 3px", "up", "far contact", "down", "passing; near foot raised 3px", "up"]
    return dict(label=f"{tag}:{number}", ms=ms, note=notes[number - 1] if tag == "walk" else ("blink" if number == 4 else "breathe; feet fixed"),
                parts=[placed[p] for p in META])


def stubs():
    colors = dict(outline="#38323e", ramps=RAMPS, material_order=list(RAMPS),
                  parts={p: m["ramps"] for p, m in META.items()}, grey_ramps=["cloth", "iron"], fx_parts=[])
    save(HERE / "gob_sword.colors.json", colors)
    palette = ["GIMP Palette", "Name: gob_sword", "Columns: 8", "#", "0 0 0 transparent", "56 50 62 outline"]
    for name, entries in RAMPS.items():
        for i, h in enumerate(entries):
            palette.append(" ".join(str(int(h[n:n + 2], 16)) for n in (1, 3, 5)) + f" {name}.{i}")
    (ROOT / "palettes/gob_sword.gpl").write_text("\n".join(palette) + "\n")
    layers = []
    for i, (p, m) in enumerate(META.items()):
        layers.append(dict(layer=i + 1, part=p, tile_size=m["tile_size"], parent=m["parent"], attach=m["attach"], slack=1,
                           base_variant=m["base"], budget=part_budget(p),
                           kind="equip" if p == "weapon" else "body", variants=m["variants"]))
        for name in m["variants"]:
            v = variant_meta(p, name)
            if p == "leg_far":
                v["from"] = "leg_near." + name
                v["remap"] = [{"from": s, "to": next(k for k, value in SYMBOLS.items() if value == n.split(".")[0] + "." + str(max(0, int(n.split(".")[1]) - 1)))}
                              for s, n in SYMBOLS.items() if "." in n and n.split(".")[0] in m["ramps"]]
            else:
                v["rows"] = None
            save(HERE / "parts" / f"{p}.{name}.json", v)
    rules = [dict(type="one_variant", parts=["torso", "head", "mouth", "hair", "hand_near", "weapon"]),
             dict(type="variants", part="eye", allow=["open", "closed"]),
             dict(type="inside", part="eye", of="head"), dict(type="inside", part="mouth", of="head"),
             dict(type="not_cover", part="hair", target="eye"), dict(type="not_cover", part="hair", target="mouth"),
             dict(type="hang", part="hand_near", of="arm_near", target="torso")]
    rules += [dict(type="above", part=a, target=b) for i, a in enumerate(META) for b in list(META)[:i]]
    save(HERE / "parts/parts.json", dict(char="gob_sword", canvas=[64, 64], ground_y=61, base_tag="idle", airborne_tags=[],
         facing="right", palette="palettes/gob_sword.gpl", colors="gob_sword/gob_sword.colors.json", symbols=SYMBOLS,
         groups={"upper": [p for p in META if not p.startswith("leg_")], "legs": ["leg_far", "leg_near"]}, rules=rules, layers=layers))
    idle = [frame("idle", i + 1, {"eye": "closed" if i == 3 else "open"}, [0, 1, 1, 0][i], [250, 250, 250, 150][i]) for i in range(4)]
    poses = [("reach", "back", "back", "fwd"), ("plant", "trail", "back", "fwd"),
             ("stand", "pass", "back_half", "fwd_half"), ("push", "swing", "down", "down"),
             ("back", "reach", "fwd", "back"), ("trail", "plant", "fwd", "back"),
             ("pass", "stand", "down", "down"), ("swing", "push", "back_half", "fwd_half")]
    walk = [frame("walk", i + 1, dict(zip(["leg_near", "leg_far", "arm_near", "arm_far"], pose)), [0, 1, 1, 0, 0, 1, 1, 0][i], 100) for i, pose in enumerate(poses)]
    for tag, frames in [("idle", idle), ("walk", walk)]:
        save(HERE / "motions" / f"{tag}.json", dict(tag=tag, direction="forward", repeat=0,
             formula="pos = parent pos + parent anchor - ref + offset", frames=frames))


class Tile:
    def __init__(self, part):
        self.w, self.h = META[part]["tile_size"]
        self.im = Image.new("L", (self.w, self.h))
        self.draw = ImageDraw.Draw(self.im)

    def poly(self, points, color):
        self.draw.polygon(points, fill=ord(color))

    def box(self, rect, color):
        self.draw.rectangle(rect, fill=ord(color))

    def stamp(self, x, y, rows):
        for yy, row in enumerate(rows):
            for xx, c in enumerate(row):
                if c != ".":
                    self.im.putpixel((x + xx, y + yy), ord(c))

    def finish(self):
        a = [[chr(self.im.getpixel((x, y))) if self.im.getpixel((x, y)) else "." for x in range(self.w)] for y in range(self.h)]
        out = [r.copy() for r in a]
        for y, row in enumerate(a):
            for x, c in enumerate(row):
                if c != "." and any(xx < 0 or yy < 0 or xx >= self.w or yy >= self.h or a[yy][xx] == "." for xx, yy in [(x-1,y),(x+1,y),(x,y-1),(x,y+1)]):
                    out[y][x] = "1"
        return out


def head():
    t = Tile("head")
    t.poly([(12,1),(18,1),(21,3),(22,6),(24,7),(27,9),(28,11),(27,13),(25,13),(24,11),(22,11),(23,14),(20,16),(16,16),(13,14),(10,10),(10,5)], "3")
    t.poly([(0,4),(10,4),(14,6),(13,10),(10,11),(6,9)], "3")
    t.poly([(13,12),(18,13),(18,18),(13,18)], "2")
    t.poly([(2,5),(10,5),(13,7),(11,8),(8,7)], "4")
    t.poly([(5,6),(10,6),(12,8),(10,9),(8,8)], "6")
    t.poly([(6,6),(9,6),(11,7),(10,8)], "7")
    t.poly([(12,3),(16,2),(20,3),(21,5),(18,7),(15,7),(13,9),(11,7)], "4")
    t.box((14,3,17,4), "5")
    t.poly([(13,10),(16,9),(20,10),(22,12),(20,14),(17,14),(14,12)], "4")
    t.box((15,10,17,11), "5")
    t.poly([(22,7),(25,8),(27,10),(25,10),(23,9)], "4")
    t.box((22,8,24,9), "5")
    t.box((20,5,22,6), "2")
    t.box((14,15,16,17), "3")
    return t.finish()


def torso():
    t = Tile("torso")
    t.poly([(5,2),(10,2),(13,5),(14,10),(13,16),(15,18),(11,19),(8,18),(5,19),(2,18),(3,13),(3,6)], "b")
    t.poly([(5,3),(8,4),(11,3),(13,5),(12,13),(4,14),(3,10),(4,5)], "7")
    t.poly([(5,4),(7,5),(7,12),(4,12),(4,6)], "8")
    t.poly([(8,4),(11,3),(12,5),(10,7),(9,6)], "c")
    t.box((9,6,11,12), "6")
    t.box((11,7,12,11), "7")
    t.box((4,9,6,11), "9")
    t.box((4,12,12,13), "o")
    t.box((5,12,9,12), "p")
    t.box((10,12,11,14), "p")
    t.box((10,14,11,16), "o")
    t.poly([(3,13),(6,13),(7,14),(6,17),(3,17),(2,15)], "6")
    t.box((3,14,5,15), "8")
    t.box((3,16,5,16), "7")
    t.box((8,16,10,18), "c")
    t.box((11,15,12,17), "a")
    return t.finish()


def hair():
    t = Tile("hair")
    t.poly([(2,4),(5,3),(4,0),(7,0),(8,3),(10,4),(10,1),(12,2),(13,5),(14,6),(11,6),(10,5),(7,6),(4,6)], "l")
    t.poly([(4,4),(6,3),(6,2),(8,4),(11,4),(12,3),(12,5),(8,5),(6,4)], "m")
    t.box((5,3,6,3), "n")
    return t.finish()


def leg(name):
    t = Tile("leg_near")
    # Hip, bent knee, ankle, sole. The planted foot moves back by 3–4 pixels per frame.
    positions = {"stand": (11,8,11,15), "reach": (15,8,18,15), "plant": (14,8,14,14),
                 "push": (9,8,7,15), "back": (7,7,4,15), "trail": (7,8,7,14),
                 "pass": (12,8,11,12), "swing": (15,7,14,12)}
    kx, ky, ax, sole = positions[name]
    t.poly([(9,1),(13,1),(kx+2,ky),(kx+1,ky+2),(kx-2,ky+2),(kx-3,ky-1)], "f")
    t.poly([(10,2),(11,2),(kx,ky-1),(kx-2,ky),(kx-2,ky-2)], "g")
    t.poly([(kx+1,ky-1),(kx+2,ky),(kx+1,ky+2),(kx-1,ky+1)], "e")
    t.poly([(kx-2,ky),(kx+1,ky),(ax+1,sole-2),(ax-2,sole-2)], "3")
    t.poly([(kx-2,ky),(kx,ky),(ax-1,sole-3),(ax-2,sole-3)], "4")
    t.stamp(ax-2, sole-4, ["688886..", "677776..", "6777776.", "78888776", "66666666"])
    return t.finish()


def arm(part, name):
    t = Tile(part)
    wx, wy = WRISTS[part][name]
    forward = wx > 14
    ex, ey = ((12, 7) if forward else (9, 8))
    t.poly([(7,2),(11,2),(ex+2,ey),(ex+1,ey+2),(ex-2,ey+1),(7,6)], "b")
    t.poly([(8,3),(10,3),(ex,ey-1),(ex-2,ey),(8,5)], "c")
    t.box((8,3,9,4), "d")
    t.poly([(ex-2,ey),(ex+1,ey-1),(wx+1,wy),(wx+1,wy+2),(wx-2,wy+2),(wx-2,wy)], "3")
    t.poly([(ex-1,ey),(ex,ey),(wx,wy),(wx-1,wy+1),(wx-2,wy)], "4")
    if part == "arm_far":
        t.poly([(wx-2,wy-1),(wx+1,wy-1),(wx+2,wy),(wx+2,wy+3),(wx-1,wy+3),(wx-2,wy+1)], "3")
        t.box((wx-1,wy,wx,wy+1), "4")
    return t.finish()


def hand():
    t = Tile("hand_near")
    t.poly([(1,0),(4,0),(5,2),(5,4),(3,5),(1,4),(0,2)], "3")
    t.box((1,1,3,2), "4")
    t.box((2,3,4,4), "2")
    return t.finish()


def weapon():
    t = Tile("weapon")
    t.poly([(0,0),(2,0),(6,3),(5,5),(3,4),(0,2)], "7")
    t.poly([(7,0),(9,1),(6,7),(4,6)], "i")
    t.poly([(8,4),(12,5),(12,6),(14,6),(15,7),(19,9),(20,11),(16,11),(13,9),(12,9),(12,10),(8,8),(6,7)], "i")
    t.poly([(9,5),(11,6),(13,7),(15,7),(18,9),(16,9),(13,8),(11,8),(8,7)], "j")
    t.poly([(9,8),(12,9),(13,8),(16,10),(19,10),(16,11),(13,9),(12,10)], "h")
    t.box((10,7,11,7), "k")
    return t.finish()


def finish():
    drawings = {("head", "base"): head(), ("torso", "base"): torso(), ("hair", "base"): hair(),
                ("hand_near", "grip"): hand(), ("weapon", "base"): weapon(),
                ("eye", "open"): [list(r) for r in ["22222", "qpllo", "qpllo"]],
                ("eye", "closed"): [list(r) for r in ["33333", "22222", "33333"]],
                ("mouth", "base"): [list("66bb2"), list("22222")]}
    for name in LEGS:
        drawings["leg_near", name] = leg(name)
    for part in WRISTS:
        for name in META[part]["variants"]:
            drawings[part, name] = arm(part, name)
    far_remap = {e["from"]: e["to"] for e in json.loads((HERE / "parts/leg_far.stand.json").read_text())["remap"]}
    for name in LEGS:
        drawings["leg_far", name] = [[far_remap.get(c, c) for c in row] for row in drawings["leg_near", name]]
    frames = [f for tag in ["idle", "walk"] for f in json.loads((HERE / "motions" / f"{tag}.json").read_text())["frames"]]
    uses = {}
    for f in frames:
        occupied = set()
        for q in f["parts"]:
            px, py = q["pos"]
            occupied |= {(px+x, py+y) for y, row in enumerate(drawings[q["part"], q["variant"]]) for x, c in enumerate(row) if c != "."}
        for q in f["parts"]:
            uses.setdefault((q["part"], q["variant"]), []).append((q["pos"], occupied))
    # Soften only boundaries that remain strictly inside the figure in every use.
    for (part, name), rows in drawings.items():
        v = variant_meta(part, name)
        regions = []
        for y, row in enumerate(rows):
            run = None
            for x, c in enumerate(row + ["."]):
                internal = c != "." and x < len(row) and all(all((px+x+dx, py+y+dy) in solid for dx, dy in [(0,-1),(1,0),(0,1),(-1,0)]) for (px,py), solid in uses[part, name])
                if internal and c == "1":
                    # Choose the floor of the closest material within the tile.
                    nearby = [rows[yy][xx] for radius in [1,2,3] for yy in range(max(0,y-radius), min(len(rows),y+radius+1)) for xx in range(max(0,x-radius),min(len(row),x+radius+1)) if rows[yy][xx] not in [".","1"]]
                    c = FLOOR[nearby[0]] if nearby else next(s for s,n in SYMBOLS.items() if n == META[part]["ramps"][0] + ".0")
                    rows[y][x] = c
                if internal and c != "1":
                    if run is None:
                        run = x
                    continue
                if run is not None:
                    regions.append([run, y, x-run, 1])
                    run = None
        v["open_region"] = regions
        v["rows"] = ["".join(row) for row in rows]
        save(HERE / "parts" / f"{part}.{name}.json", v)
    # Far legs remain exact one-step darker copies, including softened hip boundaries.
    for name in LEGS:
        source = json.loads((HERE / "parts" / f"leg_near.{name}.json").read_text())
        v = variant_meta("leg_far", name)
        v.update({"from": "leg_near." + name, "remap": [{"from": a, "to": b} for a,b in far_remap.items()], "open_region": source["open_region"]})
        save(HERE / "parts" / f"leg_far.{name}.json", v)


if __name__ == "__main__":
    if sys.argv[1] == "stub":
        stubs()
    elif sys.argv[1] == "draw":
        finish()
