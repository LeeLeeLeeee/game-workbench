"""Build, check and inspect the part rig for a clip."""
import json
import subprocess
import sys
from contextlib import contextmanager
from shutil import copytree
from tempfile import TemporaryDirectory
from pathlib import Path

import aseprite_io
from _common.animation_scope import BASELINE, target_frames

from .hand import hand_update, rig_hand
from . import TOOLS
from .dependencies import Image, np, quality
from .request import digest, install_draft, made_spec, require_draft, registered_original, status, verify_attachment_approval, write_json
from .scope import apply_frames, baseline, reject_restart, require_frames, source_record
from .user_poses import fixed_poses, record_conflict, validate_plan


RIG_ROOT = "parts-rig"   # the request folder's partrig root: <folder>/parts-rig/<char>/
SHAPES_CHANGED = "리그를 만드는 동안 모양 파일이 바뀌었습니다. 저장한 모양을 확인한 뒤 다시 rigbuild 하세요."


def rig_char(spec):
    """partrig character name (and motion tag) from the asset id: lower-case letters, digits, underscores."""
    name = "".join(c if c.isalnum() else "_" for c in spec["asset"].lower()).strip("_") or "char"
    return ("c_" + name if not name[0].isalpha() else name)[:32]


def rig_tag(spec):
    tag = "".join(c if c.isalnum() else "_" for c in spec["motion"].lower()).strip("_")
    return tag if tag[:1].isalpha() and tag.isascii() else "motion"


def rig_keep(folder, spec):
    _, made = made_spec(folder, spec["asset"])
    return [c for _, c in quality.keep_colours(made["criteria"].get("mustKeep", []))] if made else []


def rig_check(folder, spec, plan_file, out, frames=None, built=None, *, fixed_frames=(), contact=None):
    """motion_check.py (tools/animate/PART_RIG.md) on this request: the request's rig/, the registered original and the
    make's 꼭 남길 colours. {pass, fails, warnings, feedback, sheet}. Built frames leave the outline counts out: rigbuild
    holds them to the 외곽선 기준 (outline_rules.py)."""
    original = registered_original(folder, spec["asset"]) or folder / "reference.png"
    cmd = [sys.executable, "-B", str(TOOLS / "animate" / "motion_check.py"), "--rig", str(folder / "rig"),
           "--poses", str(plan_file), "--original", str(original), "--out", str(out),
           "--ms", str(spec["durationMs"])] + (["--loop"] if spec.get("loop") else [])
    keep = rig_keep(folder, spec)
    if keep:
        cmd += ["--keep", ",".join(keep)]
    if frames:
        cmd += ["--frames", str(frames)]
    if built:
        cmd += ["--built", str(built[0]), "--palette", str(built[1]), "--outline-standard"]
    if len(fixed_frames) >= 2:
        cmd += ["--fixed-frames", ",".join(map(str, sorted(fixed_frames)))]
        if contact is not None:
            cmd += ["--fixed-contact", json.dumps(contact)]
    report = out / "check.json"
    report.unlink(missing_ok=True)
    run = subprocess.run(cmd, capture_output=True, text=True, timeout=600)
    if not report.is_file():
        raise ValueError(f"검사를 돌리지 못했습니다: {(run.stderr or run.stdout).strip()[-400:]}")
    r = json.loads(report.read_text(encoding="utf-8"))
    return {"pass": r["pass"], "failRules": sorted({x["rule"] for x in r["fails"]}),
            "fails": [x["text"] for x in r["fails"]], "failures": r["fails"], "warnings": [x["text"] for x in r["warnings"]],
            "contact": {"travel": r["travel"], "loop": r["loop"]},
            "feedback": str((out / "feedback.md").relative_to(folder)), "sheet": str((out / "sheet.png").relative_to(folder))}


def read_json(file):
    return json.loads(file.read_text(encoding="utf-8"))


def baseline_rig(folder, spec):
    from outline_rules import Rig
    baseline(folder)
    saved = folder / BASELINE
    if not (saved / "rig-plan.json").is_file() or not (saved / RIG_ROOT).is_dir():
        raise ValueError("이어 쓸 부위 리그와 자세 계획이 없습니다. 작업본을 손질하거나 전체 동작을 다시 요청하세요.")
    return Rig(saved / RIG_ROOT / rig_char(spec), folder / "rig", rig_tag(spec))


def check_rig_scope(folder, spec, original, data):
    from outline_rules import Rig
    revised = Rig(data, folder / "rig", rig_tag(spec))
    selected = target_frames(spec)

    def shape(rig, part):
        raw = rig.variants[part["part"], part["variant"]]
        cells = tuple((x, y, rig.rgb.get(c)) for y, row in enumerate(raw["rows"]) for x, c in enumerate(row) if c != ".")
        return raw["ref"], raw.get("anchors", {}), cells

    def drawing(rig, parts):
        return sorted((p["part"], p["variant"], p["pos"], p.get("z", 0), shape(rig, p)) for p in parts)

    old, new = original.frames(), revised.frames()
    if len(old) != len(new):
        raise ValueError("부위 리그 프레임 수가 보존 사본과 다릅니다.")
    require_frames(spec, [i for i, (a, b) in enumerate(zip(old, new), 1)
                          if i not in selected and drawing(original, a) != drawing(revised, b)])


def save_plan_poses(folder, plan, output):
    from motion_check import Plan
    images = [f["img"] for f in Plan(folder / "rig", plan).frames]
    Image.fromarray(np.concatenate(images, axis=1)).save(output)


def pose_geometry(pose):
    return tuple(pose.get(key, {}) for key in ("rot", "world", "move", "ik", "attach", "order"))


def rig_plan_file(folder, spec, file):
    verify_attachment_approval(folder, spec)
    path = Path(file) if Path(file).is_absolute() else folder / file
    data = json.loads(path.read_text(encoding="utf-8"))
    poses = data.get("poses") if isinstance(data, dict) else None
    if (not isinstance(poses, list) or any(not isinstance(p, dict) or type(p.get("frame")) is not int for p in poses)
            or sorted(p["frame"] for p in poses) != list(range(1, spec["frameCount"] + 1))):
        raise ValueError(f"poses.json은 {{poses: [...]}}에 1..{spec['frameCount']}번 프레임을 모두 적습니다(핵심 자세만이 아님).")
    if not (folder / "rig" / "rig.json").is_file():
        raise ValueError("이 에셋에는 부위(rig/)가 없습니다. draw 갈래로 만드세요.")
    validate_plan(folder, spec, poses)
    if target_frames(spec) is not None:
        original = baseline_rig(folder, spec)
        saved = read_json(folder / BASELINE / "rig-plan.json")
        def pose_keys(p):
            return (*pose_geometry(p), p.get("ms", spec["durationMs"]), p.get("hand", {}))

        old = {p["frame"]: pose_keys(p) for p in saved["poses"]}
        require_frames(spec, [p["frame"] for p in poses if pose_keys(p) != old[p["frame"]]])
        check_rig_scope(folder, spec, original, folder / RIG_ROOT / rig_char(spec))
    return path


def rig_plan(folder, spec, file):
    """Branch rig, step 1 (2026-11-21): the whole plan checked before anything is built — ground, planted feet, IK
    reach, weight, the make's 꼭 남길 colours visible, ends readable, the fastest move at the hit."""
    path = rig_plan_file(folder, spec, file)
    return check_rig_plan(folder, spec, path, fixed_poses(folder, spec))


def check_rig_plan(folder, spec, path, fixed):
    out = folder / "plan-check"
    try:
        previous = read_json(folder / "status.json")
    except (FileNotFoundError, ValueError):
        previous = None
    retrying_conflict = isinstance(previous, dict) and previous.get("cause") == "pose-conflict"
    contact = previous.get("poseContact") if retrying_conflict else None
    if retrying_conflict and contact is None:
        # Earlier versions left these settings only in the plan check report.
        try:
            last_check = read_json(out / "check.json")
            contact = {"travel": last_check["travel"], "loop": last_check["loop"]}
        except (FileNotFoundError, ValueError, KeyError, TypeError):
            pass
    report = rig_check(folder, spec, path, out, fixed_frames=fixed, contact=contact)
    current_contact = report.pop("contact")
    conflict = record_conflict(folder, fixed, report["failures"], contact or current_contact)
    if conflict:
        report["poseConflict"] = conflict
    elif report["pass"] and retrying_conflict:
        status(folder, "working", "고정 자세의 전환 검사를 통과했습니다.", resolve_pose_conflict=True)
    return report


def shape_hashes(root):
    try:
        return {file.relative_to(root): digest(file) for file in root.glob("*/parts/*.json") if file.is_file()}
    except FileNotFoundError:
        raise ValueError(SHAPES_CHANGED) from None


@contextmanager
def publish_parts_rig(live, root, before):
    """Guard the draft swap and publish its part rig under the caller's animation lock."""
    if shape_hashes(live) != before:
        raise ValueError(SHAPES_CHANGED)
    yield
    copytree(root, live, dirs_exist_ok=True, copy_function=aseprite_io.copy_atomic)


def rig_build(folder, spec, file, restart):
    """Branch rig, step 2: the plan as a partrig part rig in <folder>/parts-rig (variants touched in an earlier build
    stay when their angle is unchanged), its frames checked against the untouched rig, and draft.aseprite made from
    them. A draft edited by hand after the last rigbuild is not overwritten (--restart keeps it as draft-previous-N)."""
    reject_restart(spec, restart)
    live = folder / RIG_ROOT
    before = shape_hashes(live)
    path = rig_plan_file(folder, spec, file)
    selected = target_frames(spec)
    original = pinned = None
    if selected is not None:
        from outline_rules import Rig, variant_deg
        original = baseline_rig(folder, spec)
        applied = Rig(live / rig_char(spec), folder / "rig", rig_tag(spec))
        old_poses = {p["frame"]: p for p in read_json(folder / "rig-plan.json")["poses"]}
        same_pose = {p["frame"] for p in read_json(path)["poses"] if pose_geometry(p) == pose_geometry(old_poses[p["frame"]])}
        old_frames = original.frames()
        # Preserve existing variant choices when only timing changes. Regrouping nearby angles could redraw these cuts.
        pinned = {i: {p["part"]: variant_deg(p["variant"]) for p in (parts if i in selected else old_frames[i - 1])}
                  for i, parts in enumerate(applied.frames(), 1) if i in same_pose or i not in selected}
    with TemporaryDirectory(dir=folder) as tmp:
        root = Path(tmp) / RIG_ROOT
        if live.is_dir():
            copytree(live, root)
        return _rig_build(folder, spec, path, restart, root, publish_parts_rig(live, root, before), original, pinned)


def _rig_build(folder, spec, path, restart, root, publish_rig, original, pinned):
    import rig_partrig
    selected = target_frames(spec)
    plan_sha = digest(path)
    fixed = fixed_poses(folder, spec)
    plan_check = check_rig_plan(folder, spec, path, fixed)
    if not plan_check["pass"]:
        raise ValueError("계획 검사의 꼭 고칠 곳부터 고치세요: " + " / ".join(plan_check["fails"][:6]))
    plan = read_json(path)
    poses = sorted(plan["poses"], key=lambda p: p["frame"])
    hand = None
    if spec.get("hand") is True:
        rig = read_json(folder / "rig" / "rig.json")
        if rig.get("ik", {}).get("arm_near"):
            hand = hand_update(folder, spec, "rig", (
                (p["frame"], rig_hand(rig, p)) for p in poses if selected is None or p["frame"] in selected))
    draft, record = folder / "draft.aseprite", folder / "import.json"
    if selected is None:
        last = json.loads(record.read_text(encoding="utf-8")) if not restart and draft.exists() and record.is_file() else {}
        rebuild = "rig" in last and not last.get("mixed") and draft.is_file() and last.get("draftSha256") == digest(draft)
        history = folder / ".partrig-anim" / "history"
        archive = restart or (rebuild and history.is_dir() and any(history.iterdir()))
        before = require_draft(folder, archive,
                               "rigbuild가 만든 뒤 손으로 고친 초안입니다. 손질은 parts-rig의 모양 파일에 옮기거나, ",
                               rebuild=rebuild)
        if rebuild and not restart and before != last["draftSha256"]:
            require_draft(folder, False)
    char, tag = rig_char(spec), rig_tag(spec)
    made, preview = rig_partrig.build_preview(folder / "rig", path, root, char, tag, pinned, fixed)
    if original is not None:
        check_rig_scope(folder, spec, original, root / char)
    if not preview["ok"]:
        raise ValueError(f"부위 리그를 그리지 못했습니다: {preview['error']['message']}")
    shown = root / preview["frames_dir"]
    allowed = {c.lower() for c in spec["source"]["palette"]}
    used = set()
    for i in range(spec["frameCount"]):
        a = np.array(Image.open(shown / f"{tag}-{i + 1}.png").convert("RGBA")).reshape(-1, 4)
        used |= {"#%02x%02x%02x" % tuple(c) for c in np.unique(a[a[:, 3] > 0, :3], axis=0)}
    if used - allowed:
        # the app refuses a sheet with colours outside the request's palette (a reference picked from a draft has fewer)
        raise ValueError(f"부위 리그 색 {len(used - allowed)}개가 요청 팔레트에 없습니다({', '.join(sorted(used - allowed)[:6])}). "
                         "기준을 등록 원본으로 골라 다시 요청하거나 draw 갈래로 만드세요.")
    paths = []
    build_dir = root.parent
    for i in range(spec["frameCount"]):
        target = build_dir / f"frame-{i}.png"
        target.write_bytes((shown / f"{tag}-{i + 1}.png").read_bytes())
        paths.append(target)
    with rig_partrig.pristine_build(folder / "rig", path, root, char, tag, pinned, fixed) as pristine:
        frames_check = rig_check(folder, spec, path, folder / "rig-check", build_dir,
                                 (pristine, root / "palettes" / f"{char}.gpl"))
    standard = outline_standard(folder, spec, root=root)
    with open(folder / "rig-check" / "feedback.md", "a", encoding="utf-8") as notes:
        notes.write("\n## 외곽선 기준 (docs/asset-rules.md)\n\n" + ("\n".join(f"- [outline] {x['text']}" for x in standard)
                    if standard else "모든 프레임이 기준에 맞습니다.") + "\n")
    if standard:
        frames_check = {**frames_check, "pass": False, "failRules": sorted({*frames_check["failRules"], "outline"}),
                        "fails": frames_check["fails"] + [x["text"] for x in standard]}
    durations = [p.get("ms", spec["durationMs"]) for p in poses]
    pose_sheet = build_dir / "plan-poses.png"
    if len(poses) != spec["frameCount"]:
        raise ValueError("자세 계획과 요청의 프레임 수가 다릅니다.")
    plan_data = {**plan, "poses": poses}
    save_plan_poses(folder, plan_data, pose_sheet)
    if digest(path) != plan_sha:
        raise ValueError("계획을 만드는 동안 자세 파일이 바뀌었습니다. 다시 rigbuild 하세요.")
    info = {"plan": path.name, "planSha256": plan_sha, "char": char, "tag": tag,
            "kept": made["kept"], "new": made["new"], "check": frames_check}
    if selected is not None:
        applied = {p["frame"]: p.get("ms", spec["durationMs"])
                   for p in read_json(folder / "rig-plan.json")["poses"]}
        previous = folder / RIG_ROOT / preview["frames_dir"]
        frames, expected = {}, {}
        for n in sorted(selected):
            old = previous / f"{tag}-{n}.png"
            if not old.is_file():
                raise ValueError(f"{n}번 컷의 이전 리그 그림이 없습니다. 기존 작업본에서 직접 손질하세요.")
            png, ms = paths[n - 1], durations[n - 1]
            with Image.open(old) as old_image, Image.open(png) as new_image:
                drawing_changed = old_image.convert("RGBA").tobytes() != new_image.convert("RGBA").tobytes()
            if drawing_changed:
                expected[n] = old
            if drawing_changed or ms != applied[n]:
                frames[n] = (png if drawing_changed else None, ms if ms != applied[n] else None)
        apply_frames(folder, spec, frames, pose_sheet, {"kind": "rig"}, {"rig": info, "mixed": True},
                     expected=expected, publish_rig=publish_rig)
        aseprite_io.copy_atomic(pose_sheet, folder / "plan-poses.png")
    else:
        status(folder, "working", "부위 리그로 Aseprite 초안을 만드는 중입니다.")
        candidate = build_dir / "draft.aseprite"
        aseprite_io.build_animation(candidate, paths, spec["source"]["palette"], durations)
        source = source_record(folder, pose_sheet, {"kind": "rig"})
        install_draft(folder, candidate, before, {"version": 1, "rig": info, "draftSha256": digest(candidate),
                      "durations": durations, "frameSources": {str(i): source for i in range(1, len(poses) + 1)}},
                      archive=archive, publish_rig=publish_rig)
        pose_sheet.replace(folder / "plan-poses.png")
        for frame in paths:
            frame.replace(folder / frame.name)
    # An agent may edit poses.json again. Inheritance needs the exact plan that produced the installed rig.
    aseprite_io.copy_atomic(path, folder / "rig-plan.json")
    if hand is not None:
        write_json(folder / "hand.json", hand)
    status(folder, "working", "부위 리그로 초안을 만들었습니다. 모양 파일을 손질하면 rigbuild를 다시, 끝나면 review 하세요.")
    return {"plan": plan_check, "frames": frames_check, "variants": {"kept": len(made["kept"]), "new": made["new"]},
            "parts": f"{RIG_ROOT}/{char}/parts"}


def outline_rule(folder, spec):
    """The make's outline rule (criteria.outline: darkest, hue-dark, none); darkest for an asset without a make."""
    _, made = made_spec(folder, spec["asset"])
    return (made or {}).get("criteria", {}).get("outline", "darkest")


def outline_standard(folder, spec, images=None, *, root=None):
    """The built frames (or `images`, the exported draft) against the 외곽선 기준 (docs/asset-rules.md):
    [{frame, rule, text}], [] when all hold."""
    import outline_rules
    char, tag = rig_char(spec), rig_tag(spec)
    pictures = None if images is None else [np.array(im.convert("RGBA")) for im in images]
    return outline_rules.summary(outline_rules.check((root or folder / RIG_ROOT) / char, folder / "rig", tag, outline_rule(folder, spec), pictures))


def rig_outline(folder, spec):
    """Branch rig touch-up, the mechanical part (2026-11-21): a turned shape leaves the figure's outline open where its
    rotated edge meets the background. A variant cell becomes the outline letter only when every frame that shows it in
    front has it on the figure's outer edge, so no line is drawn inside the body or at a joint (judgment principle 6).
    A base shape changes only where the registered pose hides it (an edge a moved arm leaves open), so frames in the
    registered pose stay the original. A lone cell that sticks out wherever it shows is removed only if the round of
    edits leaves the outline closed. New colour contacts at part boundaries are restored from a fresh build.
    The registered pose is assembled from the rig, not looked for among the frames: a loop such as a walk has no frame
    in it, and its base shapes went unprotected (2026-11-24, found by Astra). Then the 외곽선 기준's shape fixes
    (outline_rules.tidy: thickness, joint seams, turned leftovers, doubled steps).
    Run rigbuild after it; the rest of the touch-up is by eye."""
    root = folder / RIG_ROOT
    selected = target_frames(spec)
    if selected is None:
        return _rig_outline(folder, spec, root)
    original = baseline_rig(folder, spec)
    char = rig_char(spec)
    check_rig_scope(folder, spec, original, root / char)
    with TemporaryDirectory(dir=folder) as tmp:
        candidate = Path(tmp) / RIG_ROOT
        copytree(root, candidate)
        result = _rig_outline(folder, spec, candidate, pinned=True)
        check_rig_scope(folder, spec, original, candidate / char)
        for shape in result["shapes"]:
            entry = Path(char) / "parts" / f"{shape}.json"
            aseprite_io.copy_atomic(candidate / entry, root / entry)
    return result


def _rig_outline(folder, spec, root, pinned=False):
    import outline_rules
    char, tag = rig_char(spec), rig_tag(spec)
    data = root / char
    if not (data / "motions" / f"{tag}.json").is_file():
        raise ValueError("부위 리그가 아직 없습니다. rigbuild를 먼저 하세요.")
    # Restore the registered drawing, missing part boundaries and ground cells from a fresh build.
    import rig_partrig
    record = json.loads((folder / "import.json").read_text(encoding="utf-8")) if (folder / "import.json").is_file() else {}
    plan = folder / (record.get("rig", {}).get("plan") or "poses.json")
    assignments = None
    if pinned:
        plan = folder / "rig-plan.json"
        motions = read_json(data / "motions" / f"{tag}.json")["frames"]
        assignments = {i: {p["part"]: outline_rules.variant_deg(p["variant"]) for p in frame["parts"]}
                       for i, frame in enumerate(motions, 1)}
    with rig_partrig.pristine_build(folder / "rig", plan, data.parent, char, tag, assignments) as pristine:
        restored = outline_rules.restore_rest(data, folder / "rig", tag, pristine)
    composer = outline_rules.Rig(data, folder / "rig", tag)
    line = composer.line
    frames = [(parts, composer.compose(parts)) for parts in composer.frames()]
    seen, nub, outside = {}, {}, set()
    for parts, comp in frames:
        all_base = all(q["variant"] == "base" for q in parts)
        idx, sym = comp["idx"], comp["sym"]
        h, w = idx.shape
        tips = outline_rules.part_tips(comp)
        for y, x in zip(*np.nonzero(idx >= 0)):
            key, ty, tx = cell = composer.cell(comp, y, x)
            gaps = [(dy, dx) for dy, dx in outline_rules.N4 if not (0 <= y + dy < h and 0 <= x + dx < w) or idx[y + dy, x + dx] < 0]
            seen.setdefault(cell, []).append(bool(gaps) and sym[y, x] != line)
            nub.setdefault(cell, []).append(len(gaps) >= 3 and outline_rules.can_clear(composer, comp, y, x, tips))
            if not all_base and key.endswith(".base") and sym[y, x] != line:
                outside.update((key, ty + dy, tx + dx) for dy, dx in gaps)
    rest = composer.compose(composer.rest())
    protected = {composer.cell(rest, y, x) for y, x in zip(*np.nonzero(rest["idx"] >= 0))}
    edits = {}
    for cell, flags in seen.items():
        if cell in protected:
            continue
        if all(nub[cell]):
            edits[cell] = "."
        elif all(flags):
            edits[cell] = line
    # A base shape whose edge only shows once a part in front of it moves away (the shoulder under a raised arm) gets the
    # outline one cell outside that edge, where the registered pose hides it under a part drawn in front of it.
    for key, ty, tx in sorted(outside):
        shape = composer.shape(key)
        grid = shape["grid"]
        if not (0 <= ty < grid.shape[0] and 0 <= tx < grid.shape[1]) or grid[ty, tx] != ".":
            continue
        part = next(p for p in rest["placed"] if p["part"] == shape["part"])
        x, y = part["pos"][0] + tx, part["pos"][1] + ty
        w, h = composer.canvas
        if 0 <= y < h and 0 <= x < w and rest["idx"][y, x] > part["rank"]:
            edits[key, ty, tx] = line
    outline_rules.apply_edits(composer, frames, edits)
    changed_shapes = {key for key, _, _ in edits}
    trimmed = sum(new == "." for new in edits.values())
    for key in changed_shapes:
        composer.save(key)
    standard = outline_rules.tidy(data, folder / "rig", tag, outline_rule(folder, spec))
    return {"cells": len(edits) - trimmed, "trimmed": trimmed,
            "shapes": sorted(changed_shapes | set(standard["shapes"]) | set(restored["shapes"])),
            "standard": {"cells": standard["cells"], "faultsBefore": standard["before"], "faultsAfter": standard["after"]},
            "restored": restored["cells"],
            "next": "rigbuild를 다시 돌리세요"}


def rig_where(folder, spec, frame, x, y):
    """Which variant cell draws frame <frame>'s pixel (x, y) in the request's part rig: the file to touch up, and
    which letter is which colour."""
    from checks import rig_render
    from partrig import rig_build as build_rig, tools
    from partrig.errors import ToolError

    char, tag = rig_char(spec), rig_tag(spec)
    try:
        data, colors, _, dump, _ = tools.read_data((folder / RIG_ROOT).resolve(), char)
        palette = dict(data.palette_entries())
    except ToolError as error:
        raise ValueError(error.message) from error
    rig = build_rig.build(dump, colors, {})
    frames = [entry for entry in rig["frames"] if entry["tag"] == tag]
    if not 1 <= frame <= len(frames):
        raise ValueError(f"프레임은 1..{len(frames)}입니다.")
    stack = rig_render.pick(rig, frames[frame - 1]["label"], x, y)["stack"]
    hits = [{"part": hit["part"], "variant": hit["variant"],
             "file": f"{RIG_ROOT}/{data.variant_file(hit['part'], hit['variant'])}",
             "row": hit["ty"], "column": hit["tx"], "symbol": hit["sym"]} for hit in stack]
    legend = {".": "투명"}
    for symbol, name in data.P["symbols"].items():
        if symbol != ".":
            color = "#%02x%02x%02x" % palette[name]
            legend[symbol] = f"{color} {name}"
    if not hits:
        return {"frame": frame, "at": [x, y], "front": None, "under": [], "note": "이 칸은 비어 있습니다(배경).", "legend": legend}
    return {"frame": frame, "at": [x, y], "front": hits[0], "under": hits[1:], "legend": legend}


def pose(folder, spec, file, list_only):
    """Key poses from the registered part rig (rig/, copied by the app) through tools/make/rig2d.py, so the image
    request can show which foot is in front (2026-11-18). --list: bones, IK chains and ground. Else poses.json
    {poses: [{frame, note, rot {bone: deg}, ik {chain: [x, y]}, move {bone: [dx, dy]}, world {bone: deg}, air?}]}
    -> pose/pose-<frame>.png and pose/poses-4x.png."""
    import rig2d
    rig_dir = folder / "rig"
    if not (rig_dir / "rig.json").is_file():
        raise ValueError("이 에셋에는 부위(rig/)가 없어 자세를 잡을 수 없습니다. guide를 실루엣으로 만드세요.")
    rig, parts = rig2d.load(rig_dir)
    if list(rig["canvas"]) != [spec["frameWidth"], spec["frameHeight"]]:
        raise ValueError(f"부위 캔버스 {rig['canvas']}가 요청 캔버스와 다릅니다. 자세 없이 진행하세요.")
    if list_only:
        return {"canvas": rig["canvas"], "ground_y": rig["ground_y"],
                "bones": [{"name": b["name"], "parent": b["parent"], "pivot": b["pivot"]} for b in rig["bones"]],
                "ik": rig.get("ik", {}),
                "how": "poses.json {poses: [{frame, note, rot {뼈: 도}, ik {사슬: [x, y]}, move {뼈: [dx, dy]}}]}. "
                       "도는 +가 화면에서 반시계, ik는 그 사슬의 끝(발목·손목)을 둘 칸. 이름을 안 준 뼈는 기본 자세 그대로."}
    data = json.loads(Path(file if Path(file).is_absolute() else folder / file).read_text(encoding="utf-8"))
    poses = data.get("poses") if isinstance(data, dict) else None
    if not isinstance(poses, list) or not poses or not all(isinstance(p, dict) and isinstance(p.get("frame"), int) for p in poses):
        raise ValueError("poses.json은 {poses: [{frame, ...}]} 꼴이어야 합니다.")
    frames = [p["frame"] for p in poses]
    if len(set(frames)) != len(frames) or any(not 1 <= n <= spec["frameCount"] for n in frames):
        raise ValueError(f"자세의 frame은 1..{spec['frameCount']}에서 겹치지 않게 적습니다.")
    out = folder / "pose"
    out.mkdir(exist_ok=True)
    setup = rig2d.stats(rig2d.compose(rig, parts, rig2d.SETUP)[0])
    rows, images = [], []
    for p in poses:
        body, fx, clipped = rig2d.compose(rig, parts, rig2d.pose_channels(p))
        img = rig2d.flat(body, fx)
        Image.fromarray(img).save(out / f"pose-{p['frame']}.png")
        st = rig2d.stats(body)
        problems = []
        if clipped:
            problems.append(f"캔버스 밖으로 {clipped}칸")
        if st["bottom"] != rig["ground_y"] and not p.get("air"):
            problems.append(f"가장 낮은 칸이 {st['bottom']}행 (바닥 {rig['ground_y']}행; 공중이면 air: true)")
        if st["pieces"] > setup["pieces"]:
            problems.append("부위가 관절에서 떨어짐")
        rows.append({"frame": p["frame"], "note": p.get("note", ""), "problems": problems})
        images.append(img)
    scale = 4
    hgt, wid = images[0].shape[:2]
    contact = Image.new("RGBA", ((wid * scale + 4) * len(images) + 4, hgt * scale + 8), (52, 56, 64, 255))
    for i, img in enumerate(images):
        contact.alpha_composite(Image.fromarray(img).resize((wid * scale, hgt * scale), Image.Resampling.NEAREST), (4 + i * (wid * scale + 4), 4))
    contact.save(out / "poses-4x.png")
    return {"poses": rows, "image": "pose/poses-4x.png"}
