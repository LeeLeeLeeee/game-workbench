"""Edit planners: (rig, args) -> low-level ops for lua/apply_ops.lua plus the scope rule (spec 5-4, 5-5)."""
from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass, field

from .errors import ToolError, bad_args, not_found

HEX_RE = re.compile(r"^#[0-9a-f]{6}$")


@dataclass
class Plan:
    ops: list = field(default_factory=list)
    rule: str = "frames"          # frames | order | zero | frame_add | frame_remove
    allowed: set = field(default_factory=set)   # frame numbers (candidate numbering) that may change
    placement: bool = False       # cel edits: E_NO_EFFECT if no cel changes, a warning if none is visible
    frame_map: dict | None = None  # candidate frame -> parent frame (None = the inserted frame)
    copy_of: int | None = None
    colors: dict | None = None    # replacement colors.json for the candidate
    criteria_change: bool = False
    extra: dict = field(default_factory=dict)
    tile_preview: tuple | None = None   # (part, parent tile or None, candidate tile)
    post: object = None           # callable(old_view, new_view) -> (extra, warnings)
    dry: dict | None = None       # dry run: no candidate, return this


class View:
    """rig.json plus the raw dump, with the lookups the planners and read tools need."""

    def __init__(self, rig: dict, dump: dict, colors: dict | None):
        self.rig, self.dump, self.colors = rig, dump, colors
        self.frames = {f["frame"]: f for f in rig["frames"]}
        self.labels = {f["frame"]: f["label"] for f in rig["frames"]}
        self.parts = rig["parts"]
        self.pal = rig["palette"]
        self.sym_index = {s: i for i, s in enumerate(self.pal["symbols"])}
        self.layer_dump = {L["name"]: L for L in dump["layers"]}

    # frames ------------------------------------------------------------
    def tag(self, name: str) -> dict:
        for t in self.rig["tags"]:
            if t["name"] == name:
                return t
        raise not_found("tag", name, [t["name"] for t in self.rig["tags"]])

    def frame_no(self, spec: str) -> int:
        if spec.startswith("#"):
            n = int(spec[1:])
            if n in self.frames:
                return n
        else:
            tag, i = spec.rsplit(":", 1)
            t = self.tag(tag)
            n = t["from"] + int(i) - 1
            if t["from"] <= n <= t["to"]:
                return n
        raise not_found("frame", spec, list(self.labels.values()))

    def frame_nos(self, specs: list[str]) -> list[int]:
        out = set()
        for s in specs:
            if s == "*":
                out.update(self.frames)
            elif s.endswith(":*"):
                t = self.tag(s[:-2])
                out.update(range(t["from"], t["to"] + 1))
            else:
                out.add(self.frame_no(s))
        return sorted(out)

    # parts -----------------------------------------------------------------
    def part(self, name: str) -> dict:
        if name not in self.parts:
            raise not_found("part", name, self.parts)
        return self.parts[name]

    def variant(self, part: str, name: str) -> dict:
        p = self.part(part)
        if name not in p["variants"]:
            raise not_found("variant", f"{part}.{name}", p["variants"])
        return p["variants"][name]

    def group(self, name: str) -> list[str]:
        if name not in self.rig["groups"]:
            raise not_found("group", name, self.rig["groups"])
        return self.rig["groups"][name]

    def children(self, part: str) -> list[str]:
        return [n for n, p in self.parts.items() if p["parent"] == part]

    def descendants(self, part: str) -> list[str]:
        out, todo = [], self.children(part)
        while todo:
            c = todo.pop(0)
            if c not in out and c != part:
                out.append(c)
                todo += self.children(c)
        return out

    def placement(self, f: int, part: str) -> dict | None:
        for q in self.frames[f]["parts"]:
            if q["part"] == part:
                return q
        return None

    def placed(self, f: int, part: str) -> dict:
        q = self.placement(f, part)
        if q is None:
            raise ToolError("E_NOT_FOUND", f"{self.labels[f]}: {part} is not placed",
                            {"kind": "placement", "name": f"{self.labels[f]} {part}",
                             "choices": [x["part"] for x in self.frames[f]["parts"]]})
        return q

    # tiles -------------------------------------------------------------------
    def tile_dump(self, part: str, tile: int) -> dict:
        for t in self.layer_dump[part].get("tiles", []):
            if t["index"] == tile:
                return t
        raise not_found("tile", f"{part}#{tile}", [f"#{t['index']}" for t in self.layer_dump[part].get("tiles", [])])

    def tile_raw(self, part: str, tile: int) -> bytes:
        return bytes.fromhex(self.tile_dump(part, tile)["hex"])

    def tile_meta(self, part: str, tile: int) -> tuple[list, dict]:
        for v in self.parts[part]["variants"].values():
            if v["tile"] == tile:
                return v["ref"], v["anchors"]
        props = self.tile_dump(part, tile).get("props")
        props = props if isinstance(props, dict) else {}
        ref = props.get("ref")
        ref = [ref["x"], ref["y"]] if isinstance(ref, dict) else [0, 0]
        anchors = props.get("anchors") if isinstance(props.get("anchors"), dict) else {}
        return ref, {k: [p["x"], p["y"]] for k, p in anchors.items() if isinstance(p, dict)}

    def next_tile(self, part: str) -> int:
        return len(self.layer_dump[part].get("tiles", [])) + 1

    def resolve_variant(self, part: str, name: str) -> tuple[str | None, int]:
        """A variant name or "#<tile>" -> (name or None, tile)."""
        p = self.part(part)
        if name.startswith("#"):
            tile = int(name[1:])
            self.tile_dump(part, tile)
            nm = next((k for k, v in p["variants"].items() if v["tile"] == tile), None)
            return nm, tile
        return name, self.variant(part, name)["tile"]

    # colours -------------------------------------------------------------------
    def index_name(self, i: int) -> str:
        if i == 0:
            return "transparent"
        for k, v in self.pal["steps"].items():
            if v == i:
                return k
        return self.pal["colors"][i][:7] if i < len(self.pal["colors"]) else f"#idx{i}"

    def allowed(self, part: str) -> set[int]:
        out = {0}
        if "outline" in self.pal["steps"]:
            out.add(self.pal["steps"]["outline"])
        if self.colors:
            for ramp in (self.colors.get("parts") or {}).get(part, []):
                out.update(self.pal["ramps"].get(ramp, []))
        return out

    def sym_names(self, idxs) -> list[str]:
        return [self.pal["symbols"][i] + "=" + self.index_name(i) for i in sorted(idxs)]

    def sym(self, s: str, part: str | None = None, *, palette_hex: bool = False) -> int:
        """Sym / ColorRef -> palette index. With part, the index must be allowed for that part."""
        idx = None
        if isinstance(s, int):
            idx = s if 0 <= s < len(self.pal["colors"]) else None
        elif s == ".":
            idx = 0
        elif len(s) == 1 and s in self.sym_index:
            idx = self.sym_index[s]
        elif s in self.pal["steps"]:
            idx = self.pal["steps"][s]
        elif palette_hex and HEX_RE.match(s.lower()):
            for i, c in enumerate(self.pal["colors"]):
                if i and c.lower() == s.lower() + "ff":
                    idx = i
                    break
        allowed = self.allowed(part) if part else set(range(len(self.pal["colors"])))
        if idx is None or idx not in allowed:
            raise ToolError("E_BAD_SYMBOL", f"symbol {s!r} is not allowed" + (f" for {part}" if part else ""),
                            {"symbol": s, "allowed": self.sym_names(allowed)})
        return idx


def state(pl: dict | None):
    if pl is None:
        return "none"
    return {"tile": pl["tile"], "x": pl["pos"][0], "y": pl["pos"][1], "z": pl["z"]}


class CelOps:
    """Collects cel_set ops, one per (part, frame), each expecting the parent's state."""

    def __init__(self, view: View):
        self.v = view
        self.ops: dict[tuple[str, int], dict] = {}

    def set(self, part: str, f: int, *, tile=None, pos=None, z=None, delete=False):
        pl = self.v.placement(f, part)
        key = (part, f)
        prev = self.ops.get(key, {}).get("set")
        if delete:
            new = "delete"
        else:
            base = prev if isinstance(prev, dict) else state(pl) if pl else {"tile": None, "x": 0, "y": 0, "z": 0}
            new = {"tile": base["tile"] if tile is None else tile,
                   "x": base["x"] if pos is None else pos[0], "y": base["y"] if pos is None else pos[1],
                   "z": base["z"] if z is None else z}
        self.ops[key] = {"op": "cel_set", "layer": part, "frame": f, "expect": state(pl), "set": new}

    def move(self, part: str, f: int, d) -> None:
        cur = self.ops.get((part, f), {}).get("set")
        pl = self.v.placement(f, part)
        if pl is None:
            return
        base = cur if isinstance(cur, dict) else state(pl)
        self.set(part, f, pos=[base["x"] + d[0], base["y"] + d[1]])

    def list(self) -> list[dict]:
        return list(self.ops.values())


def cels_change(ops: list[dict]) -> bool:
    """True when some cel_set op leaves a cel different from what it expects now."""
    for op in ops:
        if op["op"] != "cel_set":
            continue
        if op["set"] == "delete":
            if op["expect"] != "none":
                return True
        elif op["expect"] == "none" or any(op["set"][k] != op["expect"][k] for k in ("tile", "x", "y", "z")):
            return True
    return False


def _sub(a, b):
    return [a[0] - b[0], a[1] - b[1]]


def _add(a, b):
    return [a[0] + b[0], a[1] + b[1]]


def pt_prop(p):
    return {"x": int(p[0]), "y": int(p[1])}


def rect_prop(r):
    return {"x": int(r[0]), "y": int(r[1]), "w": int(r[2]), "h": int(r[3])}


def check_rects(rects, field_name):
    for i, r in enumerate(rects):
        if r[2] < 1 or r[3] < 1:
            raise bad_args(f"{field_name}[{i}]", "w and h must be >= 1")


def check_budget(b, field_name="budget"):
    for k in ("dw", "dh", "dpx"):
        if b[k][0] > b[k][1]:
            raise bad_args(f"{field_name}.{k}", "min must be <= max")


# --- placement tools ------------------------------------------------------------

def plan_part_move(v: View, a: dict) -> Plan:
    if ("part" in a) == ("group" in a):
        raise bad_args("part", "give exactly one of part, group")
    if "group" in a and "with_children" in a:
        raise bad_args("with_children", "not allowed with group")
    frames = v.frame_nos(a["frames"])
    if "part" in a:
        v.part(a["part"])
        targets = [a["part"]] + (v.descendants(a["part"]) if a.get("with_children", True) else [])
    else:
        targets = v.group(a["group"])
    ops = CelOps(v)
    for f in frames:
        if "part" in a:
            v.placed(f, a["part"])
        hit = [t for t in targets if v.placement(f, t)]
        if not hit:
            raise ToolError("E_NOT_FOUND", f"{v.labels[f]}: no part of group {a['group']} is placed",
                            {"kind": "placement", "name": f"{v.labels[f]} {a['group']}",
                             "choices": [x["part"] for x in v.frames[f]["parts"]]})
        for t in hit:
            ops.move(t, f, [a["dx"], a["dy"]])
    return Plan(ops=ops.list(), allowed=set(frames), placement=True)


def plan_part_place(v: View, a: dict) -> Plan:
    part = a["part"]
    P = v.part(part)
    frames = v.frame_nos(a["frames"])
    at = a.get("at", "anchor")
    removing = "variant" in a and a["variant"] is None
    if at == "anchor" and P["parent"] is None and not removing:
        raise bad_args("at", "a root part has no anchor; give [x, y]")
    ops = CelOps(v)
    for f in frames:
        pl = v.placement(f, part)
        if removing:
            if pl:
                ops.set(part, f, delete=True)
            continue
        if "variant" not in a and pl is not None:
            tile = pl["tile"]
            ref, _ = v.tile_meta(part, tile)
        else:
            name = a.get("variant") or P["base_variant"]
            if name is None:
                raise not_found("variant", f"{part}.(base)", P["variants"])
            V = v.variant(part, name)
            tile, ref = V["tile"], V["ref"]
        if at == "anchor":
            par = v.placed(f, P["parent"])
            aw = par["anchors_w"].get(P["attach"])
            if aw is None:
                raise not_found("anchor", f"{P['parent']}.{par['variant']}.{P['attach']}", par["anchors_w"])
            pos = _sub(aw, ref)
        else:
            pos = list(at)
        ops.set(part, f, tile=tile, pos=pos, z=pl["z"] if pl else 0)
        if pl and a.get("with_children", True):
            d = _sub(pos, pl["pos"])
            if d != [0, 0]:
                for c in v.descendants(part):
                    ops.move(c, f, d)
    return Plan(ops=ops.list(), allowed=set(frames), placement=True)


def plan_variant_swap(v: View, a: dict) -> Plan:
    part = a["part"]
    v.part(part)
    newV = v.variant(part, a["variant"])
    frames = v.frame_nos(a["frames"])
    ops = CelOps(v)
    for f in frames:
        pl = v.placed(f, part)
        old_ref, old_anchors = v.tile_meta(part, pl["tile"])
        new_pos = _add(pl["pos"], _sub(old_ref, newV["ref"]))
        ops.set(part, f, tile=newV["tile"], pos=new_pos)
        if not a.get("with_children", True):
            continue
        for c in v.children(part):
            cpl = v.placement(f, c)
            if not cpl:
                continue
            attach = v.parts[c]["attach"]
            if attach not in newV["anchors"]:
                raise not_found("anchor", f"{part}.{a['variant']}.{attach}", newV["anchors"])
            new_aw = _add(new_pos, newV["anchors"][attach])
            old_aw = _add(pl["pos"], old_anchors[attach]) if attach in old_anchors else cpl["ref_w"]
            d = _sub(new_aw, old_aw)
            if d != [0, 0]:
                for q in [c] + v.descendants(c):
                    ops.move(q, f, d)
    return Plan(ops=ops.list(), allowed=set(frames), placement=True)


def plan_part_order(v: View, a: dict) -> Plan:
    modes = [k for k in ("below", "above", "reset") if k in a]
    if len(modes) != 1:
        raise bad_args("below", "give exactly one of below, above, reset")
    part = a["part"]
    P = v.part(part)
    frames = v.frame_nos(a["frames"])
    ops = CelOps(v)
    zs = {}
    for f in frames:
        pl = v.placed(f, part)
        if "reset" in a:
            z = 0
        else:
            T = a.get("below") or a.get("above")
            v.part(T)
            tpl = v.placed(f, T)
            lp, lt, zt = P["layer"], v.parts[T]["layer"], tpl["z"]
            key0, keyt = (lp, 0), (lt + zt, zt)
            z1 = lt + zt - lp
            if "below" in a:
                z = 0 if key0 < keyt else (z1 if z1 < zt else z1 - 1)
            else:
                z = 0 if key0 > keyt else (z1 if z1 > zt else z1 + 1)
        zs[v.labels[f]] = z
        ops.set(part, f, z=z)

    def post(old: View, new: View):
        draw, crossed = {}, {}
        for f in frames:
            lab = new.labels[f]
            before, after = old.frames[f]["draw_order"], new.frames[f]["draw_order"]
            draw[lab] = after
            if part in before and part in after:
                bi, ai = before.index(part), after.index(part)
                crossed[lab] = [q for q in after if q != part and q in before
                                and (before.index(q) < bi) != (after.index(q) < ai)]
            else:
                crossed[lab] = []
        if all(old.frames[f]["draw_order"] == new.frames[f]["draw_order"] for f in frames):
            raise ToolError("E_NO_EFFECT", "draw order did not change", {})
        return {"z": zs, "draw_order": draw, "crossed": crossed}, []

    return Plan(ops=ops.list(), rule="order", allowed=set(frames), post=post)


# --- frames -----------------------------------------------------------------------

def _tags_after(v: View, change) -> list[dict]:
    return [{"name": t["name"], **dict(zip(("from", "to"), change(t)))} for t in v.rig["tags"]]


def plan_frame_add(v: View, a: dict) -> Plan:
    tag = v.tag(a["tag"])
    if a["after"] == "start":
        at = tag["from"]
    else:
        n = v.frame_no(a["after"])
        if not tag["from"] <= n <= tag["to"]:
            raise bad_args("after", f"frame {a['after']} is not in tag {a['tag']}")
        at = n + 1
    src = v.frame_no(a["copy_of"])

    def change(t):
        if t["name"] == tag["name"]:
            return t["from"], t["to"] + 1
        if t["from"] >= at:
            return t["from"] + 1, t["to"] + 1
        return t["from"], t["to"]

    n_frames = len(v.frames)
    fmap = {n: (n if n < at else None if n == at else n - 1) for n in range(1, n_frames + 2)}
    ops = [{"op": "frame_insert", "at": at, "copy_of": src}, {"op": "tags_set", "tags": _tags_after(v, change)}]

    def post(old: View, new: View):
        return {"frame": new.labels[at]}, []

    return Plan(ops=ops, rule="frame_add", allowed={at}, frame_map=fmap, copy_of=src, post=post)


def plan_frame_remove(v: View, a: dict) -> Plan:
    gone = v.frame_nos(a["frames"])
    for t in v.rig["tags"]:
        if all(f in gone for f in range(t["from"], t["to"] + 1)):
            raise ToolError("E_IN_USE", f"tag {t['name']} would become empty",
                            {"frames": [v.labels[f] for f in gone if t["from"] <= f <= t["to"]]})
    if len(gone) >= len(v.frames):
        raise ToolError("E_IN_USE", "cannot remove every frame", {"frames": [v.labels[f] for f in gone]})

    def change(t):
        return (t["from"] - sum(1 for g in gone if g < t["from"]), t["to"] - sum(1 for g in gone if g <= t["to"]))

    keep = [f for f in sorted(v.frames) if f not in gone]
    ops = [{"op": "frame_remove", "frame": f} for f in sorted(gone, reverse=True)]
    ops.append({"op": "tags_set", "tags": _tags_after(v, change)})
    return Plan(ops=ops, rule="frame_remove", frame_map={i + 1: f for i, f in enumerate(keep)},
                extra={"removed": [v.labels[f] for f in gone]})


def plan_frame_duration(v: View, a: dict) -> Plan:
    frames = v.frame_nos(a["frames"])
    return Plan(ops=[{"op": "frame_duration", "frame": f, "ms": a["ms"]} for f in frames], rule="zero")


# --- tiles --------------------------------------------------------------------------

def _apply_edits(v: View, part: str, raw: bytearray, w: int, h: int, edits: list[dict]) -> list[list[int]]:
    """Check Edit list against raw (E_OUT_OF_TILE, E_BAD_SYMBOL, E_BEFORE_MISMATCH); return [x, y, before, after]."""
    seen, out, bad = set(), [], []
    for i, e in enumerate(edits):
        x, y = e["x"], e["y"]
        if not (0 <= x < w and 0 <= y < h):
            raise ToolError("E_OUT_OF_TILE", f"({x}, {y}) is outside the {w}x{h} tile",
                            {"x": x, "y": y, "tile_size": [w, h]})
        if (x, y) in seen:
            raise bad_args(f"edits[{i}]", f"pixel ({x}, {y}) appears twice")
        seen.add((x, y))
        b = v.sym(e["before"])
        af = v.sym(e["after"], part)
        actual = raw[y * w + x]
        if actual != b:
            bad.append({"x": x, "y": y, "before": e["before"], "actual": v.pal["symbols"][actual]})
        out.append([x, y, b, af])
    if bad:
        raise ToolError("E_BEFORE_MISMATCH", f"{len(bad)} before value(s) differ", {"mismatches": bad})
    for x, y, _, af in out:
        raw[y * w + x] = af
    return out


def _tile_props(ref, anchors, open_region, budget) -> dict:
    p = {"ref": pt_prop(ref), "anchors": {k: pt_prop(q) for k, q in anchors.items()},
         "open_region": [rect_prop(r) for r in open_region]}
    if budget:
        p["budget"] = budget
    return p


def plan_variant_new(v: View, a: dict) -> Plan:
    part = a["part"]
    P = v.part(part)
    w, h = P["tile_size"]
    if a["name"] in P["variants"]:
        raise ToolError("E_EXISTS", f"{part}.{a['name']} exists", {"name": a["name"]})
    if ("from" in a) == ("rows" in a):
        raise bad_args("from", "give exactly one of from, rows")
    if "rows" in a:
        if "ref" not in a:
            raise bad_args("ref", "is required with rows")
        rows = a["rows"]
        if len(rows) != h or any(len(r) != w for r in rows):
            raise bad_args("rows", f"must be {h} rows of {w} symbols")
        allowed = v.allowed(part)
        raw = bytearray()
        for row in rows:
            for ch in row:
                if ch not in v.sym_index or v.sym_index[ch] not in allowed:
                    raise ToolError("E_BAD_SYMBOL", f"symbol {ch!r} is not allowed for {part}",
                                    {"symbol": ch, "allowed": v.sym_names(allowed)})
                raw.append(v.sym_index[ch])
        ref, anchors, open_region, budget = a["ref"], {}, [], None
    else:
        # "<variant>" of this part, or "<part>.<variant>" of a part with the same tile size (far limb from near limb)
        src_part, _, src_name = a["from"].rpartition(".")
        src_part = src_part or part
        if v.part(src_part)["tile_size"] != P["tile_size"]:
            raise bad_args("from", f"{src_part} tiles are {v.parts[src_part]['tile_size']}, {part} tiles are {[w, h]}")
        src = v.variant(src_part, src_name)
        raw = bytearray(v.tile_raw(src_part, src["tile"]))
        if src_part != part:
            bad = sorted(set(raw) - v.allowed(part))
            if bad:
                raise ToolError("E_BAD_SYMBOL", f"{a['from']} uses colours {part} may not use",
                                {"symbol": v.pal["symbols"][bad[0]], "allowed": v.sym_names(v.allowed(part))})
        ref, anchors, open_region, budget = src["ref"], dict(src["anchors"]), list(src["open_region"]), src["budget"]
    ref = a.get("ref", ref)
    anchors = a.get("anchors", anchors)
    open_region = a.get("open_region", open_region)
    check_rects(open_region, "open_region")
    if "budget" in a:
        check_budget(a["budget"])
        budget = a["budget"]
    if a.get("edits"):
        _apply_edits(v, part, raw, w, h, a["edits"])
    tile = v.next_tile(part)
    op = {"op": "tile_new", "layer": part, "index": tile, "hex": bytes(raw).hex(), "variant": a["name"],
          "props": _tile_props(ref, anchors, open_region, budget)}
    return Plan(ops=[op], rule="zero", criteria_change=("budget" in a or "open_region" in a),
                extra={"variant": a["name"], "tile": tile, "tile_sha256": hashlib.sha256(bytes(raw)).hexdigest()},
                tile_preview=(part, None, tile))


def plan_variant_patch(v: View, a: dict) -> Plan:
    part = a["part"]
    P = v.part(part)
    V = v.variant(part, a["variant"])
    w, h = P["tile_size"]
    raw = bytearray(v.tile_raw(part, V["tile"]))
    edits = _apply_edits(v, part, raw, w, h, a["edits"])
    px = sum(1 for e in edits if e[2] != e[3])
    if not px:
        raise ToolError("E_NO_EFFECT", "no pixel changes", {})
    allowed = {f for f, lab in v.labels.items() if lab in V["used_in"]}
    return Plan(ops=[{"op": "tile_pixels", "layer": part, "tile": V["tile"], "edits": edits}],
                allowed=allowed, extra={"tile_px": px}, tile_preview=(part, V["tile"], V["tile"]))


def plan_variant_remove(v: View, a: dict) -> Plan:
    part = a["part"]
    P = v.part(part)
    V = v.variant(part, a["variant"])
    if V["used_in"] or P["base_variant"] == a["variant"]:
        raise ToolError("E_IN_USE", f"{part}.{a['variant']} is used" if V["used_in"] else "the base variant cannot be removed",
                        {"frames": V["used_in"]})
    return Plan(ops=[{"op": "tile_remove", "layer": part, "tile": V["tile"], "variant": a["variant"]}], rule="zero")


def plan_variant_rename(v: View, a: dict) -> Plan:
    part = a["part"]
    P = v.part(part)
    old, tile = v.resolve_variant(part, a["variant"])
    if a["to"] in P["variants"]:
        raise ToolError("E_EXISTS", f"{part}.{a['to']} exists", {"name": a["to"]})
    ops = [{"op": "tile_props", "layer": part, "tile": tile, "variant": a["to"], **({"expect_variant": old} if old else {})}]
    if old and P["base_variant"] == old:
        ops.append({"op": "layer_props", "layer": part, "set": {"base_variant": a["to"]}})
    return Plan(ops=ops, rule="zero", extra={"variant": a["to"], "tile": tile})


def plan_anchor_set(v: View, a: dict) -> Plan:
    part = a["part"]
    V = v.variant(part, a["variant"])
    op = {"op": "tile_props", "layer": part, "tile": V["tile"], "expect_variant": a["variant"]}
    if a["name"] == "ref":
        if a["at"] is None:
            raise bad_args("at", "ref cannot be deleted")
        op["set"] = {"ref": pt_prop(a["at"])}
    else:
        anchors = dict(V["anchors"])
        if a["at"] is None:
            if a["name"] not in anchors:
                raise not_found("anchor", f"{part}.{a['variant']}.{a['name']}", anchors)
            del anchors[a["name"]]
        else:
            anchors[a["name"]] = a["at"]
        op["set"] = {"anchors": {k: pt_prop(q) for k, q in anchors.items()}}
    return Plan(ops=[op], rule="zero", criteria_change=True)


SPRITE_KEYS = {"ground_y", "base_tag", "airborne_tags", "groups", "rules"}
PART_KEYS = {"parent", "attach", "slack", "kind", "base_variant", "budget"}
VARIANT_KEYS = {"open_region", "budget"}
CRITERIA_KEYS = {"ground_y", "base_tag", "airborne_tags", "rules", "slack", "base_variant", "budget", "open_region"}


def check_rules(rules, part_names, field_name="rules"):
    need = {"inside": ("part", "of"), "not_cover": ("part", "target"), "above": ("part", "target"),
            "one_variant": ("parts",), "variants": ("part", "allow"), "hang": ("part", "of", "target")}
    for i, r in enumerate(rules):
        keys = need[r["type"]]
        extra = set(r) - {"type", "tags", *keys, *(("max_dx",) if r["type"] == "hang" else ())}
        if extra or any(k not in r for k in keys):
            raise bad_args(f"{field_name}[{i}]", f"{r['type']} takes {', '.join(keys)} (+ tags)")
        names = r.get("parts", []) + [r[k] for k in ("part", "of", "target") if k in r]
        for n in names:
            if n not in part_names:
                raise not_found("part", n, part_names)


def plan_meta_set(v: View, a: dict) -> Plan:
    from .schema import BUDGET, GROUPS, NAME, RECT, RULE, validate  # local: avoid import cycle
    scope, s = a["scope"], a["set"]
    keys = {"sprite": SPRITE_KEYS, "part": PART_KEYS, "variant": VARIANT_KEYS}[scope]
    for k in s:
        if k not in keys:
            raise bad_args(f"set.{k}", f"unknown {scope} key; allowed: {sorted(keys)}")
    if scope == "sprite" and ("part" in a or "variant" in a):
        raise bad_args("part", "not used with scope sprite")
    if scope == "part" and ("part" not in a or "variant" in a):
        raise bad_args("part", "scope part needs part and no variant")
    if scope == "variant" and ("part" not in a or "variant" not in a):
        raise bad_args("variant", "scope variant needs part and variant")
    sets, unset = {}, []
    for k, val in s.items():
        f = f"set.{k}"
        if val is None:
            unset.append(k)
            continue
        if k == "ground_y":
            sets[k] = validate(val, {"type": "integer"}, f)
        elif k == "base_tag":
            v.tag(validate(val, NAME, f))
            sets[k] = val
        elif k == "airborne_tags":
            sets[k] = validate(val, {"type": "array", "items": NAME}, f)
            for t in sets[k]:
                v.tag(t)
        elif k == "groups":
            sets[k] = validate(val, GROUPS, f)
            for g in sets[k].values():
                for n in g:
                    v.part(n)
        elif k == "rules":
            sets[k] = validate(val, {"type": "array", "items": RULE}, f)
            check_rules(sets[k], v.parts, f)
        elif k == "parent":
            val = validate(val, NAME, f)
            v.part(val)
            if val == a["part"] or val in v.descendants(a["part"]):
                raise bad_args(f, "parent would make a cycle")
            sets[k] = val
        elif k == "attach":
            sets[k] = validate(val, NAME, f)
        elif k == "slack":
            sets[k] = validate(val, {"type": "integer", "minimum": 0, "maximum": 4}, f)
        elif k == "kind":
            sets[k] = validate(val, {"enum": ["body", "equip", "fx"]}, f)
        elif k == "base_variant":
            v.variant(a["part"], validate(val, NAME, f))
            sets[k] = val
        elif k == "budget":
            sets[k] = validate(val, BUDGET, f)
            check_budget(sets[k], f)
        elif k == "open_region":
            rects = validate(val, {"type": "array", "items": RECT}, f)
            check_rects(rects, f)
            sets[k] = [rect_prop(r) for r in rects]
    if scope == "sprite":
        op = {"op": "sprite_props"}
    elif scope == "part":
        v.part(a["part"])
        op = {"op": "layer_props", "layer": a["part"]}
    else:
        V = v.variant(a["part"], a["variant"])
        op = {"op": "tile_props", "layer": a["part"], "tile": V["tile"], "expect_variant": a["variant"]}
    op.update({"set": sets, "unset": unset})
    return Plan(ops=[op], rule="zero", criteria_change=bool(CRITERIA_KEYS & set(s)))


# --- colours ------------------------------------------------------------------------

def plan_ramp_set(v: View, a: dict) -> Plan:
    if not v.colors or a["ramp"] not in v.colors.get("ramps", {}):
        raise not_found("ramp", a["ramp"], (v.colors or {}).get("ramps", {}))
    old = v.colors["ramps"][a["ramp"]]
    new = [c.lower() for c in a["colors"]]
    if len(new) != len(old):
        raise bad_args("colors", f"ramp {a['ramp']} has {len(old)} steps")
    idxs = v.pal["ramps"].get(a["ramp"], [])
    if len(idxs) != len(old):
        raise ToolError("E_PALETTE", f"ramp {a['ramp']} is not fully in the palette", {"size": len(v.pal["colors"])})
    ops = [{"op": "palette_entry", "index": i, "before": v.pal["colors"][i], "color": c + "ff"}
           for i, c in zip(idxs, new) if v.pal["colors"][i][:7] != c]
    if not ops:
        raise ToolError("E_NO_EFFECT", "ramp colours are already these", {})
    colors = dict(v.colors)
    colors["ramps"] = dict(colors["ramps"])
    colors["ramps"][a["ramp"]] = new
    steps = {f"{a['ramp']}.{k}" for k in range(len(old))}
    allowed = set()
    for f, fr in v.frames.items():
        for q in fr["parts"]:
            if q["variant"] and steps & set(v.parts[q["part"]]["variants"][q["variant"]]["colors"]):
                allowed.add(f)
    return Plan(ops=ops, allowed=allowed, colors=colors)


def plan_palette_remap(v: View, a: dict) -> Plan:
    part = a["part"]
    P = v.part(part)
    names = [a["variant"]] if "variant" in a else list(P["variants"])
    for n in names:
        v.variant(part, n)
    m = {}
    for i, e in enumerate(a["map"]):
        fr = v.sym(e["from"], palette_hex=True)
        to = v.sym(e["to"], part, palette_hex=True)
        if fr in m and m[fr] != to:
            raise bad_args(f"map[{i}]", "colour mapped twice")
        m[fr] = to
    w = P["tile_size"][0]
    ops, by_variant, would = [], {}, {}
    for n in names:
        V = P["variants"][n]
        raw = v.tile_raw(part, V["tile"])
        edits = [[k % w, k // w, b, m[b]] for k, b in enumerate(raw) if b in m and m[b] != b]
        if edits:
            ops.append({"op": "tile_pixels", "layer": part, "tile": V["tile"], "edits": edits})
            by_variant[n] = len(edits)
            would[n] = [[x, y, v.index_name(b), v.index_name(t)] for x, y, b, t in edits]
    if a.get("dry_run"):
        return Plan(dry={"would_change": would})
    if not ops:
        raise ToolError("E_NO_EFFECT", "no pixel uses the mapped colours", {})
    allowed = {f for f, lab in v.labels.items() for n in by_variant if lab in P["variants"][n]["used_in"]}
    return Plan(ops=ops, allowed=allowed, extra={"px_by_variant": by_variant})


def _dropped_pair(f: dict, gone: set[str], used) -> bool:
    """An A1/A2 finding about a colour the reorder drops (undeclared, no pixel uses it)."""
    d = f.get("data") or {}
    if f.get("check") == "A2":
        return str(d.get("a")).lower() in gone or str(d.get("b")).lower() in gone
    if f.get("check") == "A1" and "indices" in d:  # the same colour twice in the palette
        return sum(1 for i in d["indices"] if i in used) < 2
    return False


def plan_palette_reorder(v: View, a: dict, colour_fails) -> Plan:
    if not v.colors:
        raise ToolError("E_OFF_RAMP", "colors.json is missing", {"colors": []})
    c = v.colors
    new = ["#00000000", c["outline"].lower() + "ff"] + [x.lower() + "ff" for r in c["material_order"] for x in c["ramps"][r]]
    old = v.pal["colors"]
    used: dict[int, list] = {}
    for name, L in v.layer_dump.items():
        if L.get("tilemap"):
            for t in L.get("tiles", []):
                for b in set(bytes.fromhex(t["hex"])):
                    if b:
                        used.setdefault(b, []).append({"part": name, "variant": t.get("variant") or f"#{t['index']}"})
        elif not L.get("group"):
            for k in (L.get("used") or {}):
                used.setdefault(int(k), []).append({"part": name, "variant": None})
    pos = {}
    for i, col in enumerate(new):
        pos.setdefault(col, i)
    # Spec 7-3 step 1, leaving out pairs with a colour step 4 drops: otherwise an unused near-duplicate
    # (left behind by palette_remap) blocks the only tool that removes palette entries.
    gone = {old[i][:7].lower() for i in range(1, len(old)) if old[i] not in pos} \
        - {old[i][:7].lower() for i in used if i < len(old)}
    fails = [f for f in colour_fails() if not _dropped_pair(f, gone, used)]
    if fails:
        raise ToolError("E_CHECK_FAIL", "A1/A2 colour checks fail; fix them first", {"findings": fails})
    if len(new) > 36:
        raise ToolError("E_PALETTE", f"palette would have {len(new)} colours (max 36)", {"size": len(new)})
    off = []
    for i, where in sorted(used.items()):
        if i >= len(old) or old[i] not in pos:
            px = 0
            for name, L in v.layer_dump.items():
                for t in L.get("tiles", []):
                    px += bytes.fromhex(t["hex"]).count(i)
                px += int((L.get("used") or {}).get(str(i), 0))
            off.append({"hex": old[i][:7] if i < len(old) else f"#idx{i}", "px": px, "where": where})
    if off:
        raise ToolError("E_OFF_RAMP", "pixels use colours outside colors.json; remap them first", {"colors": off})
    old_to_new = {0: 0}
    for i in range(1, len(old)):
        if old[i] in pos and pos[old[i]] != 0:
            old_to_new[i] = pos[old[i]]
    dropped = [i for i in range(1, len(old)) if i not in old_to_new]
    result = {"old_to_new": {str(k): n for k, n in old_to_new.items()}, "dropped": dropped, "palette": new}
    if a.get("dry_run"):
        return Plan(dry=result)
    lut = [old_to_new.get(i, 0) for i in range(256)]
    return Plan(ops=[{"op": "reindex", "map": lut, "colors": new}], rule="zero", extra=result)


PLANNERS = {
    "part_move": plan_part_move, "part_place": plan_part_place, "variant_swap": plan_variant_swap,
    "part_order": plan_part_order, "frame_add": plan_frame_add, "frame_remove": plan_frame_remove,
    "frame_duration": plan_frame_duration, "variant_new": plan_variant_new, "variant_patch": plan_variant_patch,
    "variant_remove": plan_variant_remove, "variant_rename": plan_variant_rename, "anchor_set": plan_anchor_set,
    "meta_set": plan_meta_set, "ramp_set": plan_ramp_set, "palette_remap": plan_palette_remap,
}


# --- verification ---------------------------------------------------------------------

def _norm(x):
    if isinstance(x, dict):
        return {k: _norm(v) for k, v in sorted(x.items())} if x else None
    if isinstance(x, list):
        return [_norm(v) for v in x] if x else None
    return x


def verify(ops: list[dict], dump: dict) -> list[dict]:
    """Re-read values against what each op asked for (spec 5-5 step 4). Raises E_VERIFY."""
    layers = {L["name"]: L for L in dump["layers"]}
    cels = {(dump["layers"][c["layer"] - 1]["name"], c["frame"]): c for c in dump["cels"]}
    out = []

    def check(what, want, got):
        if _norm(want) != _norm(got):
            raise ToolError("E_VERIFY", f"{what}: wanted {want}, got {got}", {"what": what, "want": want, "got": got})
        out.append({"what": what, "want": want, "got": got})

    def tile(layer, index):
        return next((t for t in layers[layer].get("tiles", []) if t["index"] == index), None)

    def props_check(what, props, op):
        props = props if isinstance(props, dict) else {}
        for k, val in (op.get("set") or {}).items():
            check(f"{what} {k}", val, props.get(k))
        for k in op.get("unset") or []:
            check(f"{what} {k}", None, props.get(k))

    frame_count = None
    for op in ops:
        kind = op["op"]
        if kind == "cel_set":
            c = cels.get((op["layer"], op["frame"]))
            got = None if c is None else {"tile": c["tile"], "x": c["x"], "y": c["y"], "z": c["z"]}
            want = None if op["set"] == "delete" else op["set"]
            if want and got:
                if want["tile"] != got["tile"]:
                    check(f"#{op['frame']} {op['layer']} tile", want["tile"], got["tile"])
                check(f"#{op['frame']} {op['layer']} pos", [want["x"], want["y"]], [got["x"], got["y"]])
                if want["z"] != 0 or got["z"] != 0:
                    check(f"#{op['frame']} {op['layer']} z", want["z"], got["z"])
            else:
                check(f"#{op['frame']} {op['layer']} cel", want, got)
        elif kind == "tile_new":
            t = tile(op["layer"], op["index"])
            check(f"{op['layer']}#{op['index']} variant", op["variant"], t and t.get("variant"))
            check(f"{op['layer']}#{op['index']} pixels", op["hex"], t and t["hex"])
            props_check(f"{op['layer']}.{op['variant']}", t and t.get("props"), {"set": op["props"]})
        elif kind == "tile_pixels":
            t = tile(op["layer"], op["tile"])
            raw = bytes.fromhex(t["hex"]) if t else b""
            w = layers[op["layer"]]["tile_size"][0]
            got = [raw[e[1] * w + e[0]] if raw else None for e in op["edits"]]
            check(f"{op['layer']}#{op['tile']} {len(op['edits'])} px", [e[3] for e in op["edits"]], got)
        elif kind == "tile_remove":
            names = [t.get("variant") for t in layers[op["layer"]].get("tiles", [])]
            check(f"{op['layer']}.{op['variant']} removed", False, op["variant"] in names)
        elif kind == "tile_props":
            t = tile(op["layer"], op["tile"])
            if "variant" in op:
                check(f"{op['layer']}#{op['tile']} variant", op["variant"], t and t.get("variant"))
            props_check(f"{op['layer']}#{op['tile']}", t and t.get("props"), op)
        elif kind == "layer_props":
            props_check(op["layer"], layers[op["layer"]].get("props"), op)
        elif kind == "sprite_props":
            props_check("sprite", dump.get("props"), op)
        elif kind == "frame_duration":
            check(f"#{op['frame']} ms", op["ms"], dump["frames"][op["frame"] - 1])
        elif kind == "tags_set":
            got = {t["name"]: [t["from"], t["to"]] for t in dump["tags"]}
            for t in op["tags"]:
                check(f"tag {t['name']}", [t["from"], t["to"]], got.get(t["name"]))
        elif kind == "palette_entry":
            check(f"palette {op['index']}", op["color"], dump["palette"][op["index"]])
        elif kind == "reindex":
            check("palette", op["colors"], dump["palette"])
        elif kind in ("frame_insert", "frame_remove"):
            frame_count = len(dump["frames"])
    if frame_count is not None:
        out.append({"what": "frames", "want": frame_count, "got": len(dump["frames"])})
    return out
