"""Build a held animation using the registered drawing."""
import aseprite_io
import json
import sys
from .dependencies import Image, np
from pathlib import Path
from tempfile import TemporaryDirectory

from _common.animation_scope import target_frames

from .frame_import import clean_frames, summary
from .hand import hand_update, held_base, rig_hand, row_hand
from .request import digest, frame_duration, install_draft, registered_original, require_draft, status, write_json
from .scope import apply_frames, reject_restart


def seam_fill(frame, base):
    """Cells a move opened inside the figure (opaque above and below, or left and right) take the original's colour.
    Outside the figure nothing comes back, so lowering a part leaves no copy of its old edge behind."""
    on = frame[..., 3] > 0
    acc = np.logical_or.accumulate
    above, below = acc(on, axis=0), acc(on[::-1], axis=0)[::-1]
    left, right = acc(on, axis=1), acc(on[:, ::-1], axis=1)[:, ::-1]
    gap = ~on & (base[..., 3] > 0) & ((above & below) | (left & right))
    frame[gap] = base[gap]
    return gap


def move_rows(frame, top, bottom, dy):
    """Rows top..bottom moved by dy; their opaque cells land over what is there."""
    band = frame[top:bottom + 1].copy()
    frame[top:bottom + 1] = 0
    h = frame.shape[0]
    for y, row in enumerate(band, top + dy):
        if not 0 <= y < h:
            continue
        opaque = row[..., 3] > 0
        frame[y][opaque] = row[opaque]


def hold(folder, spec, file, restart):
    """Branch hold (2026-11-21): every frame is the registered original with parts of it moved, so the look and the
    clean cells stay the original's (E1: 0 outline clumps against 45-71 in generated frames). hold.json {frames: [{move
    {bone: [dx, dy]} | rows [[top, bottom, dy]], recolor {"#from": "#to"}, ms, note}]}, one per frame. move moves rig/
    parts (a child moves with its parent; no turning: rule 5), rows moves bands of rows. Then seams take the original's
    colour. For a registered original, 03's clean-up is limited to those newly filled cells. The recolour (a glow's
    pulse) comes last."""
    reject_restart(spec, restart)
    selected = target_frames(spec)
    path = Path(file) if Path(file).is_absolute() else folder / file
    data = json.loads(path.read_text(encoding="utf-8"))
    plan = data.get("frames") if isinstance(data, dict) else None
    count, w, h = spec["frameCount"], spec["frameWidth"], spec["frameHeight"]
    if not isinstance(plan, list) or len(plan) != count or not all(isinstance(p, dict) for p in plan):
        raise ValueError(f"hold.json은 {{frames: [...]}}에 프레임 {count}개를 차례로 적습니다.")
    numbered = [(i, p) for i, p in enumerate(plan, 1) if selected is None or i in selected]
    palette = {c.lower() for c in spec["source"]["palette"]}

    def ints(v, n):
        return isinstance(v, list) and len(v) == n and all(isinstance(x, int) for x in v)
    for i, p in numbered:
        if not set(p) <= {"move", "rows", "recolor", "ms", "note"} or ("move" in p and "rows" in p):
            raise ValueError(f"{i}번: move(부위)와 rows(줄) 중 하나와 recolor, ms, note만 씁니다. 회전은 hold에서 하지 않습니다.")
        if "move" in p and not (isinstance(p["move"], dict) and all(ints(v, 2) for v in p["move"].values())):
            raise ValueError(f"{i}번 move는 {{뼈 이름: [dx, dy]}} 정수 칸입니다.")
        if not all(ints(b, 3) and 0 <= b[0] <= b[1] < h for b in p.get("rows", [])):
            raise ValueError(f"{i}번 rows는 [[위 행, 아래 행, dy]] 정수이고 행은 0..{h - 1}입니다.")
        swap = p.get("recolor", {})
        if not isinstance(swap, dict) or not {c.lower() for pair in swap.items() for c in pair} <= palette:
            raise ValueError(f"{i}번 recolor는 {{\"#원래 색\": \"#바꿀 색\"}}이고 두 색 모두 요청 팔레트에 있어야 합니다.")
        if not (isinstance(p.get("ms", 20), int) and 20 <= p.get("ms", 20) <= 60000):
            raise ValueError(f"{i}번 ms는 20~60000 정수입니다.")

    def duration(n, p):
        return p.get("ms", frame_duration(spec, n - 1))

    def drawing(p):
        return p.get("move"), p.get("rows", []), p.get("recolor", {})

    if selected is not None:
        record = folder / "import.json"
        if not record.is_file():
            raise ValueError("이어 쓸 hold 계획이 없습니다. 작업본에서 직접 손질하세요.")
        prior_record = record.read_bytes()
        prior = json.loads(prior_record).get("hold")
        if not isinstance(prior, list) or len(prior) != count or not all(isinstance(p, dict) for p in prior):
            raise ValueError("이어 쓸 hold 계획이 없습니다. 작업본에서 직접 손질하세요.")
        old_drawings = [(n, prior[n - 1]) for n, p in numbered if drawing(p) != drawing(prior[n - 1])]
        new_drawings = [(n, plan[n - 1]) for n, _ in old_drawings]
    else:
        old_drawings = []
        new_drawings = numbered

    base_snapshot = folder / "hand-reference.png"
    registered = base_snapshot if spec.get("hand") is True and base_snapshot.is_file() else registered_original(folder, spec["asset"], spec)
    original = registered or folder / "reference.png"
    base = np.array(Image.open(original).convert("RGBA"))
    if base.shape[:2] != (h, w):
        raise ValueError(f"{original.name} 크기가 요청 캔버스 {w}×{h}와 다릅니다.")
    drawings = old_drawings + new_drawings
    if any("move" in p for _, p in drawings):
        import rig2d
        if not (folder / "rig" / "rig.json").is_file():
            raise ValueError("부위(rig/)가 없는 에셋입니다. move 대신 rows로 줄을 옮기세요.")
        rig, parts = rig2d.load(folder / "rig")
        bones = {b["name"] for b in rig["bones"]}
        unknown = sorted({b for _, p in drawings for b in p.get("move", {})} - bones)
        if unknown:
            raise ValueError(f"없는 뼈 {', '.join(unknown)}. 뼈: {', '.join(sorted(bones))}")
        differ = int((rig2d.compose(rig, parts, rig2d.SETUP)[0] != base).any(-1).sum())
        if differ:
            raise ValueError(f"부위를 합친 그림이 {original.name}와 {differ}칸 다릅니다. move 대신 rows로 줄을 옮기세요.")
    hand = None
    if spec.get("hand") is True:
        base_hand = held_base(folder, spec)
        rig_file = folder / "rig" / "rig.json"
        hand_rig = json.loads(rig_file.read_bytes()) if rig_file.is_file() else {}
        has_move = any("move" in p for _, p in numbered) and hand_rig.get("ik", {}).get("arm_near")
        if base_hand is not None or has_move:
            hand = hand_update(folder, spec, "hold", (
                (n, rig_hand(hand_rig, p) if "move" in p else row_hand(base_hand, p.get("rows", [])))
                for n, p in numbered))
        else:
            print("기준 그림에 손 정보가 없고 리그에서 계산할 수도 없어 hand.json을 쓰지 않습니다. clip.py hand --set으로 손을 찍으세요.", file=sys.stderr)
    frames, filled, masks = [], [], []
    for i, p in drawings:
        if "move" in p:
            frame, _, clipped = rig2d.compose(rig, parts, rig2d.sample({"keys": [{"t": 0, "move": p["move"]}]}, 0))
            if clipped:
                raise ValueError(f"{i}번: 캔버스 밖으로 {clipped}칸 나갑니다.")
        else:
            frame = base.copy()
            for band in p.get("rows", []):
                move_rows(frame, *band)
        gaps = seam_fill(frame, base)
        filled.append(int(gaps.sum()))
        frames.append(Image.fromarray(frame))
        masks.append(~gaps)
    frames, cleaned = clean_frames(folder, spec, frames, protected_cells=masks if registered else None)
    for i, (_, p) in enumerate(drawings):
        a = np.array(frames[i])
        out = a.copy()
        for old, new in p.get("recolor", {}).items():
            out[(a[..., 3] > 0) & np.all(a[..., :3] == tuple(bytes.fromhex(old[1:])), axis=-1), :3] = tuple(bytes.fromhex(new[1:]))
        frames[i] = Image.fromarray(out)
    if selected is not None:
        with TemporaryDirectory(dir=folder) as tmp:
            replacements, expected = {}, {}
            for (n, _), before, after in zip(old_drawings, frames[:len(old_drawings)], frames[len(old_drawings):]):
                if before.tobytes() == after.tobytes():
                    continue
                file = Path(tmp) / f"frame-{n}.png"
                previous = Path(tmp) / f"before-{n}.png"
                after.save(file)
                before.save(previous)
                replacements[n] = file, None
                expected[n] = previous
            for n, p in numbered:
                if duration(n, p) != duration(n, prior[n - 1]):
                    replacements[n] = replacements.get(n, (None, None))[0], duration(n, p)
                prior[n - 1] = p
            result = apply_frames(folder, spec, replacements, None, {"kind": "hold"}, {"hold": prior},
                                  expected=expected, expected_record=prior_record)
            if hand is not None:
                write_json(folder / "hand.json", hand)
            return result
    if len({f.tobytes() for f in frames}) < 2:
        raise ValueError("모든 프레임이 같습니다. 움직일 부위나 줄을 적으세요.")
    durations = [duration(n, p) for n, p in enumerate(plan, 1)]
    before = require_draft(folder, restart)
    record = {"version": 1, "hold": plan, "holdSha256": digest(path), "base": original.name,
              "seamFilled": filled, "durations": durations, "clean": cleaned,
              "frameSources": {str(i): {"kind": "hold"} for i in range(1, count + 1)}}
    with TemporaryDirectory(dir=folder) as tmp:
        stage = Path(tmp)
        paths = [stage / f"frame-{i}.png" for i in range(len(frames))]
        for path, frame in zip(paths, frames):
            frame.save(path)
        status(folder, "working", "등록 원본을 움직여 Aseprite 초안을 만드는 중입니다.")
        candidate = stage / "draft.aseprite"
        aseprite_io.build_animation(candidate, paths, spec["source"]["palette"], durations)
        install_draft(folder, candidate, before, record, archive=restart)
        for path in paths:
            path.replace(folder / path.name)
    if hand is not None:
        write_json(folder / "hand.json", hand)
    status(folder, "working", "초안을 만들었습니다. partrig anim_* 도구로 손질한 뒤 review 하세요.")
    return {"base": original.name, "seamFilled": filled, "clean": summary(cleaned)}
