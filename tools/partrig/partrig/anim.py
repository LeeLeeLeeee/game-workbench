"""anim_* tools (2026-11-18): look at and fix a plain frame-by-frame sprite, such as an animation request's draft.aseprite.

Not a part rig: each frame holds one image per layer. `file` is relative to PARTRIG_ROOT (the app roots a run at the
request folder, so it is "draft.aseprite"). Each edit
- checks base_sha256 (the sha256 the last read or edit returned),
- applies all its changes in one Aseprite run or none (lua/anim_ops.lua: every before and colour is checked first),
- keeps the file it replaced in .partrig-anim/history/ (anim_undo puts the last one back),
- and returns the changed frames before and after, beside reference.png when the file's folder has one.
"""
from __future__ import annotations

import contextlib
import fcntl
import json
import os
import shutil
from pathlib import Path

from PIL import Image, ImageDraw

from . import aseprite
from _common.animation_scope import BASELINE, ScopeConflict, recorded_conflict, target_frames
from .errors import ToolError, not_found
from .store import now_iso, root, safe_path, sha256_file

WORK = ".partrig-anim"
REFERENCE = "reference.png"
SYMBOLS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
MAX_READ = 64 * 64
BG = {"dark": (34, 34, 46, 255), "light": (236, 236, 240, 255)}
LABEL = 14
GAP = 4
MAX_WIDTH = 2400


def _target(a: dict) -> Path:
    base = root()
    path = safe_path(base, base / a["file"])
    if not path.is_file():
        raise not_found("file", a["file"], [p.name for p in base.glob("*.aseprite")])
    real = path.resolve()
    saved = base / BASELINE / "draft.aseprite"
    if (BASELINE in path.parts or BASELINE in real.parts
            or (saved.is_file() and path.samefile(saved))):
        raise ToolError("E_ARGS", "the baseline is reserved for clip.py review", {"field": "file"})
    return path


def _edit_scope(path: Path, frames=None):
    spec_dir = root() if (root() / "request.json").is_file() else path.resolve().parent
    request = spec_dir / "request.json"
    if not request.is_file():
        return
    try:
        spec = json.loads(request.read_text(encoding="utf-8"))
        selected = target_frames(spec)
    except (ValueError, KeyError, TypeError, OSError) as error:
        raise ToolError("E_ARGS", str(error), {"field": "request.json"}) from error
    if selected is None:
        return
    if conflict := recorded_conflict(spec_dir):
        raise ToolError("E_SCOPE", conflict["message"], {
            "affectedFrames": conflict["affectedFrames"], "suggestedTargetFrames": conflict["suggestedTargetFrames"]})
    if path != spec_dir / "draft.aseprite" or path.is_symlink():
        raise ToolError("E_ARGS", "partial revisions edit draft.aseprite only", {"field": "file"})
    if frames is not None:
        invalid = [n for n in frames if not 1 <= n <= spec["frameCount"]]
        if invalid:
            raise not_found("frame", invalid[0], range(1, spec["frameCount"] + 1))
        if set(frames) - selected:
            conflict = ScopeConflict(selected, frames)
            conflict.record(spec_dir)
            raise ToolError("E_SCOPE", str(conflict), conflict.details)
    return selected


def _rel(path: Path) -> str:
    return os.path.relpath(path, root())


@contextlib.contextmanager
def _locked(path: Path):
    work = path.parent / WORK
    work.mkdir(exist_ok=True)
    with open(work / "lock", "a+") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        try:
            yield work
        finally:
            fcntl.flock(f, fcntl.LOCK_UN)


def _lua(path: Path, ops: list[dict], out: Path | None = None) -> dict:
    # No nulls reach Lua: a decoded JSON null may not read as nil there.
    args = {"ops": [{k: v for k, v in op.items() if v is not None} for op in ops], **({"out": str(out)} if out else {})}
    res = aseprite.run_lua("anim_ops", path, args)
    res["palette"] = list(res.get("palette") or [])  # an empty Lua table encodes as {}
    res["results"] = list(res.get("results") or [])
    return res


def _reference(path: Path) -> Image.Image | None:
    ref = path.parent / REFERENCE
    if not ref.is_file():
        return None
    with Image.open(ref) as im:
        return im.convert("RGBA")


def _scale(width: int, count: int, want: int | None) -> int:
    if want:
        return want
    for s in (8, 4, 2):
        if (width * s + GAP) * count + GAP <= MAX_WIDTH:
            return s
    return 1


def _ghost(img: Image.Image, share: float = 0.35) -> Image.Image:
    out = img.copy()
    out.putalpha(img.getchannel("A").point(lambda v: int(v * share)))
    return out


def _sheet(rows: list[list[tuple[str, Image.Image]]], scale: int, bg: str) -> Image.Image:
    """Labelled cells in rows, each cell scaled by `scale` on the background colour."""
    w = max(img.width for row in rows for _, img in row) * scale
    h = max(img.height for row in rows for _, img in row) * scale
    cols = max(len(row) for row in rows)
    out = Image.new("RGBA", (GAP + cols * (w + GAP), GAP + len(rows) * (h + LABEL + GAP)), BG[bg])
    draw = ImageDraw.Draw(out)
    ink = (230, 230, 236, 255) if bg == "dark" else (40, 40, 48, 255)
    for r, row in enumerate(rows):
        for c, (label, img) in enumerate(row):
            x, y = GAP + c * (w + GAP), GAP + r * (h + LABEL + GAP)
            draw.text((x, y), label, fill=ink)
            out.alpha_composite(img.resize((img.width * scale, img.height * scale), Image.NEAREST), (x, y + LABEL))
    return out


def _save(img: Image.Image, work: Path, name: str) -> Path:
    out = work / "render" / name
    out.parent.mkdir(exist_ok=True)
    img.save(out)
    return out


def _log(work: Path, **rec) -> None:
    with open(work / "log.jsonl", "a", encoding="utf-8") as f:
        f.write(json.dumps({"ts": now_iso(), **rec}, ensure_ascii=False, separators=(",", ":")) + "\n")


def _history(work: Path) -> list[Path]:
    return sorted((work / "history").glob("*.aseprite"))


def _undo_sha(work: Path, backup: Path) -> str | None:
    name = backup.stem.split("-")
    if len(name) == 3:
        return name[2]
    # Older histories kept the post-edit SHA only in the log.
    log = work / "log.jsonl"
    if log.is_file():
        before = sha256_file(backup)
        for line in reversed(log.read_text(encoding="utf-8").splitlines()):
            try:
                record = json.loads(line)
            except json.JSONDecodeError:
                continue
            if record.get("changed") and record.get("before") == before:
                return record.get("after")
    return None


# --- reads ---------------------------------------------------------------------------------------------------------

def t_read(a: dict) -> dict:
    path = _target(a)
    with _locked(path) as work:
        info = _lua(path, [])
        frames = aseprite.export_all_frames(path)
        ref = _reference(path)
        cells = ([("ref", ref)] if ref else []) + [(str(i + 1), f) for i, f in enumerate(frames)]
        image = _save(_sheet([cells], _scale(frames[0].width, len(cells), None), "dark"), work, "read.png")
        return {"file": a["file"], "sha256": sha256_file(path), "canvas": info["canvas"],
                "frames": [{"frame": i + 1, "ms": ms} for i, ms in enumerate(info["frames"])],
                "layers": info["layers"], "palette": info["palette"], "reference": REFERENCE if ref else None,
                "undo_steps": len(_history(work)), "image": _rel(image), "_image": image}


def t_render(a: dict) -> dict:
    path = _target(a)
    with _locked(path) as work:
        frames = aseprite.export_all_frames(path)
        picked = a.get("frames") or list(range(1, len(frames) + 1))
        if any(n > len(frames) for n in picked):
            raise not_found("frame", max(picked), range(1, len(frames) + 1))
        ref = _reference(path) if a.get("reference", True) else None
        cells = [("ref", ref)] if ref else []
        for n in picked:
            img = frames[n - 1]
            if a.get("onion"):
                # The frame before (the last one before the first: a loop) faintly under this one.
                base = Image.new("RGBA", img.size, (0, 0, 0, 0))
                base.alpha_composite(_ghost(frames[(n - 2) % len(frames)]))
                base.alpha_composite(img)
                img = base
            cells.append((str(n), img))
        bg = a.get("bg", "dark")
        image = _save(_sheet([cells], _scale(frames[0].width, len(cells), a.get("scale")), bg), work, "render.png")
        return {"file": a["file"], "frames": picked, "image": _rel(image), "_image": image}


def t_pixels(a: dict) -> dict:
    path = _target(a)
    info = _lua(path, [])
    w, h = info["canvas"]
    rect = a.get("rect") or [0, 0, w, h]
    if rect[2] * rect[3] > MAX_READ:
        raise ToolError("E_ARGS", f"rect: at most {MAX_READ} pixels per read", {"field": "rect", "reason": "too large"})
    res = _lua(path, [{"op": "read", "frame": a["frame"], "layer": a.get("layer"), "rect": rect}])["results"][0]
    # Palette colours get the same letter in every read; other colours (semi-transparent, off-palette) come after.
    order = list(info["palette"]) + sorted({c for row in res["rows"] for c in row} - set(info["palette"]) - {"."})
    if len(order) > len(SYMBOLS):
        raise ToolError("E_PALETTE", f"{len(order)} colours; read a smaller rect", {"size": len(order)})
    sym = {c: SYMBOLS[i] for i, c in enumerate(order)}
    rows = ["".join("." if c == "." else sym[c] for c in row) for row in res["rows"]]
    used = {c for row in res["rows"] for c in row} - {"."}
    return {"file": a["file"], "frame": a["frame"], "layer": res["layer"], "rect": rect,
            "legend": {sym[c]: c for c in order if c in used}, "rows": rows,
            "note": "'.' is transparent; anim_patch takes the colours themselves (#rrggbb or '.'), not the letters"}


# --- edits ---------------------------------------------------------------------------------------------------------

def _edit(a: dict, ops: list[dict], what: str) -> dict:
    path = _target(a)
    with _locked(path) as work:
        _edit_scope(path, [op["frame"] for op in ops])
        sha = sha256_file(path)
        if a["base_sha256"] != sha:
            raise ToolError("E_STALE", "base_sha256 does not match the file; anim_read it again", {"current_sha256": sha})
        before = aseprite.export_all_frames(path)
        out = work / "out.aseprite"
        out.unlink(missing_ok=True)
        res = _lua(path, ops, out)
        changed = [r for r in res["results"] if r["px"] > 0 or r.get("ms_from") != r.get("ms_to")]
        if not changed:
            out.unlink(missing_ok=True)
            raise ToolError("E_NO_EFFECT", "nothing changed", {})
        history = work / "history"
        history.mkdir(exist_ok=True)
        last = _history(work)
        n = int(last[-1].name.split("-")[0]) + 1 if last else 1
        new_sha = sha256_file(out)
        backup = history / f"{n:04d}-{sha[:12]}-{new_sha}.aseprite"
        shutil.copy2(path, backup)
        try:
            if sha256_file(backup) != sha or sha256_file(path) != sha:
                raise ToolError("E_STALE", "The draft changed during the edit; anim_read it again", {})
            os.replace(out, path)
        except (OSError, ToolError):
            backup.unlink(missing_ok=True)
            raise
        image = _compare(path, work, before, aseprite.export_all_frames(path), sorted({r["frame"] for r in changed if r["px"] > 0}))
        _log(work, tool=what, args={k: v for k, v in a.items() if k != "edits"}, edits=len(a.get("edits", [])),
             before=sha, after=new_sha, changed=changed)
        return {"file": a["file"], "sha256": new_sha, "previous_sha256": sha, "changed": changed,
                "undo_steps": n, **({"image": _rel(image), "_image": image} if image else {})}


def _compare(path: Path, work: Path, before: list[Image.Image], after: list[Image.Image], frames: list[int]) -> Path | None:
    """The changed frames: before on top, after below, the reference first in both rows."""
    if not frames:
        return None
    shown = frames[:8]
    ref = _reference(path)
    top = ([("ref", ref)] if ref else []) + [(f"{n} before", before[n - 1]) for n in shown]
    bottom = ([("ref", ref)] if ref else []) + [(f"{n} after", after[n - 1]) for n in shown]
    return _save(_sheet([top, bottom], _scale(after[0].width, len(top), None), "dark"), work, "compare.png")


def t_patch(a: dict) -> dict:
    return _edit(a, [{"op": "patch", "frame": a["frame"], "layer": a.get("layer"), "edits": a["edits"]}], "anim_patch")


def t_copy(a: dict) -> dict:
    _edit_scope(_target(a), [a["frame"]])
    src = a["from"]
    op = {"op": "copy", "frame": a["frame"], "layer": a.get("layer"), "rect": a["rect"],
          "at": a.get("at") or a["rect"][:2], "mode": a.get("mode", "exact")}
    if isinstance(src, str):
        # "reference" is the folder's reference.png; another name is a PNG under PARTRIG_ROOT (clip.py import --only).
        # 2026-11-18 (golem idle): rotated parts pasted in as frames and the reference copied whole and nudged made a
        # motion nobody drew. Pose renders guide the image request only, and the reference gives small areas (a face).
        if src.split("/")[0] in ("pose", "rig"):
            raise ToolError("E_ARGS", "pose/ and rig/ pictures guide the image request (clip.py guide --poses); they are not frames",
                            {"field": "from", "reason": "reference only"})
        if src == "reference":
            w, h = _lua(_target(a), [])["canvas"]
            if a["rect"][2] * a["rect"][3] > w * h // 4:
                raise ToolError("E_ARGS", f"from reference: at most a quarter of the canvas ({w * h // 4} px) per copy, for a face "
                                "or a lost detail; a whole body from the reference is not a new frame",
                                {"field": "rect", "reason": "too large for the reference"})
        base = root()
        png = _target(a).parent / REFERENCE if src == "reference" else safe_path(base, base / src)
        if BASELINE in png.resolve().parts or (BASELINE in png.parts):
            raise ToolError("E_ARGS", "the baseline is reserved for clip.py review", {"field": "from"})
        if not png.is_file():
            raise not_found("png", src, [])
        op["from_png"] = str(png)
    else:
        op["from_frame"] = src
    return _edit(a, [op], "anim_copy")


def t_shift(a: dict) -> dict:
    return _edit(a, [{"op": "shift", "frame": n, "layer": a.get("layer"), "dx": a["dx"], "dy": a["dy"], "rect": a.get("rect")}
                     for n in a["frames"]], "anim_shift")


def t_timing(a: dict) -> dict:
    frames = a.get("frames")
    if frames is None:
        path = _target(a)
        if _edit_scope(path) is not None:
            raise ToolError("E_ARGS", "provide frames for a partial revision", {"field": "frames"})
        frames = list(range(1, len(_lua(path, [])["frames"]) + 1))
    return _edit(a, [{"op": "timing", "frame": n, "ms": a["ms"]} for n in frames], "anim_timing")


def t_undo(a: dict) -> dict:
    path = _target(a)
    with _locked(path) as work:
        _edit_scope(path)
        sha = sha256_file(path)
        if a["base_sha256"] != sha:
            raise ToolError("E_STALE", "base_sha256 does not match the file; anim_read it again", {"current_sha256": sha})
        last = _history(work)
        if not last:
            raise ToolError("E_NO_EFFECT", "nothing to undo", {})
        message = "The draft changed after the last anim edit or its SHA is unknown; undo would overwrite those changes"
        if _undo_sha(work, last[-1]) != sha:
            raise ToolError("E_STALE", message, {"current_sha256": sha})
        before = aseprite.export_all_frames(path)
        tmp = work / "undo.aseprite"
        shutil.copy2(last[-1], tmp)
        if sha256_file(path) != sha:
            tmp.unlink(missing_ok=True)
            raise ToolError("E_STALE", message, {})
        os.replace(tmp, path)
        last[-1].unlink()
        new_sha = sha256_file(path)
        after = aseprite.export_all_frames(path)
        changed = [i + 1 for i in range(min(len(before), len(after))) if before[i].tobytes() != after[i].tobytes()]
        image = _compare(path, work, before, after, changed)
        _log(work, tool="anim_undo", before=sha, after=new_sha, frames=changed)
        return {"file": a["file"], "sha256": new_sha, "previous_sha256": sha, "frames": changed,
                "undo_steps": len(last) - 1, **({"image": _rel(image), "_image": image} if image else {})}


TOOLS = {"anim_read": t_read, "anim_render": t_render, "anim_pixels": t_pixels, "anim_patch": t_patch,
         "anim_copy": t_copy, "anim_shift": t_shift, "anim_timing": t_timing, "anim_undo": t_undo}


def call(tool: str, a: dict) -> dict:
    return TOOLS[tool](a)
