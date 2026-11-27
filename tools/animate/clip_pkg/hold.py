"""Build a held animation using the registered drawing."""
import aseprite_io
import json
from .dependencies import Image, np
from pathlib import Path

from .frame_import import clean_frames, summary
from .request import digest, fresh_draft, made_spec, registered_original, status, write_json


def touched_cells(folder, asset, base):
    touched = np.zeros(base.shape[:2], dtype=bool)
    make, _ = made_spec(folder, asset)
    if make is None:
        return touched
    path = make / "04-touch" / "patches.json"
    if not path.is_file():
        return touched
    h, w = touched.shape
    for patch in json.loads(path.read_text(encoding="utf-8"))["patches"]:
        x, y = patch["x"], patch["y"]
        if 0 <= x < w and 0 <= y < h:
            touched[y, x] = True
    return touched


def seam_fill(frame, base, protected, touched):
    """Cells a move opened inside the figure (opaque above and below, or left and right) take the original's colour.
    Outside the figure nothing comes back, so lowering a part leaves no copy of its old edge behind."""
    on = frame[..., 3] > 0
    acc = np.logical_or.accumulate
    above, below = acc(on, axis=0), acc(on[::-1], axis=0)[::-1]
    left, right = acc(on, axis=1), acc(on[:, ::-1], axis=1)[:, ::-1]
    gap = ~on & (base[..., 3] > 0) & ((above & below) | (left & right))
    frame[gap] = base[gap]
    protected[gap] = touched[gap]
    return int(gap.sum())


def move_rows(frame, protected, top, bottom, dy):
    """Rows top..bottom moved by dy; their opaque cells land over what is there."""
    band = frame[top:bottom + 1].copy()
    marks = protected[top:bottom + 1].copy()
    frame[top:bottom + 1] = 0
    protected[top:bottom + 1] = False
    h = frame.shape[0]
    for y, (row, mask) in enumerate(zip(band, marks), top + dy):
        if not 0 <= y < h:
            continue
        opaque = row[..., 3] > 0
        frame[y][opaque] = row[opaque]
        protected[y, opaque] = mask[opaque]
        protected[y] |= mask & (frame[y, :, 3] == 0)


def mark_rig_parts(parts, base, touched):
    """Hold only translates rig cells. Mark touched opaque cells with alpha 254 until composition is done."""
    for part in parts.values():
        img, (ax, ay) = part["img"], part["at"]
        ys, xs = np.nonzero(img[..., 3])
        y, x = ys + ay, xs + ax
        h, w = touched.shape
        inside = (0 <= y) & (y < h) & (0 <= x) & (x < w)
        ys, xs, y, x = ys[inside], xs[inside], y[inside], x[inside]
        marked = touched[y, x] & (img[ys, xs] == base[y, x]).all(axis=-1)
        img[ys[marked], xs[marked], 3] = 254


def hold(folder, spec, file, restart):
    """Branch hold (2026-11-21): every frame is the registered original with parts of it moved, so the look and the
    clean cells stay the original's (E1: 0 outline clumps against 45-71 in generated frames). hold.json {frames: [{move
    {bone: [dx, dy]} | rows [[top, bottom, dy]], recolor {"#from": "#to"}, ms, note}]}, one per frame. move moves rig/
    parts (a child moves with its parent; no turning: rule 5), rows moves bands of rows. Then seams take the original's
    colour, 03's clean-up runs and the recolour (a glow's pulse) comes last."""
    path = Path(file) if Path(file).is_absolute() else folder / file
    data = json.loads(path.read_text(encoding="utf-8"))
    plan = data.get("frames") if isinstance(data, dict) else None
    count, w, h = spec["frameCount"], spec["frameWidth"], spec["frameHeight"]
    if not isinstance(plan, list) or len(plan) != count or not all(isinstance(p, dict) for p in plan):
        raise ValueError(f"hold.json은 {{frames: [...]}}에 프레임 {count}개를 차례로 적습니다.")
    palette = {c.lower() for c in spec["source"]["palette"]}

    def ints(v, n):
        return isinstance(v, list) and len(v) == n and all(isinstance(x, int) for x in v)
    for i, p in enumerate(plan, 1):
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
    registered = registered_original(folder, spec["asset"])
    original = registered or folder / "reference.png"
    base = np.array(Image.open(original).convert("RGBA"))
    if base.shape[:2] != (h, w):
        raise ValueError(f"{original.name} 크기가 요청 캔버스 {w}×{h}와 다릅니다.")
    touched = touched_cells(folder, spec["asset"], base) if registered else np.zeros((h, w), dtype=bool)
    if any("move" in p for p in plan):
        import rig2d
        if not (folder / "rig" / "rig.json").is_file():
            raise ValueError("부위(rig/)가 없는 에셋입니다. move 대신 rows로 줄을 옮기세요.")
        rig, parts = rig2d.load(folder / "rig")
        bones = {b["name"] for b in rig["bones"]}
        unknown = sorted({b for p in plan for b in p.get("move", {})} - bones)
        if unknown:
            raise ValueError(f"없는 뼈 {', '.join(unknown)}. 뼈: {', '.join(sorted(bones))}")
        differ = int((rig2d.compose(rig, parts, rig2d.SETUP)[0] != base).any(-1).sum())
        if differ:
            raise ValueError(f"부위를 합친 그림이 {original.name}와 {differ}칸 다릅니다. move 대신 rows로 줄을 옮기세요.")
        mark_rig_parts(parts, base, touched)
    frames, filled, masks = [], [], []
    for i, p in enumerate(plan, 1):
        if "move" in p:
            frame, _, clipped = rig2d.compose(rig, parts, rig2d.sample({"keys": [{"t": 0, "move": p["move"]}]}, 0))
            if clipped:
                raise ValueError(f"{i}번: 캔버스 밖으로 {clipped}칸 나갑니다.")
            marked = frame[..., 3] == 254
            frame[marked, 3] = 255
            protected = marked | (touched & (base[..., 3] == 0) & (frame[..., 3] == 0))
        else:
            frame = base.copy()
            protected = touched.copy()
            for band in p.get("rows", []):
                move_rows(frame, protected, *band)
        filled.append(seam_fill(frame, base, protected, touched))
        frames.append(Image.fromarray(frame))
        masks.append(protected)
    frames, cleaned = clean_frames(folder, spec, frames, protected_cells=masks)
    for i, p in enumerate(plan):
        a = np.array(frames[i])
        out = a.copy()
        for old, new in p.get("recolor", {}).items():
            out[(a[..., 3] > 0) & np.all(a[..., :3] == tuple(bytes.fromhex(old[1:])), axis=-1), :3] = tuple(bytes.fromhex(new[1:]))
        frames[i] = Image.fromarray(out)
    if len({f.tobytes() for f in frames}) < 2:
        raise ValueError("모든 프레임이 같습니다. 움직일 부위나 줄을 적으세요.")
    durations = [p.get("ms", spec["durationMs"]) for p in plan]
    fresh_draft(folder, restart)
    paths = []
    for i, frame in enumerate(frames):
        frame.save(folder / f"frame-{i}.png")
        paths.append(folder / f"frame-{i}.png")
    write_json(folder / "import.json", {"version": 1, "hold": plan, "holdSha256": digest(path), "base": original.name,
                                        "seamFilled": filled, "durations": durations, "clean": cleaned})
    status(folder, "working", "등록 원본을 움직여 Aseprite 초안을 만드는 중입니다.")
    aseprite_io.build_animation(folder / "draft.aseprite", paths, spec["source"]["palette"], durations)
    status(folder, "working", "초안을 만들었습니다. partrig anim_* 도구로 손질한 뒤 review 하세요.")
    return {"base": original.name, "seamFilled": filled, "clean": summary(cleaned)}
