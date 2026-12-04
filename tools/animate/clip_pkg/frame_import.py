"""Fit, clean and import image frames and generate layout guides."""
import aseprite_io
import math
from pathlib import Path
from tempfile import TemporaryDirectory
from shutil import copyfile
from .dependencies import clean, figure_height, Image, ImageSequence, material, np, pixel, quality

from .request import digest, frame_duration, install_draft, made_spec, require_draft, status, write_json
from .scope import reject_restart, require_frames, source_record
from _common.animation_scope import target_frames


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
            durations = [frame_duration(spec, i) for i in range(count)]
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
    for patch-frames: replacing wrong cuts keeps the right ones and the touch-up (2026-11-18)."""
    reject_restart(spec, args.restart)
    only = sorted(set(args.only or []))
    if target_frames(spec) is not None and not only:
        raise ValueError("부분 수정 요청은 import --only와 --out으로 후보를 만드세요.")
    if not only:
        before = require_draft(folder, args.restart, "틀린 프레임만 바꾸려면 --only와 --out을, ")
    if any(not 1 <= n <= spec["frameCount"] for n in only):
        raise ValueError(f"--only는 1..{spec['frameCount']} 프레임 번호입니다.")
    require_frames(spec, only)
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
    if not raw.is_relative_to(folder):
        stored = folder / f"source-{digest(raw)}{raw.suffix.lower()}"
        if not stored.exists():
            copyfile(raw, stored)
        raw = stored
    record = {"version": 1, "raw": raw.relative_to(folder).as_posix(), "rawSha256": digest(raw), "columns": args.columns, "box": args.box,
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
    source = source_record(folder, raw, {"kind": "raw", "columns": args.columns, "box": args.box}) if args.columns else None
    provenance = {**record, "frameSources": {str(i): source for i in range(1, len(frames) + 1)}}
    with TemporaryDirectory(dir=folder) as tmp:
        stage = Path(tmp)
        paths = []
        for i, frame in enumerate(frames):
            file = stage / f"frame-{i}.png"
            frame.save(file)
            paths.append(file)
        status(folder, "working", "프레임을 Aseprite로 가져오는 중입니다.")
        candidate = stage / "draft.aseprite"
        aseprite_io.retry_aseprite(aseprite_io.build_animation, candidate, paths, spec["source"]["palette"], durations)
        install_draft(folder, candidate, before, provenance, archive=args.restart)
        for path in paths:
            path.replace(folder / path.name)
    status(folder, "working", "프레임을 가져왔습니다. partrig anim_* 도구로 손질한 뒤 review 하세요.")
    return {"fit": fitted or None, "clean": summary(cleaned)}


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


def clean_frames(folder, spec, frames, protected_cells=None):
    """03's automatic clean-up (tools/make/clean.py) on every imported frame (2026-11-21): dots, 2 px outline, specks,
    fragments, outer line gaps, with the make's outline rule and 꼭 남길 colours. Measured on the golem walk it took the
    2x2 outline clumps from 34 to 10 a frame, where the agent's touch-up had changed 9-11 cells. Never after touch-up."""
    make, made = made_spec(folder, spec["asset"])
    colors = spec["source"]["palette"]
    outline = made["criteria"]["outline"] if made else "darkest"
    keep = [tuple(bytes.fromhex(c[1:])) for _, c in quality.keep_colours(made["criteria"].get("mustKeep", []))] if made else []
    mats = material.load(make, made) if made else None
    out, counts = [], []
    for i, frame in enumerate(frames):
        a = np.array(frame.convert("RGBA"))
        mask = protected_cells[i] if protected_cells is not None else None
        b, n = clean.clean(a, colors, outline, mats, False, keep, protected_cells=mask)
        out.append(Image.fromarray(b))
        counts.append({"changedPx": int((a != b).any(-1).sum()), **n})
    return out, {"outline": outline, "frames": counts}
