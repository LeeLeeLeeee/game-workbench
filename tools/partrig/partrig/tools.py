"""The 27 partrig tools (spec 5-4): reads, the candidate edit flow (5-5), accept and log (5-6), rig_new."""
from __future__ import annotations

import os
import shutil
import time
from pathlib import Path

from PIL import Image

from . import anim, aseprite, bridge, data, imaging, plan, rig_build, schema, store
from .errors import ToolError, bad_args, not_found
from .store import Char, Target, copy_into, now_iso, read_json, resolve_target, safe_path, sha256_file, write_json

ALL_TOOLS = schema.READ_TOOLS + schema.EDIT_TOOLS + ["accept", "cand_reset", "rig_new", "preview_data", "rig_build"]


# --- rig and frames for a target -------------------------------------------------

def load_colors(path: Path) -> dict | None:
    c = read_json(path)
    return c if isinstance(c, dict) else None


def ensure_rig(t: Target) -> tuple[dict, dict]:
    """rig.json for the target, rebuilt when the file or colors.json sha changed (spec 4-1)."""
    sha = sha256_file(t.file)
    csha = sha256_file(t.colors) if t.colors.is_file() else None
    dump_path = t.char.safe(t.out / ".dump.json")
    rig, dump = read_json(t.rig_path), read_json(dump_path)
    if rig and dump and rig["source"]["sha256"] == sha and rig["source"]["colors_sha256"] == csha:
        return rig, dump
    dump = aseprite.run_lua("dump_rig", t.file)
    dump.pop("ok", None)
    if sha256_file(t.file) != sha:
        raise ToolError("E_STALE", "file changed while it was read", {"current_sha256": sha256_file(t.file)})
    source = {"file": t.char.rel(t.file), "sha256": sha, "colors_file": t.char.rel(t.colors), "colors_sha256": csha,
              "aseprite": dump.get("aseprite"), "dumped_at": now_iso()}
    rig = rig_build.build(dump, load_colors(t.colors), source)
    write_json(dump_path, dump, indent=None)
    write_json(t.rig_path, rig)
    return rig, dump


def ensure_frames(t: Target, rig: dict) -> Path:
    not_part_rig(name_reasons(rig))  # before Aseprite expands {tag} in the export path
    return imaging.export_frames(t.file, t.frames_dir, rig["source"]["sha256"])


def check_frames(t: Target, rig: dict) -> Path | None:
    """Frames for the read-only checks; None (R1 not run, R0 names the problem) when names are unsafe."""
    return None if rig_build.bad_names(rig) else ensure_frames(t, rig)


def view(t: Target) -> plan.View:
    rig, dump = ensure_rig(t)
    return plan.View(rig, dump, load_colors(t.colors))


def run_checks(t: Target, rig: dict, phase: str) -> dict:
    frames = ensure_frames(t, rig)
    return bridge.all_checks(rig, load_colors(t.colors), frames, phase, t.rig_path, t.char.root)


def name_reasons(rig: dict) -> list[str]:
    return [f"{x} breaks the name rule" for x in rig_build.bad_names(rig)]


def not_part_rig(reasons: list[str]) -> None:
    if reasons:
        raise ToolError("E_NOT_PART_RIG", "not a part rig: " + "; ".join(reasons), {"reasons": reasons})


def require_part_rig(rig: dict, dump: dict) -> None:
    reasons = []
    if dump.get("color_mode") != "indexed":
        reasons.append(f"color mode is {dump.get('color_mode')}")
    if not rig["parts"]:
        reasons.append("no part layers")
    not_part_rig(reasons + name_reasons(rig))


def check_candidates(c: Char, ids: list[str]) -> None:
    """Each candidate file must still be the one its tool made (meta.json); else E_STALE.
    A change made outside partrig would skip the scope check and reach the original on accept."""
    for cid in ids:
        t = Target(c, cid)
        meta = read_json(c.cand_dir(cid) / "meta.json", {})
        files = [("file", t.file, meta.get("sha256"))]
        if "colors_sha256" in meta:
            files.append(("colors.json", t.colors, meta["colors_sha256"]))
        for what, path, want in files:
            got = sha256_file(path) if path.is_file() else None
            if got != want:
                raise ToolError("E_STALE", f"{cid} {what} changed outside partrig; cand_reset to before it",
                                {"candidate": cid, "file": c.rel(path), "current_sha256": got,
                                 "recorded_sha256": want})


# --- read tools ---------------------------------------------------------------------

def t_rig_read(c: Char, a: dict) -> dict:
    t = resolve_target(c, a.get("target"))
    rig, _ = ensure_rig(t)
    if t.id == "original":
        _note_external(c, rig["source"]["sha256"])
    out = {"path": c.rel(t.rig_path), "sha256": rig["source"]["sha256"],
           "summary": {"parts": len(rig["parts"]), "variants": sum(len(p["variants"]) for p in rig["parts"].values()),
                       "frames": len(rig["frames"]), "tags": [x["name"] for x in rig["tags"]]},
           "warnings": len(rig["warnings"])}
    if a.get("inline"):
        out["rig"] = rig
    return out


def _note_external(c: Char, sha: str) -> None:
    """Log `external` once when the original differs from the last new/accept (spec 5-6)."""
    last_known, ext = None, None
    for e in c.log_events():
        if e.get("event") == "new":
            last_known, ext = e.get("sha256"), None
        elif e.get("event") == "accept":
            last_known, ext = e.get("after_sha256"), None
        elif e.get("event") == "external":
            ext = e.get("sha256")
    if last_known and sha != last_known and sha != ext:
        c.log("external", sha256=sha, last_known=last_known)


def t_variant_rows(c: Char, a: dict) -> dict:
    v = view(resolve_target(c, a.get("target")))
    part = a["part"]
    P = v.part(part)
    name, tile = v.resolve_variant(part, a["variant"])
    raw = v.tile_raw(part, tile)
    w, h = P["tile_size"]
    syms = v.pal["symbols"]
    rows = ["".join(syms[b] for b in raw[y * w:(y + 1) * w]) for y in range(h)]
    shown = set(raw) | v.allowed(part)
    legend = {syms[i]: v.index_name(i) for i in sorted(shown)}
    hexes = {syms[i]: v.pal["colors"][i][:7] for i in sorted(shown) if i}
    V = P["variants"].get(name) if name else None
    ref, anchors = v.tile_meta(part, tile)
    used_in = V["used_in"] if V else [f["label"] for f in v.rig["frames"] for q in f["parts"]
                                       if q["part"] == part and q["tile"] == tile]
    return {"part": part, "variant": name, "tile": tile, "size": [w, h], "rows": rows, "legend": legend, "hex": hexes,
            "ref": ref, "anchors": anchors, "open_region": V["open_region"] if V else [],
            "budget": V["budget"] if V else None, "bbox": V["bbox"] if V else None,
            "pixels": V["pixels"] if V else sum(1 for b in raw if b), "used_in": used_in}


def t_pick(c: Char, a: dict) -> dict:
    v = view(resolve_target(c, a.get("target")))
    f = v.frame_no(a["frame"])
    x, y = a["x"], a["y"]
    W, H = v.rig["canvas"]
    if not (0 <= x < W and 0 <= y < H):
        raise bad_args("x", f"outside the {W}x{H} canvas")
    fr = v.frames[f]
    stack = []
    for part in reversed(fr["draw_order"]):
        q = v.placement(f, part)
        tw, th = v.parts[part]["tile_size"]
        tx, ty = x - q["pos"][0], y - q["pos"][1]
        if not (0 <= tx < tw and 0 <= ty < th):
            continue
        b = v.tile_raw(part, q["tile"])[ty * tw + tx]
        if b:
            stack.append({"part": part, "variant": q["variant"], "tile": q["tile"], "tx": tx, "ty": ty,
                          "sym": v.pal["symbols"][b], "color": v.index_name(b)})
    return {"frame": fr["label"], "x": x, "y": y, "top": stack[0] if stack else None, "stack": stack}


def t_render(c: Char, a: dict) -> dict:
    t = resolve_target(c, a.get("target"))
    v = view(t)
    frames = v.frame_nos(a["frames"])
    d = ensure_frames(t, v.rig)
    scale, bg = a.get("scale", 4), a.get("bg", "light")
    imgs = [imaging.load_rgba(imaging.frame_path(d, v.labels[f])) for f in frames]
    onion = None
    if a.get("onion"):
        onion = []
        for f in frames:
            tag = v.tag(v.frames[f]["tag"]) if v.frames[f]["tag"] else None
            ghosts = [imaging.load_rgba(imaging.frame_path(d, v.labels[g])) for g in (f - 1, f + 1)
                      if tag and tag["from"] <= g <= tag["to"]]
            onion.append(ghosts)
    out = c.safe(t.out / "review" / f"render-{scale}x-{bg}{'-onion' if onion else ''}.png")
    out.parent.mkdir(parents=True, exist_ok=True)
    imaging.strip(imgs, scale, imaging.LIGHT if bg == "light" else imaging.DARK, onion).save(out)
    return {"path": c.rel(out), "frames": [v.labels[f] for f in frames], "_image": out}


def t_rig_check(c: Char, a: dict) -> dict:
    t = resolve_target(c, a.get("target"))
    rig, _ = ensure_rig(t)
    return bridge.rig_check(rig, check_frames(t, rig), a.get("phase", "edit"), t.rig_path, c.root,
                            load_colors(t.colors))


def t_color_check(c: Char, a: dict) -> dict:
    t = resolve_target(c, a.get("target"))
    rig, _ = ensure_rig(t)
    r = bridge.color_check(rig, load_colors(t.colors) or {}, check_frames(t, rig), a.get("phase", "edit"),
                           t.rig_path, c.root)
    r.setdefault("ramps", {})
    return r


def t_cand_status(c: Char, a: dict) -> dict:
    ch = c.chain()
    items = []
    for cid in ch["items"]:
        m = read_json(c.cand_dir(cid) / "meta.json", {})
        items.append({"id": cid, "tool": m.get("tool"), "args": m.get("args"), "sha256": m.get("sha256"),
                      "fail": (m.get("checks") or {}).get("fail"), "warn": (m.get("checks") or {}).get("warn")})
    return {"root_sha256": ch["root_sha256"], "head": ch["head"], "items": items}


def t_export(c: Char, a: dict) -> dict:
    t = resolve_target(c, a.get("target"))
    v = view(t)
    paths = []
    d = ensure_frames(t, v.rig)
    tag_frames = {x["name"]: [f for f in range(x["from"], x["to"] + 1)] for x in v.rig["tags"]}
    if "frames" in a["what"]:
        paths += [c.rel(imaging.frame_path(d, v.labels[f])) for fs in tag_frames.values() for f in fs]
    if "assets" in a["what"]:  # game strips <root>/assets/characters/<char>/<tag>.png, like examples/sprite-lab
        if t.id != "original":
            raise bad_args("what", "assets come from the original only; accept first")
        adir = c.safe(c.root / "assets" / "characters" / c.name)
        adir.mkdir(parents=True, exist_ok=True)
        for tag in tag_frames:
            png = c.safe(adir / f"{tag}.png")
            aseprite.export_sheet(t.file, tag, png)
            paths.append(c.rel(png))
    if "sheets" in a["what"] or "parts" in a["what"]:
        for tag in tag_frames:
            if "sheets" in a["what"]:
                png, js = c.safe(t.out / "sheets" / f"{tag}.png"), c.safe(t.out / "sheets" / f"{tag}.json")
                png.parent.mkdir(parents=True, exist_ok=True)
                aseprite.export_sheet(t.file, tag, png, js)
                paths += [c.rel(png), c.rel(js)]
            if "parts" in a["what"]:
                for part in v.parts:
                    png, js = c.safe(t.out / "parts" / f"{tag}-{part}.png"), c.safe(t.out / "parts" / f"{tag}-{part}.json")
                    png.parent.mkdir(parents=True, exist_ok=True)
                    aseprite.export_sheet(t.file, tag, png, js, layer=part)
                    paths += [c.rel(png), c.rel(js)]
    rv = c.safe(t.out / "review")
    for tag, fs in tag_frames.items():
        imgs = [imaging.load_rgba(imaging.frame_path(d, v.labels[f])) for f in fs]
        if "gif" in a["what"]:
            rv.mkdir(parents=True, exist_ok=True)
            out = imaging.gif(imgs, [v.frames[f]["ms"] for f in fs], rv / f"{tag}-4x.gif")
            paths.append(c.rel(out))
        if "review" in a["what"]:
            rv.mkdir(parents=True, exist_ok=True)
            for scale in (1, 4):
                for bg, col in (("light", imaging.LIGHT), ("dark", imaging.DARK)):
                    out = rv / f"{tag}-{scale}x-{bg}.png"
                    imaging.strip(imgs, scale, col).save(out)
                    paths.append(c.rel(out))
            out = rv / f"{tag}-onion-4x.png"
            ghosts = [[imgs[k] for k in (i - 1, i + 1) if 0 <= k < len(imgs)] for i in range(len(imgs))]
            imaging.strip(imgs, 4, imaging.LIGHT, ghosts).save(out)
            paths.append(c.rel(out))
    return {"paths": paths}


# --- the edit flow -------------------------------------------------------------------

def _scope(p: plan.Plan, old: plan.View, new: plan.View, old_dir: Path, new_dir: Path) -> tuple[dict, list, list]:
    """Compare parent and candidate frames as RGBA and enforce the 5-5 table."""
    if p.frame_map is None and len(old.frames) != len(new.frames):
        raise ToolError("E_SCOPE", "frame count changed", {"frames": [], "px": 0})
    changed, by_frame, pairs, bad, px_total = [], {}, [], [], 0
    for f in sorted(new.frames):
        m = p.frame_map.get(f, f) if p.frame_map else f
        lab = new.labels[f]
        b = imaging.load_rgba(imaging.frame_path(new_dir, lab))
        if m is None:  # frame_add: the inserted frame must equal copy_of
            a_img = imaging.load_rgba(imaging.frame_path(old_dir, old.labels[p.copy_of]))
            px, _ = imaging.diff(a_img, b)
            if px:
                raise ToolError("E_SCOPE", f"new frame {lab} differs from {old.labels[p.copy_of]}", {"frames": [lab], "px": px})
            changed.append(lab)
            by_frame[lab] = {"px": 0, "bbox": None, "new": True}
            pairs.append((a_img, b))
            continue
        a_img = imaging.load_rgba(imaging.frame_path(old_dir, old.labels[m]))
        px, bbox = imaging.diff(a_img, b)
        if px:
            changed.append(lab)
            by_frame[lab] = {"px": px, "bbox": bbox}
            px_total += px
            pairs.append((a_img, b))
            if f not in p.allowed:
                bad.append(lab)
    if bad:
        code = "E_NOT_ZERO" if p.rule == "zero" else "E_SCOPE"
        raise ToolError(code, f"pixels changed outside the allowed frames: {', '.join(bad)}",
                        {"frames": bad, "px": sum(by_frame[x]["px"] for x in bad)})
    # A cel change that is fully hidden (a far arm behind the torso) is still an edit: warn, do not fail.
    warnings = ["W_NO_VISIBLE_CHANGE"] if (p.rule == "order" or p.placement) and px_total == 0 else []
    unchanged = [new.labels[f] for f in sorted(p.allowed) if f in new.labels and new.labels[f] not in changed]
    return {"frames": changed, "unchanged_frames": unchanged, "px": px_total, "by_frame": by_frame}, pairs, warnings


def _tile_preview(p: plan.Plan, old: plan.View, new: plan.View, out: Path) -> Path:
    part, t_old, t_new = p.tile_preview
    w, h = new.parts[part]["tile_size"]
    before = imaging.tile_rgba(old.tile_raw(part, t_old), w, h, old.pal["colors"]) if t_old else \
        imaging.tile_rgba(bytes(w * h), w, h, old.pal["colors"])
    after = imaging.tile_rgba(new.tile_raw(part, t_new), w, h, new.pal["colors"])
    return imaging.compare_png([(before, after)], out, scale=8)


def run_edit(c: Char, tool: str, a: dict) -> dict:
    ch = c.chain()
    orig_sha = sha256_file(c.file)
    if ch["items"]:
        if ch["root_sha256"] != orig_sha:
            raise ToolError("E_ORIGINAL_CHANGED", "the original changed after the candidate chain started; cand_reset first",
                            {"root_sha256": ch["root_sha256"], "current_sha256": orig_sha})
        check_candidates(c, [ch["head"]])
        parent = Target(c, ch["head"])
    else:
        parent = Target(c, None)
    cur = sha256_file(parent.file)
    if a["base_sha256"] != cur:
        raise ToolError("E_STALE", f"base_sha256 does not match {parent.id}", {"current_sha256": cur})
    old = view(parent)
    require_part_rig(old.rig, old.dump)
    if tool == "palette_reorder":
        def colour_fails():
            r = bridge.color_check(old.rig, old.colors or {}, ensure_frames(parent, old.rig), "edit",
                                   parent.rig_path, c.root)
            return [f for f in r["findings"] if f.get("check") in ("A1", "A2") and f.get("level") == "FAIL"]
        p = plan.plan_palette_reorder(old, a, colour_fails)
    else:
        p = plan.PLANNERS[tool](old, a)
    if p.dry is not None:
        return {"dry_run": True, **p.dry}
    if p.placement and not plan.cels_change(p.ops):
        raise ToolError("E_NO_EFFECT", "no cel changes (same variant, position and zIndex)", {})

    cid = f"c{ch['next']:04d}"
    cdir = c.cand_dir(cid)
    if cdir.exists():
        shutil.rmtree(cdir)
    try:
        cand = Target(c, cid)
        copy_into(parent.file, cand.file)
        if p.colors is not None:
            write_json(cand.colors, p.colors)
        elif parent.colors.is_file():
            copy_into(parent.colors, cand.colors)
        out = c.safe(cand.file.with_name(cand.file.stem + ".next.aseprite"))  # Aseprite picks the format by extension
        aseprite.run_lua("apply_ops", cand.file, {"ops": p.ops, "out": str(out)})
        os.replace(out, cand.file)
        new = view(cand)
        verified = plan.verify(p.ops, new.dump)
        old_dir, new_dir = ensure_frames(parent, old.rig), ensure_frames(cand, new.rig)
        changed, pairs, warnings = _scope(p, old, new, old_dir, new_dir)
        extra = dict(p.extra)
        if p.post:
            more, w2 = p.post(old, new)
            extra.update(more)
            warnings += w2
        checks = bridge.all_checks(new.rig, new.colors, new_dir, "edit", cand.rig_path, c.root)
        if checks.get("unavailable"):
            warnings.append("W_CHECKS_UNAVAILABLE")
        preview = None
        if pairs:
            preview = imaging.compare_png(pairs[:4], cdir / "compare.png")
        elif p.tile_preview:
            preview = _tile_preview(p, old, new, cdir / "compare.png")
        sha = sha256_file(cand.file)
        meta = {"id": cid, "parent": parent.id, "tool": tool, "args": a, "sha256": sha,
                "colors_sha256": sha256_file(cand.colors) if cand.colors.is_file() else None, "created_at": now_iso(),
                "changed": {"frames": changed["frames"], "px": changed["px"]},
                "checks": {"fail": checks["fail"], "warn": checks["warn"]}, "criteria_change": p.criteria_change}
        write_json(cdir / "meta.json", meta)
    except BaseException:
        shutil.rmtree(cdir, ignore_errors=True)
        raise
    ch["items"].append(cid)
    ch["head"] = cid
    ch["next"] += 1
    if ch["root_sha256"] is None:
        ch["root_sha256"] = orig_sha
    c.save_chain(ch)
    return {"candidate": cid, "parent": parent.id, "sha256": sha, "verified": verified, "changed": changed,
            "checks": checks, "criteria_change": p.criteria_change,
            "preview": c.rel(preview) if preview else None, "warnings": warnings, **extra,
            "_image": preview, "_log": {"candidate": cid, "parent": parent.id, "base_sha256": a["base_sha256"],
                                        "sha256": sha, "changed": meta["changed"], "checks": meta["checks"],
                                        "criteria_change": p.criteria_change}}


def t_accept(c: Char, a: dict) -> dict:
    ch = c.chain()
    if a["candidate"] not in ch["items"]:
        raise not_found("candidate", a["candidate"], ch["items"])
    if a["candidate"] != ch["head"]:
        raise ToolError("E_NOT_HEAD", f"{a['candidate']} is not the head", {"head": ch["head"]})
    orig_sha = sha256_file(c.file)
    if a["base_sha256"] != orig_sha:
        raise ToolError("E_STALE", "base_sha256 does not match the original", {"current_sha256": orig_sha})
    if ch["root_sha256"] != orig_sha:
        raise ToolError("E_ORIGINAL_CHANGED", "the original changed after the chain started",
                        {"root_sha256": ch["root_sha256"], "current_sha256": orig_sha})
    check_candidates(c, ch["items"])
    cand = Target(c, a["candidate"])
    rig, dump = ensure_rig(cand)
    require_part_rig(rig, dump)
    checks = run_checks(cand, rig, "accept")
    if checks.get("unavailable"):
        raise ToolError("E_CHECKS_UNAVAILABLE", "accept needs rig_check and color_check; checks package is missing",
                        {"missing": checks["unavailable"]})
    if checks["fail"]:
        raise ToolError("E_CHECK_FAIL", f"{checks['fail']} FAIL finding(s) block accept",
                        {"findings": [f for f in checks["findings"] if f.get("level") == "FAIL"]})
    cand_sha = sha256_file(cand.file)
    for src, dst in ((cand.file, c.file), (cand.colors, c.colors)):
        if src.is_file():
            tmp = dst.with_name(dst.name + ".accept.tmp")
            shutil.copyfile(src, tmp)
            os.replace(tmp, dst)
    if sha256_file(c.file) != cand_sha:
        raise ToolError("E_VERIFY", "original sha differs from the candidate after replace",
                        {"what": "sha256", "want": cand_sha, "got": sha256_file(c.file)})
    n = 1 + sum(1 for e in c.log_events() if e.get("event") == "accept")
    review_dir = c.p("edits", "review", str(n))
    review_dir.mkdir(parents=True, exist_ok=True)
    criteria = False
    for cid in ch["items"]:
        d = c.cand_dir(cid)
        if (d / "compare.png").is_file():
            shutil.copyfile(d / "compare.png", review_dir / f"{cid}.png")
        criteria = criteria or bool(read_json(d / "meta.json", {}).get("criteria_change"))
        shutil.rmtree(d, ignore_errors=True)
    c.save_chain({"root_sha256": None, "head": None, "items": [], "next": ch["next"]})
    line = c.log("accept", candidate=a["candidate"], chain=ch["items"], before_sha256=orig_sha, after_sha256=cand_sha,
                 request=a["request"], review=a["review"], criteria_change=criteria,
                 checks={"fail": checks["fail"], "warn": checks["warn"]}, review_dir=c.rel(review_dir))
    warnings = []
    try:  # build/ can always be made again; the accept itself is already done and logged
        orig = Target(c, None)
        ensure_frames(orig, ensure_rig(orig)[0])
    except ToolError as e:
        warnings.append(f"W_BUILD_FAILED: {e.code} {e.message}")
    return {"sha256": cand_sha, "log": c.rel(c.log_path), "line": line, "review_dir": c.rel(review_dir),
            "criteria_change": criteria, "warnings": warnings}


def t_cand_reset(c: Char, a: dict) -> dict:
    ch = c.chain()
    if "to" in a:
        if a["to"] not in ch["items"]:
            raise not_found("candidate", a["to"], ch["items"])
        k = ch["items"].index(a["to"]) + 1
    else:
        k = 0
    dropped = ch["items"][k:]
    for cid in dropped:
        shutil.rmtree(c.cand_dir(cid), ignore_errors=True)
    ch["items"] = ch["items"][:k]
    ch["head"] = ch["items"][-1] if ch["items"] else None
    if not ch["items"]:
        ch["root_sha256"] = None
    c.save_chain(ch)
    c.log("reset", dropped=dropped)
    return {"dropped": dropped, "head": ch["head"]}


# --- rig_new ------------------------------------------------------------------------

def _read_gpl(path: Path, parts: list[dict]) -> dict:
    """A .gpl whose entry names are "outline" and "<ramp>.<step>" -> Colors (spec 7-1).
    Part ramps then come from PartDecl.ramps."""
    outline, ramps = None, {}
    for line in path.read_text(encoding="utf-8").splitlines():
        bits = line.split()
        if len(bits) < 4 or not all(b.isdigit() for b in bits[:3]):
            continue
        hexc = "#%02x%02x%02x" % tuple(int(b) for b in bits[:3])
        nums = 4 if len(bits) >= 5 and bits[3].isdigit() else 3   # RGB or RGBA columns
        name = " ".join(bits[nums:])
        if name == "outline":
            outline = hexc
        elif "." in name:
            ramp, step = name.rsplit(".", 1)
            if step.isdigit():
                ramps.setdefault(ramp, {})[int(step)] = hexc
    if outline is None:
        raise bad_args("colors", ".gpl has no entry named outline")
    ramps = {r: [s[k] for k in sorted(s)] for r, s in ramps.items()}
    return {"outline": outline, "ramps": ramps, "material_order": list(ramps),
            "parts": {p["name"]: p.get("ramps", []) for p in parts}, "grey_ramps": [], "fx_parts": []}


def _check_colors(colors: dict, part_names: list[str]) -> dict:
    from .schema import COLORS, validate
    colors = validate(colors, COLORS, "colors")
    colors = {**{"grey_ramps": [], "fx_parts": []}, **colors}
    colors["outline"] = colors["outline"].lower()
    colors["ramps"] = {k: [x.lower() for x in v] for k, v in colors["ramps"].items()}
    if sorted(colors["material_order"]) != sorted(colors["ramps"]):
        raise bad_args("colors.material_order", "must list every ramp exactly once")
    for p, rs in colors["parts"].items():
        if p not in part_names:
            raise not_found("part", p, part_names)
        for r in rs:
            if r not in colors["ramps"]:
                raise not_found("ramp", r, colors["ramps"])
    for p in part_names:
        colors["parts"].setdefault(p, [])
    return colors


def rig_new_plan(root: Path, a: dict) -> tuple[dict, dict]:
    """Checked rig_new args -> (colors.json, rig_new.lua args). rig_new and the data tools share it."""
    names = [p["name"] for p in a["parts"]]
    if len(set(names)) != len(names):
        raise bad_args("parts", "part names repeat")
    for i, p in enumerate(a["parts"]):
        if (p["parent"] is None) != (p["attach"] is None):
            raise bad_args(f"parts[{i}].attach", "parent and attach go together")
        if p["parent"] is not None and p["parent"] not in names:
            raise not_found("part", p["parent"], names)
        if p["tile_size"][0] < 1 or p["tile_size"][1] < 1:
            raise bad_args(f"parts[{i}].tile_size", "must be >= 1")
        if "budget" in p:
            plan.check_budget(p["budget"], f"parts[{i}].budget")
    parent = {p["name"]: p["parent"] for p in a["parts"]}
    for n in names:
        seen, q = set(), n
        while q is not None:
            if q in seen:
                raise bad_args("parts", f"parent cycle at {n}")
            seen.add(q)
            q = parent[q]
    tag_names = [t["name"] for t in a["tags"]]
    if len(set(tag_names)) != len(tag_names):
        raise bad_args("tags", "tag names repeat")
    if a["base_tag"] not in tag_names:
        raise not_found("tag", a["base_tag"], tag_names)
    if a["canvas"][0] < 1 or a["canvas"][1] < 1:
        raise bad_args("canvas", "must be >= 1")
    if not 0 <= a["ground_y"] < a["canvas"][1]:
        raise bad_args("ground_y", "must be inside the canvas")
    groups = a.get("groups", {})
    for g, members in groups.items():
        for m in members:
            if m not in names:
                raise not_found("part", m, names)
    rules = a.get("rules", [])
    plan.check_rules(rules, names)
    is_gpl = isinstance(a["colors"], str) and a["colors"].endswith(".gpl")
    if any("ramps" in p for p in a["parts"]) and not is_gpl:
        raise bad_args("parts", "PartDecl.ramps is only for a .gpl palette; use colors.parts")
    if isinstance(a["colors"], str):
        src = safe_path(root, root / a["colors"])
        if not src.is_file():
            raise not_found("file", a["colors"], [])
        raw = _read_gpl(src, a["parts"]) if is_gpl else read_json(src)
    else:
        raw = a["colors"]
    colors = _check_colors(raw, names)
    palette = ["#00000000", colors["outline"] + "ff"] + [x + "ff" for r in colors["material_order"] for x in colors["ramps"][r]]
    if len(palette) > 36:
        raise ToolError("E_PALETTE", f"{len(palette)} colours (max 36)", {"size": len(palette)})
    if len(set(palette)) != len(palette):
        raise bad_args("colors", "a colour appears twice (A1)")

    frames, tags, k = [], [], 1
    for t in a["tags"]:
        tags.append({"name": t["name"], "from": k, "to": k + t["frames"] - 1})
        frames += [t["ms"]] * t["frames"]
        k += t["frames"]
    layers = []
    for p in a["parts"]:
        props = {"kind": p.get("kind", "body"), "slack": p.get("slack", 0), "base_variant": p["base_variant"]}
        if p["parent"] is not None:
            props.update(parent=p["parent"], attach=p["attach"])
        if "budget" in p:
            props["budget"] = p["budget"]
        layers.append({"name": p["name"], "tile_size": p["tile_size"], "props": props})
    sprite_props = {"schema": rig_build.SCHEMA, "ground_y": a["ground_y"], "base_tag": a["base_tag"],
                    "airborne_tags": [], "groups": groups, "rules": rules}
    return colors, {"canvas": a["canvas"], "palette": palette, "layers": layers, "frames": frames, "tags": tags,
                    "sprite_props": sprite_props}


def _rig_new_write(c: Char, colors: dict, lua: dict) -> bytes | None:
    """Write colors.json and run rig_new.lua. Returns the old colors.json bytes for _rig_new_undo."""
    c.dir.mkdir(parents=True, exist_ok=True)
    gi = c.safe(c.root / ".gitignore")
    if not gi.exists():
        gi.write_text("*/build/\n*/cand/\n*/.partrig.lock\n", encoding="utf-8")
    # colors may already be the file it would be written to (art/mini.colors.json): keep its bytes then
    old_colors = c.colors.read_bytes() if c.colors.is_file() else None
    if read_json(c.colors) != colors:
        write_json(c.colors, colors)
    try:
        aseprite.run_lua("rig_new", c.file, lua)
    except BaseException:
        _rig_new_undo(c, old_colors)
        raise
    return old_colors


def _rig_new_undo(c: Char, old_colors: bytes | None) -> None:
    if old_colors is None:
        c.colors.unlink(missing_ok=True)
    else:
        c.colors.write_bytes(old_colors)
    c.file.unlink(missing_ok=True)


def t_rig_new(c: Char, a: dict) -> dict:
    if c.file.exists():
        raise ToolError("E_EXISTS", f"{c.name} exists", {"name": c.name})
    _rig_new_write(c, *rig_new_plan(c.root, a))
    sha = sha256_file(c.file)
    c.log("new", sha256=sha)
    rig, _ = ensure_rig(Target(c, None))
    return {"path": c.rel(c.file), "sha256": sha, "colors": c.rel(c.colors), "rig": c.rel(Target(c, None).rig_path),
            "warnings": len(rig["warnings"])}


# --- data folder: preview_data, rig_build ----------------------------------------------

BGS = {"light": imaging.LIGHT, "dark": imaging.DARK, "green": (0x5A, 0x8A, 0x3A, 255)}


def _from_data(root: Path, rel: str) -> tuple[data.Data, dict, dict, dict, list]:
    """Read a data folder -> (data, colors, rig_new.lua args, dump, ops). Problems name their file."""
    d = data.Data(root, rel)
    if d.problems:
        raise d.error()
    pj = d.rel("parts", "parts.json")
    if not isinstance(d.char, str) or not store.NAME_RE.match(d.char):
        d.add(pj, "E_ARGS", f"char: {d.char!r} must match ^[a-z][a-z0-9_]{{0,31}}$")
        raise d.error()
    try:
        colors, lua = rig_new_plan(root, schema.validate({"char": d.char, **d.new_args()}, schema.TOOLS["rig_new"][1]))
    except ToolError as e:
        d.add(pj, e.code, e.message, details=e.details)
        raise d.error()
    dump, ops = data.assemble(d, colors, lua)
    return d, colors, lua, dump, ops


def _data_source(d: data.Data, root: Path) -> dict:
    """rig.source for a rig made from data: parts.json stands in for the .aseprite (R9 hashes it)."""
    pj, cf = d.rel("parts", "parts.json"), d.colors_file()
    return {"file": pj, "sha256": d.files[pj], "colors_file": cf or pj,
            "colors_sha256": sha256_file(safe_path(root, root / cf)) if cf else d.files[pj],
            "aseprite": None, "dumped_at": now_iso(), "data": d.files}


def _contact(strips: list, bg) -> Image.Image:
    out = Image.new("RGBA", (max(s.width for s in strips), sum(s.height for s in strips)), bg)
    y = 0
    for s in strips:
        out.paste(s, (0, y))
        y += s.height
    return out


def t_preview_data(a: dict) -> dict:
    t0 = time.monotonic()
    root = store.root()
    d, colors, _, dump, _ = _from_data(root, a["dir"])
    rig = rig_build.build(dump, colors, _data_source(d, root))
    names = [t["name"] for t in rig["tags"]]
    tags = a.get("tags") or names
    for t in tags:
        if t not in names:
            raise not_found("tag", t, names)
    out = safe_path(root, root / a["out"]) if "out" in a else safe_path(root, d.dir / "build" / "preview")
    fdir = safe_path(root, out / "frames")
    fdir.mkdir(parents=True, exist_ok=True)
    imgs = bridge.recompose(rig)
    for f in rig["frames"]:
        Image.fromarray(imgs[f["label"]], "RGBA").save(imaging.frame_path(fdir, f["label"]))
    write_json(out / "rig.json", rig, indent=None)
    checks = bridge.all_checks(rig, colors, fdir, a.get("phase", "accept"), out / "rig.json", root)
    scales = a.get("scale", [1, 4])
    scales = [scales] if isinstance(scales, int) else scales
    bgs = a.get("bg", ["light", "dark"])
    bgs = [bgs] if isinstance(bgs, str) else bgs
    paths, contact = [], None
    for scale in scales:
        for bg in bgs:
            strips = []
            for t in tags:
                strips.append(imaging.strip([imgs[f["label"]] for f in rig["frames"] if f["tag"] == t], scale, BGS[bg]))
                strips[-1].save(out / f"{t}-{scale}x-{bg}.png")
                paths.append(c_rel(root, out / f"{t}-{scale}x-{bg}.png"))
            sheet = out / f"contact-{scale}x-{bg}.png"
            _contact(strips, BGS[bg]).save(sheet)
            paths.append(c_rel(root, sheet))
            if contact is None or scale > contact[0]:
                contact = (scale, sheet)
    problems = [{"file": d.variant_file(x["part"], x["variant"]), "check": x["check"], "level": x["level"],
                 "msg": x["msg"]} for x in checks["findings"]
                if x.get("part") and x.get("variant") and d.variant_file(x["part"], x["variant"])]
    return {"char": d.char, "dir": c_rel(root, d.dir),
            "heights": {f["label"]: f["height"] for f in rig["frames"] if f["tag"] in tags},
            "checks": checks, "problems": problems, "frames_dir": c_rel(root, fdir),
            "rig": c_rel(root, out / "rig.json"), "paths": paths, "ms": int((time.monotonic() - t0) * 1000),
            "_image": contact[1] if contact else None}


def c_rel(root: Path, path: Path) -> str:
    return Path(os.path.relpath(path, root)).as_posix()


def _diff(a, b, path: str, out: list, limit: int = 20) -> None:
    if len(out) >= limit:
        return
    if isinstance(a, dict) and isinstance(b, dict):
        for k in list(a) + [k for k in b if k not in a]:
            if k not in a or k not in b:
                out.append({"at": f"{path}.{k}", "data": a.get(k, "<missing>"), "file": b.get(k, "<missing>")})
            else:
                _diff(a[k], b[k], f"{path}.{k}", out, limit)
    elif isinstance(a, list) and isinstance(b, list) and len(a) == len(b):
        for i, (x, y) in enumerate(zip(a, b)):
            _diff(x, y, f"{path}[{i}]", out, limit)
    elif a != b:
        out.append({"at": path, "data": a, "file": b})


def t_rig_build(c: Char, a: dict) -> dict:
    t0 = time.monotonic()
    if c.dir != safe_path(c.root, c.root / a["dir"]):
        raise bad_args("dir", f"{c.name}.aseprite is in {c.rel(c.dir)}; one character per folder")
    if c.file.exists():
        raise ToolError("E_EXISTS", f"{c.name} exists; delete {c.rel(c.file)} to build again", {"name": c.name})
    d, colors, lua, dump, ops = _from_data(c.root, a["dir"])
    if d.char != c.name:
        raise bad_args("char", f"{d.rel('parts', 'parts.json')} is for {d.char!r}")
    want = rig_build.build(dump, colors, {})
    old_colors = _rig_new_write(c, colors, lua)
    t = Target(c, None)
    try:
        nxt = c.safe(c.file.with_name(c.file.stem + ".next.aseprite"))
        aseprite.run_lua("apply_ops", c.file, {"ops": ops, "out": str(nxt)})
        os.replace(nxt, c.file)
        rig, _ = ensure_rig(t)
        diffs: list = []
        _diff({k: v for k, v in want.items() if k != "source"}, {k: v for k, v in rig.items() if k != "source"},
              "rig", diffs)
        if diffs:
            raise ToolError("E_VERIFY", f"the built file differs from the data at {diffs[0]['at']}",
                            {"what": "rig", "diffs": diffs})
    except BaseException:
        _rig_new_undo(c, old_colors)
        raise
    sha = sha256_file(c.file)
    c.log("new", sha256=sha)
    c.log("build", tool="rig_build", dir=c.rel(d.dir), sha256=sha, data=d.files, ops=len(ops))
    checks = run_checks(t, rig, "accept")
    paths = []
    if a.get("export"):
        paths = t_export(c, {"what": ["assets", "frames", "sheets", "gif", "review"]})["paths"]
        paths = [x for x in paths if "/frames/" not in x]
        for bg in ("light", "dark"):
            paths.append(t_render(c, {"frames": ["*"], "scale": 8, "bg": bg})["path"])
    return {"path": c.rel(c.file), "sha256": sha, "colors": c.rel(c.colors), "rig": c.rel(t.rig_path),
            "variants": sum(len(p["variants"]) for p in rig["parts"].values()), "frames": len(rig["frames"]),
            "ops": len(ops), "heights": {f["label"]: f["height"] for f in rig["frames"]}, "checks": checks,
            "paths": paths, "ms": int((time.monotonic() - t0) * 1000)}


READERS = {"rig_read": t_rig_read, "variant_rows": t_variant_rows, "pick": t_pick, "render": t_render,
           "rig_check": t_rig_check, "color_check": t_color_check, "cand_status": t_cand_status, "export": t_export}


def call(tool: str, args) -> tuple[dict, list[Path]]:
    """Run one tool. Returns (envelope, images). Tool errors come back as {ok: false, error}."""
    t0 = time.monotonic()
    char_name = args.get("char") if isinstance(args, dict) else None
    env = {"ok": False, "tool": tool, "char": char_name}
    images: list[Path] = []
    c = None
    log_extra: dict = {}
    try:
        if tool not in schema.TOOLS:
            raise not_found("tool", tool, schema.TOOLS)
        if not isinstance(args, dict):
            raise bad_args("arguments", "must be an object")
        a = schema.validate(args, schema.TOOLS[tool][1])
        if tool == "preview_data":  # no character or lock: reads a data folder, writes <dir>/build/preview
            res = t_preview_data(a)
        elif tool in schema.ANIM_TOOLS:  # an animation draft: a file, not a character (anim.py keeps its own lock)
            res = anim.call(tool, a)
        else:
            new = tool in ("rig_new", "rig_build")
            c = Char(a["char"], must_exist=not new, folder=a.get("dir") if new else None)
            with c.lock():
                if tool in READERS:
                    res = READERS[tool](c, a)
                elif tool in schema.EDIT_TOOLS:
                    res = run_edit(c, tool, a)
                elif tool == "accept":
                    res = t_accept(c, a)
                elif tool == "cand_reset":
                    res = t_cand_reset(c, a)
                elif tool == "rig_build":
                    res = t_rig_build(c, a)
                else:
                    res = t_rig_new(c, a)
        img = res.pop("_image", None)
        log_extra = res.pop("_log", {})
        if img:
            images.append(Path(img))
        env.update(ok=True, **res)
    except ToolError as e:
        env["error"] = e.as_dict()
        if c is None and isinstance(char_name, str):
            try:
                c = Char(char_name)
            except ToolError:
                c = None
    if tool == "rig_new" and not env["ok"] and c is not None and c.dir.is_dir() \
            and set(os.listdir(c.dir)) <= {".partrig.lock"}:
        shutil.rmtree(c.dir, ignore_errors=True)  # a failed rig_new leaves nothing behind
    if c is not None and c.file.exists() and not (env["ok"] and tool in ("rig_new", "rig_build", "accept", "cand_reset")):
        rec = {"tool": tool, "args": args, "ok": env["ok"],
               "error": {"code": env["error"]["code"]} if not env["ok"] else None,
               "candidate": None, **log_extra, "ms": int((time.monotonic() - t0) * 1000)}
        try:
            with c.lock():
                c.log("call", **rec)
        except OSError:
            pass
    return env, images
