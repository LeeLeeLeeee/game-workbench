"""Raw Lua dump -> rig.json (spec 4-1 step 2, schema 4-2)."""
from __future__ import annotations

import hashlib
import re

SCHEMA = "part-rig/1"
# Aseprite expands {tag} in --save-as itself, so a tag named ../x writes outside PARTRIG_ROOT.
TAG_RE = re.compile(r"^[a-z][a-z0-9_]{0,31}$")
LAYER_RE = re.compile(r"^_?[a-z][a-z0-9_]{0,31}$")   # "_" first only for reference layers
SYMBOLS = ".123456789abcdefghijklmnopqrstuvwxyz"
ZERO_BUDGET = {"dw": [0, 0], "dh": [0, 0], "dpx": [0, 0]}


def _map(v) -> dict:
    """Lua json.encode writes an empty table as []; map fields get {} back (spec 3-2)."""
    return v if isinstance(v, dict) else {}


def _list(v) -> list:
    return v if isinstance(v, list) else []


def _pt(v, default=None):
    if isinstance(v, dict) and "x" in v and "y" in v:
        return [int(v["x"]), int(v["y"])]
    if isinstance(v, list) and len(v) == 2:
        return [int(v[0]), int(v[1])]
    return default


def _rect(v):
    if isinstance(v, dict) and all(k in v for k in "xywh"):
        return [int(v["x"]), int(v["y"]), int(v["w"]), int(v["h"])]
    if isinstance(v, list) and len(v) == 4:
        return [int(x) for x in v]
    return None


def _budget(v):
    if not isinstance(v, dict):
        return None
    out = {}
    for k in ("dw", "dh", "dpx"):
        r = v.get(k)
        out[k] = [int(r[0]), int(r[1])] if isinstance(r, list) and len(r) == 2 else [0, 0]
    return out


def finding(check, level, msg, frame=None, part=None, variant=None, at=None, data=None) -> dict:
    return {"check": check, "level": level, "frame": frame, "part": part, "variant": variant,
            "at": at, "msg": msg, "data": data or {}}


def sort_findings(fs: list[dict], frame_order: dict | None = None) -> list[dict]:
    fo = frame_order or {}
    return sorted(fs, key=lambda f: (f["level"] != "FAIL", f["check"], fo.get(f.get("frame"), -1)))


def hex6(c: str) -> str:
    return c[:7]


def bad_names(rig: dict) -> list[str]:
    """Tag and layer names outside the name rule (R0). Exports and edits refuse these files."""
    out = [f"tag {t['name']!r}" for t in rig["tags"] if not TAG_RE.fullmatch(str(t["name"]))]
    return out + [f"layer {L['name']!r}" for L in rig["layers"] if not LAYER_RE.fullmatch(str(L["name"]))]


def palette_info(colors_hex: list[str], colors: dict | None) -> tuple[dict, list[str]]:
    """Palette block of the rig plus index -> name ("outline", "skin.1" or "#rrggbb")."""
    names_by_rgb: dict[str, str] = {}
    if colors:
        if isinstance(colors.get("outline"), str):
            names_by_rgb[colors["outline"].lower()] = "outline"
        for ramp in _map(colors.get("ramps")):
            for k, c in enumerate(_list(colors["ramps"][ramp])):
                names_by_rgb.setdefault(c.lower(), f"{ramp}.{k}")
    steps: dict[str, int] = {}
    index_name: list[str] = []
    undeclared = []
    for i, c in enumerate(colors_hex):
        nm = names_by_rgb.get(hex6(c)) if c.endswith("ff") else None
        if nm and nm not in steps and i != 0:
            steps[nm] = i
        else:
            nm = None
        if i != 0 and nm is None:
            undeclared.append(i)
        index_name.append("transparent" if i == 0 else (nm or hex6(c)))
    ramps = {}
    if colors:
        for ramp, cs in _map(colors.get("ramps")).items():
            ramps[ramp] = [steps[f"{ramp}.{k}"] for k in range(len(cs)) if f"{ramp}.{k}" in steps]
    pal = {"mode": "indexed", "transparent": 0, "outline": 1, "colors": colors_hex,
           "symbols": [SYMBOLS[i] if i < len(SYMBOLS) else "?" for i in range(len(colors_hex))],
           "steps": steps, "ramps": ramps, "undeclared": undeclared}
    return pal, index_name


def allowed_indices(part: str, palette: dict, colors: dict | None) -> set[int]:
    """Indices a part may draw with: transparent, outline and its ramps (colors.json parts)."""
    out = {0}
    if "outline" in palette["steps"]:
        out.add(palette["steps"]["outline"])
    if colors:
        for ramp in _list(_map(colors.get("parts")).get(part)):
            out.update(palette["ramps"].get(ramp, []))
    return out


def analyse_tile(raw: bytes, w: int, h: int, index_name: list[str], symbols: list[str], allowed: set[int]) -> dict:
    rows, opaque, colors, off = [], [], {}, []
    for y in range(h):
        row = raw[y * w:(y + 1) * w]
        rows.append("".join(symbols[v] if v < len(symbols) else "?" for v in row))
        for x, v in enumerate(row):
            if v == 0:
                continue
            opaque.append((x, y))
            nm = index_name[v] if v < len(index_name) else f"#idx{v}"
            colors[nm] = colors.get(nm, 0) + 1
            if v not in allowed:
                off.append([x, y, nm])
    oset = set(opaque)
    edge = [[x, y] for (x, y) in opaque
            if any((nx, ny) not in oset or not (0 <= nx < w and 0 <= ny < h)
                   for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)))]
    bbox = None
    if opaque:
        xs, ys = [p[0] for p in opaque], [p[1] for p in opaque]
        bbox = [min(xs), min(ys), max(xs) - min(xs) + 1, max(ys) - min(ys) + 1]
    return {"rows": rows, "bbox": bbox, "pixels": len(opaque), "edge": edge, "colors": colors,
            "off_ramp": off, "_opaque": opaque}


def build(dump: dict, colors: dict | None, source: dict) -> dict:
    W, H = dump["width"], dump["height"]
    sprops = _map(dump.get("props"))
    warnings: list[dict] = []
    palette, index_name = palette_info(dump["palette"], colors)

    if dump.get("color_mode") != "indexed":
        warnings.append(finding("R0", "FAIL", f"color mode is {dump.get('color_mode')}, not indexed"))
    if dump.get("transparent") != 0:
        warnings.append(finding("R0", "FAIL", f"transparent index is {dump.get('transparent')}, not 0"))
    if len(dump["palette"]) > 36:
        warnings.append(finding("R0", "FAIL", f"palette has {len(dump['palette'])} colors (max 36)"))
    if colors is None:
        warnings.append(finding("R0", "WARN", "colors.json is missing"))
    else:
        if palette["steps"].get("outline") != 1:
            warnings.append(finding("R0", "FAIL", "palette index 1 is not the colors.json outline"))
        missing = [f"{r}.{k}" for r, cs in _map(colors.get("ramps")).items() for k in range(len(cs))
                   if f"{r}.{k}" not in palette["steps"]]
        if missing:
            warnings.append(finding("R0", "WARN", "colors.json steps missing from the palette",
                                    data={"steps": missing}))

    # layers ------------------------------------------------------------
    layers, part_layers = [], {}
    for L in dump["layers"]:
        name = L["name"]
        is_ref = name.startswith("_")
        layers.append({"index": L["index"], "name": name, "kind": "ref" if is_ref else "part",
                       "visible": bool(L["visible"]), "tilemap": bool(L.get("tilemap"))})
        if L.get("group"):
            warnings.append(finding("R0", "FAIL", f"layer group {name} (groups are not used)", part=name))
            continue
        if is_ref:
            continue
        if not L.get("tilemap"):
            if L["visible"]:
                warnings.append(finding("R0", "FAIL", f"visible non-tilemap layer {name}", part=name))
            continue
        if L.get("opacity", 255) != 255 or not L.get("blend_normal", True):
            warnings.append(finding("R0", "FAIL", f"layer {name} opacity/blend is not 255/normal", part=name))
        part_layers[name] = L

    # frames and tags ---------------------------------------------------
    n_frames = len(dump["frames"])
    tags = sorted(dump["tags"], key=lambda t: (t["from"], t["to"]))
    frame_tags: dict[int, list[dict]] = {f: [] for f in range(1, n_frames + 1)}
    for t in tags:
        for f in range(t["from"], t["to"] + 1):
            frame_tags.setdefault(f, []).append(t)
    labels = {}
    frame_meta = {}
    for f in range(1, n_frames + 1):
        ts = frame_tags.get(f, [])
        if len(ts) != 1:
            warnings.append(finding("R0", "FAIL", f"frame #{f} is in {len(ts)} tags (must be exactly 1)",
                                    frame=f"#{f}"))
        if ts:
            t = ts[0]
            labels[f] = f"{t['name']}:{f - t['from'] + 1}"
            frame_meta[f] = (t["name"], f - t["from"] + 1)
        else:
            labels[f] = f"#{f}"
            frame_meta[f] = ("", f)

    # cels ----------------------------------------------------------------
    by_layer_index = {L["index"]: L for L in dump["layers"]}
    cels: dict[tuple[str, int], dict] = {}
    image_frames: dict[tuple[int, int], list[int]] = {}
    for c in dump["cels"]:
        L = by_layer_index[c["layer"]]
        image_frames.setdefault((c["layer"], c["image_id"]), []).append(c["frame"])
        if L["name"] not in part_layers:
            continue
        cels[(L["name"], c["frame"])] = c
        lab = labels.get(c["frame"], f"#{c['frame']}")
        if c.get("w") != 1 or c.get("h") != 1:
            warnings.append(finding("R0", "FAIL", f"{lab} {L['name']} tilemap cel is not 1x1", frame=lab, part=L["name"]))
        if c.get("tile", 0) == 0:
            warnings.append(finding("R0", "FAIL", f"{lab} {L['name']} cel uses empty tile 0", frame=lab, part=L["name"]))
        if c.get("flags", 0):
            warnings.append(finding("R0", "FAIL", f"{lab} {L['name']} cel uses tile flip flags", frame=lab, part=L["name"]))
        if c.get("opacity", 255) != 255:
            warnings.append(finding("R0", "FAIL", f"{lab} {L['name']} cel opacity is not 255", frame=lab, part=L["name"]))
    linked = {(by_layer_index[li]["name"], f) for (li, _), fs in image_frames.items() if len(fs) > 1 for f in fs}
    for (name, f) in sorted(linked, key=lambda k: (k[1], k[0])):
        if name in part_layers:
            warnings.append(finding("R0", "FAIL", f"{labels.get(f)} {name} is a linked cel",
                                    frame=labels.get(f), part=name))

    # parts and variants -----------------------------------------------------
    parts: dict[str, dict] = {}
    tile_info: dict[tuple[str, int], dict] = {}
    for name, L in part_layers.items():
        lp = _map(L.get("props"))
        tw, th = L["tile_size"]
        allowed = allowed_indices(name, palette, colors)
        variants, unnamed = {}, []
        for t in L.get("tiles", []):
            raw = bytes.fromhex(t["hex"])
            info = analyse_tile(raw, tw, th, index_name, palette["symbols"], allowed)
            tp = _map(t.get("props"))
            vname = t.get("variant")
            info.update({"tile": t["index"], "sha256": hashlib.sha256(raw).hexdigest(), "raw": raw,
                         "ref": _pt(tp.get("ref"), [0, 0]),
                         "anchors": {k: _pt(v) for k, v in _map(tp.get("anchors")).items() if _pt(v)},
                         "open_region": [r for r in (_rect(x) for x in _list(tp.get("open_region"))) if r],
                         "budget": _budget(tp.get("budget")), "name": vname, "used_in": []})
            tile_info[(name, t["index"])] = info
            if not isinstance(vname, str) or not vname:
                unnamed.append(t["index"])
            elif vname in variants:
                warnings.append(finding("R2", "FAIL", f"{name} has two tiles named {vname}", part=name, variant=vname,
                                        data={"tiles": [variants[vname]["tile"], t["index"]]}))
            else:
                variants[vname] = info
        parent = lp.get("parent") if isinstance(lp.get("parent"), str) else None
        base = lp.get("base_variant") if isinstance(lp.get("base_variant"), str) else None
        if base is None and variants:
            base = next(iter(variants))
        parts[name] = {"layer": L["index"], "kind": lp.get("kind") if lp.get("kind") in ("body", "equip", "fx") else "body",
                       "parent": parent, "attach": lp.get("attach") if isinstance(lp.get("attach"), str) else None,
                       "slack": int(lp.get("slack", 0) or 0), "tile_size": [tw, th], "base_variant": base,
                       "budget": _budget(lp.get("budget")) or dict(ZERO_BUDGET),
                       "variants": variants, "unnamed_tiles": unnamed}
        if base is not None and variants and base not in variants:
            warnings.append(finding("R0", "WARN", f"{name} base_variant {base} has no tile", part=name))
    for name, p in parts.items():
        if p["parent"] is not None and p["parent"] not in parts:
            warnings.append(finding("R0", "FAIL", f"{name} parent {p['parent']} is not a part", part=name))

    # frames ----------------------------------------------------------------
    visible = {L["name"]: bool(L["visible"]) for L in dump["layers"]}
    frames = []
    for f in range(1, n_frames + 1):
        tag, i = frame_meta[f]
        lab = labels[f]
        placed: dict[str, dict] = {}
        opaque_w: dict[str, set] = {}
        for name, p in parts.items():
            c = cels.get((name, f))
            if not c:
                continue
            info = tile_info.get((name, c["tile"]))
            pos = [c["x"], c["y"]]
            pl = {"part": name, "variant": info["name"] if info and isinstance(info["name"], str) and info["name"] else None,
                  "tile": c["tile"], "pos": pos, "z": c["z"], "order": [p["layer"] + c["z"], c["z"]],
                  "bbox": None, "ref_w": None, "anchors_w": {}, "joint": None, "linked": (name, f) in linked}
            if info:
                info["used_in"].append(lab)
                if info["bbox"]:
                    b = info["bbox"]
                    pl["bbox"] = [pos[0] + b[0], pos[1] + b[1], b[2], b[3]]
                pl["ref_w"] = [pos[0] + info["ref"][0], pos[1] + info["ref"][1]]
                pl["anchors_w"] = {k: [pos[0] + v[0], pos[1] + v[1]] for k, v in info["anchors"].items()}
                opaque_w[name] = {(pos[0] + x, pos[1] + y) for x, y in info["_opaque"]}
            else:
                pl["ref_w"] = list(pos)
                opaque_w[name] = set()
            placed[name] = pl
        for name, pl in placed.items():
            p = parts[name]
            par = placed.get(p["parent"]) if p["parent"] else None
            if not par or pl["ref_w"] is None:
                continue
            anchor = par["anchors_w"].get(p["attach"]) if p["attach"] else None
            if anchor is None:
                warnings.append(finding("R3", "FAIL", f"{lab} {p['parent']}.{par['variant']} has no anchor {p['attach']}",
                                        frame=lab, part=name, variant=pl["variant"]))
                continue
            off = [pl["ref_w"][0] - anchor[0], pl["ref_w"][1] - anchor[1]]
            dist = max(abs(off[0]), abs(off[1]))
            mine, theirs = opaque_w[name], opaque_w[p["parent"]]
            touch = any((x + dx, y + dy) in theirs for x, y in mine for dx in (-1, 0, 1) for dy in (-1, 0, 1))
            pl["joint"] = {"to": f"{p['parent']}.{p['attach']}", "off": off, "dist": dist,
                           "ok": dist <= p["slack"] and touch}
        plist = sorted(placed.values(), key=lambda q: parts[q["part"]]["layer"])
        vis = [q for q in plist if visible.get(q["part"], True)]
        draw = [q["part"] for q in sorted(vis, key=lambda q: tuple(q["order"]))]
        px = [(x, y) for q in vis for (x, y) in opaque_w[q["part"]] if 0 <= x < W and 0 <= y < H]
        bbox = top = height = None
        if px:
            xs, ys = [a for a, _ in px], [b for _, b in px]
            bbox = [min(xs), min(ys), max(xs) - min(xs) + 1, max(ys) - min(ys) + 1]
            top = bbox[1]
        gy = sprops.get("ground_y")
        if top is not None and isinstance(gy, int):
            height = gy - top + 1
        contact = []
        for q in vis:
            xs = [x for (x, y) in opaque_w[q["part"]] if y == gy and 0 <= x < W]
            if xs:
                contact.append({"part": q["part"], "x": [min(xs), max(xs)]})
        frames.append({"frame": f, "label": lab, "tag": tag, "i": i, "ms": dump["frames"][f - 1],
                       "parts": plist, "draw_order": draw, "bbox": bbox, "top_y": top, "height": height,
                       "ground_contact": contact})

    tag_out = []
    for t in tags:
        fr = [fm for fm in frames if t["from"] <= fm["frame"] <= t["to"]]

        def rng(key):
            vals = [fm[key] for fm in fr if fm[key] is not None]
            return [min(vals), max(vals)] if vals else None

        bw = [fm["bbox"][2] for fm in fr if fm["bbox"]]
        used: dict[str, list[str]] = {}
        for fm in fr:
            for q in fm["parts"]:
                v = q["variant"] or f"#{q['tile']}"
                used.setdefault(q["part"], [])
                if v not in used[q["part"]]:
                    used[q["part"]].append(v)
        tag_out.append({"name": t["name"], "from": t["from"], "to": t["to"], "direction": t["direction"],
                        "repeat": t.get("repeat", 0),
                        "summary": {"height": rng("height"), "top_y": rng("top_y"),
                                    "bbox_w": [min(bw), max(bw)] if bw else None, "variants": used}})
    for i, a in enumerate(tags):
        for b in tags[i + 1:]:
            if b["from"] <= a["to"]:
                warnings.append(finding("R0", "FAIL", f"tags {a['name']} and {b['name']} overlap"))
    for what in bad_names({"tags": tags, "layers": layers}):
        warnings.append(finding("R0", "FAIL", f"{what}: names use a-z, 0-9 and _ (reference layers start with _); "
                                              "exports and edits refuse this file", data={"name": what}))

    for p in parts.values():
        for v in p["variants"].values():
            for k in ("_opaque", "raw", "name"):
                v.pop(k, None)
            v_order = ["tile", "sha256", "ref", "anchors", "open_region", "budget", "rows", "bbox", "pixels",
                       "edge", "colors", "off_ramp", "used_in"]
            items = {k: v[k] for k in v_order}
            v.clear()
            v.update(items)

    frame_order = {fm["label"]: fm["frame"] for fm in frames}
    return {
        "schema": SCHEMA,
        "source": source,
        "canvas": [W, H],
        "ground_y": sprops.get("ground_y") if isinstance(sprops.get("ground_y"), int) else None,
        "base_tag": sprops.get("base_tag") if isinstance(sprops.get("base_tag"), str) else None,
        "airborne_tags": _list(sprops.get("airborne_tags")),
        "palette": palette,
        "groups": {k: _list(v) for k, v in _map(sprops.get("groups")).items()},
        "rules": [r for r in _list(sprops.get("rules")) if isinstance(r, dict)],
        "layers": layers,
        "parts": parts,
        "tags": tag_out,
        "frames": frames,
        "warnings": sort_findings(warnings, frame_order),
    }


def tile_bytes(rig: dict, part: str, variant: str) -> bytes:
    """Index bytes of a variant, rebuilt from its rows."""
    sym = {s: i for i, s in enumerate(rig["palette"]["symbols"])}
    return bytes(sym[ch] for row in rig["parts"][part]["variants"][variant]["rows"] for ch in row)
