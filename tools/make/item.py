"""05-item: save a final icon, grip point, single-layer Aseprite file and light/dark review sheets.

  python3 tools/make/item.py <asset_dir> [--grip X Y]

The agent chooses a held item's grip. An app fix carried by status.py in 05-item/grip.json takes priority.
The confirmed 04 picture is read only. Aseprite CLI is required for the final editable output.
"""
import argparse
import json
import subprocess
import sys
from pathlib import Path

from PIL import Image

import status
from clean import darkest
from pixel import fits_check, load_rgba, off_palette, outline_gaps
from item_preview import grip_sheet
from touch import DARK, LIGHT, build, edits, export, sheet

STEP = "05-item"


def run(d, grip=None):
    d = Path(d)
    _, spec, _, _, _ = status.load(d)
    if spec.get("kind") != "item":
        raise status.Stop("아이템 요청에서만 마무리할 수 있습니다.")
    status.start(d, STEP)
    out = d / STEP
    (out / "review").mkdir(parents=True, exist_ok=True)
    settings, colors = spec["item"], spec["criteria"]["palette"]["colors"]
    size = settings["size"]
    carried = out / "grip.json"
    if carried.exists():
        fix = json.loads(carried.read_text(encoding="utf-8"))
        if fix.get("source") == "app":
            if grip is not None:
                print(f"앱에서 보낸 잡는 점 {fix['grip']}를 씁니다 (--grip 무시).", file=sys.stderr)
            grip = fix["grip"]
    if not settings["held"]:
        grip = None
    valid_grip = (not settings["held"] or isinstance(grip, (list, tuple)) and len(grip) == 2
                  and all(type(v) is int and 0 <= v < size for v in grip))
    img = load_rgba(d / "04-touch" / "base.png")
    png, ase = d / f"{spec['char']}.png", d / f"{spec['char']}.aseprite"
    Image.fromarray(img).save(png)
    status.write_json_atomic(d / "item.json", {"size": size, "grip": list(grip) if valid_grip and grip is not None else None})
    outputs = [{"file": png.name, "label": "아이콘"}, {"file": "item.json", "label": "아이템 정보"}]
    line = darkest(colors) if spec["criteria"]["outline"] == "darkest" else None
    bad, gaps = off_palette(img, colors), len(outline_gaps(img, line)) if line else 0
    checks = [
        fits_check(img, size),
        {"id": "palette", "ok": bad == 0, "detail": f"팔레트 밖 색 {bad}개"},
        {"id": "alpha", "ok": bool(((img[..., 3] == 0) | (img[..., 3] == 255)).all()), "detail": "알파 0 또는 255"},
        {"id": "outlineGaps", "ok": gaps == 0, "detail": f"외곽선 빠진 곳 {gaps}칸"},
        {"id": "grip", "ok": valid_grip, "detail": "잡는 점을 저장함" if settings["held"] and valid_grip else "손에 들지 않음" if valid_grip else "--grip X Y로 잡는 점을 정하세요."},
    ]
    err = None
    try:
        build(ase, img, colors)
        flat = export(ase)
        if flat.shape != img.shape or edits(flat, img):
            raise OSError("Aseprite에서 내보낸 그림이 다릅니다.")
        outputs.append({"file": ase.name, "label": "편집할 그림"})
    except (OSError, subprocess.SubprocessError) as e:
        print(str(e), file=sys.stderr)
        err = f"편집할 그림을 저장하지 못했습니다: {e}"
    checks.append({"id": "aseprite", "ok": err is None, "detail": err or "한 레이어로 저장, 원본과 0px 차이"})
    for scale in (1, 4):
        for name, bg in (("light", LIGHT), ("dark", DARK)):
            file = f"{STEP}/review/icon-{scale}x-{name}.png"
            sheet([img], scale, bg).save(d / file)
            outputs.append({"file": file, "label": f"{scale}배 · {'밝은' if name == 'light' else '어두운'} 바탕"})
    if settings["held"]:
        file = f"{STEP}/review/grip.png"
        grip_sheet(img, grip if valid_grip else None).save(d / file)
        outputs.append({"file": file, "label": "잡는 점 확인"})
    status.write_json_atomic(out / "checks.json", checks)
    ok = all(c["ok"] for c in checks)
    picture_failed = any(not c["ok"] for c in checks if c["id"] in status.PICTURE_CHECKS)
    status.finish(d, STEP, "needs_review" if ok else "failed", outputs, checks=checks,
                  message=None if ok else "그림 검사를 통과하지 못했습니다. 픽셀 그림을 다시 요청하세요." if picture_failed
                  else "마무리 검사를 통과하지 못했습니다. 자세히에서 이유를 확인하세요.")
    print(json.dumps({"checks": checks}, ensure_ascii=False, indent=1))
    return 0 if ok else 1


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("asset_dir", type=Path)
    ap.add_argument("--grip", nargs=2, type=int)
    args = ap.parse_args()
    sys.exit(run(args.asset_dir, args.grip))
