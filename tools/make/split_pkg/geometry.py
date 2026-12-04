"""Skeleton geometry and part canvas helpers shared by the split stages."""
import json
import sys

import numpy as np


SLAB_TOL = 0.5        # px a pixel may lie before a bone's joint and still count as between its joints


LIGHT = (232, 232, 232, 255)


BONE, JOINT, CRUMB = (0, 170, 200, 255), (220, 0, 160, 255), (255, 0, 255, 255)


def read(path, default):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


def fitted(d, skeleton, fit_step="05-joints", fit=None):
    """skeleton with the joints from fit_step/fit.json (or the fit given) put on the drawing, and its tips."""
    fit = read(d / fit_step / "fit.json", {}) if fit is None else fit
    pivots, ends, tips = (dict(fit.get(k, {})) for k in ("pivots", "ends", "tips"))
    kids = {b["name"]: [c for c in skeleton["bones"] if c["parent"] == b["name"]] for b in skeleton["bones"]}
    lower = {c["bones"][1] for c in skeleton["ik"].values()}
    unknown = (set(pivots) - set(kids)) | (set(ends) - set(skeleton["ik"])) | (set(tips) - set(kids))
    if unknown:
        sys.exit(f"{fit_step}/fit.json names unknown joints: {sorted(unknown)}")
    closed = sorted(n for n in tips if kids[n] or n in lower)
    if closed:
        sys.exit(f"{fit_step}/fit.json: tips are for bones with no child and no IK end, not {closed}")
    for b in reversed(skeleton["bones"]):
        only = kids[b["name"]]
        if b["name"] not in pivots and len(only) == 1 and only[0]["pivot"] == b["pivot"] and only[0]["name"] in pivots:
            pivots[b["name"]] = pivots[only[0]["name"]]
    bones = [{**b, "pivot": [int(v) for v in pivots.get(b["name"], b["pivot"])]} for b in skeleton["bones"]]
    ik = {k: {**c, "end": [int(v) for v in ends.get(k, c["end"])]} for k, c in skeleton["ik"].items()}
    return {**skeleton, "bones": bones, "ik": ik, "tips": {k: [int(v) for v in p] for k, p in tips.items()}}


def joint_points(skeleton):
    return {**{b["name"]: b["pivot"] for b in skeleton["bones"]}, **{k: c["end"] for k, c in skeleton["ik"].items()},
            **{f"{k}.tip": p for k, p in skeleton.get("tips", {}).items()}}


def sides(skeleton):
    """{bone: "near" | "far" | "centre"}: the bone's "side" in skeleton.json ("center" = "centre"), else guessed from its
    name (_near, _far), else its parent's. A bone the user added (bone_1) has no side in its name."""
    out = {}
    for b in skeleton["bones"]:   # parents come first
        s = b.get("side")
        out[b["name"]] = ("centre" if s == "center" else s) if s else \
            "far" if "_far" in b["name"] else "near" if "_near" in b["name"] else out.get(b["parent"], "centre")
    return out


def is_group(bone, group):
    """The bone's "group" in skeleton.json is group; without one, guessed from the name (a head named head, a foot
    with foot in its name)."""
    if "group" in bone:
        return bone["group"] == group
    return bone["name"] == group if group == "head" else group in bone["name"]


def segments(skeleton):
    """{bone: (start, end, open_end)}. end = the IK end of a lower bone, else the first child's joint, else the tip;
    else open, in the parent's direction (a foot: forward, +x) for the parent's length or twice its flesh."""
    bones = {b["name"]: b for b in skeleton["bones"]}
    ik_end = {c["bones"][1]: c["end"] for c in skeleton["ik"].values()}
    tips = skeleton.get("tips", {})
    out = {}
    for b in skeleton["bones"]:
        n, a = b["name"], np.array(b["pivot"], float)
        kids = [c["pivot"] for c in skeleton["bones"] if c["parent"] == n]
        end = ik_end.get(n) or (kids[0] if kids else None) or tips.get(n)
        if end is not None:
            out[n] = (a, np.array(end, float), False)
            continue
        back = a - np.array(bones[b["parent"]]["pivot"], float) if b["parent"] else np.zeros(2)
        length = max(1.0, float(np.hypot(*back)), 2.0 * b.get("radius", 0))
        direction = np.array([1.0, 0.0]) if is_group(b, "foot") else back / np.hypot(*back) if back.any() else np.array([0.0, -1.0])
        out[n] = (a, a + direction * length, True)
    return out


def along(p, a, b, open_end):
    """(distance to the bone line, between its joints) for points p [[x, y], ...]."""
    d = b - a
    length = float(np.hypot(*d))
    t = (p - a) @ d / max(length * length, 1e-9)
    inside = (t * length >= -SLAB_TOL) & (open_end | (t * length <= length + SLAB_TOL))
    return np.hypot(*(p - (a + np.clip(t, 0, 1)[:, None] * d)).T), inside


def joints_of(skeleton, bone):
    pts = [b["pivot"] for b in skeleton["bones"] if b["name"] == bone or b["parent"] == bone]
    pts += [c["end"] for c in skeleton["ik"].values() if c["bones"][1] == bone]
    return pts


def on_canvas(part, canvas):
    w, h = canvas
    out = np.zeros((h, w, 4), np.uint8)
    ys, xs = np.nonzero(part["img"][..., 3])
    X, Y = xs + part["at"][0], ys + part["at"][1]
    ok = (X >= 0) & (X < w) & (Y >= 0) & (Y < h)
    out[Y[ok], X[ok]] = part["img"][ys[ok], xs[ok]]
    return out


def differ(a, b):
    """Pixels whose alpha or (where both are opaque) colour differ."""
    oa, ob = a[..., 3] > 0, b[..., 3] > 0
    return int(((oa != ob) | (oa & ob & (a[..., :3] != b[..., :3]).any(-1))).sum())


def stack(images, hide=None):
    """The parts drawn back to front, part hide left out."""
    out = np.zeros_like(images[0])
    for i, img in enumerate(images):
        if i != hide:
            out[img[..., 3] > 0] = img[img[..., 3] > 0]
    return out


HIDDEN_PX = 6     # a hidden fill piece this small is left out (alone it shows as loose outline dots); also the alert


EDGE_Q = 90       # percentile of a part's cells' distance to its bone lines = its half thickness


def half_thickness(own, segs, fallback):
    """EDGE_Q percentile of the part's cells' distance to its bone lines, between the joints."""
    ys, xs = np.nonzero(own)
    p = np.stack([xs, ys], 1).astype(float)
    d = np.full(len(p), np.inf)
    for seg in segs:
        dist, inside = along(p, *seg)
        d = np.minimum(d, np.where(inside, dist, np.inf))
    d = d[np.isfinite(d)]
    return float(np.percentile(d, EDGE_Q)) if len(d) >= HIDDEN_PX else float(fallback)


def part_text(img, sym):
    """A part on the canvas as parts/<part>.json text."""
    ys, xs = np.nonzero(img[..., 3])
    part = {"at": [0, 0], "rows": ["."]}
    if len(ys):
        part = {"at": [int(xs.min()), int(ys.min())],
                "rows": ["".join(sym["#%02x%02x%02x" % tuple(px[:3])] if px[3] else "." for px in row)
                         for row in img[ys.min():ys.max() + 1, xs.min():xs.max() + 1]]}
    return json.dumps(part, indent=1) + "\n"
