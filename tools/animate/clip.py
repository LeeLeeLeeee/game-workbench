"""Registered-asset animation: import reference frames, edit in Aseprite, export for app review."""
import argparse
import hashlib
import json
import math
import os
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

TOOLS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(TOOLS / "make"))
import aseprite_io  # standard library only until it is asked to build or export

try:
    import numpy as np
    from PIL import Image, ImageSequence

    import clean
    import material
    import pixel
    import quality
    from pixel import HEIGHT_TOL, darkest, figure_height
except ImportError as error:  # main() still records why in status.json: the 2026-11-20 golem walk died before it could
    np, IMPORT_ERROR = None, str(error)

LIMIT_MINUTES = 15


def digest(file):
    return hashlib.sha256(Path(file).read_bytes()).hexdigest()


def write_json(file, data):
    temp = file.with_suffix(".tmp")
    temp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    temp.replace(file)


def status(folder, state, message):
    write_json(folder / "status.json", {"version": 1, "state": state, "message": message,
               "updatedAt": datetime.now(timezone.utc).isoformat()})


def load(folder):
    folder = folder.resolve()
    spec = json.loads((folder / "request.json").read_text())
    if (folder / "published.json").exists() or (folder / "superseded.json").exists():
        raise ValueError("등록했거나 새 요청으로 대체한 작업입니다. 최신 요청을 사용하세요.")
    if spec.get("version") != 1 or spec.get("id") != folder.name:
        raise ValueError("request.json의 버전·ID가 작업 폴더와 다릅니다.")
    if not 2 <= spec["frameCount"] <= 16 or not spec["source"]["palette"]:
        raise ValueError("프레임 수 또는 팔레트가 잘못됐습니다.")
    return folder, spec


def cells(image, count, columns, box):
    """Evenly spaced cells over the box, in time order. The width need not divide exactly: generators miss the asked
    size (1774 px for 2048), so each cell's edges are rounded."""
    rows = math.ceil(count / columns)
    x, y, w, h = box or (0, 0, *image.size)
    if x < 0 or y < 0 or w <= 0 or h <= 0 or x+w > image.width or y+h > image.height:
        raise ValueError("자르기 영역이 원본 안에 있어야 합니다.")
    xs = [x + round(i * w / columns) for i in range(columns + 1)]
    ys = [y + round(j * h / rows) for j in range(rows + 1)]
    return [image.crop((xs[i % columns], ys[i // columns], xs[i % columns + 1], ys[i // columns + 1])) for i in range(count)]


def figure_box(a):
    """(top, bottom, left, right) of the opaque pixels, specks dropped; None when there are none."""
    ys, xs = np.nonzero(pixel.drop_specks(a)[..., 3] > 0)
    return (int(ys.min()), int(ys.max()), int(xs.min()), int(xs.max())) if len(ys) else None


def fit(frames, spec, reference, ground_each, threshold=128):
    """--fit (2026-11-18): one scale for every cell, the same across and down (never squashed): the reference's figure
    height over the cells' median figure height. Each cell shrinks whole with pixel.block_mode (the commonest colour of
    each block, so outlines do not double), keeping where the figure sits in its cell. Then one shift for the sheet:
    the lowest row of all cells on the reference's lowest row, the cells' median middle on the reference's middle.
    With ground_each every cell's own lowest row goes to the ground (feet that always touch it, when the generator
    drew the cells at different heights). Pixels fainter than `threshold` (a generator's glow around the figure) are
    dropped first: counted as the body they made the scale too big and the frames a third too small (2026-11-18 golem
    idle: height 42-44 for 64)."""
    w, h = spec["frameWidth"], spec["frameHeight"]
    ref = np.array(reference.convert("RGBA"))
    ref_box, ref_h = figure_box(ref), figure_height(ref)
    if ref_box is None or not ref_h:
        raise ValueError("reference.png에 그림이 없습니다.")
    arrays = [np.array(f.convert("RGBA")) for f in frames]
    for a in arrays:
        a[a[..., 3] < threshold] = 0
    heights = [figure_height(a) for a in arrays]
    if not all(heights):
        raise ValueError("그림이 없는 칸이 있습니다. --columns와 원본을 확인하세요.")
    step = float(np.median(heights)) / ref_h  # source pixels per game pixel, across and down alike
    if step < 1:
        raise ValueError("생성 그림이 기준보다 작습니다. 더 크게 다시 받으세요.")
    small = [pixel.block_mode(a, step, 0, step, 0)[0] for a in arrays]
    boxes = [figure_box(a) for a in small]
    if any(b is None for b in boxes):
        raise ValueError("줄이고 나니 그림이 사라진 칸이 있습니다. 원본을 확인하세요.")
    dys = [ref_box[1] - b[1] for b in boxes] if ground_each else [ref_box[1] - max(b[1] for b in boxes)] * len(boxes)
    dx = round((ref_box[2] + ref_box[3]) / 2 - float(np.median([(b[2] + b[3]) / 2 for b in boxes])))
    out, clipped = [], 0
    for a, dy in zip(small, dys):
        canvas = np.zeros((h, w, 4), np.uint8)
        sh, sw = a.shape[:2]
        x0, y0, x1, y1 = max(0, dx), max(0, dy), min(w, dx + sw), min(h, dy + sh)
        if x1 > x0 and y1 > y0:
            canvas[y0:y1, x0:x1] = a[y0-dy:y1-dy, x0-dx:x1-dx]
        clipped += int((a[..., 3] > 0).sum() - (canvas[..., 3] > 0).sum())
        out.append(Image.fromarray(canvas))
    report = {"step": round(step, 3), "dx": dx, "dy": dys, "groundEach": ground_each, "clippedPx": clipped,
              "referenceHeight": ref_h, "heights": [figure_height(np.array(f)) for f in out]}
    return out, report


def extract(raw, spec, columns=None, box=None, pixel_scale=1, resize=False, fit_to=None, ground_each=False, threshold=128):
    """Use one common canvas transform. Never fit individual opaque bounding boxes."""
    report = {}
    with Image.open(raw) as image:
        count = spec["frameCount"]
        target = (spec["frameWidth"], spec["frameHeight"])
        if image.format == "GIF":
            if columns or box:
                raise ValueError("GIF에는 --columns/--box를 사용하지 않습니다.")
            # Pillow applies disposal/composition as the sequence is sought.
            frames, durations = [], []
            for frame in ImageSequence.Iterator(image):
                frames.append(frame.convert("RGBA").copy())
                durations.append(int(frame.info.get("duration", spec["durationMs"])))
            if len(frames) != count:
                raise ValueError(f"GIF {len(frames)}프레임, 요청 {count}프레임. 요청 또는 원본을 수정하세요.")
        else:
            if image.format != "PNG" or not columns or not 1 <= columns <= count:
                raise ValueError("PNG는 --columns 1..프레임 수를 명시하세요.")
            frames = cells(image.convert("RGBA"), count, columns, box)
            durations = [spec["durationMs"]] * count
    if any(not 20 <= ms <= 60000 for ms in durations):
        raise ValueError("프레임 시간은 20..60000ms여야 합니다. 손질에서 타이밍을 조절하세요.")
    if fit_to is not None:
        frames, report = fit(frames, spec, fit_to, ground_each, threshold)
        return frames, durations, report
    expected = (target[0]*pixel_scale, target[1]*pixel_scale)
    if not resize and any(frame.size != expected for frame in frames):
        raise ValueError(f"칸 크기가 {expected}와 다릅니다. --fit으로 같은 배율 맞춤을 쓰세요.")
    if resize:
        for frame in frames:
            fx, fy = frame.width / target[0], frame.height / target[1]
            if abs(fx - fy) / max(fx, fy) > 0.03:
                raise ValueError(f"가로 {fx:.2f}배, 세로 {fy:.2f}배로 달라 그림이 찌그러집니다. --fit으로 같은 배율 맞춤을 쓰세요.")
    return [f.resize(target, Image.Resampling.NEAREST) for f in frames], durations, report


def normalize(frames, palette, threshold):
    colors = np.array([tuple(bytes.fromhex(c.lstrip("#"))) for c in palette], dtype=np.int32)
    output, changed, semi = [], 0, 0
    for frame in frames:
        pixels = np.array(frame.convert("RGBA"))
        semi += int(((pixels[..., 3] > 0) & (pixels[..., 3] < 255)).sum())
        opaque = pixels[..., 3] >= threshold
        rgb = pixels[..., :3][opaque].astype(np.int32)
        if not len(rgb) or opaque.all():
            raise ValueError("빈 프레임 또는 불투명 배경입니다. 원본 배경을 제거하거나 Aseprite에서 수정한 PNG를 가져오세요.")
        # Bound memory for larger canvases and 256-color palettes.
        for start in range(0, len(rgb), 4096):
            part = rgb[start:start+4096]
            nearest = colors[((part[:, None, :] - colors[None, :, :]) ** 2).sum(axis=2).argmin(axis=1)]
            changed += int((nearest != part).any(axis=1).sum())
            rgb[start:start+4096] = nearest
        pixels[:] = 0
        pixels[..., :3][opaque] = rgb.astype(np.uint8)
        pixels[..., 3][opaque] = 255
        output.append(Image.fromarray(pixels))
    return output, {"mappedPixels": changed, "thresholdedPixels": semi, "alphaThreshold": threshold}


def import_frames(folder, spec, args):
    """Frames from a generated sheet into draft.aseprite; with --only, just those frames into --out (draft untouched)
    for anim_copy: replacing wrong cuts keeps the right ones and the touch-up (2026-11-18)."""
    draft = folder / "draft.aseprite"
    only = sorted(set(args.only or []))
    if not only:
        fresh_draft(folder, args.restart, "틀린 프레임만 바꾸려면 --only와 --out을, ")
    if any(not 1 <= n <= spec["frameCount"] for n in only):
        raise ValueError(f"--only는 1..{spec['frameCount']} 프레임 번호입니다.")
    # A bare name is the work folder's raw-vN.png; a run that passed it from the repository root got "no file" (2026-11-18).
    raw = args.raw if args.raw.is_absolute() or not (folder / args.raw).is_file() else folder / args.raw
    raw = raw.resolve()
    if not raw.is_file():
        raise ValueError("생성 원본 파일이 없습니다.")
    reference = Image.open(folder / "reference.png") if args.fit else None
    frames, durations, fitted = extract(raw, spec, args.columns, args.box, args.pixel_scale, args.resize, reference, args.ground,
                                        args.alpha_threshold)
    frames, report = normalize(frames, spec["source"]["palette"], args.alpha_threshold)
    cleaned = None
    if not args.no_clean:
        frames, cleaned = clean_frames(folder, spec, frames)
    record = {"version": 1, "raw": str(raw), "rawSha256": digest(raw), "columns": args.columns, "box": args.box,
              "pixelScale": args.pixel_scale, "resize": args.resize, "fit": fitted or None, "durations": durations, **report,
              "clean": cleaned}
    if only:
        if not args.out or not all(c.isalnum() or c in "-_" for c in args.out):
            raise ValueError("--only에는 작업 폴더 안의 새 폴더 이름 --out(영문·숫자·-·_)이 필요합니다.")
        out = folder / args.out
        out.mkdir(exist_ok=True)
        for n in only:
            frames[n - 1].save(out / f"frame-{n}.png")
        write_json(out / "import.json", {**record, "only": only})
        return {"frames": [f"{args.out}/frame-{n}.png" for n in only], "fit": fitted or None, "clean": summary(cleaned)}
    paths = []
    for i, frame in enumerate(frames):
        file = folder / f"frame-{i}.png"
        frame.save(file)
        paths.append(file)
    write_json(folder / "import.json", record)
    status(folder, "working", "프레임을 Aseprite로 가져오는 중입니다.")
    aseprite_io.build_animation(draft, paths, spec["source"]["palette"], durations)
    status(folder, "working", "프레임을 가져왔습니다. partrig anim_* 도구로 손질한 뒤 review 하세요.")
    return {"fit": fitted or None, "clean": summary(cleaned)}


def fresh_draft(folder, restart, hint=""):
    """draft.aseprite is made once: hand edits are never overwritten."""
    draft = folder / "draft.aseprite"
    if draft.exists() and restart:
        # A retry whose pose changes starts a new draft from a new image; the inherited one (and partrig's history of
        # it, which anim_undo would otherwise put back) is kept beside it (2026-11-18).
        n = 1
        while (folder / f"draft-previous-{n}.aseprite").exists():
            n += 1
        draft.replace(folder / f"draft-previous-{n}.aseprite")
        if (folder / ".partrig-anim").exists():
            (folder / ".partrig-anim").replace(folder / f".partrig-anim-previous-{n}")
    if draft.exists():
        raise ValueError(f"draft.aseprite가 이미 있습니다. 손질한 파일을 덮지 않습니다. {hint}"
                         "자세가 바뀌는 수정 요청이면 --restart를 쓰세요.")


def branch(spec):
    """Which way to make the motion (2026-11-21, E1 accepted): a two- or four-legged idle moves the registered
    original's own cells (hold); the others draw new poses (draw). The agent may take the other one and writes why in
    plan.md."""
    if spec["motion"] == "idle" and spec.get("body") in ("biped", "quadruped"):
        return {"branch": "hold", "why": "두 발·네 발 대기: 등록 원본의 부위나 줄을 1~3칸 옮겨 만듭니다(clip.py hold)."}
    return {"branch": "draw", "why": "새 자세를 그립니다(자세 → 생성 → 가져오기)."}


def seam_fill(frame, base):
    """Cells a move opened inside the figure (opaque above and below, or left and right) take the original's colour.
    Outside the figure nothing comes back, so lowering a part leaves no copy of its old edge behind."""
    on = frame[..., 3] > 0
    acc = np.logical_or.accumulate
    above, below = acc(on, axis=0), acc(on[::-1], axis=0)[::-1]
    left, right = acc(on, axis=1), acc(on[:, ::-1], axis=1)[:, ::-1]
    gap = ~on & (base[..., 3] > 0) & ((above & below) | (left & right))
    frame[gap] = base[gap]
    return int(gap.sum())


def move_rows(frame, top, bottom, dy):
    """Rows top..bottom moved by dy; their opaque cells land over what is there."""
    band = frame[top:bottom + 1].copy()
    frame[top:bottom + 1] = 0
    h = frame.shape[0]
    for y, row in enumerate(band, top + dy):
        if 0 <= y < h:
            frame[y][row[..., 3] > 0] = row[row[..., 3] > 0]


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
    original = registered_original(folder, spec["asset"]) or folder / "reference.png"
    base = np.array(Image.open(original).convert("RGBA"))
    if base.shape[:2] != (h, w):
        raise ValueError(f"{original.name} 크기가 요청 캔버스 {w}×{h}와 다릅니다.")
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
    frames, filled = [], []
    for i, p in enumerate(plan, 1):
        if "move" in p:
            frame, _, clipped = rig2d.compose(rig, parts, rig2d.sample({"keys": [{"t": 0, "move": p["move"]}]}, 0))
            if clipped:
                raise ValueError(f"{i}번: 캔버스 밖으로 {clipped}칸 나갑니다.")
        else:
            frame = base.copy()
            for band in p.get("rows", []):
                move_rows(frame, *band)
        filled.append(seam_fill(frame, base))
        frames.append(Image.fromarray(frame))
    frames, cleaned = clean_frames(folder, spec, frames)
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


def summary(cleaned):
    """Cells the automatic clean-up changed per frame, for the command's output (import.json keeps every count)."""
    return {"changedPx": [f["changedPx"] for f in cleaned["frames"]]} if cleaned else None


def guide(folder, spec, columns, cell, use_poses):
    """guide.png (2026-11-18): the sheet the generator should fill, attached as a second reference. columns × rows cells
    of `cell` px on white; in each, the reference as a light grey silhouette at the size the frames need, or the
    posed parts (pose/pose-<n>.png, full colour) where clip.py pose made one."""
    count, w, h = spec["frameCount"], spec["frameWidth"], spec["frameHeight"]
    if not 1 <= columns <= count:
        raise ValueError("--columns는 1..프레임 수입니다.")
    rows = math.ceil(count / columns)
    k = max(1, cell // max(w, h))
    ref = np.array(Image.open(folder / "reference.png").convert("RGBA"))
    grey = np.zeros_like(ref)
    grey[ref[..., 3] > 0] = (200, 200, 205, 255)
    sheet = Image.new("RGBA", (columns * cell, rows * cell), (255, 255, 255, 255))
    posed = []
    for i in range(count):
        pose = folder / "pose" / f"pose-{i + 1}.png"
        if use_poses and pose.is_file():
            img = Image.open(pose).convert("RGBA")
            posed.append(i + 1)
        else:
            img = Image.fromarray(grey)
        big = img.resize((w * k, h * k), Image.Resampling.NEAREST)
        sheet.alpha_composite(big, ((i % columns) * cell + (cell - w * k) // 2, (i // columns) * cell + (cell - h * k) // 2))
    sheet.save(folder / "guide.png")
    return {"guide": "guide.png", "size": list(sheet.size), "cell": cell, "scale": k, "posed": posed}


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
        key = {k: p[k] for k in ("rot", "world", "move", "ik", "attach", "order") if k in p}
        body, fx, clipped = rig2d.compose(rig, parts, rig2d.sample({"keys": [{"t": 0, **key}]}, 0))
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


def made_spec(folder, asset):
    """(make folder, spec.json) of the make that became this asset (<make dir>/<char>/registered.json), (None, None)
    for other assets."""
    for rec in folder.parents[2].glob("*/registered.json"):
        if json.loads(rec.read_text(encoding="utf-8")).get("asset") == asset:
            return rec.parent, json.loads((rec.parent / "spec.json").read_text(encoding="utf-8"))
    return None, None


def registered_original(folder, asset):
    """The asset's confirmed picture (<game>/assets/<kind>/<asset>/기준그림.png), None when it has none."""
    return next((folder.parents[4] / "assets").glob(f"*/{asset}/기준그림.png"), None)


def clean_frames(folder, spec, frames):
    """03's automatic clean-up (tools/make/clean.py) on every imported frame (2026-11-21): dots, 2 px outline, specks,
    fragments, outer line gaps, with the make's outline rule and 꼭 남길 colours. Measured on the golem walk it took the
    2x2 outline clumps from 34 to 10 a frame, where the agent's touch-up had changed 9-11 cells. Never after touch-up."""
    make, made = made_spec(folder, spec["asset"])
    colors = spec["source"]["palette"]
    outline = made["criteria"]["outline"] if made else "darkest"
    keep = [tuple(bytes.fromhex(c[1:])) for _, c in quality.keep_colours(made["criteria"].get("mustKeep", []))] if made else []
    mats = material.load(make, made) if made else None
    out, counts = [], []
    for frame in frames:
        a = np.array(frame.convert("RGBA"))
        b, n = clean.clean(a, colors, outline, mats, False, keep)
        out.append(Image.fromarray(b))
        counts.append({"changedPx": int((a != b).any(-1).sum()), **n})
    return out, {"outline": outline, "frames": counts}


def frame_quality(folder, spec, images):
    """Each frame against the asset's registered original (reference.png when it has none), warnings only
    (tools/make/quality.py): more 2x2 outline clumps or stray pixels than the base is 손질 대상; a mustKeep colour below
    half its base cells is to look at. The standing height is against reference.png, the pose the motion starts from:
    a draft picked as reference no longer lowers the bar (2026-11-21, golem walk: 49 clumps passed as the base). The
    outline is the darkest colour the request uses."""
    line = darkest(spec["source"]["palette"])
    _, made = made_spec(folder, spec["asset"])
    keep = quality.keep_colours(made["criteria"]["mustKeep"]) if made else []
    original = registered_original(folder, spec["asset"])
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


def motion_warnings(spec, images, base_box, base_px, reference, held=False):
    """Numbers against reference.png that point at frames to look at (2026-11-18), never a block: width and painted
    cells far off, the lowest row off the ground, half a loop later the same picture (a step not alternated), and a
    loop's last→first change much bigger than the others. Frame 0 = the whole motion. A draft made by hold is the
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
    nudged = [] if held else [i for i, a in enumerate(arrays, 1) if reference_nudged(a, reference)]
    if nudged:
        out.append({"frame": 0, "text": f"{', '.join(map(str, nudged))}번이 기준 그림을 몇 칸 옮긴 것과 거의 같습니다: "
                                        "새로 그린 동작이 아닙니다"})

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


def started(folder, spec):
    """When this run began: `clip.py start` writes run.json. Requests from before it count from saving the request,
    which put a failed first run and the user's wait into the 15 minutes (2026-11-20 golem walk: 5 minutes of work
    ended as "15분 한도")."""
    run = folder / "run.json"
    at = json.loads(run.read_text(encoding="utf-8")).get("startedAt") if run.is_file() else spec.get("createdAt")
    return datetime.fromisoformat(at.replace("Z", "+00:00")) if at else None


def elapsed(folder, spec):
    """{minutes, left} of this run's LIMIT_MINUTES, None before it has a start."""
    since = started(folder, spec)
    if since is None:
        return None
    minutes = round((datetime.now(timezone.utc) - since).total_seconds() / 60)
    return {"minutes": minutes, "left": max(0, LIMIT_MINUTES - minutes)}


def start(folder, spec):
    """The run's clock, the branch to take, and what it needs, checked before any work: Aseprite by a real round trip in
    the folder, and the partrig server the anim_* tools come from (it needs the same packages). Raises OSError with the
    fix."""
    write_json(folder / "run.json", {"version": 1, "startedAt": datetime.now(timezone.utc).isoformat()})
    aseprite = aseprite_io.check(folder)
    env = {**os.environ, "PYTHONPATH": str(TOOLS / "partrig"), "PYTHONDONTWRITEBYTECODE": "1"}
    probe = subprocess.run([sys.executable, "-c", "import partrig.mcp"], env=env, capture_output=True, text=True, timeout=60)
    if probe.returncode:
        last = (probe.stderr.strip().splitlines() or ["알 수 없는 오류"])[-1]
        raise OSError(f"partrig 서버를 불러오지 못해 anim_* 손질을 쓸 수 없습니다: {last}")
    return {"limitMinutes": LIMIT_MINUTES, "aseprite": aseprite["route"], "partrig": "ok",
            "rig": (folder / "rig" / "rig.json").is_file(), **branch(spec)}


def metrics(folder, spec):
    """How long and how much (2026-11-18): minutes since this run started, image generations (raw-v<n>.png), and the
    partrig anim_* edits from .partrig-anim/log.jsonl."""
    created = started(folder, spec)
    raws = [f for f in folder.glob("raw-v*.png") if f.stem[5:].isdigit()]
    edits = touched = undos = 0
    log = folder / ".partrig-anim" / "log.jsonl"
    for line in (log.read_text(encoding="utf-8").splitlines() if log.is_file() else []):
        try:
            rec = json.loads(line)
        except ValueError:
            continue
        if rec.get("tool") == "anim_undo":
            undos += 1
        elif isinstance(rec.get("changed"), list):
            edits += 1
            touched += sum(int(c.get("px", 0)) for c in rec["changed"] if isinstance(c, dict))
    fitted = None
    record = folder / "import.json"
    if record.is_file():
        fitted = (json.loads(record.read_text(encoding="utf-8")).get("fit") or {}).get("step")
    return {"minutes": round((datetime.now(timezone.utc) - created).total_seconds() / 60) if created else None, "generations": len(raws),
            "edits": edits, "touchedPx": touched, "undos": undos, "importStep": fitted}


def review(folder, spec, notes, verdict, open_items):
    note_file = notes if notes.is_absolute() else folder / notes
    text = note_file.read_text(encoding="utf-8").strip()
    if len(text) < 20:
        raise ValueError("실제 확인한 프레임·수정한 점·남은 한계를 20자 이상 기록하세요.")
    open_items = [t.strip() for t in open_items or [] if t.strip()]
    if verdict == "draft" and not open_items:
        raise ValueError("초안(--verdict draft)이면 남은 문제를 --open \"3번: …\"으로 하나 이상 적으세요.")
    draft = folder / "draft.aseprite"
    before = digest(draft)
    sheet, data = aseprite_io.export_animation(draft)
    if digest(draft) != before:
        raise ValueError("내보내는 동안 Aseprite가 바뀌었습니다. 저장 후 다시 review 하세요.")
    frames = data.get("frames", [])
    count, w, h = spec["frameCount"], spec["frameWidth"], spec["frameHeight"]
    if len(frames) != count or sheet.size != (w*count, h):
        raise ValueError("Aseprite의 프레임 수·캔버스가 요청과 다릅니다.")
    durations, images = [], []
    for i, frame in enumerate(frames):
        rect = frame["frame"]
        ms = frame["duration"]
        if rect != {"x": i*w, "y": 0, "w": w, "h": h} or frame.get("trimmed") or frame.get("rotated"):
            raise ValueError("가로 시트의 공통 캔버스 좌표가 아닙니다. 자르기·회전을 해제하세요.")
        if not isinstance(ms, int) or not 20 <= ms <= 60000:
            raise ValueError("프레임 시간 범위 오류입니다.")
        durations.append(ms)
        images.append(sheet.crop((i*w, 0, (i+1)*w, h)))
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
    held = made.is_file() and "hold" in json.loads(made.read_text(encoding="utf-8"))
    warnings += motion_warnings(spec, images, figure_box(ref), int((ref[..., 3] > 0).sum()), ref, held)
    measured = metrics(folder, spec)
    sheet.save(folder / "sheet.png")
    write_json(folder / "result.json", {"version": 1, "requestSha256": digest(folder / "request.json"),
        "pngSha256": digest(folder / "sheet.png"), "asepriteSha256": before,
        "durations": durations, "review": text, "verdict": verdict, "open": open_items,
        "warnings": warnings, "metrics": measured, "frameQuality": frames})
    status(folder, "review", "앱에서 재생 검토 후 등록하세요." if verdict == "ready"
           else f"초안입니다: 남은 문제 {len(open_items)}개. 앱에서 보고 다시 요청하거나 등록하세요.")
    return {"verdict": verdict, "warnings": warnings, "metrics": measured}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    for command in ("start", "heartbeat", "fail", "import", "hold", "review", "guide", "pose"):
        p = sub.add_parser(command)
        p.add_argument("folder", type=Path)
        if command == "fail":
            p.add_argument("reason")
        if command == "review":
            p.add_argument("--notes", type=Path, required=True)
            p.add_argument("--verdict", choices=("ready", "draft"), required=True)
            p.add_argument("--open", action="append", default=[], help="남은 문제 한 줄(프레임 번호 포함), 여러 번")
        if command == "import":
            p.add_argument("raw", type=Path)
            p.add_argument("--columns", type=int)
            p.add_argument("--box", type=int, nargs=4)
            p.add_argument("--pixel-scale", type=int, default=1, choices=range(1, 33))
            p.add_argument("--resize", action="store_true")
            p.add_argument("--fit", action="store_true", help="같은 배율로 줄이고 바닥·가운데를 기준 그림에 맞춤")
            p.add_argument("--ground", action="store_true", help="--fit에서 칸마다 가장 낮은 칸을 바닥에")
            p.add_argument("--only", type=int, nargs="+", help="이 프레임만(1부터) --out 폴더로, draft는 그대로")
            p.add_argument("--out")
            p.add_argument("--restart", action="store_true", help="수정 요청에서 이어받은 draft를 draft-previous-N으로 두고 새로 가져옴")
            p.add_argument("--alpha-threshold", type=int, default=128, choices=range(1, 256))
            p.add_argument("--no-clean", action="store_true", help="03 자동 정리를 하지 않음(이미 손질한 PNG를 가져올 때)")
        if command == "hold":
            p.add_argument("plan", type=Path, help="hold.json (작업 폴더 기준)")
            p.add_argument("--restart", action="store_true", help="수정 요청에서 이어받은 draft를 draft-previous-N으로 두고 새로 만듦")
        if command == "guide":
            p.add_argument("--columns", type=int, required=True)
            p.add_argument("--cell", type=int, default=512)
            p.add_argument("--poses", action="store_true", help="pose/pose-<n>.png가 있는 칸은 그 자세로")
        if command == "pose":
            p.add_argument("poses", nargs="?", help="poses.json (작업 폴더 기준)")
            p.add_argument("--list", action="store_true")
    args = parser.parse_args()
    folder, extra = None, {}
    try:
        folder, spec = load(args.folder)
        if np is None and args.command != "fail":
            missing = ", ".join(aseprite_io.missing_packages()) or IMPORT_ERROR
            raise OSError(f"이 python3({sys.executable})로 제작 도구를 불러오지 못했습니다: {missing}. 터미널에서 "
                          "python3 -m pip install -r tools/make/requirements.txt 로 설치한 뒤 앱에서 다시 실행하세요.")
        if args.command == "start":
            extra = start(folder, spec)
            status(folder, "working", "에이전트가 제작 중입니다.")
        elif args.command == "heartbeat":
            status(folder, "working", "에이전트가 제작 중입니다.")
            extra = elapsed(folder, spec) or {}
        elif args.command == "fail":
            status(folder, "failed", args.reason)
        elif args.command == "import":
            extra = import_frames(folder, spec, args)
        elif args.command == "hold":
            extra = hold(folder, spec, args.plan, args.restart)
        elif args.command == "guide":
            extra = guide(folder, spec, args.columns, args.cell, args.poses)
        elif args.command == "pose":
            if not args.list and not args.poses:
                raise ValueError("pose에는 poses.json이나 --list가 필요합니다.")
            extra = pose(folder, spec, args.poses, args.list)
        else:
            extra = review(folder, spec, args.notes, args.verdict, args.open)
        print(json.dumps({"ok": True, "command": args.command, **extra}, ensure_ascii=False))
    except (OSError, ValueError, KeyError, TypeError, subprocess.TimeoutExpired) as error:
        # A guide, a pose, a hold plan or a replacement frame that fails leaves the job as it was: the agent tries again.
        if folder and args.command not in ("guide", "pose", "hold") and not getattr(args, "only", None):
            status(folder, "failed", str(error))
        print(json.dumps({"ok": False, "error": str(error)}, ensure_ascii=False))
        raise SystemExit(1)


if __name__ == "__main__":
    main()
