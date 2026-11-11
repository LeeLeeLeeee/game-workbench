"""rig_check: R0-R9 over rig.json and the Aseprite frame export (spec 6-2, 6-3).

CLI: python3 tools/partrig/checks/rig_check.py --rig R --frames D [--phase edit|accept] [--root P]
prints {"fail", "warn", "findings"} and exits 0 (2 on bad arguments).
"""
from __future__ import annotations

import sys

sys.dont_write_bytecode = True

import argparse
import itertools
import json
import os
from collections import Counter
from pathlib import Path

if __package__ in (None, ""):  # run as a file: make the relative imports work (PEP 366)
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    __package__ = "checks"

import numpy as np
from PIL import Image

from .common import (ZERO_BUDGET, dilate8, edge_mask, find_root, finding, hex6, load_json, mask_bbox,
                     points, report, sha256_file)
from .rig_render import RigView, pick

OUTLINE = 1
MAX_PALETTE = 36
NEAR_COPY_PX = 3          # R2: at most this many differing pixels ...
NEAR_COPY_SHARE = 0.05    # ... and at most this share of the base variant's pixels
EDGE_OUTLINE_SHARE = 0.90  # R7 WARN / B5


class Ctx:
    """One check run: the decoded rig plus per-frame caches."""

    def __init__(self, view: RigView, colors: dict | None, root: Path | None, phase: str):
        self.v = view
        self.rig = view.rig
        self.colors = colors
        self.root = root
        self.phase = phase
        self.fx = {p for p, pd in view.parts.items() if pd.get("kind") == "fx"}
        self.fx |= set((colors or {}).get("fx_parts") or [])
        self._comp = {}
        self._mask = {}

    def comp(self, label):
        if label not in self._comp:
            self._comp[label] = self.v.compose(label)
        return self._comp[label]

    def mask(self, label, part):
        key = (label, part)
        if key not in self._mask:
            self._mask[key] = self.v.placed(self.v.placements(label)[part])[0]
        return self._mask[key]

    def owner_at(self, label, x, y):
        _, owner, names = self.comp(label)
        o = owner[y, x]
        return names[o] if o >= 0 else None

    def locate(self, part, variant, tx, ty):
        """First frame that uses the variant and the canvas point of tile pixel (tx, ty) there."""
        for label in self.v.used_in.get((part, variant), []):
            pl = self.v.placements(label)[part]
            return label, (int(pl["pos"][0]) + tx, int(pl["pos"][1]) + ty)
        return None, (tx, ty)

    def used(self, part, variant):
        u = self.v.used_in.get((part, variant), [])
        return f" (used in {', '.join(u)})" if u else " (unused)"


def _rect(r):
    if isinstance(r, dict):
        return int(r["x"]), int(r["y"]), int(r["w"]), int(r["h"])
    return tuple(int(v) for v in r)


def _pt(p):
    if isinstance(p, dict):
        return int(p["x"]), int(p["y"])
    return int(p[0]), int(p[1])


def _hex8(px):
    return "#%02x%02x%02x%02x" % tuple(int(c) for c in px)


def silhouette(ctx: Ctx, label):
    """(share, edge_px, non-outline edge mask) of the composed frame, fx-drawn pixels left out."""
    idx, owner, names = ctx.comp(label)
    edge = edge_mask(idx > 0)
    for i, n in enumerate(names):
        if n in ctx.fx:
            edge &= owner != i
    total = int(edge.sum())
    bad = edge & (idx != OUTLINE)
    return (1.0 if total == 0 else 1 - bad.sum() / total), total, bad


# -- R0 structure ---------------------------------------------------------------------------
def r0(ctx: Ctx):
    v, rig, out = ctx.v, ctx.rig, []

    def fail(msg, **kw):
        out.append(finding("R0", "FAIL", msg, **kw))

    pal = rig["palette"]
    if pal.get("mode") != "indexed":
        fail(f"colour mode is {pal.get('mode')!r}, expected indexed")
    if pal.get("transparent", 0) != 0 or (len(v.colors) and v.colors[0][3] != 0):
        fail("palette index 0 must be the transparent colour")
    if pal.get("outline", OUTLINE) != OUTLINE:
        fail(f"outline must be palette index 1, rig says {pal.get('outline')}")
    if ctx.colors and len(v.hex) > 1 and v.hex[1] != hex6(ctx.colors["outline"]):
        fail(f"palette index 1 is {v.hex[1]}, colors.json outline is {hex6(ctx.colors['outline'])}",
             data={"index1": v.hex[1], "outline": hex6(ctx.colors["outline"])})
    if len(v.colors) > MAX_PALETTE:
        fail(f"palette has {len(v.colors)} colours, at most {MAX_PALETTE}", data={"size": len(v.colors)})
    if len(pal.get("symbols", [])) != len(pal.get("colors", [])):
        fail("palette symbols and colors differ in length")
    layer_names = {}
    for lay in rig.get("layers", []):
        name = lay["name"]
        layer_names[int(lay["index"])] = name
        if name.startswith("_"):
            if lay.get("visible"):
                fail(f"reference layer {name} is visible; '_' layers must stay hidden")
        elif name not in v.parts:
            if lay.get("visible", True):
                fail(f"visible layer {name} is not a part")
        elif not lay.get("tilemap"):
            fail(f"part layer {name} is not a tilemap layer", part=name)
    for p, pd in v.parts.items():
        if layer_names.get(int(pd["layer"])) != p:
            fail(f"part {p} points at layer {pd['layer']}, which is {layer_names.get(int(pd['layer']))!r}", part=p)
    for p, var, got, want in v.bad_size:
        fail(f"{p}.{var} rows are {got[0]}x{got[1]}, tile size is {want[0]}x{want[1]}", part=p, variant=var)
    seen = set()
    for p, var, x, y, ch in v.bad_symbols:
        if (p, var) not in seen:
            seen.add((p, var))
            fail(f"{p}.{var} uses symbol {ch!r} that is not in the palette, first at ({x},{y})",
                 part=p, variant=var, at=(x, y))
    for f in v.frames:
        lab = f["label"]
        for pl in f.get("parts", []):
            p, pos = pl["part"], pl.get("pos")
            if p not in v.parts:
                fail(f"{lab}: cel on unknown part {p}", frame=lab, part=p, at=pos)
                continue
            tile = int(pl.get("tile", -1))
            if tile == 0:
                fail(f"{lab} {p}: cel uses tile 0 (the empty tile)", frame=lab, part=p, at=pos)
            elif v.variant_of(pl) is None and tile not in v.parts[p].get("unnamed_tiles", []):
                fail(f"{lab} {p}: cel uses tile #{tile}, which does not exist", frame=lab, part=p, at=pos)
            if pl.get("linked"):
                fail(f"{lab} {p}: linked cel; every frame needs its own cel", frame=lab, part=p, at=pos,
                     variant=v.variant_of(pl))
    cover = Counter()
    for t in rig.get("tags", []):
        for k in range(int(t["from"]), int(t["to"]) + 1):
            cover[k] += 1
    for n, f in enumerate(v.frames, 1):
        k = int(f.get("frame", n))
        if cover[k] != 1:
            fail(f"{f['label']}: frame {k} is in {cover[k]} tags; every frame belongs to exactly one tag",
                 frame=f["label"], data={"tags": cover[k]})
    for w in rig.get("warnings", []):  # structure problems rig_read saw (groups, opacity, blend mode ...)
        out.append(finding(w.get("check", "R0"), w.get("level", "FAIL"), w.get("msg", ""), w.get("frame"),
                           w.get("part"), w.get("variant"), w.get("at"), w.get("data")))
    return out


# -- R1 redraw matches Aseprite --------------------------------------------------------------
def r1(ctx: Ctx, frames_dir):
    if frames_dir is None:
        return [finding("R1", "WARN", "no frame export given; R1 not run")]
    v, out = ctx.v, []
    for f in v.frames:
        lab = f["label"]
        path = Path(frames_dir) / f"{f['tag']}-{f['i']}.png"
        if not path.exists():
            out.append(finding("R1", "FAIL", f"{lab}: Aseprite frame {path.name} is missing", frame=lab,
                               data={"file": path.name}))
            continue
        got = np.asarray(Image.open(path).convert("RGBA")).copy()
        got[got[..., 3] == 0] = 0
        idx, _, _ = ctx.comp(lab)
        want = v.rgba(idx)
        if got.shape != want.shape:
            out.append(finding("R1", "FAIL", f"{lab}: export is {got.shape[1]}x{got.shape[0]}, canvas is "
                               f"{v.W}x{v.H}", frame=lab))
            continue
        diff = (got != want).any(-1)
        n = int(diff.sum())
        if n:
            first = points(diff, 1)[0]
            # name a part: the first differing pixel that the rig itself draws, if any
            drawn = diff & (ctx.comp(lab)[1] >= 0)
            x, y = points(drawn, 1)[0] if drawn.any() else first
            pk = pick(v, lab, x, y)
            top = pk["top"] or {}
            out.append(finding(
                "R1", "FAIL",
                f"{lab}: {n} px differ from the Aseprite export, first at ({first[0]},{first[1]}); at ({x},{y}) "
                f"rig draws {_hex8(want[y, x])} ({top.get('part')}), Aseprite {_hex8(got[y, x])}",
                frame=lab, part=top.get("part"), variant=top.get("variant"), at=(x, y),
                data={"px": n, "first": first, "want": _hex8(want[y, x]), "got": _hex8(got[y, x]), "pick": pk}))
    return out


# -- R2 variant reuse ------------------------------------------------------------------------
def r2(ctx: Ctx):
    v, out = ctx.v, []
    for p, pd in v.parts.items():
        unnamed = {}
        for f in v.frames:
            for pl in f.get("parts", []):
                if pl["part"] == p and int(pl.get("tile", 0)) != 0 and v.variant_of(pl) is None:
                    unnamed.setdefault(int(pl["tile"]), []).append((f["label"], pl.get("pos")))
        for tile, uses in unnamed.items():
            labs = [u[0] for u in uses]
            out.append(finding("R2", "FAIL", f"{p} tile #{tile} has no variant name (used in {', '.join(labs)})",
                               frame=labs[0], part=p, at=uses[0][1], data={"tile": tile, "frames": labs}))
        for tile in pd.get("unnamed_tiles", []):
            if int(tile) not in unnamed:
                out.append(finding("R2", "WARN", f"{p} tile #{tile} has no variant name and no frame uses it",
                                   part=p, data={"tile": int(tile)}))
        names = sorted(pd.get("variants", {}), key=lambda n: int(pd["variants"][n]["tile"]))
        base = pd.get("base_variant")
        base_px = int((v.tiles[(p, base)] > 0).sum()) if (p, base) in v.tiles else 0
        for a, b in itertools.combinations(names, 2):
            if b == base:
                a, b = b, a
            A, B = v.tiles[(p, a)], v.tiles[(p, b)]
            if A.shape != B.shape:
                continue
            diff = A != B
            n = int(diff.sum())
            if n == 0:
                level = "FAIL" if ctx.phase == "accept" else "WARN"
                lab, at = ctx.locate(p, b, 0, 0)
                out.append(finding("R2", level, f"{p}.{b} is the same picture as {p}.{a}{ctx.used(p, b)}",
                                   frame=lab, part=p, variant=b, at=at,
                                   data={"same_as": a, "used_in": v.used_in[(p, b)]}))
            elif n <= NEAR_COPY_PX and n <= NEAR_COPY_SHARE * base_px:
                pts = points(diff)
                lab, at = ctx.locate(p, b, *pts[0])
                out.append(finding("R2", "WARN", f"{p}.{b} differs from {p}.{a} by {n} px (near copy), first at "
                                   f"tile ({pts[0][0]},{pts[0][1]}){ctx.used(p, b)}",
                                   frame=lab, part=p, variant=b, at=at,
                                   data={"near": a, "px": n, "pixels": pts, "used_in": v.used_in[(p, b)]}))
        for name in names:
            if not v.used_in[(p, name)]:
                out.append(finding("R2", "WARN", f"{p}.{name} is not used by any frame", part=p, variant=name))
    return out


# -- R3 joints -------------------------------------------------------------------------------
def is_body(ctx: Ctx, part) -> bool:
    pd = ctx.v.parts.get(part)
    return bool(pd) and pd.get("kind", "body") == "body" and part not in ctx.fx


def r3(ctx: Ctx):
    v, out = ctx.v, []
    base_tag = ctx.rig.get("base_tag")
    # a body part the standing pose has may not drop out of a frame (an eye removed from one frame)
    standing = {p for f in v.frames if f["tag"] == base_tag for p in v.placements(f["label"]) if is_body(ctx, p)}
    for f in v.frames:
        lab = f["label"]
        pls = v.placements(lab)
        for p in sorted(standing - set(pls), key=v.layer_of):
            out.append(finding("R3", "FAIL", f"{lab} {p}: not placed in this frame; body parts placed in "
                               f"{base_tag} stay in every frame", frame=lab, part=p, data={"base_tag": base_tag}))
        for p, pl in pls.items():
            pd = v.parts.get(p)
            if not pd or not pd.get("parent"):
                continue
            parent, attach = pd["parent"], pd.get("attach")
            cv = v.variant_of(pl)
            ppl = pls.get(parent)
            if ppl is None:
                out.append(finding("R3", "FAIL", f"{lab} {p}: parent {parent} is not placed in this frame",
                                   frame=lab, part=p, variant=cv, at=pl.get("pos")))
                continue
            pv = v.variant_of(ppl)
            if cv is None or pv is None:
                continue  # R2 names the unnamed tile
            anchors = v.parts[parent]["variants"][pv].get("anchors") or {}
            if attach not in anchors:
                out.append(finding("R3", "FAIL", f"{lab} {p}: {parent}.{pv} has no anchor {attach!r}",
                                   frame=lab, part=p, variant=cv, at=pl.get("pos"),
                                   data={"anchors": sorted(anchors)}))
                continue
            rx, ry = _pt(pd["variants"][cv]["ref"])
            ax, ay = _pt(anchors[attach])
            ref_w = (int(pl["pos"][0]) + rx, int(pl["pos"][1]) + ry)
            anc_w = (int(ppl["pos"][0]) + ax, int(ppl["pos"][1]) + ay)
            off = [ref_w[0] - anc_w[0], ref_w[1] - anc_w[1]]
            dist = max(abs(off[0]), abs(off[1]))
            slack = int(pd.get("slack") or 0)
            data = {"to": f"{parent}.{attach}", "off": off, "dist": dist, "slack": slack}
            if dist > slack:
                out.append(finding("R3", "FAIL", f"{lab} {p}: joint {parent}.{attach} off ({off[0]},{off[1]}), "
                                   f"dist {dist} > slack {slack}", frame=lab, part=p, variant=cv, at=ref_w, data=data))
            if not (ctx.mask(lab, p) & dilate8(ctx.mask(lab, parent))).any():
                out.append(finding("R3", "FAIL", f"{lab} {p} does not touch {parent} (gap at the "
                                   f"{attach} joint)", frame=lab, part=p, variant=cv, at=ref_w, data=data))
    return out


# -- R4 ground line --------------------------------------------------------------------------
def r4(ctx: Ctx):
    v, rig, out = ctx.v, ctx.rig, []
    gy = int(rig["ground_y"])
    air = set(rig.get("airborne_tags") or [])
    for f in v.frames:
        if f["tag"] in air:
            continue
        lab = f["label"]
        idx, _, _ = ctx.comp(lab)
        op = idx > 0
        rows = np.nonzero(op.any(1))[0]
        if not len(rows):
            out.append(finding("R4", "FAIL", f"{lab}: empty frame, nothing stands on y={gy}", frame=lab))
            continue
        low = int(rows.max())
        if low > gy:
            below = op.copy()
            below[:gy + 1] = False
            x, y = points(below, 1)[0]
            who = ctx.owner_at(lab, x, y)
            out.append(finding("R4", "FAIL", f"{lab}: {int(below.sum())} px below the ground line y={gy}, "
                               f"first at ({x},{y}) ({who})", frame=lab, part=who, at=(x, y),
                               data={"ground_y": gy, "lowest_y": low, "px": int(below.sum())}))
        elif low < gy:
            x = int(np.nonzero(op[low])[0][0])
            who = ctx.owner_at(lab, x, low)
            out.append(finding("R4", "FAIL", f"{lab}: lowest pixel y={low} ({who}) does not reach the ground "
                               f"line y={gy}", frame=lab, part=who, at=(x, low),
                               data={"ground_y": gy, "lowest_y": low}))
    return out


# -- R5 size budgets -------------------------------------------------------------------------
def _budget(b):
    b = dict(ZERO_BUDGET, **(b or {}))
    return {k: [int(b[k][0]), int(b[k][1])] for k in ("dw", "dh", "dpx")}


def heights(ctx: Ctx):
    """label -> (height, top_y, part at the top) of the visible body parts. Weapons and effects may reach higher."""
    gy = int(ctx.rig["ground_y"])
    out = {}
    for lab in ctx.v.labels:
        tops = []  # (top row, -layer, part): the frontmost part wins a tie
        for p in ctx.v.placements(lab):
            if is_body(ctx, p) and ctx.v.visible(p):
                rows = np.nonzero(ctx.mask(lab, p).any(1))[0]
                if len(rows):
                    tops.append((int(rows.min()), -ctx.v.layer_of(p), p))
        top = min(tops) if tops else None
        out[lab] = None if top is None else (gy - top[0] + 1, top[0], top[2])
    return out


def r5(ctx: Ctx):
    v, rig, out = ctx.v, ctx.rig, []
    for p, pd in v.parts.items():
        base = pd.get("base_variant")
        if (p, base) not in v.tiles:
            out.append(finding("R5", "FAIL", f"{p}: base variant {base!r} does not exist", part=p,
                               data={"variants": sorted(pd.get("variants", {}))}))
            continue
        bmask = v.tiles[(p, base)] > 0
        bb = mask_bbox(bmask) or [0, 0, 0, 0]
        bpx = int(bmask.sum())
        for name, vd in pd.get("variants", {}).items():
            if name == base:
                continue
            m = v.tiles[(p, name)] > 0
            mb = mask_bbox(m) or [0, 0, 0, 0]
            vals = {"dw": mb[2] - bb[2], "dh": mb[3] - bb[3], "dpx": int(m.sum()) - bpx}
            budget = _budget(vd.get("budget") if vd.get("budget") is not None else pd.get("budget"))
            bad = [k for k in ("dw", "dh", "dpx") if not budget[k][0] <= vals[k] <= budget[k][1]]
            if not bad:
                continue
            lab, at = ctx.locate(p, name, mb[0], mb[1])
            what = ", ".join(f"{k} {vals[k]:+d} (budget {budget[k][0]}..{budget[k][1]})" for k in bad)
            out.append(finding("R5", "FAIL", f"{p}.{name} {what}{ctx.used(p, name)}", frame=lab, part=p,
                               variant=name, at=at,
                               data=dict(vals, budget=budget, used_in=v.used_in[(p, name)], bbox=mb, base_bbox=bb,
                                         pixels=int(m.sum()), base_pixels=bpx, base=base)))
    base_tag = rig.get("base_tag")
    hs = heights(ctx)
    base_h = [hs[f["label"]][0] for f in v.frames if f["tag"] == base_tag and hs[f["label"]]]
    if not base_h:
        out.append(finding("R5", "WARN", f"base_tag {base_tag!r} has no drawn frames; height check skipped"))
        return out
    top = max(base_h)
    air = set(rig.get("airborne_tags") or [])
    # taller than standing is the "walk looks bigger" defect: blocks accept, only warns mid-edit
    level = "FAIL" if ctx.phase == "accept" else "WARN"
    for f in v.frames:
        h = hs[f["label"]]
        if h and h[0] > top and f["tag"] not in air:
            x = int(np.nonzero(ctx.mask(f["label"], h[2])[h[1]])[0][0])
            out.append(finding("R5", level, f"{f['label']}: height {h[0]} is taller than {base_tag} max {top}",
                               frame=f["label"], part=h[2], at=(x, h[1]),
                               data={"height": h[0], "base_max": top, "top_y": h[1]}))
    return out


# -- R6 rules --------------------------------------------------------------------------------
RULE_FIELDS = {"inside": ("part", "of"), "not_cover": ("part", "target"), "above": ("part", "target"),
               "one_variant": ("parts",), "variants": ("part", "allow"), "hang": ("part", "of", "target")}
HANG_ON = 2 / 3     # rule hang: the part counts as lying on the target when this share of its pixels does


def r6(ctx: Ctx):
    v, out = ctx.v, []
    for k, rule in enumerate(ctx.rig.get("rules") or []):
        t = rule.get("type")
        fields = RULE_FIELDS.get(t)
        if fields is None or any(rule.get(fl) is None for fl in fields):
            out.append(finding("R6", "FAIL", f"rule {k}: bad rule {json.dumps(rule)}", data={"rule": k}))
            continue
        named = rule["parts"] if t == "one_variant" else [rule[fl] for fl in fields if fl in ("part", "of", "target")]
        unknown = [p for p in named if p not in v.parts]
        if unknown:
            out.append(finding("R6", "FAIL", f"rule {k} ({t}) names unknown part {', '.join(unknown)}",
                               data={"rule": k, "unknown": unknown}))
            continue
        frames = [f for f in v.frames if not rule.get("tags") or f["tag"] in rule["tags"]]
        out += RULES[t](ctx, k, rule, frames)
    return out


def _vname(v, pl):
    n = v.variant_of(pl)
    return n if n is not None else f"#{pl['tile']}"


def _rule_inside(ctx, k, rule, frames):
    out, p, of = [], rule["part"], rule["of"]
    for f in frames:
        lab, pls = f["label"], ctx.v.placements(f["label"])
        if p not in pls or of not in pls:
            continue
        bad = ctx.mask(lab, p) & ~ctx.mask(lab, of)
        if bad.any():
            pts = points(bad)
            out.append(finding("R6", "FAIL", f"{lab} {p}: {int(bad.sum())} px outside {of} (rule inside), "
                               f"first at ({pts[0][0]},{pts[0][1]})", frame=lab, part=p,
                               variant=ctx.v.variant_of(pls[p]), at=pts[0],
                               data={"rule": k, "px": int(bad.sum()), "pixels": pts}))
    return out


def _rule_not_cover(ctx, k, rule, frames):
    out, p, tg = [], rule["part"], rule["target"]
    for f in frames:
        lab, pls = f["label"], ctx.v.placements(f["label"])
        if p not in pls or tg not in pls or ctx.v.key(pls[p]) < ctx.v.key(pls[tg]):
            continue
        bad = ctx.mask(lab, p) & ctx.mask(lab, tg)
        if bad.any():
            pts = points(bad)
            out.append(finding("R6", "FAIL", f"{lab} {p} covers {tg}: {int(bad.sum())} px (rule not_cover), "
                               f"first at ({pts[0][0]},{pts[0][1]})", frame=lab, part=p,
                               variant=ctx.v.variant_of(pls[p]), at=pts[0],
                               data={"rule": k, "px": int(bad.sum()), "pixels": pts}))
    return out


def _rule_above(ctx, k, rule, frames):
    out, p, tg = [], rule["part"], rule["target"]
    for f in frames:
        lab, pls = f["label"], ctx.v.placements(f["label"])
        if p in pls and tg in pls and ctx.v.key(pls[p]) < ctx.v.key(pls[tg]):
            out.append(finding("R6", "FAIL", f"{lab} {p} is drawn behind {tg} (rule above)", frame=lab, part=p,
                               variant=ctx.v.variant_of(pls[p]), at=pls[p].get("pos"),
                               data={"rule": k, "order": list(ctx.v.key(pls[p])),
                                     "target_order": list(ctx.v.key(pls[tg]))}))
    return out


def _rule_one_variant(ctx, k, rule, frames):
    out, v = [], ctx.v
    for p in rule["parts"]:
        uses = [(f["label"], _vname(v, v.placements(f["label"])[p]), v.placements(f["label"])[p])
                for f in frames if p in v.placements(f["label"])]
        if not uses:
            continue
        counts = Counter(u[1] for u in uses)
        most = max(counts.values())
        tied = [u[1] for u in uses if counts[u[1]] == most]
        base = v.parts[p].get("base_variant")
        ref = base if base in tied else tied[0]
        for lab, name, pl in uses:
            if name != ref:
                out.append(finding("R6", "FAIL", f"{lab} {p}: {name} (expected {ref})", frame=lab, part=p,
                                   variant=v.variant_of(pl), at=pl.get("pos"),
                                   data={"rule": k, "type": "one_variant", "used": name, "expected": ref,
                                         "counts": dict(counts)}))
    return out


def _rule_variants(ctx, k, rule, frames):
    out, v, p, allow = [], ctx.v, rule["part"], list(rule["allow"])
    for f in frames:
        pl = v.placements(f["label"]).get(p)
        if pl is None:
            continue
        name = v.variant_of(pl)
        if name is None or name not in allow:
            out.append(finding("R6", "FAIL", f"{f['label']} {p}: {_vname(v, pl)} (allowed: {', '.join(allow)})",
                               frame=f["label"], part=p, variant=name, at=pl.get("pos"),
                               data={"rule": k, "type": "variants", "used": _vname(v, pl), "allow": allow}))
    return out


def _rule_hang(ctx, k, rule, frames):
    """A hand lying on the body hangs under its arm's joint; off to the side the forearm crosses the body."""
    out, v, p, of, tg = [], ctx.v, rule["part"], rule["of"], rule["target"]
    max_dx = rule.get("max_dx", 3)
    for f in frames:
        lab, pls = f["label"], v.placements(f["label"])
        if p not in pls or of not in pls or tg not in pls:
            continue
        m = ctx.mask(lab, p)
        name = v.variant_of(pls[of])
        if not m.any() or name is None or (m & ctx.mask(lab, tg)).sum() < HANG_ON * m.sum():
            continue
        joint = int(pls[of]["pos"][0]) + _pt(v.parts[of]["variants"][name]["ref"])[0]
        dx = float(np.nonzero(m)[1].mean()) - joint
        if abs(dx) > max_dx:
            out.append(finding("R6", "FAIL", f"{lab} {p} lies on {tg} {dx:+.1f} px from the {of}.{name} joint "
                               f"(rule hang, max {max_dx}): hang it under the joint or swing it clear of {tg}",
                               frame=lab, part=p, variant=v.variant_of(pls[p]), at=pls[p].get("pos"),
                               data={"rule": k, "dx": round(dx, 1), "joint_x": joint, "of_variant": name}))
    return out


RULES = {"inside": _rule_inside, "not_cover": _rule_not_cover, "above": _rule_above,
         "one_variant": _rule_one_variant, "variants": _rule_variants, "hang": _rule_hang}


# -- R7 outline closure ----------------------------------------------------------------------
def open_mask(shape, regions):
    m = np.zeros(shape, dtype=bool)
    for r in regions or []:
        x, y, w, h = _rect(r)
        m[max(0, y):max(0, y + h), max(0, x):max(0, x + w)] = True
    return m


def r7(ctx: Ctx):
    v, out = ctx.v, []
    for p, pd in v.parts.items():
        if p in ctx.fx:
            continue
        for name, vd in pd.get("variants", {}).items():
            arr = v.tiles[(p, name)]
            bad = edge_mask(arr > 0) & (arr != OUTLINE) & ~open_mask(arr.shape, vd.get("open_region"))
            if bad.any():
                pts = points(bad, limit=256)
                lab, at = ctx.locate(p, name, *pts[0])
                out.append(finding("R7", "FAIL", f"{p}.{name}: {int(bad.sum())} edge px are not outline, first at "
                                   f"tile ({pts[0][0]},{pts[0][1]}){ctx.used(p, name)}", frame=lab, part=p,
                                   variant=name, at=at,
                                   data={"px": int(bad.sum()), "pixels": pts, "used_in": v.used_in[(p, name)]}))
    for lab in v.labels:
        share, total, bad = silhouette(ctx, lab)
        if total and share < EDGE_OUTLINE_SHARE:
            x, y = points(bad, 1)[0]
            who = ctx.owner_at(lab, x, y)
            out.append(finding("R7", "WARN", f"{lab}: silhouette outline share {share:.2f} < {EDGE_OUTLINE_SHARE}, "
                               f"first gap at ({x},{y}) ({who})", frame=lab, part=who, at=(x, y),
                               data={"share": round(float(share), 3), "edge_px": total, "pixels": points(bad)}))
    return out


# -- R8 canvas margin ------------------------------------------------------------------------
def r8(ctx: Ctx):
    out = []
    for lab in ctx.v.labels:
        idx = ctx.comp(lab)[0]
        ring = np.zeros(idx.shape, dtype=bool)
        ring[0, :] = ring[-1, :] = ring[:, 0] = ring[:, -1] = True
        bad = ring & (idx > 0)
        if bad.any():
            x, y = points(bad, 1)[0]
            who = ctx.owner_at(lab, x, y)
            out.append(finding("R8", "FAIL", f"{lab}: {int(bad.sum())} px on the 1px canvas border, first at "
                               f"({x},{y}) ({who})", frame=lab, part=who, at=(x, y),
                               data={"px": int(bad.sum()), "pixels": points(bad)}))
    return out


# -- R9 source hashes ------------------------------------------------------------------------
def r9(ctx: Ctx):
    src = ctx.rig.get("source") or {}
    if ctx.root is None:
        return [finding("R9", "WARN", "PARTRIG_ROOT unknown; source hashes not checked")]
    out = []
    for key, sha in (("file", "sha256"), ("colors_file", "colors_sha256")):
        rel = src.get(key)
        if not rel:
            out.append(finding("R9", "FAIL", f"rig.json has no source.{key}"))
            continue
        path = ctx.root / rel
        if not path.exists():
            out.append(finding("R9", "FAIL", f"{rel} not found", data={"file": rel}))
            continue
        got = sha256_file(path)
        if got != src.get(sha):
            out.append(finding("R9", "FAIL", f"{rel} changed after rig.json was made (sha256 {got[:12]} != "
                               f"{str(src.get(sha))[:12]})", data={"file": rel, "want": src.get(sha), "got": got}))
    return out


# -- entry points ----------------------------------------------------------------------------
def context(rig, root=None, colors=None, phase="edit") -> Ctx:
    rig_path = None if isinstance(rig, (dict, RigView)) else Path(rig)
    view = rig if isinstance(rig, RigView) else RigView(rig)
    if root is None and os.environ.get("PARTRIG_ROOT"):
        root = Path(os.environ["PARTRIG_ROOT"]).resolve()
    root = find_root(view.rig, rig_path, root)
    colors = colors or None  # the core passes {} when it has no colors.json
    if colors is None and root is not None:
        cf = (view.rig.get("source") or {}).get("colors_file")
        if cf and (root / cf).exists():
            colors = load_json(root / cf)
    return Ctx(view, None if colors is None else load_json(colors), root, phase)


def run(rig, frames_dir=None, phase="edit", root=None, colors=None) -> dict:
    """All R-checks. `rig` is a rig.json path or dict; `frames_dir` holds Aseprite's <tag>-<i>.png.

    Returns {"fail": n, "warn": n, "findings": [Finding]} (spec 5-3).
    """
    if phase not in ("edit", "accept"):
        raise ValueError(f"phase must be edit or accept, not {phase!r}")
    ctx = context(rig, root, colors, phase)
    findings = []
    for check in (r0, lambda c: r1(c, frames_dir), r2, r3, r4, r5, r6, r7, r8, r9):
        findings += check(ctx)
    return report(findings, ctx.v.frame_order)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="partrig rig checks R0-R9")
    ap.add_argument("--rig", required=True)
    ap.add_argument("--frames")
    ap.add_argument("--phase", choices=("edit", "accept"), default="edit")
    ap.add_argument("--root")
    ap.add_argument("--colors")
    a = ap.parse_args(argv)
    if not Path(a.rig).exists():
        print(f"rig not found: {a.rig}", file=sys.stderr)
        return 2
    rep = run(a.rig, a.frames, a.phase, a.root, a.colors)
    json.dump(rep, sys.stdout, ensure_ascii=False)
    sys.stdout.write("\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
