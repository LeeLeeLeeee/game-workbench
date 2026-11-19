"""color_check: A1-A8 palette checks and B1-B8 picture checks (spec 7-2), B4 fix suggestions (7-4).

CLI: python3 tools/partrig/colour/color_check.py --rig R [--colors C] [--frames D] [--phase edit|accept]
prints {"fail", "warn", "findings", "ramps"} and exits 0 (2 on bad arguments).
"""
from __future__ import annotations

import sys

sys.dont_write_bytecode = True

import argparse
import itertools
import json
from collections import Counter
from pathlib import Path

if __package__ in (None, ""):  # run as a file (PEP 366)
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    __package__ = "colour"

import numpy as np
from PIL import Image

from . import colormath as cm

try:
    from ..checks import rig_check
    from ..checks.common import finding, hex6, points, report
except ImportError:  # imported as top-level `colour` with tools/partrig on sys.path
    from checks import rig_check
    from checks.common import finding, hex6, points, report

OUTLINE = 1
# A: palette. Values from the spec 7-2 table (calibrated on the knight and 8 Lospec palettes).
DUP_FAIL, DUP_WARN = 3.0, 4.5          # A2 dE00
STEP_DL_WARN = 0.04                    # A3 OKLab L per step
STEP_FAIL, STEP_WARN = 3.0, 5.0        # A4 dE00 between neighbour steps
HUE_MIN_S, HUE_WARN, HUE_SIGN = 0.12, 20.0, 5.0   # A5 HSV S floor, step limit, zigzag floor (deg)
GREY_HLS_S = 0.10                      # A6 interior step HLS S
BURN_S, BURN_V = 0.85, 0.90            # A6 eye-burn
TOP_S_MARGIN = 0.05                    # A6 brightest step HSV S over the interior max
OUTLINE_DL = 0.03                      # A7 outline darker than every ramp floor by this OKLab L
MAX_COLOURS = 32                       # A8
# B: pictures
EDGE_SHARE = rig_check.EDGE_OUTLINE_SHARE  # B5
ISOLATED_WARN = 8                      # B7
BOUNDARY_DE, BOUNDARY_SHARE = 8.0, 0.25  # B8
AUTO_DE = 10.0                         # 7-4: nearest allowed step below this is moved without asking


class Names:
    """Palette index <-> step name ("outline", "skin.1") from colors.json, matched by colour."""

    def __init__(self, colors: dict, palette_hex: list[str]):
        self.colors = colors
        self.declared = [("outline", hex6(colors["outline"]))]
        for r, hs in colors["ramps"].items():
            self.declared += [(f"{r}.{i}", hex6(h)) for i, h in enumerate(hs)]
        self.hex = [hex6(h) for h in palette_hex]
        by_hex = {}
        for n, h in self.declared:
            by_hex.setdefault(h, n)
        self.name = {i: by_hex.get(h, h) for i, h in enumerate(self.hex)}
        self.name[0] = "transparent"
        self.index = {}
        for i in range(1, len(self.hex)):
            self.index.setdefault(self.name[i], i)

    def ramp(self, i) -> str | None:
        n = self.name.get(int(i))
        return n.split(".")[0] if n and "." in n and not n.startswith("#") else None

    def allowed(self, part) -> set[int]:
        ramps = (self.colors.get("parts") or {}).get(part, [])
        return {OUTLINE} | {i for i in range(1, len(self.hex)) if self.ramp(i) in ramps}


# -- A: palette ------------------------------------------------------------------------------
def palette_findings(colors: dict, palette_hex: list[str] | None = None, usage: Counter | None = None):
    """A1-A8 and the per-ramp table. palette_hex is the file palette (index order), if known."""
    out = []
    names = Names(colors, palette_hex or [])
    declared = names.declared
    decl_hex = {h for _, h in declared}
    extra = []
    for i, h in enumerate(names.hex):
        if i and h not in decl_hex and h not in [e[1] for e in extra]:
            extra.append((h, h))
    entries = declared + extra

    count = Counter(h for _, h in declared)
    for h, n in count.items():
        if n > 1:
            who = [nm for nm, hh in declared if hh == h]
            out.append(finding("A1", "FAIL", f"{h} is used by {', '.join(who)}; a colour belongs to one ramp",
                               data={"hex": h, "names": who}))
    pal_count = Counter(names.hex[1:])
    for h, n in pal_count.items():
        if n > 1:
            idx = [i for i, hh in enumerate(names.hex) if i and hh == h]
            out.append(finding("A1", "FAIL", f"{h} is in the palette {n} times (indices {idx})",
                               data={"hex": h, "indices": idx}))

    rgb = cm.rgbs([h for _, h in entries])
    de = cm.de2000(rgb[:, None, :], rgb[None, :, :])
    for i, j in itertools.combinations(range(len(entries)), 2):
        if entries[i][1] == entries[j][1]:
            continue
        d = float(de[i, j])
        if d < DUP_WARN:
            level = "FAIL" if d < DUP_FAIL else "WARN"
            out.append(finding("A2", level, f"{entries[i][0]} and {entries[j][0]} are nearly the same colour "
                               f"(dE00 {d:.2f})", data={"a": entries[i][0], "b": entries[j][0], "de": round(d, 2)}))

    table = {}
    outline_L = float(cm.oklab(cm.hex_rgb(colors["outline"]))[0])
    for r, hs in colors["ramps"].items():
        c = cm.rgbs(hs)
        L = cm.oklab(c)[:, 0]
        hsv = cm.hsv(c)
        steps_de = [float(cm.de2000(c[i], c[i + 1])) for i in range(len(c) - 1)]
        dhue = []
        for i in range(len(c) - 1):
            meaningful = min(hsv[i, 1], hsv[i + 1, 1]) >= HUE_MIN_S
            dhue.append(float(cm.hue_delta(hsv[i, 0], hsv[i + 1, 0])) if meaningful else None)
        table[r] = {"L": [round(float(x), 3) for x in L], "dE00": [round(x, 2) for x in steps_de],
                    "dHue": [None if x is None else round(x, 1) for x in dhue]}
        for i in range(len(c) - 1):
            a, b = f"{r}.{i}", f"{r}.{i + 1}"
            dl = float(L[i + 1] - L[i])
            if dl <= 0:
                out.append(finding("A3", "FAIL", f"{r}: {b} is not lighter than {a} (OKLab L {L[i]:.3f} -> "
                                   f"{L[i + 1]:.3f})", data={"ramp": r, "step": i, "dL": round(dl, 3)}))
            elif dl < STEP_DL_WARN:
                out.append(finding("A3", "WARN", f"{r}: {a} -> {b} lightness step {dl:.3f} < {STEP_DL_WARN}",
                                   data={"ramp": r, "step": i, "dL": round(dl, 3)}))
            if steps_de[i] < STEP_WARN:
                level = "FAIL" if steps_de[i] < STEP_FAIL else "WARN"
                out.append(finding("A4", level, f"{r}: {a} -> {b} dE00 {steps_de[i]:.2f} (steps hard to tell apart)",
                                   data={"ramp": r, "step": i, "de": round(steps_de[i], 2)}))
            if dhue[i] is not None and abs(dhue[i]) > HUE_WARN:
                out.append(finding("A5", "WARN", f"{r}: {a} -> {b} hue shift {dhue[i]:+.1f} deg > {HUE_WARN:.0f}",
                                   data={"ramp": r, "step": i, "dHue": round(dhue[i], 1)}))
        signs = [x for x in dhue if x is not None and abs(x) >= HUE_SIGN]
        if signs and min(signs) < 0 < max(signs):
            out.append(finding("A5", "WARN", f"{r}: hue goes back and forth {[round(x, 1) for x in signs]}",
                               data={"ramp": r, "dHue": [round(x, 1) for x in signs]}))
        if len(c) >= 3:
            interior = cm.hls_s(c[1:-1])
            if float(interior.min()) < GREY_HLS_S and r not in (colors.get("grey_ramps") or []):
                out.append(finding("A6", "WARN", f"{r}: middle step goes grey (HLS S {float(interior.min()):.2f} < "
                                   f"{GREY_HLS_S})", data={"ramp": r, "hls_s": [round(float(x), 2) for x in interior]}))
            top, mid = float(hsv[-1, 1]), float(hsv[1:-1, 1].max())
            if top > mid + TOP_S_MARGIN:
                out.append(finding("A6", "WARN", f"{r}: lightest step is more saturated ({top:.2f}) than the middle "
                                   f"({mid:.2f})", data={"ramp": r, "top_s": round(top, 2), "mid_s": round(mid, 2)}))
        for i in range(len(c)):
            if hsv[i, 1] >= BURN_S and hsv[i, 2] >= BURN_V:
                out.append(finding("A6", "WARN", f"{r}.{i} {hex6(hs[i])} is very saturated and bright "
                                   f"(S {hsv[i, 1]:.2f}, V {hsv[i, 2]:.2f})", data={"ramp": r, "step": i}))
        if float(L[0]) - outline_L < OUTLINE_DL:
            out.append(finding("A7", "FAIL", f"outline is not darker than {r}.0 by {OUTLINE_DL} OKLab L "
                               f"(gap {float(L[0]) - outline_L:.3f})",
                               data={"ramp": r, "gap": round(float(L[0]) - outline_L, 3)}))

    if len(entries) > MAX_COLOURS:
        out.append(finding("A8", "WARN", f"{len(entries)} colours > {MAX_COLOURS}", data={"colours": len(entries)}))
    if usage is not None:
        for i in range(1, len(names.hex)):
            if not usage.get(i):
                out.append(finding("A8", "WARN", f"palette index {i} ({names.name[i]}) is not used by any pixel",
                                   data={"index": i, "name": names.name[i]}))
        for n, h in declared:
            if h not in names.hex[1:]:
                out.append(finding("A8", "WARN", f"{n} {h} is declared but not in the palette", data={"name": n}))
    return out, table


# -- B: pictures -----------------------------------------------------------------------------
def _frames_rgba(ctx, frames_dir):
    for f in ctx.v.frames:
        p = Path(frames_dir) / f"{f['tag']}-{f['i']}.png"
        if p.exists():
            yield f["label"], np.asarray(Image.open(p).convert("RGBA"))


def b1_b2(ctx, frames_dir):
    out = []
    pal = {tuple(int(x) for x in c[:3]) for c in ctx.v.colors[1:]}
    for lab, img in _frames_rgba(ctx, frames_dir):
        a = img[..., 3]
        semi = (a > 0) & (a < 255)
        if semi.any():
            x, y = points(semi, 1)[0]
            out.append(finding("B1", "FAIL", f"{lab}: {int(semi.sum())} px with alpha other than 0/255, first at "
                               f"({x},{y})", frame=lab, part=ctx.owner_at(lab, x, y), at=(x, y),
                               data={"px": int(semi.sum())}))
        op = a > 0
        keys = img[..., 0].astype(np.int32) << 16 | img[..., 1].astype(np.int32) << 8 | img[..., 2]
        known = np.array([r << 16 | g << 8 | b for r, g, b in pal], dtype=np.int32)
        off = op & ~np.isin(keys, known)
        if off.any():
            x, y = points(off, 1)[0]
            out.append(finding("B2", "FAIL", f"{lab}: {int(off.sum())} px use colours outside the palette, first at "
                               f"({x},{y}) #{int(keys[y, x]):06x}", frame=lab, part=ctx.owner_at(lab, x, y),
                               at=(x, y), data={"px": int(off.sum())}))
    return out


def suggest(ctx, names: Names, de, part, variant, tx, ty, c, nearest_cache):
    """Fix suggestion for one off-ramp pixel (spec 7-4)."""
    base = {"x": tx, "y": ty, "from": names.name[c], "index": c}
    for lab in ctx.v.used_in.get((part, variant), []):
        pl = ctx.v.placements(lab)[part]
        cx, cy = int(pl["pos"][0]) + tx, int(pl["pos"][1]) + ty
        idx, owner, onames = ctx.comp(lab)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                nx, ny = cx + dx, cy + dy
                if (dx or dy) and 0 <= nx < ctx.v.W and 0 <= ny < ctx.v.H and owner[ny, nx] >= 0:
                    q = onames[owner[ny, nx]]
                    if q != part and int(idx[ny, nx]) == c and c in names.allowed(q):
                        return dict(base, reason="wrong_part", part=q, frame=lab, auto=False)
    key = (part, c)
    if key not in nearest_cache:
        allowed = sorted(names.allowed(part))
        best = min(allowed, key=lambda a: de[c, a])
        nearest_cache[key] = (best, round(float(de[c, best]), 2))
    best, d = nearest_cache[key]
    if d < AUTO_DE:
        return dict(base, to=names.name[best], to_index=best, de=d, auto=True)
    return dict(base, reason="no_close_step", nearest=names.name[best], de=d, auto=False)


def outline_blocks(outline):
    """B6: the top-left cell of every 2x2 block of outline (a boolean mask). Also tools/make/quality.py."""
    return outline[:-1, :-1] & outline[1:, :-1] & outline[:-1, 1:] & outline[1:, 1:]


def isolated_pixels(arr, op, outline):
    """B7: opaque cells (op) whose 8 neighbours all have another value of arr (outside counts as other), outline cells
    aside. arr is one int per colour (palette index here, packed RGB in tools/make/quality.py)."""
    k = np.pad(np.where(op, arr, -1), 1, constant_values=-2)
    h, w = arr.shape
    same = np.zeros(arr.shape, dtype=bool)
    for dy in (0, 1, 2):
        for dx in (0, 1, 2):
            if dy != 1 or dx != 1:
                same |= k[dy:dy + h, dx:dx + w] == arr
    return op & ~same & (arr != outline)


def variant_findings(ctx, names: Names, de):
    out = []
    v = ctx.v
    cache = {}
    for p, pd in v.parts.items():
        allowed = names.allowed(p)
        for name in pd.get("variants", {}):
            arr = v.tiles[(p, name)]
            op = arr > 0
            used = ctx.used(p, name)
            # B4 off-ramp pixels
            off = op & ~np.isin(arr, list(allowed))
            if off.any():
                pts = points(off, limit=4096)
                sug = [suggest(ctx, names, de, p, name, x, y, int(arr[y, x]), cache) for x, y in pts]
                lab, at = ctx.locate(p, name, *pts[0])
                summary = Counter((s["from"], s.get("to") or s.get("reason")) for s in sug)
                what = ", ".join(f"{fr} x{n} -> {to}" for (fr, to), n in summary.items())
                listed = "" if (p in (names.colors.get("parts") or {})) else " (part not in colors.json parts)"
                out.append(finding("B4", "FAIL", f"{p}.{name}: {len(pts)} px off its ramps{listed}: {what}{used}",
                                   frame=lab, part=p, variant=name, at=at,
                                   data={"px": len(pts), "off_ramp": [[s["x"], s["y"], s["from"]] for s in sug],
                                         "suggest": sug, "used_in": v.used_in[(p, name)]}))
            # B6 outline 2x2 blocks
            blocks = outline_blocks(arr == OUTLINE)
            if blocks.any():
                pts = points(blocks)
                lab, at = ctx.locate(p, name, *pts[0])
                out.append(finding("B6", "WARN", f"{p}.{name}: {int(blocks.sum())} 2x2 outline blocks (thick line), "
                                   f"first at tile ({pts[0][0]},{pts[0][1]}){used}", frame=lab, part=p, variant=name,
                                   at=at, data={"blocks": int(blocks.sum()), "pixels": pts}))
            # B7 isolated pixels
            iso = isolated_pixels(arr, op, OUTLINE)
            if int(iso.sum()) > ISOLATED_WARN:
                pts = points(iso)
                lab, at = ctx.locate(p, name, *pts[0])
                out.append(finding("B7", "WARN", f"{p}.{name}: {int(iso.sum())} isolated pixels > {ISOLATED_WARN}"
                                   f"{used}", frame=lab, part=p, variant=name, at=at,
                                   data={"px": int(iso.sum()), "pixels": pts}))
    return out


def frame_findings(ctx, names: Names, de):
    out = []
    v = ctx.v
    ramp_of = np.array([-1] + [-2 if i == OUTLINE else -3 for i in range(1, len(v.colors))], dtype=np.int32)
    ramp_names = sorted({r for i in range(1, len(v.colors)) if (r := names.ramp(i))})
    for i in range(1, len(v.colors)):
        r = names.ramp(i)
        if r is not None and i != OUTLINE:
            ramp_of[i] = ramp_names.index(r)
    for lab in v.labels:
        share, total, bad = rig_check.silhouette(ctx, lab)
        if total and share < EDGE_SHARE:
            x, y = points(bad, 1)[0]
            out.append(finding("B5", "WARN", f"{lab}: silhouette outline share {share:.2f} < {EDGE_SHARE}",
                               frame=lab, part=ctx.owner_at(lab, x, y), at=(x, y),
                               data={"share": round(float(share), 3), "edge_px": total}))
        idx = ctx.comp(lab)[0].astype(np.int32)
        rid = ramp_of[idx]
        stats = {}
        for dy, dx in ((0, 1), (1, 0)):
            A, B = rid[:rid.shape[0] - dy, :rid.shape[1] - dx], rid[dy:, dx:]
            IA, IB = idx[:idx.shape[0] - dy, :idx.shape[1] - dx], idx[dy:, dx:]
            ys, xs = np.nonzero((A >= 0) & (B >= 0) & (A != B))
            for y, x in zip(ys.tolist(), xs.tolist()):
                key = tuple(sorted((ramp_names[A[y, x]], ramp_names[B[y, x]])))
                st = stats.setdefault(key, {"pairs": 0, "low": 0, "at": None})
                st["pairs"] += 1
                if de[IA[y, x], IB[y, x]] < BOUNDARY_DE:
                    st["low"] += 1
                    st["at"] = st["at"] or (x, y)
        for key, st in stats.items():
            share = st["low"] / st["pairs"]
            if share > BOUNDARY_SHARE:
                x, y = st["at"]
                out.append(finding("B8", "WARN", f"{lab}: {key[0]}/{key[1]} touch without outline and "
                                   f"{share:.0%} of {st['pairs']} pairs are below dE00 {BOUNDARY_DE:.0f}",
                                   frame=lab, part=ctx.owner_at(lab, x, y), at=(x, y),
                                   data={"ramps": list(key), "pairs": st["pairs"], "share": round(share, 3)}))
    return out


# -- entry points ----------------------------------------------------------------------------
def run(rig, colors=None, frames_dir=None, phase="edit", root=None) -> dict:
    """A1-A8, B1-B8. Returns {"fail", "warn", "findings", "ramps": {ramp: {L, dE00, dHue}}}."""
    ctx = rig_check.context(rig, root, colors, phase)
    v = ctx.v
    if not ctx.colors:
        return report([finding("A0", "FAIL", "colors.json not given and not found under PARTRIG_ROOT; "
                               "colour checks not run")], v.frame_order, ramps={})
    names = Names(ctx.colors, list(v.rig["palette"]["colors"]))
    usage = Counter()
    for arr in v.tiles.values():
        usage.update(arr[arr > 0].tolist())
    findings, ramps = palette_findings(ctx.colors, names.hex, usage)
    de = cm.de2000(cm.rgbs(names.hex)[:, None, :], cm.rgbs(names.hex)[None, :, :])
    if frames_dir is not None:
        findings += b1_b2(ctx, frames_dir)
    findings += variant_findings(ctx, names, de)
    findings += frame_findings(ctx, names, de)
    return report(findings, v.frame_order, ramps=ramps)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="partrig colour checks A1-A8, B1-B8")
    ap.add_argument("--rig", required=True)
    ap.add_argument("--colors")
    ap.add_argument("--frames")
    ap.add_argument("--phase", choices=("edit", "accept"), default="edit")
    ap.add_argument("--root")
    a = ap.parse_args(argv)
    if not Path(a.rig).exists():
        print(f"rig not found: {a.rig}", file=sys.stderr)
        return 2
    rep = run(a.rig, a.colors, a.frames, a.phase, a.root)
    json.dump(rep, sys.stdout, ensure_ascii=False)
    sys.stdout.write("\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
