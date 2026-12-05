"""Shared finishing steps for items, props, materials and tilesets."""
import json
import sys
from pathlib import Path

from PIL import Image

import status
from aseprite_io import AsepriteError, retry_aseprite
from clean import darkest
from pixel import load_rgba, off_palette, outline_gaps
from touch import DARK, LIGHT, build, edits, export


def begin(d, kind, step, refusal):
    """Spec of a `kind` asset, its step started and `<step>/review/` made; refuses another kind with `refusal`."""
    d = Path(d)
    _, spec, _, _, _ = status.load(d)
    if spec.get("kind") != kind:
        raise status.Stop(refusal)
    status.start(d, step)
    (d / step / "review").mkdir(parents=True, exist_ok=True)
    return spec


def load_confirmed_picture(d):
    return load_rgba(Path(d) / "04-touch" / "base.png")


def final_picture(d, spec):
    """The confirmed 04 picture (read only), saved as `<char>.png`; returns it and the Aseprite file to write."""
    img = load_confirmed_picture(d)
    png, ase = Path(d) / f"{spec['char']}.png", Path(d) / f"{spec['char']}.aseprite"
    Image.fromarray(img).save(png)
    return img, png, ase


def confirmed_picture_check(checks, detail):
    return {"id": "confirmedPicture", "ok": all(c["ok"] for c in checks), "detail": detail}


def palette_check(colors, *images):
    bad = sum(off_palette(img, colors) for img in images)
    return {"id": "palette", "ok": bad == 0, "detail": f"팔레트 밖 색 {bad}개"}


def picture_checks(img, spec):
    """Palette, alpha and outline gaps of the final picture (the size check is the kind's own)."""
    colors = spec["criteria"]["palette"]["colors"]
    line = darkest(colors) if spec["criteria"]["outline"] == "darkest" else None
    gaps = len(outline_gaps(img, line)) if line else 0
    return [
        palette_check(colors, img),
        {"id": "alpha", "ok": bool(((img[..., 3] == 0) | (img[..., 3] == 255)).all()), "detail": "알파 0 또는 255"},
        {"id": "outlineGaps", "ok": gaps == 0, "detail": f"외곽선 빠진 곳 {gaps}칸"},
    ]


def roundtrip_aseprite(ase, img, colors):
    retry_aseprite(build, ase, img, colors)
    return retry_aseprite(export, ase)


def aseprite_check(ase, img, colors, outputs):
    """One-layer Aseprite file exported back to the same pixels; adds it to `outputs` when it is."""
    err, cause = None, {}
    try:
        flat = roundtrip_aseprite(ase, img, colors)
        if flat.shape != img.shape or edits(flat, img):
            raise OSError("Aseprite에서 내보낸 그림이 다릅니다.")
        outputs.append({"file": Path(ase).name, "label": "편집할 그림"})
    except OSError as e:
        if isinstance(e, AsepriteError):
            cause = {"cause": "tool"}
        print(str(e), file=sys.stderr)
        err = f"편집할 그림을 저장하지 못했습니다: {e}"
    return {"id": "aseprite", "ok": err is None, "detail": err or "한 레이어로 저장, 원본과 0px 차이", **cause}


def review_sheets(d, step, name, draw, label, outputs, scales=(1, 4)):
    """`<step>/review/<name>-<scale>x-<light|dark>.png` for each scale, drawn by `draw(scale, background)`."""
    for scale in scales:
        for shade, bg in (("light", LIGHT), ("dark", DARK)):
            file = f"{step}/review/{name}-{scale}x-{shade}.png"
            draw(scale, bg).save(Path(d) / file)
            outputs.append({"file": file, "label": f"{scale}배 · {'밝은' if shade == 'light' else '어두운'} 바탕{label}"})


def record_checks(d, step, state, checks, outputs=(), *, message=None, cause=None, work_png_hashes=None,
                  tile_transform_decision=None, input_hashes=None):
    status.write_json_atomic(Path(d) / step / "checks.json", checks)
    status.finish(d, step, state, outputs, checks=checks, message=message, cause=cause, work_png_hashes=work_png_hashes,
                  tile_transform_decision=tile_transform_decision, input_hashes=input_hashes)


def save_checks_and_finish(d, step, checks, outputs):
    """checks.json, the step's state (a failed picture check asks for the pixel picture again), and the exit code."""
    ok = all(c["ok"] for c in checks)
    tool_failed = any(c.get("cause") == "tool" for c in checks)
    picture_failed = any(not c["ok"] for c in checks if c["id"] in status.PICTURE_CHECKS)
    record_checks(d, step, "needs_review" if ok else "failed", checks, outputs, cause="tool" if tool_failed else None,
                  message=None if ok else "Aseprite 저장 또는 내보내기에 실패했습니다. 자세히에서 이유를 확인하세요." if tool_failed
                  else "그림 검사를 통과하지 못했습니다. 픽셀 그림을 다시 요청하세요." if picture_failed
                  else "마무리 검사를 통과하지 못했습니다. 자세히에서 이유를 확인하세요.")
    print(json.dumps({"checks": checks}, ensure_ascii=False, indent=1))
    return 0 if ok else 1
