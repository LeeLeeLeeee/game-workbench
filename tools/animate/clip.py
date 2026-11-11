"""Registered-asset animation: import reference frames, edit in Aseprite, export for app review."""
import argparse
import hashlib
import json
import math
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from PIL import Image, ImageSequence

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "make"))
import aseprite_io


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


def extract(raw, spec, columns=None, box=None, pixel_scale=1, resize=False):
    """Use one common canvas transform. Never fit individual opaque bounding boxes."""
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
            image = image.convert("RGBA")
            x, y, w, h = box or (0, 0, *image.size)
            rows = math.ceil(count / columns)
            if x < 0 or y < 0 or w <= 0 or h <= 0 or x+w > image.width or y+h > image.height or w % columns or h % rows:
                raise ValueError("자르기 영역이 원본 안에 있고 열·행 수로 정확히 나누어져야 합니다.")
            cw, ch = w // columns, h // rows
            frames = [image.crop((x+(i % columns)*cw, y+(i // columns)*ch,
                                  x+(i % columns+1)*cw, y+(i // columns+1)*ch)) for i in range(count)]
            durations = [spec["durationMs"]] * count
    if any(not 20 <= ms <= 60000 for ms in durations):
        raise ValueError("프레임 시간은 20..60000ms여야 합니다. Aseprite에서 타이밍을 조절하세요.")
    expected = (target[0]*pixel_scale, target[1]*pixel_scale)
    if not resize and any(frame.size != expected for frame in frames):
        raise ValueError(f"칸 크기가 {expected}와 다릅니다. 영역·격자를 고치거나 --resize로 공통 캔버스 축소를 명시하세요.")
    return [f.resize(target, Image.Resampling.NEAREST) for f in frames], durations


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
    draft = folder / "draft.aseprite"
    if draft.exists():
        raise ValueError("draft.aseprite가 이미 있습니다. 손질한 파일을 덮지 않습니다. 다시 요청으로 새 작업을 만드세요.")
    raw = args.raw.resolve()
    if not raw.is_file():
        raise ValueError("생성 원본 파일이 없습니다.")
    frames, durations = extract(raw, spec, args.columns, args.box, args.pixel_scale, args.resize)
    frames, report = normalize(frames, spec["source"]["palette"], args.alpha_threshold)
    paths = []
    for i, frame in enumerate(frames):
        file = folder / f"frame-{i}.png"
        frame.save(file)
        paths.append(file)
    write_json(folder / "import.json", {"version": 1, "raw": str(raw), "rawSha256": digest(raw),
        "columns": args.columns, "box": args.box, "pixelScale": args.pixel_scale, "resize": args.resize,
        "durations": durations, **report})
    status(folder, "working", "프레임을 Aseprite로 가져오는 중입니다.")
    aseprite_io.build_animation(draft, paths, spec["source"]["palette"], durations)
    status(folder, "working", "프레임을 가져왔습니다. Aseprite에서 손질한 뒤 review 하세요.")


def review(folder, spec, notes):
    note_file = notes if notes.is_absolute() else folder / notes
    text = note_file.read_text(encoding="utf-8").strip()
    if len(text) < 20:
        raise ValueError("실제 확인한 프레임·수정한 점·남은 한계를 20자 이상 기록하세요.")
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
    sheet.save(folder / "sheet.png")
    write_json(folder / "result.json", {"version": 1, "requestSha256": digest(folder / "request.json"),
        "pngSha256": digest(folder / "sheet.png"), "asepriteSha256": before,
        "durations": durations, "review": text})
    status(folder, "review", "앱에서 재생 검토 후 등록하세요.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    for command in ("start", "heartbeat", "fail", "import", "review"):
        p = sub.add_parser(command)
        p.add_argument("folder", type=Path)
        if command == "fail":
            p.add_argument("reason")
        if command == "review":
            p.add_argument("--notes", type=Path, required=True)
        if command == "import":
            p.add_argument("raw", type=Path)
            p.add_argument("--columns", type=int)
            p.add_argument("--box", type=int, nargs=4)
            p.add_argument("--pixel-scale", type=int, default=1, choices=range(1, 33))
            p.add_argument("--resize", action="store_true")
            p.add_argument("--alpha-threshold", type=int, default=128, choices=range(1, 256))
    args = parser.parse_args()
    folder = None
    try:
        folder, spec = load(args.folder)
        if args.command in ("start", "heartbeat"):
            status(folder, "working", "에이전트가 제작 중입니다.")
        elif args.command == "fail":
            status(folder, "failed", args.reason)
        elif args.command == "import":
            import_frames(folder, spec, args)
        else:
            review(folder, spec, args.notes)
        print(json.dumps({"ok": True, "command": args.command}, ensure_ascii=False))
    except (OSError, ValueError, KeyError, TypeError) as error:
        if folder:
            status(folder, "failed", str(error))
        print(json.dumps({"ok": False, "error": str(error)}, ensure_ascii=False))
        raise SystemExit(1)


if __name__ == "__main__":
    main()
