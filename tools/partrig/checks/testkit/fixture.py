"""Test fixtures for the checks and colour tools.

A fixture is a small description (dict): palette, part layers with their variant rows, frames
with cels. From it the kit builds a rig.json dict shaped like spec 4-2 (`build_rig`) and the
matching indexed tilemap .aseprite through Aseprite (`make_aseprite`). `mini_desc()` is the
spec 3-4 / 10 character with box-shaped parts; `zorder_desc()` is the 3-3 draw-order probe.
"""
from __future__ import annotations

import copy
import hashlib
import json
from pathlib import Path

import numpy as np

from ..common import dilate8, edge_mask, hex6, mask_bbox
from ..rig_render import RigView, save_frames

try:
    from ...colour import aseprite_run
except ImportError:  # imported as top-level `checks`
    from colour import aseprite_run

LUA = Path(__file__).with_name("make_fixture.lua")
SYMBOLS = ".123456789abcdefghijklmnopqrstuvwxyz"

# spec 7-1 colors.json
COLORS = {
    "outline": "#1a1420",
    "ramps": {
        "skin": ["#8a4b38", "#c7795a", "#f0b48a"],
        "hair": ["#3a2418", "#6b3f22", "#9c6a3a"],
        "cloth": ["#22344a", "#35577a", "#5a86a8"],
        "boot": ["#2a2020", "#4a3830"],
    },
    "material_order": ["skin", "hair", "cloth", "boot"],
    "parts": {
        "head": ["skin"], "eye": [], "hair": ["hair"], "torso": ["cloth"],
        "arm_near": ["cloth", "skin"], "arm_far": ["cloth", "skin"],
        "leg_near": ["cloth", "boot"], "leg_far": ["cloth", "boot"],
    },
    "grey_ramps": [],
    "fx_parts": [],
}


def palette_of(colors: dict) -> list[str]:
    """[transparent, outline, ramps in material_order] as #rrggbbaa (spec 7-1)."""
    out = ["#00000000", hex6(colors["outline"]) + "ff"]
    for r in colors["material_order"]:
        out += [hex6(h) + "ff" for h in colors["ramps"][r]]
    return out


def symbol_of(colors: dict) -> dict:
    """Step name -> symbol for the palette_of order: outline -> '1', skin.0 -> '2' ..."""
    names = ["outline"] + [f"{r}.{i}" for r in colors["material_order"] for i in range(len(colors["ramps"][r]))]
    return {n: SYMBOLS[i + 1] for i, n in enumerate(names)}


def box(tw, th, x, y, w, h, fills, open_rects=()):
    """Tile rows with a w x h box at (x, y): outline border, interior rows filled from `fills`.

    Border pixels inside an `open_rects` rectangle get the fill of the nearest interior row.
    """
    grid = [["."] * tw for _ in range(th)]
    for yy in range(y, y + h):
        fill = fills[min(max(yy - y - 1, 0), len(fills) - 1)]
        for xx in range(x, x + w):
            border = yy in (y, y + h - 1) or xx in (x, x + w - 1)
            grid[yy][xx] = "1" if border else fill
            if border and any(rx <= xx < rx + rw and ry <= yy < ry + rh for rx, ry, rw, rh in open_rects):
                grid[yy][xx] = fill
    return ["".join(r) for r in grid]


def mini_desc() -> dict:
    """The spec 10 `mini`: 48x48, 8 parts, idle 2 + walk 4 frames, placements of the 10 table."""
    s = symbol_of(COLORS)
    c0, c1, c2 = s["cloth.0"], s["cloth.1"], s["cloth.2"]
    k0, k1, k2 = s["skin.0"], s["skin.1"], s["skin.2"]
    h0, h1, h2 = s["hair.0"], s["hair.1"], s["hair.2"]
    b0, b1 = s["boot.0"], s["boot.1"]
    leg_open = [[0, 0, 6, 1]]
    arm_budget = {"dw": [0, 3], "dh": [-3, 0], "dpx": [-4, 2]}
    leg_budget = {"dw": [0, 2], "dh": [-4, 0], "dpx": [-6, 2]}
    step_budget = {"dw": [0, 2], "dh": [-1, -1], "dpx": [-6, 2]}

    def arm(cloth, skin):
        return [
            V("down", box(4, 11, 0, 0, 3, 11, [cloth] * 7 + [skin] * 2), [1, 0]),
            V("forward", box(4, 11, 0, 0, 4, 8, [cloth] * 4 + [skin] * 2), [1, 0]),
            V("back", box(4, 11, 0, 0, 3, 10, [cloth] * 6 + [skin] * 2), [1, 0]),
        ]

    def leg(boot_hi, boot_lo):
        o = [tuple(r) for r in leg_open]
        return [
            V("straight", box(6, 13, 0, 0, 4, 13, [c0] * 5 + ["1"] + [boot_hi] * 3 + [boot_lo] * 2, o), [2, 0],
              open_region=leg_open),
            V("forward", box(6, 13, 1, 0, 4, 12, [c0] * 5 + ["1"] + [boot_hi] * 2 + [boot_lo] * 2, o), [2, 0],
              open_region=leg_open, budget=step_budget),
            V("back", box(6, 13, 0, 0, 4, 12, [c0] * 5 + ["1"] + [boot_hi] * 2 + [boot_lo] * 2, o), [2, 0],
              open_region=leg_open, budget=step_budget),
            V("lifted", box(6, 13, 0, 0, 5, 10, [c0] * 4 + ["1"] + [boot_hi] * 2 + [boot_lo], o), [2, 0],
              open_region=leg_open),
        ]

    torso_anchors = {"neck": [4, 0], "shoulder_near": [5, 2], "shoulder_far": [3, 2],
                     "hip_near": [5, 10], "hip_far": [3, 10]}
    layers = [
        P("arm_far", [4, 11], "torso", "shoulder_far", 0, "down", arm_budget, arm(c0, k0)),
        P("leg_far", [6, 13], "torso", "hip_far", 1, "straight", leg_budget, leg(b0, b0)),
        P("leg_near", [6, 13], "torso", "hip_near", 1, "straight", leg_budget, leg(b1, b0)),
        P("torso", [9, 11], None, None, 0, "base", None, [
            V("base", box(9, 11, 0, 0, 9, 11, [c2] * 2 + [c1] * 5 + [c0] * 2, [(3, 0, 3, 1)]), [4, 10],
              torso_anchors, open_region=[[3, 0, 3, 1]])]),
        P("head", [11, 10], "torso", "neck", 1, "side", None, [
            V("side", box(11, 10, 0, 0, 11, 10, [k2] * 2 + [k1] * 4 + [k0] * 2), [5, 9],
              {"eye": [8, 4], "crown": [5, 1]})]),
        P("eye", [1, 2], "head", "eye", 0, "open", {"dw": [0, 0], "dh": [-1, 0], "dpx": [-1, 0]}, [
            V("open", ["1", "1"], [0, 0]), V("closed", [".", "1"], [0, 0])]),
        P("hair", [12, 6], "head", "crown", 0, "base", None, [
            V("base", box(12, 6, 0, 0, 12, 6, [h2, h1, h1, h0]), [6, 4])]),
        P("arm_near", [4, 11], "torso", "shoulder_near", 0, "down", arm_budget, arm(c1, k1)),
    ]
    up, dn = (20, 23), (20, 24)

    def frame(tag, torso, eye, arm_n, arm_f, leg_n, leg_f, leg_y):
        tx, ty = torso
        return {"tag": tag, "cels": {
            "torso": C("base", tx, ty), "head": C("side", tx - 1, ty - 9), "eye": C(eye, tx + 7, ty - 5),
            "hair": C("base", tx - 2, ty - 12), "arm_near": C(arm_n, tx + 4, ty + 2),
            "arm_far": C(arm_f, tx + 2, ty + 2), "leg_near": C(leg_n, 23, leg_y[0]),
            "leg_far": C(leg_f, 21, leg_y[1])}}

    frames = [
        frame("idle", up, "open", "down", "down", "straight", "straight", (33, 33)),
        frame("idle", dn, "closed", "down", "down", "straight", "straight", (33, 33)),
        frame("walk", dn, "open", "back", "forward", "forward", "back", (34, 34)),
        frame("walk", up, "open", "down", "down", "straight", "lifted", (33, 33)),
        frame("walk", dn, "open", "forward", "back", "back", "forward", (34, 34)),
        frame("walk", up, "open", "down", "down", "lifted", "straight", (33, 33)),
    ]
    return {
        "name": "mini", "canvas": [48, 48], "ground_y": 45, "base_tag": "idle", "airborne_tags": [],
        "colors": copy.deepcopy(COLORS), "palette": palette_of(COLORS), "symbols": list(SYMBOLS[:13]),
        "groups": {"upper": ["torso", "head", "eye", "hair", "arm_near", "arm_far"]},
        "rules": [{"type": "one_variant", "parts": ["torso", "head", "hair"]},
                  {"type": "variants", "part": "eye", "allow": ["open", "closed"]},
                  {"type": "inside", "part": "eye", "of": "head"},
                  {"type": "not_cover", "part": "hair", "target": "eye"},
                  {"type": "above", "part": "eye", "target": "head"},
                  {"type": "above", "part": "hair", "target": "head"}],
        "layers": layers,
        "tags": [{"name": "idle", "from": 1, "to": 2, "ms": 400}, {"name": "walk", "from": 3, "to": 6, "ms": 120}],
        "frames": frames,
    }


def zorder_desc() -> dict:
    """Spec 3-3 probe: torso, hidden `_ref`, arm with zIndex 0, -1, -2 and a negative position."""
    pal = ["#00000000", "#14121aff", "#c83c3cff", "#3c3cc8ff", "#3cc83cff", "#dcdc3cff"]
    return {
        "name": "zorder", "canvas": [32, 24], "ground_y": 23, "base_tag": "idle", "airborne_tags": [],
        "colors": None, "palette": pal, "symbols": list(SYMBOLS[:6]), "groups": {}, "rules": [],
        "layers": [
            P("torso", [8, 8], None, None, 0, "base", None, [V("base", ["3" * 8] * 8, [4, 7])]),
            {"name": "_ref", "ref": True, "visible": False, "cels": {"1": {"rows": ["4" * 4] * 4, "pos": [0, 0]}}},
            P("arm", [4, 6], None, None, 0, "down", None, [V("down", ["2" * 4] * 6, [0, 0])]),
        ],
        "tags": [{"name": "idle", "from": 1, "to": 2, "ms": 100}, {"name": "walk", "from": 3, "to": 4, "ms": 100}],
        "frames": [
            {"tag": "idle", "cels": {"torso": C("base", 10, 8), "arm": C("down", 12, 10)}},
            {"tag": "idle", "cels": {"torso": C("base", 10, 8), "arm": C("down", 12, 10, z=-1)}},
            {"tag": "walk", "cels": {"torso": C("base", 10, 8), "arm": C("down", 12, 10, z=-2)}},
            {"tag": "walk", "cels": {"torso": C("base", 10, 8), "arm": C("down", -2, 21)}},
        ],
    }


def V(name, rows, ref, anchors=None, open_region=None, budget=None):
    return {"name": name, "rows": list(rows), "ref": list(ref), "anchors": dict(anchors or {}),
            "open_region": [list(r) for r in (open_region or [])], "budget": budget}


def P(name, tile_size, parent, attach, slack, base_variant, budget, variants, kind="body"):
    return {"name": name, "tile_size": list(tile_size), "parent": parent, "attach": attach, "slack": slack,
            "base_variant": base_variant, "budget": budget, "kind": kind, "variants": variants}


def C(variant, x, y, z=0):
    return {"v": variant, "pos": [x, y], "z": z}


# -- editing helpers for seeded defects ------------------------------------------------------
def layer(desc, name) -> dict:
    return next(L for L in desc["layers"] if L["name"] == name)


def variant(desc, part, name) -> dict:
    return next(v for v in layer(desc, part)["variants"] if v["name"] == name)


def set_pixel(rows, x, y, sym) -> list[str]:
    rows = list(rows)
    rows[y] = rows[y][:x] + sym + rows[y][x + 1:]
    return rows


def label_index(desc, label) -> int:
    tag, i = label.split(":")
    n = 0
    for k, f in enumerate(desc["frames"]):
        if f["tag"] == tag:
            n += 1
            if n == int(i):
                return k
    raise KeyError(label)


# -- building --------------------------------------------------------------------------------
def _tile_numbers(desc):
    """Variant name -> tile number per layer; unnamed variants keep their number."""
    out = {}
    for L in desc["layers"]:
        if not L.get("ref"):
            out[L["name"]] = {v["name"]: i for i, v in enumerate(L["variants"], 1) if v["name"]}
    return out


def lua_desc(desc, file) -> dict:
    """The description with cels resolved to tile numbers, as make_fixture.lua reads it."""
    d = copy.deepcopy(desc)
    tiles = _tile_numbers(d)
    for f in d["frames"]:
        for part, c in f["cels"].items():
            c["tile"] = c["tile"] if "tile" in c else tiles[part][c["v"]]
    d["file"] = str(file)
    return d


def build_rig(desc, source: dict | None = None) -> dict:
    """rig.json (spec 4-2) for a description, derived values included."""
    colors = desc.get("colors")
    pal = desc["palette"]
    symbols = list(desc["symbols"])
    tiles = _tile_numbers(desc)
    steps, ramps = {}, {}
    if colors:
        hexes = [hex6(c) for c in pal]
        for n, h in [("outline", colors["outline"])] + [(f"{r}.{i}", h) for r, hs in colors["ramps"].items()
                                                         for i, h in enumerate(hs)]:
            if hex6(h) in hexes[1:]:
                steps[n] = hexes.index(hex6(h), 1)
        for r, hs in colors["ramps"].items():
            ramps[r] = [steps[f"{r}.{i}"] for i in range(len(hs)) if f"{r}.{i}" in steps]
    declared = set(steps.values())
    layers, parts = [], {}
    for li, L in enumerate(desc["layers"], 1):
        is_ref = bool(L.get("ref"))
        layers.append({"index": li, "name": L["name"], "kind": "ref" if is_ref else "part",
                       "visible": bool(L.get("visible", not is_ref)), "tilemap": not is_ref})
        if is_ref:
            continue
        variants, unnamed = {}, []
        for ti, vd in enumerate(L["variants"], 1):
            if not vd["name"]:
                unnamed.append(ti)
                continue
            variants[vd["name"]] = {
                "tile": ti, "sha256": hashlib.sha256(bytes(symbols.index(ch) for r in vd["rows"] for ch in r)).hexdigest(),
                "ref": list(vd["ref"]), "anchors": {k: list(a) for k, a in vd["anchors"].items()},
                "open_region": [list(r) for r in vd["open_region"]], "budget": vd["budget"], "rows": list(vd["rows"])}
        parts[L["name"]] = {"layer": li, "kind": L.get("kind", "body"), "parent": L["parent"], "attach": L["attach"],
                            "slack": L["slack"], "tile_size": list(L["tile_size"]), "base_variant": L["base_variant"],
                            "budget": L["budget"] or {"dw": [0, 0], "dh": [0, 0], "dpx": [0, 0]},
                            "variants": variants, "unnamed_tiles": unnamed}
    frames, n_in_tag = [], {}
    for fi, F in enumerate(desc["frames"], 1):
        n_in_tag[F["tag"]] = n_in_tag.get(F["tag"], 0) + 1
        tag = next(t for t in desc["tags"] if t["name"] == F["tag"])
        pls = []
        for part, c in F["cels"].items():
            tile = c["tile"] if "tile" in c else tiles[part][c["v"]]
            name = next((n for n, t in tiles[part].items() if t == tile), None)
            pls.append({"part": part, "variant": name, "tile": tile, "pos": list(c["pos"]), "z": c.get("z", 0),
                        "linked": bool(c.get("linked", False))})
        pls.sort(key=lambda p: parts[p["part"]]["layer"])
        frames.append({"frame": fi, "label": f"{F['tag']}:{n_in_tag[F['tag']]}", "tag": F["tag"],
                       "i": n_in_tag[F["tag"]], "ms": tag.get("ms", 100), "parts": pls})
    rig = {
        "schema": "part-rig/1",
        "source": source or {"file": f"{desc['name']}/{desc['name']}.aseprite", "sha256": "0" * 64,
                             "colors_file": f"{desc['name']}/{desc['name']}.colors.json", "colors_sha256": "0" * 64,
                             "aseprite": "1.3.18.6-dev", "dumped_at": "2026-11-01T00:00:00+09:00"},
        "canvas": list(desc["canvas"]), "ground_y": desc["ground_y"], "base_tag": desc["base_tag"],
        "airborne_tags": list(desc["airborne_tags"]),
        "palette": {"mode": "indexed", "transparent": 0, "outline": 1, "colors": list(pal), "symbols": symbols,
                    "steps": steps, "ramps": ramps,
                    "undeclared": [i for i in range(1, len(pal)) if colors and i not in declared]},
        "groups": copy.deepcopy(desc["groups"]), "rules": copy.deepcopy(desc["rules"]),
        "layers": layers, "parts": parts,
        "tags": [{"name": t["name"], "from": t["from"], "to": t["to"], "direction": "forward", "repeat": 0}
                 for t in desc["tags"]],
        "frames": frames, "warnings": [],
    }
    _derive(rig, colors)
    return rig


def _derive(rig, colors):
    """Fill the derived fields of spec 4-2 from the primary ones."""
    v = RigView(rig)
    names = {i: n for n, i in rig["palette"]["steps"].items()}
    for p, pd in rig["parts"].items():
        allowed = {1} | {rig["palette"]["steps"].get(f"{r}.{k}") for r in (colors or {}).get("parts", {}).get(p, [])
                         for k in range(len(colors["ramps"][r]))}
        for name, vd in pd["variants"].items():
            arr = v.tiles[(p, name)]
            op = arr > 0
            vd["bbox"] = mask_bbox(op)
            vd["pixels"] = int(op.sum())
            vd["edge"] = [[int(x), int(y)] for y, x in zip(*np.nonzero(edge_mask(op)))]
            counts = {}
            for i in arr[op].tolist():
                key = names.get(i, v.hex[i])
                counts[key] = counts.get(key, 0) + 1
            vd["colors"] = counts
            vd["off_ramp"] = [] if not colors else [
                [int(x), int(y), names.get(int(arr[y, x]), v.hex[int(arr[y, x])])]
                for y, x in zip(*np.nonzero(op)) if int(arr[y, x]) not in allowed]
            vd["used_in"] = v.used_in[(p, name)]
    gy = rig["ground_y"]
    for f in rig["frames"]:
        pls = {pl["part"]: pl for pl in f["parts"]}
        for pl in f["parts"]:
            var, arr = v.tile(pl)
            pd = rig["parts"][pl["part"]]
            pl["order"] = [pd["layer"] + pl["z"], pl["z"]]
            m = v.placed(pl)[0]
            pl["bbox"] = mask_bbox(m)
            vd = pd["variants"].get(var) if var else None
            ref = vd["ref"] if vd else [0, 0]
            pl["ref_w"] = [pl["pos"][0] + ref[0], pl["pos"][1] + ref[1]]
            pl["anchors_w"] = {k: [pl["pos"][0] + a[0], pl["pos"][1] + a[1]] for k, a in (vd or {}).get("anchors", {}).items()}
        for pl in f["parts"]:
            pd = rig["parts"][pl["part"]]
            parent = pls.get(pd["parent"]) if pd["parent"] else None
            if parent is None or pd["attach"] not in parent["anchors_w"] or pl["variant"] is None:
                pl["joint"] = None
                continue
            a = parent["anchors_w"][pd["attach"]]
            off = [pl["ref_w"][0] - a[0], pl["ref_w"][1] - a[1]]
            dist = max(abs(off[0]), abs(off[1]))
            touch = bool((v.placed(pl)[0] & dilate8(v.placed(parent)[0])).any())
            pl["joint"] = {"to": f"{pd['parent']}.{pd['attach']}", "off": off, "dist": dist,
                           "ok": dist <= pd["slack"] and touch}
        f["draw_order"] = [pl["part"] for pl in v.draw_list(f["label"])]
        idx, owner, onames = v.compose(f["label"])
        f["bbox"] = mask_bbox(idx > 0)
        f["top_y"] = None if f["bbox"] is None else f["bbox"][1]
        f["height"] = None if f["top_y"] is None else gy - f["top_y"] + 1
        contact = []
        if 0 <= gy < v.H:
            for i, n in enumerate(onames):
                xs = np.nonzero(owner[gy] == i)[0]
                if len(xs):
                    contact.append({"part": n, "x": [int(xs.min()), int(xs.max())]})
        f["ground_contact"] = contact
    for t in rig["tags"]:
        fr = [f for f in rig["frames"] if f["tag"] == t["name"]]
        hs = [f["height"] for f in fr if f["height"] is not None]
        tops = [f["top_y"] for f in fr if f["top_y"] is not None]
        ws = [f["bbox"][2] for f in fr if f["bbox"]]
        used = {}
        for f in fr:
            for pl in f["parts"]:
                n = pl["variant"] or f"#{pl['tile']}"
                used.setdefault(pl["part"], [])
                if n not in used[pl["part"]]:
                    used[pl["part"]].append(n)
        t["summary"] = {"height": [min(hs), max(hs)] if hs else None, "top_y": [min(tops), max(tops)] if tops else None,
                        "bbox_w": [min(ws), max(ws)] if ws else None, "variants": used}


def write_case(desc, root, with_aseprite=False) -> dict:
    """Write <root>/<name>/{<name>.colors.json, <name>.aseprite?, build/<name>.rig.json, build/frames/}.

    Without Aseprite the frames are drawn by rig_render and the .aseprite is a stand-in file, so
    R1 and R9 have something to read. Returns the paths and the rig dict.
    """
    root = Path(root)
    name = desc["name"]
    d = root / name
    (d / "build").mkdir(parents=True, exist_ok=True)
    ase = d / f"{name}.aseprite"
    colors_path = d / f"{name}.colors.json"
    colors_path.write_text(json.dumps(desc.get("colors") or {}, indent=1), encoding="utf-8")
    if with_aseprite:
        make_aseprite(desc, ase)
    else:
        ase.write_bytes(b"stand-in for " + name.encode())
    src = {"file": f"{name}/{name}.aseprite", "sha256": hashlib.sha256(ase.read_bytes()).hexdigest(),
           "colors_file": f"{name}/{name}.colors.json",
           "colors_sha256": hashlib.sha256(colors_path.read_bytes()).hexdigest(),
           "aseprite": "1.3.18.6-dev", "dumped_at": "2026-11-01T00:00:00+09:00"}
    rig = build_rig(desc, src)
    rig_path = d / "build" / f"{name}.rig.json"
    rig_path.write_text(json.dumps(rig, indent=1), encoding="utf-8")
    frames = d / "build" / "frames"
    if with_aseprite:
        aseprite_run.export_frames(ase, frames)
    else:
        save_frames(rig, frames)
    return {"root": root, "dir": d, "aseprite": ase, "colors": colors_path, "rig_path": rig_path,
            "frames": frames, "rig": rig}


def make_aseprite(desc, path) -> dict:
    return aseprite_run.run_lua(LUA, lua_desc(desc, Path(path).resolve()))
