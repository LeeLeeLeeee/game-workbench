"""05-prop: export a grounded prop, anchor, collision box, Aseprite and tile-grid review sheets.

  python3 tools/make/prop.py <asset_dir> [--anchor X Y] [--collision X Y WIDTH HEIGHT]

The agent adjusts the box to the solid base. Only app-owned fields in 05-prop/placement.json take priority.
The confirmed 04 picture is read only. Coordinates are integer canvas edges, including the bottom/right edge.
"""
import argparse
import json
import subprocess
import sys
from pathlib import Path

from PIL import Image

import status
from clean import darkest
from pixel import load_rgba, off_palette, outline_gaps, prop_fits_check
from prop_geometry import default_placement, valid_anchor, valid_collision
from prop_preview import collision_hint, tile_sheet
from touch import DARK, LIGHT, build, edits, export

STEP = "05-prop"


def run(d, anchor=None, collision=None):
    d = Path(d)
    _, spec, _, _, _ = status.load(d)
    if spec.get("kind") != "prop":
        raise status.Stop("프롭 요청에서만 마무리할 수 있습니다.")
    status.start(d, STEP)
    out = d / STEP
    (out / "review").mkdir(parents=True, exist_ok=True)
    settings, colors = spec["prop"], spec["criteria"]["palette"]["colors"]
    placement = default_placement(settings)
    if anchor is not None:
        placement["anchor"] = list(anchor)
    if collision is not None:
        placement["collision"] = dict(zip(("x", "y", "width", "height"), collision))
    carried = out / "placement.json"
    if carried.exists():
        fix = json.loads(carried.read_text(encoding="utf-8"))
        source = fix.get("source", {})
        owned = {key: fix[key] for key in ("anchor", "collision") if key in fix
                 and (source == "app" or isinstance(source, dict) and source.get(key) == "app")}
        placement.update(owned)
        if owned:
            print("앱에서 보낸 항목만 우선 적용합니다: " + ", ".join(owned), file=sys.stderr)
    point, box = placement["anchor"], placement["collision"]
    anchor_ok, collision_ok = valid_anchor(settings, point), valid_collision(settings, box)
    img = load_rgba(d / "04-touch" / "base.png")
    png, ase = d / f"{spec['char']}.png", d / f"{spec['char']}.aseprite"
    Image.fromarray(img).save(png)
    outputs = [{"file": png.name, "label": "프롭"}]
    if anchor_ok and collision_ok:
        status.write_json_atomic(d / "prop.json", placement)
        outputs.append({"file": "prop.json", "label": "프롭 정보"})
    else:
        (d / "prop.json").unlink(missing_ok=True)
    print(collision_hint(img, settings))
    line = darkest(colors) if spec["criteria"]["outline"] == "darkest" else None
    bad, gaps = off_palette(img, colors), len(outline_gaps(img, line)) if line else 0
    checks = [
        prop_fits_check(img, settings),
        {"id": "palette", "ok": bad == 0, "detail": f"팔레트 밖 색 {bad}개"},
        {"id": "alpha", "ok": bool(((img[..., 3] == 0) | (img[..., 3] == 255)).all()), "detail": "알파 0 또는 255"},
        {"id": "outlineGaps", "ok": gaps == 0, "detail": f"외곽선 빠진 곳 {gaps}칸"},
        {"id": "anchor", "ok": anchor_ok, "detail": f"바닥 기준점 {point}" if anchor_ok else "기준점을 그림 안에 놓으세요."},
        {"id": "collision", "ok": collision_ok, "detail": "부딪히는 영역을 저장함" if collision_ok else "부딪히는 영역을 차지하는 칸 안에 놓으세요."},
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
            file = f"{STEP}/review/placement-{scale}x-{name}.png"
            tile_sheet(img, settings, point if anchor_ok else None, box if collision_ok else None, scale, bg).save(d / file)
            outputs.append({"file": file, "label": f"{scale}배 · {'밝은' if name == 'light' else '어두운'} 바탕 · 기준점과 영역"})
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
    ap.add_argument("--anchor", nargs=2, type=int)
    ap.add_argument("--collision", nargs=4, type=int, metavar=("X", "Y", "WIDTH", "HEIGHT"))
    args = ap.parse_args()
    sys.exit(run(args.asset_dir, args.anchor, args.collision))
