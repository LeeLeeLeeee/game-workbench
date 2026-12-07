"""Review and export the animation draft."""
import aseprite_io
import colorsys
import human_check
import json
import shutil
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from _common.files import write_png_atomic
from _common.vlm_review import (
    ask_review,
    ask_two_round,
    LOOK_ROUNDS,
    merge_verdicts,
    same_part_kind,
    strongest_severity,
)
from .hand import reviewed_hand
from .scope import split_export, verify_outside
from .dependencies import darkest, figure_height, HEIGHT_TOL, Image, np, quality
from model_review import run_review_command

from .frame_import import figure_box
from .markup import read_markup_masks
from .request import digest, made_spec, metrics, registered_original, status, verify_attachment_approval, write_json
from .rig_ops import outline_standard, rig_char, rig_plan_file, rig_tag, RIG_ROOT
from .user_poses import attachment, check_built_poses, compare_fixed_frame, overlay_data, rig_digest, validate_path, validate_plan


# The first look at a motion is another model's, before any number (2026-11-21, user: "is the motion natural?" comes
# first; numbers only for the detail after it, since a fixed share like "half visible" is wrong for some motions). Another
# model, because the agent sides with its own plan: the first app attack hid its far arm for five frames to keep the
# chest core, and the agent called it fine. The reviewer gets the request and the pictures, never the plan or numbers.
# The same model is asked twice, apart (2026-11-22): small remarks change from one answer to the next, so only what both
# answers point at (same kind, same body region, frames at most one apart) goes up as a problem; the rest is a note.
LOOK_PARTS = ["머리", "몸통", "가까운 쪽 팔", "먼 쪽 팔", "가까운 쪽 다리", "먼 쪽 다리", "꼬리", "무기·장비", "몸 전체"]


RESTORE_SNAPSHOT = ".restore-cut"   # clip.py restore-cut: the checked files before the last restored cut, for its undo


LOOK_ACCEPTED = "look-accepted.json"   # [{part, kind, frames, reason}] in the work folder: remarks passed over, and why


LOOK_ANSWER = {"type": "object", "additionalProperties": False,
               "required": ["frames", "readsAs", "matchesRequest", "problems", "natural"],
               "properties": {
                   "frames": {"type": "array", "items": {"type": "object", "additionalProperties": False,
                              "required": ["frame", "sees"], "properties": {"frame": {"type": "integer"}, "sees": {"type": "string"}}}},
                   "readsAs": {"type": "string"}, "matchesRequest": {"type": "boolean"},
                   "problems": {"type": "array", "items": {"type": "object", "additionalProperties": False,
                                "required": ["kind", "part", "severity", "frames", "what"],
                                "properties": {"kind": {"type": "string", "enum": ["몸 구조", "물리", "읽힘", "기준과 다름"]},
                                               "part": {"type": "string", "enum": LOOK_PARTS},
                                               "severity": {"type": "string", "enum": ["visible", "minor"]},
                                               "frames": {"type": "array", "items": {"type": "integer"}}, "what": {"type": "string"}}}},
                   "natural": {"type": "boolean"}}}


def look_sheets(images, durations, loop, out, reference=None):
    """strip.png: the frames in time order, numbered with their ms; onion.png: each frame over the one before it,
    ghosted. 4 frames a row, cut to the box every frame's figure fits in (2 cells round it, the same for all so
    movement shows) and scaled up to about 384 px a frame: a spider's thin legs are not lost in an empty canvas.
    reference.png, when the work folder's reference is given: the pose the motion starts from at the frames' scale, so
    the reviewer can say a draft turned the body or changed a colour (2026-12-07, lamp_keeper_v2 walk)."""
    from PIL import ImageDraw
    on = np.zeros(images[0].size[::-1], bool)
    for image in images:
        on |= np.array(image.convert("RGBA"))[..., 3] > 0
    ys, xs = np.nonzero(on)
    if len(ys):
        H, W = on.shape
        box = (max(0, xs.min() - 2), max(0, ys.min() - 2), min(W, xs.max() + 3), min(H, ys.max() + 3))
        images = [image.crop(box) for image in images]
    w, h = images[0].size
    sc = max(1, min(6, round(384 / max(w, h))))
    cols = min(4, len(images))
    rows = -(-len(images) // cols)
    bg = (235, 235, 240, 255)
    for name, ghost in (("strip", False), ("onion", True)):
        sheet = Image.new("RGBA", (cols * (w * sc + 12), rows * (h * sc + 24)), bg)
        draw = ImageDraw.Draw(sheet)
        for i, image in enumerate(images):
            x, y = (i % cols) * (w * sc + 12), (i // cols) * (h * sc + 24)
            cell = Image.new("RGBA", (w, h), (0, 0, 0, 0))
            before = i - 1 if i or loop else None
            if ghost and before is not None:
                prev = np.array(images[before].convert("RGBA"))
                prev[..., 3] = (prev[..., 3] > 0) * 70
                cell.alpha_composite(Image.fromarray(prev))
            cell.alpha_composite(image.convert("RGBA"))
            sheet.alpha_composite(cell.resize((w * sc, h * sc), Image.NEAREST), (x, y + 20))
            draw.text((x + 2, y + 4), f"{i + 1}번 {durations[i]}ms" + (f" (흐린 것 = {before + 1}번)" if ghost and before is not None else ""),
                      fill=(20, 20, 30, 255))
        sheet.save(out / f"{name}.png")
    pictures = [out / "strip.png", out / "onion.png"]
    if reference is not None:
        start = Image.open(reference).convert("RGBA")
        ys, xs = np.nonzero(np.array(start)[..., 3] > 0)
        if len(ys):
            start = start.crop((max(0, xs.min() - 2), max(0, ys.min() - 2), min(start.width, xs.max() + 3), min(start.height, ys.max() + 3)))
        sheet = Image.new("RGBA", (start.width * sc, start.height * sc), bg)
        sheet.alpha_composite(start.resize(sheet.size, Image.NEAREST))
        sheet.save(out / "reference.png")
        pictures.append(out / "reference.png")
    return pictures


def look_prompt(spec, durations, subject=None, fixed_notes="", reference=False):
    style = spec.get("style")
    how = f"{style['title']}: {' → '.join(style['flow'])}" if style else (spec.get("styleHint") or "").strip() or "정해 두지 않음"
    start = ("\nreference.png: 동작이 시작하는 기준 그림(등록된 모습, 프레임과 같은 배율)." if reference else "")
    facing = (" 기준 그림과 같은 방향을 보는지(비스듬한 앞모습이 옆모습으로 돌지 않았는지, 두 눈이 보이던 얼굴이 한 눈이 되지 않았는지),"
              " 옷·머리·피부의 색 자체가 기준 그림과 같은지(예: 청록 앞치마가 회색이 됨)도 씁니다."
              " 자세, 가림, 그늘 때문에 어떤 색이 보이는 넓이만 달라진 것은 색이 바뀐 것이 아닙니다." if reference else "")
    differs = ("\n   - 기준과 다름: 요청에 몸을 돌리라는 말이 없는데 기준 그림과 다른 방향을 봄, 옷·머리·피부의 색 자체가 다른 색으로 바뀜"
               "(예: 청록 앞치마가 회색이 됨), 기준 그림의 옷차림·소품이 사라지거나 없던 것이 생김."
               " 무릎을 굽히거나 팔이 옷을 가려 보이는 넓이만 달라진 것은 넣지 않습니다." if reference else "")
    return f"""당신은 이 애니메이션을 만든 사람이 아니고 계획도 모릅니다. 붙인 그림 {'세' if reference else '두'} 장만 보고 판단합니다. 다른 파일은 열지 않습니다.

그린 대상: {subject or spec['asset']}
요청한 동작: {spec['motion']} · {len(durations)}프레임 · {'반복' if spec.get('loop') else '한 번 재생 후 마지막 자세 유지'}
목적: {(spec.get('purpose') or '').strip() or '없음'}
방식: {how}
설명: {(spec.get('brief') or '').strip() or '없음'}
프레임 시간(ms): {', '.join(map(str, durations))}{fixed_notes}

strip.png: 1번부터 시간 순서로 놓은 프레임(확대, 번호·시간 표시). onion.png: 각 프레임 뒤에 바로 앞 프레임을 흐리게 겹친 것(움직인 양).{start}

순서대로 답합니다.
1. frames: 프레임마다 실제로 보이는 것 한 줄. 팔·다리·머리·눈 같은 특징이 어디 있고 보이는지, 보는 사람 쪽(앞) 팔다리와 먼 쪽(뒤) 팔다리가 몸통 앞에 그려졌는지 뒤에 그려졌는지.{facing}
2. readsAs: 전체가 무슨 동작으로 보이는지 한 문장. matchesRequest: 요청한 동작으로 읽히는지.
3. problems: 자연스럽지 않은 곳을 프레임 번호와 함께 씁니다. 없으면 빈 목록. part는 그 곳이 있는 몸의 부분({', '.join(LOOK_PARTS)} 중 하나),
   severity는 재생하면 바로 눈에 띄면 visible, 멈춰 놓고 자세히 봐야 보이면 minor입니다. kind는 {'넷' if reference else '셋'} 중 하나입니다.
   - 몸 구조: 몸을 돌리지 않았는데 앞쪽 팔다리가 몸통 뒤로 들어가거나 뒤쪽 팔다리가 몸통 앞으로 나옴(몸을 통과함), 프레임 사이에 팔다리가 몸을 뚫고 지나감, 팔꿈치·무릎이 반대로 꺾임, 팔다리가 어깨·엉덩이에서 떨어지거나 길이·굵기가 바뀜, 머리·몸통 모양이 바뀜, 사람이나 동물 몸으로는 안 되는 자세.
   - 물리: 디딘 발이 미끄러짐, 발이 뜨거나 땅에 박힘, 무게 중심이 받침 밖인데 넘어지지 않음, 힘을 모으는 동작 없이 때림, 때린 뒤 반동·버팀이 없음, 몸의 무게에 비해 너무 가볍거나 빠름, 한 프레임 사이 이동이 커서 순간이동처럼 보임.
   - 읽힘: 부위가 갑자기 사라지거나 나타남, 위치가 튐, 힘을 모으는·때리는 순간이 안 읽힘, 박자가 어색함.{differs}
4. natural: 이대로 게임에 넣어도 어색하지 않으면 true.
점수를 만들지 말고 눈에 보이는 것을 쉬운 한국어로 씁니다."""


def look_ask(by, prompt, pictures, out, n=1):
    """Answer n of the other program (codex exec read-only with the pictures attached, or claude -p reading them)."""
    log, answer_file = out / f"{by}-{n}.log", out / f"answer-{n}.json"
    schema_file = out / "answer-schema.json"
    if by == "codex":
        schema_file.write_text(json.dumps(LOOK_ANSWER), encoding="utf-8")
    return ask_review(run_review_command, by, out, pictures, prompt, schema=LOOK_ANSWER, schema_file=schema_file,
                      answer_file=answer_file, log=log, log_root=out.parents[1])


def look_merge(first, second, accepted):
    """Two answers as one: a problem both point at (same kind and body region, frames at most one apart) has both: true,
    one only one of them saw both: false. review keeps a problem open when both saw it or it is visible (2026-11-22:
    the same fault can come back under another kind or region); a minor one only one answer saw is a note. A problem
    the agent passed over in look-accepted.json (same region and kind, a frame in common) carries its reason
    (accepted). natural / matchesRequest are false only when both say so."""
    def near(p, q):
        return same_part_kind(p, q) and (
            not p["frames"] or not q["frames"] or min(abs(a - b) for a in p["frames"] for b in q["frames"]) <= 1)

    problems = []
    for p, matches, both in merge_verdicts([first["problems"], second["problems"]], near):
        if not both:
            problems.append({**p, "both": False})
            continue
        q = matches[1]
        problems.append({**p, "frames": sorted(set(p["frames"]) | set(q["frames"])), "both": True, "also": q["what"],
                         "severity": strongest_severity(matches)})
    for p in problems:
        reason = next((a["reason"] for a in accepted if a["part"] == p.get("part") and a["kind"] == p.get("kind")
                       and set(a["frames"]) & set(p["frames"])), None)
        if reason:
            p["accepted"] = reason
    problems.sort(key=lambda p: (not p["both"], min(p["frames"], default=0)))
    return {"frames": first["frames"], "readsAs": first["readsAs"] + ("" if second["readsAs"] == first["readsAs"] else f" / {second['readsAs']}"),
            "matchesRequest": first["matchesRequest"] or second["matchesRequest"], "natural": first["natural"] or second["natural"],
            "problems": problems, "answers": [first, second]}


def look_accepted(folder):
    """The agent's list of remarks passed over, [] when there is none."""
    f = folder / LOOK_ACCEPTED
    if not f.is_file():
        return []
    data = json.loads(f.read_text(encoding="utf-8"))
    if not isinstance(data, list) or not all(isinstance(a, dict) and a.get("part") and a.get("kind") and str(a.get("reason", "")).strip()
                                             and isinstance(a.get("frames"), list) and a["frames"] for a in data):
        raise ValueError(f"{LOOK_ACCEPTED}은 [{{\"part\", \"kind\", \"frames\", \"reason\"}}, …] 목록입니다"
                         "(넘길 프레임 번호와 이유는 비울 수 없음, 프레임이 겹치는 지적만 넘어감).")
    return data


def look(folder, spec, stage, poses, by):
    """What another model sees in the motion, knowing only the request: the plan (stage plan, rig branch, before
    anything is built) or the draft as Aseprite exports it now (stage frames, any branch, before review)."""
    plan_sha = draft_sha = None
    if stage == "plan":
        path = rig_plan_file(folder, spec, poses or "poses.json")
        import motion_check
        data = json.loads(path.read_text(encoding="utf-8"))
        data["poses"] = sorted(data["poses"], key=lambda p: p["frame"])
        images = [Image.fromarray(f["img"]) for f in motion_check.Plan(folder / "rig", data).frames]
        durations = [p.get("ms") or spec["durationMs"] for p in data["poses"]]
        plan_sha = digest(path)
    else:
        draft = folder / "draft.aseprite"
        if not draft.is_file():
            raise ValueError("draft.aseprite가 없습니다. 작업본을 만든 뒤 봅니다.")
        draft_sha = digest(draft)
        sheet, data = aseprite_io.retry_aseprite(aseprite_io.export_animation, draft)
        w, h = spec["frameWidth"], spec["frameHeight"]
        images = [sheet.crop((i * w, 0, (i + 1) * w, h)) for i in range(len(data["frames"]))]
        durations = [f["duration"] for f in data["frames"]]
    (folder / "look").mkdir(exist_ok=True)
    n = 1
    while True:   # two looks started together take different folders
        out = folder / "look" / f"{stage}-{n}"
        try:
            out.mkdir()
            break
        except FileExistsError:
            n += 1
    start = folder / "reference.png"
    pictures = look_sheets(images, durations, spec.get("loop"), out, start if start.is_file() else None)
    _, made = made_spec(folder, spec["asset"])
    fixed = attachment(folder, spec, "userPoses", "user-poses.json")
    notes = "\n".join(f"{p['frame']}번: {p['note']}" for p in (fixed or {}).get("poses", []) if p.get("note"))
    prompt = look_prompt(spec, durations, ((made or {}).get("criteria", {}).get("description") or "").strip(),
                         f"\n사용자가 고정한 자세 설명:\n{notes}" if notes else "", reference=start.is_file())
    accepted = look_accepted(folder)
    (first, model), (second, _) = ask_two_round(lambda n: look_ask(by, prompt, pictures, out, n),
                                               range(1, LOOK_ROUNDS + 1))
    answer = look_merge(first, second, accepted)
    write_json(out / "look.json", {"version": 1, "stage": stage, "by": by, "model": model, "planSha256": plan_sha,
                                   "draftSha256": draft_sha, "durations": durations, **answer})
    return {"look": str(out.relative_to(folder)), "by": f"{by} {model}", **{k: v for k, v in answer.items() if k != "answers"}}


def last_look(folder, draft_sha):
    """The newest frames look at exactly this draft, None when there is none."""
    looks = sorted((folder / "look").glob("frames-*/look.json"), key=lambda f: int(f.parent.name.split("-")[1]))
    for f in reversed(looks):
        rec = json.loads(f.read_text(encoding="utf-8"))
        if rec.get("draftSha256") == draft_sha:
            return rec
    return None


def frame_quality(folder, spec, images):
    """Each frame against the asset's registered original (reference.png when it has none), warnings only
    (tools/make/quality.py): more 2x2 outline clumps or stray pixels than the base is 손질 대상; a mustKeep colour below
    half its base cells is to look at. The standing height is against reference.png, the pose the motion starts from:
    a draft picked as reference no longer lowers the bar (2026-11-21, golem walk: 49 clumps passed as the base). The
    outline is the darkest colour the request uses."""
    line = darkest(spec["source"]["palette"])
    _, made = made_spec(folder, spec["asset"])
    keep = quality.keep_colours(made["criteria"]["mustKeep"]) if made else []
    original = registered_original(folder, spec["asset"], spec)
    label = "등록 원본" if original else "기준"

    def measure(img):
        return {"outlineClumps": quality.outline_clumps(img, line), "strayPixels": quality.stray_pixels(img, line),
                "height": figure_height(img), "mustKeep": quality.colour_counts(img, [c for _, c in keep])}

    start_pose = measure(np.array(Image.open(folder / "reference.png").convert("RGBA")))
    base = {**(measure(np.array(Image.open(original).convert("RGBA"))) if original else start_pose), "height": start_pose["height"]}
    frames = []
    for i, image in enumerate(images, 1):
        m = measure(np.array(image.convert("RGBA")))
        notes = [f"{name} {m[k]}개 ({label} {base[k]}개): 손질 대상" for k, name in
                 (("outlineClumps", "2×2 외곽선 덩어리"), ("strayPixels", "둘레 8칸과 색이 다른 칸")) if m[k] > base[k]]
        if abs(m["height"] - base["height"]) > HEIGHT_TOL:
            notes.append(f"키 {m['height']}칸 (기준 {base['height']}칸)")
        notes += [f"{text} {c} {m['mustKeep'][c]}칸 ({label} {base['mustKeep'][c]}칸)" for text, c in keep
                  if 2 * m["mustKeep"][c] < base["mustKeep"][c]]
        frames.append({"frame": i, **m, "warnings": notes})
    return {"base": base, "baseFile": "기준그림.png" if original else "reference.png", "frames": frames}


def reference_nudged(a, ref, reach=3, share=0.75):
    """Whether a frame is the reference moved by at most `reach` cells (share of their opaque cells the same)."""
    h, w = a.shape[:2]
    for dy in range(-reach, reach + 1):
        for dx in range(-reach, reach + 1):
            moved = np.zeros_like(ref)
            moved[max(0, dy):h + min(0, dy), max(0, dx):w + min(0, dx)] = ref[max(0, -dy):h - max(0, dy), max(0, -dx):w - max(0, dx)]
            both = (a[..., 3] > 0) | (moved[..., 3] > 0)
            if both.any() and (np.all(a == moved, axis=-1) & both).sum() >= share * both.sum():
                return True
    return False


HUE_NAMES = ((15, "빨강·갈색"), (45, "주황·갈색"), (70, "노랑"), (150, "초록"), (200, "청록"), (255, "파랑"),
             (290, "보라"), (345, "분홍"), (360, "빨강·갈색"))


def colour_families(colours, gap=25):
    """Colours with a hue (saturation at least .12, lightness .15-.92) grouped by it: neighbours at most `gap` degrees
    apart, round the circle, with each colour's hue in degrees. Greys, outline darks and highlights are left out: how
    much of them shows moves with any pose."""
    hues = {}
    for c in colours:
        h, l, s = colorsys.rgb_to_hls(*(v / 255 for v in c))
        if s >= 0.12 and 0.15 <= l <= 0.92:
            hues[c] = h * 360
    groups = []
    for c in sorted(hues, key=hues.get):
        if groups and hues[c] - hues[groups[-1][-1]] <= gap:
            groups[-1].append(c)
        else:
            groups.append([c])
    if len(groups) > 1 and hues[groups[0][0]] + 360 - hues[groups[-1][-1]] <= gap:
        groups[0] = groups.pop() + groups[0]
    return groups, hues


def colour_shift(arrays, reference, least=0.06):
    """Frames where a hue family's share of the figure is under half or over twice the reference's, either share at
    least `least` (2026-12-07, lamp_keeper_v2 walk: the first draft turned the teal apron grey, teal 2-7% of the figure
    against the reference's 17%, and the review only said the frames were the reference nudged; the registered redraw
    kept 15%)."""
    def counts(a):
        on = a[..., 3] > 0
        colours, n = np.unique(a[..., :3][on].reshape(-1, 3), axis=0, return_counts=True)
        return {tuple(int(v) for v in c): int(k) for c, k in zip(colours, n)}, max(1, int(on.sum()))

    base, base_total = counts(reference)
    frames = [counts(a) for a in arrays]
    families, hues = colour_families(set(base).union(*(c for c, _ in frames)))
    out = []
    for family in families:
        main = max(family, key=lambda c: (base.get(c, 0), sum(f.get(c, 0) for f, _ in frames)))
        name = next(n for top, n in HUE_NAMES if hues[main] < top)
        was = sum(base.get(c, 0) for c in family) / base_total
        for i, (got, total) in enumerate(frames, 1):
            now = sum(got.get(c, 0) for c in family) / total
            if max(now, was) >= least and min(now, was) < 0.5 * max(now, was):
                out.append({"frame": i, "text": f"{name} 계열 색(#{bytes(main).hex()} 등) {now:.0%} (기준 {was:.0%}): "
                                                "옷이나 몸의 색이 바뀌었는지 보세요(자세나 가림으로 보이는 넓이만 달라졌을 수도 있습니다)"})
    return out


def motion_warnings(spec, images, base_box, base_px, reference, held=()):
    """Numbers against reference.png that point at frames to look at (2026-11-18), never a block: width and painted
    cells far off, the lowest row off the ground, a main colour's share far off (colour_shift), half a loop later the
    same picture (a step not alternated), and a loop's last→first change much bigger than the others. Frame 0 = the whole motion. A draft made by hold is the
    reference moved on purpose, so that one is not said (held)."""
    out = []
    arrays = [np.array(im.convert("RGBA")) for im in images]
    bw, bpx = (base_box[3] - base_box[2] + 1, base_px) if base_box else (0, 0)
    for i, a in enumerate(arrays, 1):
        box = figure_box(a)
        if box is None or base_box is None:
            continue
        width, px = box[3] - box[2] + 1, int((a[..., 3] > 0).sum())
        if abs(width - bw) > 0.15 * bw:
            out.append({"frame": i, "text": f"폭 {width}칸 (기준 {bw}칸): 체형이 바뀌었는지 보세요"})
        if abs(px - bpx) > 0.25 * bpx:
            out.append({"frame": i, "text": f"칠한 칸 {px} (기준 {bpx}): 몸집이 바뀌었는지 보세요"})
        if abs(box[1] - base_box[1]) > 1:
            out.append({"frame": i, "text": f"가장 낮은 칸 {box[1]}행 (기준 바닥 {base_box[1]}행): 의도한 공중·웅크림이 아니면 고치세요"})
    masks = [a[..., 3] > 0 for a in arrays]
    nudged = [i for i, a in enumerate(arrays, 1) if i not in held and reference_nudged(a, reference)]
    if nudged:
        out.append({"frame": 0, "text": f"{', '.join(map(str, nudged))}번이 기준 그림을 몇 칸 옮긴 것과 거의 같습니다: "
                                        "새로 그린 동작이 아닙니다"})
    out += colour_shift(arrays, reference)

    def same(a, b):
        both = masks[a] | masks[b]
        return float((np.all(arrays[a] == arrays[b], axis=-1) & both).sum() / max(1, both.sum()))
    n = len(arrays)
    if spec.get("loop") and n >= 6 and n % 2 == 0:
        twins = [(i + 1, i + 1 + n // 2) for i in range(n // 2) if same(i, i + n // 2) >= 0.88]
        if twins:
            out.append({"frame": 0, "text": "반 바퀴 뒤 그림이 거의 같습니다(" + ", ".join(f"{a}↔{b}" for a, b in twins) +
                        "): 걸음이면 다리가 바뀌는지 보세요"})
    if spec.get("loop") and n >= 3:
        steps = [int((arrays[i] != arrays[i + 1]).any(-1).sum()) for i in range(n - 1)]
        wrap = int((arrays[-1] != arrays[0]).any(-1).sum())
        typical = float(np.median(steps)) or 1.0
        if wrap > 2 * typical:
            out.append({"frame": 0, "text": f"마지막→처음 변화가 다른 전환의 {wrap / typical:.1f}배: 반복 연결이 튈 수 있습니다"})
    return out


class FixedPosePixelsChanged(ValueError):
    def __init__(self, frames):
        self.frames = frames
        cuts = ", ".join(map(str, frames))
        super().__init__(f"고정 컷 {cuts}번의 픽셀이 부위 재조립과 다릅니다. 부위 모양을 손질하고 rigbuild를 다시 실행하세요.")


def review_fixed_poses(folder, spec, images, record, rig_frames, masks=None):
    poses = attachment(folder, spec, "userPoses", "user-poses.json")
    path = attachment(folder, spec, "path", "path.json")
    if not poses and not path:
        return {}
    plan_file = folder / "rig-plan.json"
    applied = record.get("rig", {})
    assembled = None
    proof = {}
    if plan_file.is_file() and applied.get("planSha256") == digest(plan_file):
        from outline_rules import Rig

        assembled = Rig(folder / RIG_ROOT / rig_char(spec), folder / "rig", rig_tag(spec))
    if poses:
        if assembled is None:
            raise ValueError("고정 자세가 붙은 요청은 사용자 자세로 rigbuild를 마친 뒤 검토하세요.")
        plan = sorted(json.loads(plan_file.read_bytes())["poses"], key=lambda p: p["frame"])
        if [p["frame"] for p in plan] != list(range(1, spec["frameCount"] + 1)):
            raise ValueError("고정 자세를 검사할 부위 계획의 프레임 수가 다릅니다.")
        fixed = validate_plan(folder, spec, plan)
        if not fixed.keys() <= rig_frames:
            raise ValueError("고정 컷은 부위 재조립으로 만드세요.")
        check_built_poses(folder, plan, assembled, fixed)
        built_frames = assembled.frames()
        changed = [n for n in fixed if not compare_fixed_frame(
            images[n - 1], assembled.render(assembled.compose(built_frames[n - 1])), (masks or {}).get(n))]
        if changed:
            raise FixedPosePixelsChanged(changed)
        proof = {"fixedPoses": {"sha256": spec["attachments"]["userPoses"]["sha256"], "planSha256": digest(plan_file)}}
    else:
        fixed = {}
    if assembled:
        attachment_with_tips = poses or path
        tips = attachment_with_tips.get("weaponTips", {})
        if tips and not poses and attachment_with_tips.get("rigSha256") != rig_digest(folder / "rig"):
            tips = {}
        proof["poseOverlay"] = overlay_data(folder, assembled, fixed, tips)
    return proof


def _check_human_list(folder, frame_count):
    check = folder / human_check.FILE
    if not check.exists():
        print(f"주의: {human_check.FILE}이 없습니다.", file=sys.stderr)
        return
    problems = human_check.validate(check, stage="animation", frame_count=frame_count)
    if problems:
        raise ValueError(f"{human_check.FILE}: " + " ".join(problems))


def review(folder, spec, notes, verdict, open_items):
    note_file = notes if notes.is_absolute() else folder / notes
    text = note_file.read_text(encoding="utf-8").strip()
    if len(text) < 20:
        raise ValueError("실제 확인한 프레임·수정한 점·남은 한계를 20자 이상 기록하세요.")
    open_items = [t.strip() for t in open_items or [] if t.strip()]
    if verdict == "draft" and not open_items:
        raise ValueError("초안(--verdict draft)이면 남은 문제를 --open \"3번: …\"으로 하나 이상 적으세요.")
    return _review_export(folder, spec, text, verdict, open_items)


def reviewed_result(folder, spec, refused):
    """The last check's result.json, when the job is in review and that check still matches its sheet and request."""
    state = json.loads((folder / "status.json").read_bytes())
    if not isinstance(state, dict) or state.get("state") != "review":
        raise ValueError(refused)
    result_file, sheet_file, draft = (folder / name for name in ("result.json", "sheet.png", "draft.aseprite"))
    if any(file.is_symlink() for file in (result_file, sheet_file, draft)):
        raise ValueError("지난 검사 결과와 작업 그림을 확인할 수 없습니다.")
    previous = json.loads(result_file.read_bytes())
    if (not isinstance(previous, dict) or previous.get("version") != 1
            or previous.get("requestSha256") != digest(folder / "request.json")
            or previous.get("pngSha256") != digest(sheet_file)
            or not isinstance(previous.get("review"), str) or not previous["review"].strip()
            or not isinstance(previous.get("durations"), list) or len(previous["durations"]) != spec["frameCount"]
            or not all(type(ms) is int and 20 <= ms <= 60000 for ms in previous["durations"])
            or not isinstance(previous.get("asepriteSha256"), str) or len(previous["asepriteSha256"]) != 64):
        raise ValueError("지난 검사 결과를 확인할 수 없습니다.")
    return previous


def recheck(folder, spec):
    previous = reviewed_result(folder, spec, "검토 중인 동작에서만 고친 그림을 다시 검사할 수 있습니다.")
    if digest(folder / "draft.aseprite") == previous["asepriteSha256"]:
        raise ValueError("Aseprite에서 새로 저장한 그림이 없습니다.")
    previous_open = previous.get("open")
    open_items = [item for item in previous_open if isinstance(item, str)] if isinstance(previous_open, list) else []
    reminder = "손으로 고친 그림을 재생해서 확인하세요."
    if reminder not in open_items:
        open_items.append(reminder)
    return _review_export(folder, spec, previous["review"], "draft", open_items, previous=previous)


def _seal_draft(draft, expected, changed, sealed=None):
    sealed = sealed or draft.parent / ".sealed"
    snapshot = sealed / f"{expected}.aseprite"
    if sealed.is_symlink() or snapshot.is_symlink():
        raise ValueError("검사한 그림을 보관할 폴더나 파일이 연결되어 있습니다.")
    if digest(draft) != expected:
        raise ValueError(changed)
    sealed.mkdir(exist_ok=True)
    if snapshot.is_file() and digest(snapshot) == expected:
        return
    with TemporaryDirectory(dir=sealed) as temp:
        copy = Path(temp) / snapshot.name
        aseprite_io.copy_atomic(draft, copy)
        if digest(copy) != expected or digest(draft) != expected:
            raise ValueError(changed)
        copy.replace(snapshot)


def _review_export(folder, spec, text, verdict, open_items, *, previous=None, extra=None, source=None, hand_source=None,
                   install=None):
    """`source` and `hand_source` check files staged outside their place; `install` puts them in place just before the
    sheet and result, so the screen never reads a draft that its result does not describe (clip.py restore-cut)."""
    verify_attachment_approval(folder, spec)
    if previous is None:
        _check_human_list(folder, spec["frameCount"])
    masks = read_markup_masks(folder, spec)
    draft = source or folder / "draft.aseprite"
    before = digest(draft)
    changed = ("검사하는 동안 Aseprite 그림이 바뀌었습니다. 저장을 마치고 다시 검사하세요." if previous is not None
               else "내보내는 동안 Aseprite가 바뀌었습니다. 저장 후 다시 review 하세요.")
    sheet, data = aseprite_io.retry_aseprite(aseprite_io.export_animation, draft)
    if digest(draft) != before:
        raise ValueError(changed)
    durations, images = split_export(spec, sheet, data)
    if previous is not None and durations != previous["durations"]:
        raise ValueError("컷 시간이 지난 검사와 다릅니다. Aseprite에서 시간을 되돌리고 다시 검사하세요. "
                         "시간은 그다음 앱의 컷별 시간에서 바꾸세요.")
    revision = verify_outside(folder, spec, durations, images)
    validate_path(folder, spec, durations)
    if any(type(ms) is not int or not 20 <= ms <= 60000 for ms in durations):
        raise ValueError("프레임 시간 범위 오류입니다.")
    palette = {tuple(bytes.fromhex(c.lstrip("#"))) for c in spec["source"]["palette"]}
    for image in images:
        pixels = np.array(image)
        alpha = pixels[..., 3]
        if not ((alpha == 0) | (alpha == 255)).all() or not (alpha == 0).any() or not (alpha == 255).any():
            raise ValueError("빈 그림·불투명 배경·반투명 픽셀이 있습니다.")
        if not {tuple(c) for c in pixels[..., :3][alpha == 255].tolist()}.issubset(palette):
            raise ValueError("기준 팔레트 밖 색이 있습니다. Aseprite에서 손질하세요.")
    if len({im.tobytes() for im in images}) < 2:
        raise ValueError("모든 프레임이 같습니다. 실제 동작이 필요합니다.")
    frames = frame_quality(folder, spec, images)
    ref = np.array(Image.open(folder / "reference.png").convert("RGBA"))
    warnings = [{"frame": f["frame"], "text": t} for f in frames["frames"] for t in f["warnings"]]
    made = folder / "import.json"
    record = json.loads(made.read_text(encoding="utf-8")) if made.is_file() else {}
    fallback = "rig" if "rig" in record else "hold" if "hold" in record else "raw"
    sources = record.get("frameSources", {})
    kinds = {i: (sources[str(i)] or {}).get("kind") if str(i) in sources else fallback
             for i in range(1, spec["frameCount"] + 1)}
    rig_frames = {i for i, kind in kinds.items() if kind == "rig"}
    try:
        pose_review = review_fixed_poses(folder, spec, images, record, rig_frames, masks=masks)
    except FixedPosePixelsChanged as error:
        if previous is None:
            raise
        cuts = ", ".join(map(str, error.frames))
        raise ValueError(f"고정한 자세 {cuts}번 컷이 바뀌었습니다. Aseprite에서 그 컷을 되돌리고 다시 검사하세요. "
                         "자세는 그다음 핵심 자세 편집에서 고치세요.") from error
    if rig_frames and (folder / RIG_ROOT).is_dir():
        # a part-rig body is held to the 외곽선 기준 (2026-11-24), not to the original's count of clumps; effect layers
        # are not part of the rig, so an effect's own outline is not counted against the body
        warnings = [w for w in warnings if w["frame"] not in rig_frames or "2×2 외곽선 덩어리" not in w["text"]]
        built = not record.get("mixed") and record.get("draftSha256") == before
        warnings += [{"frame": x["frame"], "text": x["text"]}
                     for x in outline_standard(folder, spec, None if built else images) if x["frame"] in rig_frames]
    # hold and rig frames start from the registered original's own cells: "the reference nudged" is no warning there
    held = {i for i, kind in kinds.items() if kind in {"hold", "rig"}}
    warnings += motion_warnings(spec, images, figure_box(ref), int((ref[..., 3] > 0).sum()), ref, held)
    seen = None if previous is not None else last_look(folder, before)
    if previous is None and seen is None:
        verdict, open_items = "draft", ["다른 모델이 이 작업본을 보지 않았습니다(clip.py look frames)", *open_items]
    if seen is not None:
        # the reviewer's words go to the app as they are; the agent cannot mark them fixed without a new look. What both
        # answers point at, or one answer calls visible, is a problem (a look from before 2026-11-22 has one answer: all).
        def said(q):
            return (f"다른 모델({q.get('kind', '읽힘')}{'·자잘함' if q.get('severity') == 'minor' else ''}): "
                    + (f"{', '.join(map(str, q['frames']))}번: " if q["frames"] else "") + q["what"])
        def counts(q):
            return q.get("both", True) or q.get("severity") == "visible"
        found = [said(q) for q in seen["problems"] if counts(q) and not q.get("accepted")]
        warnings += [{"frame": min(q["frames"], default=None), "text": f"넘어간 지적 — {said(q)} — 이유: {q['accepted']}"}
                     for q in seen["problems"] if counts(q) and q.get("accepted")]
        if not seen["matchesRequest"]:
            found.insert(0, f"다른 모델: 요청과 다른 동작으로 보임 — {seen['readsAs']}")
        if found or not seen["natural"]:
            verdict, open_items = "draft", [*found, *open_items]
    hand_record, hand_problem = reviewed_hand(folder, spec, hand_source)
    if hand_problem and (previous is None or hand_problem not in open_items):
        verdict, open_items = "draft", [*open_items, hand_problem]
    # The app's own checks are not agent work: they keep the run's minutes and edits as the agent's review left them.
    measured = (previous["metrics"] if previous is not None and isinstance(previous.get("metrics"), dict)
                else metrics(folder, spec))
    result = {"version": 1, "requestSha256": digest(folder / "request.json"), "asepriteSha256": before,
        "durations": durations, "review": text, "verdict": verdict, "open": open_items,
        "warnings": warnings, "metrics": measured, "frameQuality": frames,
        **hand_record, **pose_review, **({"revision": revision} if revision is not None else {}),
        "look": {k: seen[k] for k in ("by", "model", "readsAs", "matchesRequest", "natural", "problems")} if seen else None,
        **(extra or {})}
    message = ("앱에서 재생 검토 후 등록하세요." if verdict == "ready"
               else f"초안입니다: 남은 문제 {len(open_items)}개. 앱에서 보고 다시 요청하거나 등록하세요.")
    if previous is None:
        _seal_draft(draft, before, changed)
        write_png_atomic(folder / "sheet.png", sheet)
        write_json(folder / "result.json", {**result, "pngSha256": digest(folder / "sheet.png")})
        status(folder, "review", message)
    else:
        # Stage both outputs before replacing either. The editor file is only read, including on failure.
        with TemporaryDirectory(dir=folder) as temp:
            stage = Path(temp)
            old_sheet = folder / "sheet.png"
            old_result = folder / "result.json"
            staged_result = stage / "result.json"
            aseprite_io.copy_atomic(old_sheet, stage / "old-sheet.png")
            aseprite_io.copy_atomic(old_result, stage / "old-result.json")
            sheet.save(stage / "sheet.png")
            write_json(staged_result, {**result, "pngSha256": digest(stage / "sheet.png")})
            if (result["requestSha256"] != previous["requestSha256"] or digest(old_sheet) != previous["pngSha256"]
                    or json.loads(old_result.read_bytes()) != previous):
                raise ValueError("지난 검사 결과가 바뀌었습니다. 다시 열고 검사하세요.")
            _seal_draft(draft, before, changed, folder / ".sealed")
            if install is not None:
                install()
            (stage / "sheet.png").replace(old_sheet)
            try:
                staged_result.replace(old_result)
                status(folder, "review", message)
            except OSError:
                if not staged_result.exists():
                    (stage / "old-result.json").replace(old_result)
                (stage / "old-sheet.png").replace(old_sheet)
                raise
    if not (extra and "restoredCut" in extra):
        # Any other check replaces the restored result, so its undo is gone.
        shutil.rmtree(folder / RESTORE_SNAPSHOT, ignore_errors=True)
    return {"verdict": verdict, "warnings": warnings, "metrics": measured}
