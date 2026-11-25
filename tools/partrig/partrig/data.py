"""A character data folder -> the dump dump_rig.lua would write for the finished file, without Aseprite.

The folder is what examples/part-lab/art/build_mini.py reads: parts/parts.json, parts/<part>.<variant>.json
(rows, or from + remap) and motions/<tag>.json. preview_data turns the dump straight into rig.json and
frames; rig_build writes the same tiles and cels into a new .aseprite with one apply_ops run.
Every problem names the data file it is in.
"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

from . import plan
from .errors import ToolError, not_found
from .rig_build import palette_info
from .store import safe_path


def palette_entries(path: Path) -> list[tuple[str, tuple[int, int, int]]]:
    """Named RGB entries in .gpl order. An optional alpha column is ignored."""
    entries = []
    for line in path.read_text(encoding="utf-8").splitlines():
        bits = line.split()
        if len(bits) < 4 or not all(b.isdigit() for b in bits[:3]):
            continue
        columns = 4 if len(bits) >= 5 and bits[3].isdigit() else 3
        entries.append((" ".join(bits[columns:]), (int(bits[0]), int(bits[1]), int(bits[2]))))
    return entries


class Data:
    """The files of one data folder, read once. Paths in problems and `files` are relative to PARTRIG_ROOT."""

    def __init__(self, root: Path, rel: str):
        self.root = root
        self.dir = safe_path(root, root / rel)
        self.files: dict[str, str] = {}   # path -> sha256 of every data file read
        self.problems: list[dict] = []
        if not (self.dir / "parts" / "parts.json").is_file():
            raise not_found("file", f"{rel}/parts/parts.json", [])
        self.P = self.json("parts", "parts.json")
        if not isinstance(self.P, dict):
            raise self.error()
        self.char = self.P.get("char")
        self.layers = self.P.get("layers") or []
        self.variants: dict[tuple[str, str], dict] = {}
        for L in self.layers:
            for name in L.get("variants", []):
                V = self.json("parts", f"{L['part']}.{name}.json",
                              missing=f"parts.json lists {L['part']}.{name} but this file is missing")
                if isinstance(V, dict):
                    self.variants[(L["part"], name)] = V
        base_tag = self.P.get("base_tag")
        ms = []
        for p in sorted((self.dir / "motions").glob("*.json")):
            m = self.json("motions", p.name)
            if isinstance(m, dict):
                m["_file"] = self.rel("motions", p.name)
                ms.append(m)
        self.motions = sorted(ms, key=lambda m: (m.get("tag") != base_tag, str(m.get("tag"))))

    def rel(self, *parts: str) -> str:
        return Path(self.dir.joinpath(*parts).relative_to(self.root)).as_posix()

    def json(self, *parts: str, missing: str = "file is missing"):
        path = safe_path(self.root, self.dir.joinpath(*parts))
        rel = self.rel(*parts)
        try:
            raw = path.read_bytes()
        except FileNotFoundError:
            self.add(rel, "E_NOT_FOUND", missing)
            return None
        self.files[rel] = hashlib.sha256(raw).hexdigest()
        try:
            return json.loads(raw)
        except ValueError as e:
            self.add(rel, "E_ARGS", f"not JSON: {e}")
            return None

    def add(self, file: str, code: str, msg: str, **extra) -> None:
        self.problems.append({"file": file, "code": code, "msg": msg, **extra})

    def error(self) -> ToolError:
        p = self.problems
        return ToolError(p[0]["code"], f"{len(p)} problem(s) in the data; first: {p[0]['file']}: {p[0]['msg']}",
                         {"problems": p})

    def variant_file(self, part: str, variant: str) -> str | None:
        return self.rel("parts", f"{part}.{variant}.json") if (part, variant) in self.variants else None

    def new_args(self) -> dict:
        """rig_new arguments, as build_mini.py builds them from parts.json and the motions."""
        P = self.P
        parts = []
        for L in self.layers:
            d = {k: L[k] for k in ("tile_size", "parent", "attach", "slack", "kind", "base_variant") if k in L}
            if L.get("budget"):
                d["budget"] = L["budget"]
            if "ramps" in L:
                d["ramps"] = L["ramps"]
            parts.append({"name": L.get("part"), **d})
        tags = [{"name": m.get("tag"), "frames": len(m.get("frames") or []),
                 "ms": (m.get("frames") or [{}])[0].get("ms")} for m in self.motions]
        out = {"canvas": P.get("canvas"), "ground_y": P.get("ground_y"), "base_tag": P.get("base_tag"),
               "colors": P.get("colors") or P.get("palette"), "parts": parts, "tags": tags}
        for k in ("groups", "rules"):
            if k in P:
                out[k] = P[k]
        return out

    def colors_file(self) -> str | None:
        c = self.P.get("colors") or self.P.get("palette")
        return c if isinstance(c, str) else None

    def palette_entries(self) -> list[tuple[str, tuple[int, int, int]]]:
        return palette_entries(safe_path(self.root, self.root / self.P["palette"]))


def _wrap(d: Data, file: str, fn, *args):
    """Run a check from plan.py; a ToolError becomes a problem of `file`."""
    try:
        return fn(*args)
    except ToolError as e:
        d.add(file, e.code, e.message)
        return None


def assemble(d: Data, colors: dict, lua: dict) -> tuple[dict, list[dict]]:
    """(dump, apply_ops ops) for the finished file. lua is rig_new_plan's rig_new.lua args."""
    pal, _ = palette_info(lua["palette"], colors)
    v = plan.View({"frames": [], "parts": {}, "palette": pal}, {"layers": []}, colors)
    pj = d.rel("parts", "parts.json")
    for sym, name in (d.P.get("symbols") or {}).items():
        want = 0 if name == "transparent" else pal["steps"].get(name)
        if want is None or v.sym_index.get(sym) != want:
            d.add(pj, "E_BAD_SYMBOL", f"symbols: {sym!r} = {name} here, but the palette gives "
                                      f"{name} symbol {pal['symbols'][want] if want is not None else 'none'!r}")
    # tiles: every rows variant, then every from-copy (far limbs copy near ones), in parts.json order
    # (build_mini.py order). Tile numbers count per layer in that order.
    built: dict[tuple[str, str], dict] = {}
    tiles: dict[str, list[dict]] = {L["part"]: [] for L in d.layers}
    ops: list[dict] = []
    order = [(L, n) for copies in (False, True) for L in d.layers for n in L.get("variants", [])
             if (L["part"], n) in d.variants and bool(d.variants[(L["part"], n)].get("from")) == copies]
    for L, name in order:
        part = L["part"]
        t = _variant(d, v, L, name, built)
        if t is None:
            continue
        built[(part, name)] = t
        t["tile"] = len(tiles[part]) + 1
        tiles[part].append({"index": t["tile"], "variant": name, "props": t["props"], "hex": t["raw"].hex()})
        ops.append({"op": "tile_new", "layer": part, "index": t["tile"], "hex": t["raw"].hex(), "variant": name,
                    "props": t["props"]})

    # cels: parents first, pos = parent pos + parent anchor - ref + offset (root: at)
    layer_no = {L["part"]: i + 1 for i, L in enumerate(d.layers)}
    parent = {L["part"]: L.get("parent") for L in d.layers}
    attach = {L["part"]: L.get("attach") for L in d.layers}

    def depth(p):   # rig_new_plan has refused unknown parents and cycles
        return 0 if parent[p] is None else 1 + depth(parent[p])

    cels, durations, tags = [], [], []
    tag_ms = {t["name"]: lua["frames"][t["from"] - 1] for t in lua["tags"]}
    f = 0
    for m in d.motions:
        mf = m["_file"]
        if m.get("direction", "forward") != "forward" or m.get("repeat", 0) != 0:
            d.add(mf, "E_ARGS", "direction must be forward and repeat 0 (rig_new makes those tags)")
        tags.append({"name": m["tag"], "from": f + 1, "to": f + len(m["frames"]), "direction": "forward", "repeat": 0})
        for i, fr in enumerate(m["frames"], 1):
            f += 1
            lab = f"{m['tag']}:{i}"
            if fr.get("label", lab) != lab:
                d.add(mf, "E_ARGS", f"frame {i} is labelled {fr.get('label')!r}, not {lab!r}")
            durations.append(fr.get("ms"))
            if not (isinstance(fr.get("ms"), int) and 10 <= fr["ms"] <= 10000):
                d.add(mf, "E_ARGS", f"{lab}: ms must be an integer 10-10000, not {fr.get('ms')!r}")
                continue
            if fr.get("ms") != tag_ms[m["tag"]]:
                ops.append({"op": "frame_duration", "frame": f, "ms": fr.get("ms")})
            placed: dict[str, dict] = {}
            qs = {}
            for q in fr.get("parts", []):
                if q.get("part") not in layer_no:
                    d.add(mf, "E_NOT_FOUND", f"{lab}: no part {q.get('part')!r}")
                elif q["part"] in qs:
                    d.add(mf, "E_ARGS", f"{lab}: {q['part']} is placed twice")
                else:
                    qs[q["part"]] = q
            broken = set()   # parts whose variant has a problem of its own: their children say nothing more
            for part in sorted(qs, key=depth):
                q = qs[part]
                t = built.get((part, q.get("variant")))
                if t is None or parent[part] in broken:
                    broken.add(part)
                    if (part, q.get("variant")) not in d.variants:
                        d.add(mf, "E_NOT_FOUND", f"{lab} {part}: no variant {q.get('variant')!r}; "
                                                 f"parts.json lists {[n for p, n in d.variants if p == part]}")
                    continue
                if parent[part] is None:
                    if not (isinstance(q.get("at"), list) and len(q["at"]) == 2):
                        d.add(mf, "E_ARGS", f"{lab} {part}: a root part needs at: [x, y]")
                        continue
                    pos = list(q["at"])
                else:
                    want = f"{parent[part]}.{attach[part]}"
                    par = placed.get(parent[part])
                    if q.get("anchor") != want:
                        d.add(mf, "E_ARGS", f"{lab} {part}: anchor {q.get('anchor')!r} is not {want!r}")
                        continue
                    if par is None:
                        d.add(mf, "E_NOT_FOUND", f"{lab} {part}: parent {parent[part]} is not placed")
                        continue
                    a = par["t"]["anchors"].get(attach[part])
                    if a is None:
                        d.add(mf, "E_NOT_FOUND", f"{lab} {part}: {parent[part]}.{par['variant']} has no anchor "
                                                 f"{attach[part]!r}")
                        continue
                    off = q.get("offset", [0, 0])
                    pos = [par["pos"][0] + a[0] - t["ref"][0] + off[0], par["pos"][1] + a[1] - t["ref"][1] + off[1]]
                if "pos" in q and list(q["pos"]) != pos:
                    d.add(mf, "E_ARGS", f"{lab} {part}: pos {q['pos']} in the file, the formula gives {pos}")
                z = q.get("z", 0)
                placed[part] = {"t": t, "variant": q["variant"], "pos": pos}
                cels.append({"layer": layer_no[part], "frame": f, "x": pos[0], "y": pos[1], "z": z, "opacity": 255,
                             "image_id": len(cels) + 1, "w": 1, "h": 1, "tile": t["tile"], "flags": 0})
                ops.append({"op": "cel_set", "layer": part, "frame": f, "expect": "none",
                            "set": {"tile": t["tile"], "x": pos[0], "y": pos[1], "z": z}})
    if d.problems:
        raise d.error()
    props = dict(lua["sprite_props"])
    if d.P.get("airborne_tags"):   # rig_new leaves it empty
        props["airborne_tags"] = d.P["airborne_tags"]
        ops.append({"op": "sprite_props", "set": {"airborne_tags": d.P["airborne_tags"]}})
    layers = [{"index": i + 1, "name": L["name"], "visible": True, "group": False, "tilemap": True, "opacity": 255,
               "blend_normal": True, "props": L["props"], "tile_size": list(L["tile_size"]), "tiles": tiles[L["name"]]}
              for i, L in enumerate(lua["layers"])]
    dump = {"aseprite": None, "width": lua["canvas"][0], "height": lua["canvas"][1], "color_mode": "indexed",
            "transparent": 0, "palette": list(lua["palette"]), "props": props, "layers": layers,
            "cels": sorted(cels, key=lambda c: (c["layer"], c["frame"])), "frames": durations, "tags": tags}
    return dump, ops


def _variant(d: Data, v: plan.View, L: dict, name: str, built: dict) -> dict | None:
    """{raw, ref, anchors, props} of one variant file, checked the way variant_new and palette_remap check."""
    part = L["part"]
    V = d.variants[(part, name)]
    file = d.rel("parts", f"{part}.{name}.json")
    n0 = len(d.problems)
    w, h = L["tile_size"]
    for k, want in (("part", part), ("variant", name), ("tile_size", [w, h])):
        if k in V and V[k] != want:
            d.add(file, "E_ARGS", f"{k} is {V[k]!r}, parts.json says {want!r}")
    allowed = v.allowed(part)
    if V.get("from"):
        src_part, _, src_name = V["from"].rpartition(".")
        src_part = src_part or part
        src = built.get((src_part, src_name))
        src_L = next((x for x in d.layers if x["part"] == src_part), None)
        if src is None:
            d.add(file, "E_NOT_FOUND", f"from {V['from']!r}: no such variant built before it")
            return None
        if src_L["tile_size"] != [w, h]:
            d.add(file, "E_ARGS", f"from: {src_part} tiles are {src_L['tile_size']}, {part} tiles are {[w, h]}")
            return None
        raw = bytearray(src["raw"])
        bad = sorted(set(raw) - allowed)
        if src_part != part and bad:
            d.add(file, "E_BAD_SYMBOL", f"{V['from']} uses colours {part} may not use: "
                                        f"{v.sym_names(bad)}; allowed {v.sym_names(allowed)}")
        ref = V.get("ref", src["ref"])
        anchors = V.get("anchors", src["anchors"])
        open_region = V.get("open_region", src["open_region"])
        budget = V.get("budget") or src["budget"]
        if V.get("remap"):
            m = {}
            for i, e in enumerate(V["remap"]):
                fr = _wrap(d, file, lambda: v.sym(e["from"], palette_hex=True))
                to = _wrap(d, file, lambda: v.sym(e["to"], part, palette_hex=True))
                if fr is None or to is None:
                    continue
                if fr in m and m[fr] != to:
                    d.add(file, "E_ARGS", f"remap[{i}]: colour mapped twice")
                m[fr] = to
            if not any(b in m and m[b] != b for b in raw):
                d.add(file, "E_NO_EFFECT", "remap: no pixel uses the mapped colours")
            raw = bytearray(m.get(b, b) for b in raw)
        if "rows" in V:   # build_mini.py re-reads the rows and stops when they differ
            got = ["".join(v.pal["symbols"][b] for b in raw[y * w:(y + 1) * w]) for y in range(h)]
            diff = [y for y in range(h) if y >= len(V["rows"]) or V["rows"][y] != got[y]]
            if diff or len(V["rows"]) != h:
                d.add(file, "E_ARGS", f"rows differ from {V['from']} + remap in row(s) {diff or [h]}; "
                                      f"row {diff[0] if diff else h}: want {got[diff[0]] if diff else ''!r}")
    else:
        rows = V.get("rows")
        if "ref" not in V:
            d.add(file, "E_ARGS", "ref is required with rows")
        if not isinstance(rows, list) or len(rows) != h or any(not isinstance(r, str) or len(r) != w for r in rows):
            lens = [len(r) if isinstance(r, str) else None for r in rows] if isinstance(rows, list) else None
            bad = [i for i, n in enumerate(lens or []) if n != w]
            d.add(file, "E_ARGS", f"rows: must be {h} rows of {w} symbols; got {len(rows or [])} rows"
                                  + (f", wrong length in row(s) {bad} ({[lens[i] for i in bad]})" if bad else ""))
            return None
        raw = bytearray()
        for y, row in enumerate(rows):
            for x, ch in enumerate(row):
                i = v.sym_index.get(ch)
                if i is None or i not in allowed:
                    d.add(file, "E_BAD_SYMBOL", f"symbol {ch!r} at ({x}, {y}) is not allowed for {part}; "
                                                f"allowed {v.sym_names(allowed)}", at=[x, y])
                    i = 0
                raw.append(i)
        ref, anchors, open_region, budget = V.get("ref", [0, 0]), V.get("anchors") or {}, \
            V.get("open_region") or [], V.get("budget")
    _wrap(d, file, plan.check_rects, open_region, "open_region")
    if budget:
        _wrap(d, file, plan.check_budget, budget)
    if len(d.problems) > n0:
        return None
    return {"raw": bytes(raw), "ref": list(ref), "anchors": {k: list(p) for k, p in anchors.items()},
            "open_region": [list(r) for r in open_region], "budget": budget,
            "props": plan._tile_props(ref, anchors, open_region, budget)}
