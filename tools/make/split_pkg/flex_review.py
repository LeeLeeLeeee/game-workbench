"""Render and review part cuts under flexion."""
import hashlib
import json
import subprocess
import sys

import numpy as np
from PIL import Image, ImageDraw

import material
import part_checks
import rig2d
import status
from _common.image_ops import label_components as label, N4
from _common.vlm_review import (
    ask_review,
    ask_two_round,
    LOOK_MODELS,
    LOOK_ROUNDS,
    merge_verdicts,
    ReviewAnswerError,
    same_part_kind,
    strongest_severity,
)
from model_review import run_review_command

from .geometry import differ, joint_points, on_canvas, CRUMB, HIDDEN_PX, LIGHT, read, segments, sides, stack
from .hidden_fill import stub, whole
from .joints import BONE_ON, joints_image, limb_names
from .segment import part_bones, grow, line_mask, small_pieces


CRUMB_PX = 4          # a piece this small is a crumb


TINY_PX, TINY_ROWS = 20, 5


def fragments(img, line):
    """Pixels that look like crumbs: pieces of CRUMB_PX or less, fill cut into pieces that small, outline with no fill
    within 2 px (a line left around nothing; the middle of a 3 px dark band is not one)."""
    opaque = img[..., 3] > 0
    is_line = line_mask(img, line)
    fill = opaque & ~is_line
    return small_pieces(opaque, CRUMB_PX) | small_pieces(fill, CRUMB_PX) | (is_line & ~grow(grow(fill)))


def crumbs(images, line):
    """[pixels that become crumbs when part i is hidden]."""
    whole = fragments(stack(images), line)
    return [fragments(stack(images, i), line) & ~whole for i in range(len(images))]


def crumb_clusters(names, lost):
    return [{"hidden": n, "cells": [[x, y] for y, x in np.argwhere(mask).tolist()]}
            for n, mask in zip(names, lost) if mask.any()]


def tile(img, box, k, marks=None):
    x0, y0, x1, y1 = box
    t = Image.new("RGBA", (x1 - x0, y1 - y0), LIGHT)
    t.alpha_composite(Image.fromarray(np.ascontiguousarray(img[y0:y1, x0:x1])))
    t = t.resize(((x1 - x0) * k, (y1 - y0) * k), Image.NEAREST)
    if marks is None:
        return t
    draw = ImageDraw.Draw(t)
    for y, x in zip(*np.nonzero(marks[y0:y1, x0:x1])):
        draw.rectangle([x * k, y * k, x * k + k - 1, y * k + k - 1], outline=CRUMB, width=max(1, k // 3))
    return t


def parts_sheet(images, names, lost, path, k=3, cols=7):
    """Per part: the part alone over the figure with it hidden (crumbs outlined in magenta)."""
    m = stack(images)[..., 3] > 0
    ys, xs = np.nonzero(m)
    h, w = m.shape
    box = (max(0, xs.min() - 2), max(0, ys.min() - 2), min(w, xs.max() + 3), min(h, ys.max() + 3))
    tw, th = (box[2] - box[0]) * k, (box[3] - box[1]) * k
    rows = -(-len(images) // cols)
    sheet = Image.new("RGBA", (min(cols, len(images)) * (tw + 6) + 6, rows * (2 * th + 22) + 6), (255, 255, 255, 255))
    draw = ImageDraw.Draw(sheet)
    for i, (img, name) in enumerate(zip(images, names)):
        x, y = 6 + (i % cols) * (tw + 6), 6 + (i // cols) * (2 * th + 22)
        draw.text((x, y), f"{name}  crumbs {int(lost[i].sum())}", fill=(0, 0, 0, 255))
        sheet.paste(tile(img, box, k), (x, y + 14))
        sheet.paste(tile(stack(images, i), box, k, lost[i]), (x, y + 16 + th))
    sheet.save(path)


def whole_sheet(images, names, missing, path, k=4, cols=4):
    """review/whole-4x.png: each part alone over the figure's shadow, cells still missing from its whole shape in
    magenta. Every part is seen whole once an animation turns it."""
    whole_img = stack(images)
    ys, xs = np.nonzero(whole_img[..., 3])
    h, w = whole_img.shape[:2]
    box = (max(0, xs.min() - 2), max(0, ys.min() - 2), min(w, xs.max() + 3), min(h, ys.max() + 3))
    shadow = np.zeros_like(whole_img)
    shadow[whole_img[..., 3] > 0] = (205, 205, 212, 255)
    tw, th = (box[2] - box[0]) * k, (box[3] - box[1]) * k
    sheet = Image.new("RGBA", (min(cols, len(images)) * (tw + 6) + 6, -(-len(images) // cols) * (th + 20) + 6),
                      (255, 255, 255, 255))
    draw = ImageDraw.Draw(sheet)
    for i, (img, n, m) in enumerate(zip(images, names, missing)):
        x, y = 6 + (i % cols) * (tw + 6), 6 + (i // cols) * (th + 20)
        draw.text((x, y), f"{n}" + (f"  missing {int(m.sum())}" if m is not None and m.any() else ""), fill=(0, 0, 0, 255))
        both = shadow.copy()
        both[img[..., 3] > 0] = img[img[..., 3] > 0]
        sheet.paste(tile(both, box, k, m), (x, y + 14))
    sheet.save(path)


LOOK_PROMPT = """첫 그림은 픽셀 캐릭터(옆모습)입니다. 둘째 그림은 이 캐릭터를 애니메이션용 부위로 나눈 뒤 부위를 하나씩 떼어 놓은 것입니다(회색 그림자가 전체 몸, 칸 위 글자가 부위 이름입니다. arm=팔, leg=다리, up=위쪽(위팔·허벅지), lo=아래쪽(아래팔·정강이), far=먼 쪽, near=가까운 쪽, foot=발, torso=몸통, head=머리, 그 밖의 이름은 그대로 읽습니다).
셋째 그림은 팔다리마다 관절을 크게 꺾어 본 전신입니다. 한 줄이 한 팔다리이고(줄 위 글자가 그 팔다리 이름), 왼쪽부터 원래 자세, 앞으로 60°, 뒤로 45°, 가운데 관절 60° 굽힘, 위로 들기입니다. 이번에 볼 팔다리: {limbs}
부위: {names}
애니메이션에서는 부위가 관절을 축으로 돌기 때문에, 각 부위는 다른 부위에 가려졌던 곳까지 온전한 모양이어야 합니다. 부위마다 해부적으로, 물리적으로 온전한지 봅니다. 특히 셋째 그림에서 어느 칸에 잘린 면·틈·남의 덩어리·끊긴 팔다리가 보이는지 봅니다.
- 빠진 곳: 관절에서 관절까지 이어지지 않거나 덩어리가 빠짐, 꺾으면 팔다리가 끊김
- 남의 덩어리: 다른 부위에 들어가야 할 덩어리를 품고 있음(어느 부위로 옮길지 적음)
- 잘린 면: 칼로 자른 듯 반듯한 면이 있어 움직이면 단면이 드러남
- 굵기·모양: 굵기가 이어지지 않거나 그 부위로 읽히지 않는 모양
- 관절 겹침: 관절 끝이 둥글지 않아 돌리면 이웃 부위와 틈이 생김
- 채운 색: 가려졌던 곳이 한 가지 색 판이거나 무늬·음영·외곽선이 끊겨, 드러나면 그 부위의 그림으로 읽히지 않음
문제가 있는 부위만 적고(같은 부위의 다른 문제는 따로), 어떻게 고치면 되는지 한국어로 짧게 씁니다. pose에는 보이는 그림(정지, 앞으로, 뒤로, 굽힘, 위로)을 적습니다. severity는 움직이면 바로 눈에 띄면 visible, 크게 확대해야 보이는 자잘한 것이면 minor입니다. 모든 부위가 온전하면 whole을 true로 씁니다."""


LOOK_KINDS = ["빠진 곳", "남의 덩어리", "잘린 면", "굵기·모양", "관절 겹침", "채운 색"]


LOOK_GROUP = 4          # more limbs than this: one ask per side (near limbs, far limbs, the rest)


def parts_sha(out, names):
    return hashlib.sha256(b"".join((out / "parts" / f"{n}.json").read_bytes() for n in names)).hexdigest()


def ask(work, tag, pictures, prompt, schema, by):
    """One answer of another model (codex or claude) to prompt over pictures, checked against the review schema;
    the log in work/<tag>.<by>.log."""
    schema_file, answer_file, log = work / "schema.json", work / f"{tag}.answer.json", work / f"{tag}.{by}.log"
    answer_file.unlink(missing_ok=True)
    if by == "codex":
        schema_file.write_text(json.dumps(schema, ensure_ascii=False), encoding="utf-8")
    try:
        answer, _ = ask_review(run_review_command, by, work, pictures, prompt, schema=schema, schema_file=schema_file,
                               answer_file=answer_file, log=log)
    except ReviewAnswerError as error:
        sys.exit(str(error))
    return answer


def merge_looks(rounds, accepted):
    """The problems of LOOK_ROUNDS separate answers: both true when every round names the part with that kind (to fix,
    as is one named once as visible: to_fix()); accepted (OUT/look-accepted.json [{part, kind, reason}]) when the user or the agent chose to
    let that one go. The same picture asked twice differs in its small remarks (2026-11-22)."""
    let_go = {(a.get("part"), a.get("kind")): a.get("reason", "") for a in accepted}
    out = []
    for q, matches, both in merge_verdicts([r["parts"] for r in rounds], same_part_kind, merge_duplicates=True):
        key = (q["part"], q["kind"])
        item = {**q, "severity": strongest_severity(matches), "both": both}
        if key in let_go:
            item.update(accepted=True, reason=let_go[key])
        out.append(item)
    return out


def to_fix(q):
    """A look problem to fix (the "look" check warns): both rounds named it, or one did and it shows as soon as the
    part moves (severity visible); never one in look-accepted.json. A minor one named once is a note."""
    return not q.get("accepted") and (q.get("both") or q.get("severity") == "visible")


def look(out, names, by, groups):
    """--look: another model, told only the part names, judges each part alone (review/whole-4x.png beside the
    figure) and the limbs bent far (look/flex-<group>.png) for anatomy and physics. A cut leaves pieces the shapes
    alone cannot settle (thigh stones cut into the torso, a wedge-shaped upper arm), and a picture judged by the one
    who made it misses them (2026-11-21 rock golem). Asked LOOK_ROUNDS times apart (in parallel), per limb group when
    there are many limbs (a spider's 19 parts on one sheet come out small). Writes OUT/look.json {by, model,
    partsSha256, answers, problems}; the "look" check reads it while the parts match."""
    model, _ = LOOK_MODELS[by]
    work = out / "look"
    work.mkdir(exist_ok=True)
    fig = Image.open(out / "recompose.png")
    fig.resize((fig.width * 4, fig.height * 4), Image.NEAREST).save(work / "figure.png")
    (work / "parts.png").write_bytes((out / "review" / "whole-4x.png").read_bytes())
    schema = {"type": "object", "additionalProperties": False, "required": ["parts", "whole"], "properties": {
        "parts": {"type": "array", "items": {"type": "object", "additionalProperties": False,
                  "required": ["part", "kind", "pose", "severity", "what", "fix"], "properties": {
                      "part": {"type": "string", "enum": names},
                      "kind": {"type": "string", "enum": LOOK_KINDS},
                      "pose": {"type": "string"},
                      "severity": {"type": "string", "enum": ["visible", "minor"]},
                      "what": {"type": "string"}, "fix": {"type": "string"}}}},
        "whole": {"type": "boolean"}}}
    jobs = [(f"r{r + 1}-{g}", [work / "figure.png", work / "parts.png", sheet],
             LOOK_PROMPT.format(names=", ".join(names), limbs=", ".join(limbs)))
            for r in range(LOOK_ROUNDS) for g, (limbs, sheet) in groups.items()]
    answers = ask_two_round(lambda j: ask(work, j[0], j[1], j[2], schema, by), jobs)
    rounds = []
    for r in range(LOOK_ROUNDS):
        mine = [a for (tag, _, _), a in zip(jobs, answers) if tag.startswith(f"r{r + 1}-")]
        rounds.append({"parts": [q for a in mine for q in a["parts"]], "whole": all(a["whole"] for a in mine)})
    problems = merge_looks(rounds, read(out / "look-accepted.json", []))
    status.write_json_atomic(out / "look.json", {"by": by, "model": model, "partsSha256": parts_sha(out, names),
                                                 "answers": rounds, "problems": problems})


FLEX_POSES = ("0", "fwd60", "back45", "bend60", "up")


def flex(rig, parts, images, slots):
    """Every limb bent far on the whole figure: the setup pose, its upper bone 60 degrees forward (+x, where a foot
    points) and 45 back, its middle joint bent 60 the way its IK chain bends, and the limb raised straight up. Parts
    were judged only still and at +/-15 degrees, so a cut shoulder or a thigh stub showed only once an attack was
    built on them (2026-11-21 rock golem, parts asked six times). {limb: [(pose, body, numbers)]}: numbers are the
    pieces and enclosed holes of the figure (rig2d.stats), the pinholes among them (HIDDEN_PX or less: a hole in the
    body, not the space a bent leg closes), the hidden fill cells it shows and the cells off the canvas."""
    seg = segments(rig)
    limb = limb_names(rig)
    of = {n: s["part"] for s in slots for n in s.get("bones", [s["bone"]])}
    trunk = of.get(next(b["name"] for b in rig["bones"] if b["parent"] is None))
    kids = {b["name"]: [c["name"] for c in rig["bones"] if c["parent"] == b["name"]] for b in rig["bones"]}
    top = np.full(images[0].shape[:2], -1)
    for i, img in enumerate(images):
        top[img[..., 3] > 0] = i
    hid = {}
    for i, (s, img) in enumerate(zip(slots, images)):
        mark = img.copy()
        mark[(img[..., 3] > 0) & (top != i)] = (255, 0, 255, 255)   # not a palette colour: counted after posing
        hid[f"{s['part']}~hidden"] = {"at": [0, 0], "img": mark}
    marked = {s["name"]: f"{s['part']}~hidden" for s in slots}
    result = {}
    for name in dict.fromkeys(v for v in limb.values() if v != "body"):
        bones = [b["name"] for b in rig["bones"] if limb[b["name"]] == name]
        upper = next((n for n in bones if of.get(n) not in (None, trunk) and not seg[n][2]
                      and np.hypot(*(seg[n][1] - seg[n][0])) >= 1), None)
        if upper is None:
            continue
        lower = next((n for n in kids[upper] if n in bones), None)
        way = seg[upper][1] - seg[upper][0]
        fwd = 1 if way[1] > 0 else -1          # counter-clockwise on screen swings a hanging limb to +x
        bend = next((c.get("bend", 1) for c in rig["ik"].values() if c["bones"][0] == upper), -fwd)
        poses = [("0", rig2d.SETUP), ("fwd60", {**rig2d.SETUP, "rot": {upper: fwd * 60}}),
                 ("back45", {**rig2d.SETUP, "rot": {upper: -fwd * 45}})]
        if lower:
            poses.append(("bend60", {**rig2d.SETUP, "rot": {lower: -bend * 60}}))
        poses.append(("up", {**rig2d.SETUP, "world": {upper: 90 - rig2d.ang(way)}}))
        rows = []
        for tag, pose in poses:
            body, _, clipped = rig2d.compose(rig, parts, pose)
            shown = rig2d.compose(rig, hid, {**pose, "attach": marked})[0]
            st = rig2d.stats(body)
            gaps, n = label(np.pad(body[..., 3] == 0, 1), N4)
            size = np.bincount(gaps[gaps >= 0], minlength=n)
            inner = [k for k in range(n) if k != gaps[0, 0] and size[k] <= HIDDEN_PX]   # not a gap between limbs
            rows.append((tag, body, {"pose": tag, "pieces": st["pieces"], "holes": st["holes"],
                                       "pinholes": int(size[inner].sum()),
                                       "hiddenShown": int((shown[..., :3] == (255, 0, 255)).all(-1).sum()),
                                       "clipped": clipped}))
        result[name] = rows
    return result


def flex_sheet(rows, path, k=4):
    """review/flex-4x.png: a row per limb (its name above), the poses side by side, cut to their shared box."""
    frames = [body for r in rows.values() for _, body, _ in r]
    m = np.zeros(frames[0].shape[:2], bool)
    for f in frames:
        m |= f[..., 3] > 0
    ys, xs = np.nonzero(m)
    x0, y0, x1, y1 = max(0, xs.min() - 2), max(0, ys.min() - 2), xs.max() + 3, ys.max() + 3
    tw, th = (x1 - x0) * k, (y1 - y0) * k
    cols = max(len(r) for r in rows.values())
    out = Image.new("RGBA", (cols * (tw + 6) + 6, len(rows) * (th + 20) + 6), (255, 255, 255, 255))
    draw = ImageDraw.Draw(out)
    for j, (name, r) in enumerate(rows.items()):
        y = 6 + j * (th + 20)
        draw.text((6, y), f"{name}: " + " | ".join(label for label, _, _ in r), fill=(0, 0, 0, 255))
        for i, (_, body, _) in enumerate(r):
            t = Image.new("RGBA", (x1 - x0, y1 - y0), LIGHT)
            t.alpha_composite(Image.fromarray(np.ascontiguousarray(body[y0:y1, x0:x1])))
            out.paste(t.resize((tw, th), Image.NEAREST), (6 + i * (tw + 6), y + 14))
    out.save(path)


def flex_groups(rig, rows, work):
    """{group: (limbs, sheet)} for look(): one group, or near / far / the rest when there are more than LOOK_GROUP
    limbs, each sheet in work/flex-<group>.png."""
    side = sides(rig)
    limb = limb_names(rig)
    split_by = {n: next((side[b] for b, v in limb.items() if v == n), "centre") for n in rows}
    groups = {"all": list(rows)} if len(rows) <= LOOK_GROUP else \
        {g: [n for n in rows if split_by[n] == g] for g in ("near", "far", "centre") if any(split_by[n] == g for n in rows)}
    work.mkdir(exist_ok=True)
    out = {}
    for g, limbs in groups.items():
        flex_sheet({n: rows[n] for n in limbs}, work / f"flex-{g}.png")
        out[g] = (limbs, work / f"flex-{g}.png")
    return out


def stand(rig, parts, rest, setup, path):
    """The setup pose and every bone turned to its rest angle, feet back on the ground, at 4x: (pieces, clipped px)."""
    pose = rig2d.toward(rig, rest["pivots"], rest["ends"])
    w, h = rig["canvas"]
    tall = rig2d.compose({**rig, "canvas": [w, 2 * h]}, parts, pose)[0]   # straight legs may reach below the canvas
    rows = np.nonzero(tall[..., 3].any(1))[0]
    root = next(b["name"] for b in rig["bones"] if b["parent"] is None)
    pose["move"] = {root: np.array([0.0, rig["ground_y"] - (rows.max() if len(rows) else rig["ground_y"])])}
    body, _, clipped = rig2d.compose(rig, parts, pose)
    rig2d.sheet([setup, body], path, 4)
    return rig2d.stats(body)["pieces"], clipped


def aseprite(file, canvas, colors, layers):
    """Build the .aseprite with parts.lua, then flatten it with the CLI: (flattened image, error)."""
    import aseprite_io
    try:
        aseprite_io.build_layers(file, canvas, colors, layers)
        sha256 = status.sha256(file)
        flat = aseprite_io.export(file)
        if status.sha256(file) != sha256:
            return None, "내보내는 중 Aseprite 파일이 바뀌었습니다."
        status.write_json_atomic(file.with_name("aseprite-sha256.json"), {"sha256": sha256})
        return flat, None
    except (OSError, subprocess.SubprocessError) as e:
        return None, str(e)


def bone_line_warnings(rig, slots, images, top):
    """Warn when a part misses its bone line and name the other part covering the most torso samples."""
    h, w = top.shape
    seg = segments(rig)
    names = [s["part"] for s in slots]
    warnings = []
    for i, (name, bones) in enumerate(zip(names, part_bones(slots))):
        pts = [a + t * (b - a) for a, b, _ in (seg[n] for n in bones) if np.hypot(*(b - a)) >= 1 for t in np.linspace(0, 1, 11)]
        cells = np.rint(pts).astype(int)
        inside = [(x, y) for x, y in cells if 0 <= x < w and 0 <= y < h]
        hits = sum(bool(images[i][y, x, 3]) for x, y in inside)
        rate = hits / len(cells) if len(cells) else 1.0
        if rate >= BONE_ON:
            continue
        warning = f"{name} {rate:.0%}"
        if name == "torso":
            covers = [top[y, x] for x, y in inside if top[y, x] >= 0 and top[y, x] != i]
            if covers:
                covering = names[np.bincount(covers).argmax()]
                warning += f" (몸통 뼈 선을 가장 많이 차지한 부위: {covering})"
        warnings.append(warning)
    return warnings


def review_parts(d, out, spec, sent, rig, parts, base, line, colors, by):
    canvas = rig["canvas"]
    body = rig2d.compose(rig, parts, rig2d.SETUP)[0]
    Image.fromarray(body).save(out / "recompose.png")
    slots = [s for s in rig["slots"] if s["part"]]
    names = [s["part"] for s in slots]
    images = [on_canvas(parts[n], canvas) for n in names]
    for sub in ("layers", "review"):
        (out / sub).mkdir(exist_ok=True)
    layers = []
    for n, img in zip(names, images):
        Image.fromarray(img).save(out / "layers" / f"{n}.png")
        layers.append((f"{n}.base", out / "layers" / f"{n}.png"))
        t = Image.new("RGBA", tuple(canvas), LIGHT)
        t.alpha_composite(Image.fromarray(img))
        t.resize((canvas[0] * 4, canvas[1] * 4), Image.NEAREST).save(out / "review" / f"{n}-4x.png")
    top = np.full(body.shape[:2], -1)
    for i, img in enumerate(images):
        top[img[..., 3] > 0] = i
    hidden = [n for i, n in enumerate(names) if ((images[i][..., 3] > 0) & (top != i)).any()]
    pivots = {b["name"]: b["pivot"] for b in rig["bones"]}
    off = [f"{s['bone']} ({pivots[s['bone']][0]}, {pivots[s['bone']][1]})" for s in slots
           if not base[max(0, pivots[s["bone"]][1] - 1):pivots[s["bone"]][1] + 2,
                       max(0, pivots[s["bone"]][0] - 1):pivots[s["bone"]][0] + 2, 3].any()]
    joints_image(base, rig, 4).save(out / "review" / "joints-4x.png")
    connections, misassigned = part_checks.check(rig, names, images, material.load(d, spec), out / "review", line)
    failed_joints = [j["joint"] for j in connections if not j["ok"]]
    warnings = sum(j["severity"] == "warning" for j in connections)
    suspect_counts = {n: sum(len(s["cells"]) for s in misassigned if s["part"] == n) for n in names}
    was = joint_points(sent)
    moved = {n: float(np.hypot(p[0] - was[n][0], p[1] - was[n][1])) for n, p in joint_points(rig).items() if n in was}
    moved = {n: m for n, m in moved.items() if m}
    far = max(moved, key=moved.get) if moved else None
    lost = crumbs(images, line)
    parts_sheet(images, names, lost, out / "review" / "parts-sheet.png")
    lost_by = {n: int(m.sum()) for n, m in zip(names, lost) if m.any()}
    clusters = crumb_clusters(names, lost)
    seen = [(int((top == i).sum()), int((top == i).any(1).sum())) for i in range(len(names))]
    tiny = [f"{n} {px}칸 {rows}줄" for n, (px, rows) in zip(names, seen) if px < TINY_PX or rows < TINY_ROWS]
    # A part with no cell at all lost them to its neighbour, e.g. a foot after the 관절 stage joined the bone above it
    # into the shin (2026-11-18 mouse_2): the slot is there but cannot be posed.
    empty = [n for n, img in zip(names, images) if not img[..., 3].any()]
    astray = bone_line_warnings(rig, slots, images, top)
    stubs = stub(rig, slots, images)
    missing = whole(rig, slots, images)
    whole_sheet(images, names, missing, out / "review" / "whole-4x.png")
    short = {n: int(m.sum()) for n, m in zip(names, missing) if m is not None and m.sum() > HIDDEN_PX}
    bent = flex(rig, parts, images, slots)
    if bent:
        flex_sheet(bent, out / "review" / "flex-4x.png")
    else:   # no limb to bend (a slime): the figure as it is, so the step's outputs are the same for every character
        rig2d.sheet([body], out / "review" / "flex-4x.png", 4)
    flexed = {n: [q for _, _, q in r] for n, r in bent.items()}
    broke = [f"{n} {q['pose']} 조각 {q['pieces']}개·작은 구멍 {q['pinholes']}칸" for n, r in flexed.items() for q in r[1:]
             if q["pieces"] > r[0]["pieces"] or q["pinholes"] > r[0]["pinholes"]]
    if by:
        look(out, names, by, flex_groups(rig, bent, out / "look"))
    seen = read(out / "look.json", None)
    seen = seen if seen and seen.get("partsSha256") == parts_sha(out, names) else None
    # a look.json from before 2026-11-22 holds one answer: its problems are notes, never asked twice
    said = (seen.get("problems") or [{**q, "both": False} for q in seen.get("answer", {}).get("parts", [])]) if seen else []
    fix_now = [q for q in said if to_fix(q)]
    notes = [q for q in said if not to_fix(q) and not q.get("accepted")]
    let_go = [q for q in said if q.get("accepted")]
    rest = sent.get("rest")
    standing = stand(rig, parts, rest, body, out / "review" / "stand-4x.png") if rest else None
    diff = differ(body, base)
    flat, err = aseprite(out / f"{rig['char']}.aseprite", canvas, colors, layers)
    # 2026-11-18: parts are for posing the same asset later (then a new image request), not a rotation rig. Only the
    # picture itself must hold (recompose, crumbs, aseprite); rotation, suspect cells, small pieces, bone lines and the
    # rest pose only inform: ok stays true and severity is "warning" when there is something to look at.
    def inform(fine):
        return {"ok": True, "severity": "pass" if fine else "warning"}

    checks = [
        {"id": "recompose", "ok": diff == 0, "detail": f"기준 그림과 차이 {diff}px"},
        {"id": "joints", **inform(not off and not failed_joints and not warnings), "angle": part_checks.QUALITY_LIMITS["angle"],
         "detail": f"±{part_checks.QUALITY_LIMITS['angle']}° 연결 검사 {len(connections)}개, 실패 {len(failed_joints)}개, 주의 {warnings}개" +
         (f", 그림 밖 관절: {', '.join(off)}" if off else ""), "joints": connections, "offPicture": off},
        {"id": "misassigned", **inform(not misassigned),
         "detail": "잘못 배정 의심: " + (", ".join(f"{n} {c}칸" for n, c in suspect_counts.items() if c) or "없음"),
         "parts": suspect_counts, "suspects": misassigned},
        {"id": "hidden", "ok": True, "detail": f"가려진 곳 채움: {', '.join(hidden) or '없음'}"},
        {"id": "fit", "ok": True, "detail": f"관절 {len(moved)}개를 그림에 맞춤" + (f", 가장 많이 옮긴 것 {far} {moved[far]:.0f}칸" if far else "")},
        {"id": "crumbs", "ok": not lost_by, "clusters": clusters, "detail": "부스러기 없음" if not lost_by else
         "부스러기: " + ", ".join(f"{n} 숨기면 {k}칸" for n, k in lost_by.items())},
        {"id": "emptyParts", **inform(not empty), "parts": empty,
         "detail": "빈 부위 없음" if not empty else f"빈 부위: {', '.join(empty)} (이웃 조각에 칸이 모두 들어감, 조각을 합친 뒤 생길 수 있음)"},
        {"id": "tinyParts", **inform(not tiny), "detail": f"부위 {len(names)}개, 작은 조각 없음" if not tiny else f"작은 조각: {', '.join(tiny)}"},
        {"id": "boneOnPart", **inform(not astray), "detail": "뼈 선이 모두 제 부위 위" if not astray else
         f"뼈 선이 제 부위 밖: {', '.join(astray)}"},
        {"id": "stand", **inform(standing == (1, 0)),   # made, one piece, nothing outside the canvas
         "detail": "skeleton.json에 rest가 없습니다" if standing is None else
         f"기본 자세 변환 점검: 조각 {standing[0]}개" + (f", 그림 밖 {standing[1]}px" if standing[1] else "")},
        {"id": "whole", **inform(not short), "parts": short,
         "detail": "가려진 곳까지 모든 부위가 온전함" if not short else
         "덜 채운 부위: " + ", ".join(f"{n} {c}칸" for n, c in short.items()) +
         " — 움직이면 잘린 조각처럼 보입니다. split.py --fill-hidden(손으로 칠한 줄은 그대로)이나 손으로 채우고 review/whole-4x.png를 봅니다"},
        {"id": "stub", **inform(not stubs), "parts": stubs,
         "detail": "팔다리가 모두 관절에 닿음" if not stubs else
         "관절에 닿지 않는 팔다리(토막): " + ", ".join(f"{n} {j}" for n, j in stubs) +
         " — 관절 쪽 칸이 이웃 부위에 들어갔는지 봅니다(앞쪽 팔다리는 뿌리까지 제 것)"},
        {"id": "flex", **inform(not broke), "limbs": flexed, "image": "review/flex-4x.png",
         "detail": "팔다리 없음" if not bent else "크게 꺾어도 몸이 끊기거나 뚫리지 않음(review/flex-4x.png)" if not broke else
         "크게 꺾으면 떨어진 조각·작은 구멍이 늘어남(원래 자세보다): " + ", ".join(broke) + " — review/flex-4x.png를 봅니다"},
        {"id": "look", **inform(seen is not None and not fix_now), "by": seen and seen["by"], "problems": said,
         "detail": "다른 모델이 지금 부위를 보지 않았습니다(split.py D --look)" if seen is None else
         "다른 모델: 모든 부위가 온전함" if not said else
         "; ".join(x for x in (
             f"다른 모델의 지적(두 번 다 짚었거나 바로 보임): " + "; ".join(f"{q['part']} {q['kind']}: {q['what']}" for q in fix_now) if fix_now else "",
             f"한 번만 짚은 자잘한 것(참고) {len(notes)}개: " + ", ".join(f"{q['part']} {q['kind']}" for q in notes) if notes else "",
             f"넘어감 {len(let_go)}개(look-accepted.json): " + ", ".join(f"{q['part']} {q['kind']}" for q in let_go) if let_go else "")
             if x)},
        {"id": "aseprite", "ok": flat is not None and differ(flat, base) == 0,
         "detail": f"Aseprite 합친 그림과 기준 그림 차이 {differ(flat, base)}px" if flat is not None else f"Aseprite 저장 실패: {err}"},
    ]
    status.write_json_atomic(out / "checks.json", checks)
    print(json.dumps({"checks": checks, "parts": names}, ensure_ascii=False, indent=1))
    return 0 if all(c["ok"] for c in checks) else 1
