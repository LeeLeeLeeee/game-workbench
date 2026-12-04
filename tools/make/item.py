"""05-item: save a final icon, grip point, single-layer Aseprite file and light/dark review sheets.

  python3 tools/make/item.py <asset_dir> [--grip X Y]

The agent chooses a held item's grip. An app fix carried by status.py in 05-item/grip.json takes priority.
The confirmed 04 picture is read only. Aseprite CLI is required for the final editable output.
"""
import argparse
import json
import math
import sys
from pathlib import Path

import status
from step_state import WEAPON_POSE_ANGLES
from item_preview import character_basis, grip_sheet, icon_length, save_held_review, shaft_width
from kinds.finalize import aseprite_check, begin, final_picture, picture_checks, review_sheets, save_checks_and_finish
from pixel import fits_check
from touch import sheet

STEP = "05-item"


def run(d, grip=None):
    d = Path(d)
    spec = begin(d, "item", STEP, "아이템 요청에서만 마무리할 수 있습니다.")
    settings, colors = spec["item"], spec["criteria"]["palette"]["colors"]
    size = settings["size"]
    carried = d / STEP / "grip.json"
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
    img, png, ase = final_picture(d, spec)
    status.write_json_atomic(d / "item.json", {"size": size, "grip": list(grip) if valid_grip and grip is not None else None})
    outputs = [{"file": png.name, "label": "아이콘"}, {"file": "item.json", "label": "아이템 정보"}]
    checks = [
        fits_check(img, size),
        *picture_checks(img, spec),
        {"id": "grip", "ok": valid_grip, "detail": "잡는 점을 저장함" if settings["held"] and valid_grip else "손에 들지 않음" if valid_grip else "--grip X Y로 잡는 점을 정하세요."},
    ]
    made_for = settings.get("madeFor")
    if made_for and grip is not None and valid_grip:
        angles = [math.radians(angle) for angle in WEAPON_POSE_ANGLES.values()]
        limit = (size - 1) / max(max(abs(math.cos(a)), abs(math.sin(a))) for a in angles)
        try:
            length = icon_length(img, grip)
            detail = f"무기 길이 {length:.1f}px · 자세 칸 한도 {limit:.1f}px"
            if length > limit:
                detail = f"세운 자세에서 무기 길이가 약 {limit:.1f}px을 넘어 칸에 들어가지 않습니다. 아이콘 크기를 키우거나 무기를 짧게 그리세요."
            checks.append({"id": "poseLength", "ok": 0 < length <= limit, "detail": detail})
            canvas, hand = character_basis(d, made_for)
            bounds = canvas.getchannel("A").getbbox() if canvas is not None else None
            height = bounds[3] - bounds[1] if bounds else None
            width = shaft_width(img, grip)
            height_label = f"{height}px" if height else "측정할 수 없음"
            ratio = f" ({length / height:.2f})" if height else ""
            width_label = f"약 {width}px" if width else "측정할 수 없음"
            checks.append({"id": "weaponScale", "ok": True,
                           "detail": f"캐릭터 키 {height_label} · 무기 길이 {length:.1f}px{ratio} · 자루 두께 {width_label}"})
            if hand:
                save_held_review(d, STEP, canvas, hand, img, grip, outputs)
        except ValueError as exc:
            checks.append({"id": "poseLength", "ok": False, "detail": str(exc)})
    checks.append(aseprite_check(ase, img, colors, outputs))
    review_sheets(d, STEP, "icon", lambda scale, bg: sheet([img], scale, bg), "", outputs)
    if settings["held"]:
        file = f"{STEP}/review/grip.png"
        grip_sheet(img, grip if valid_grip else None).save(d / file)
        outputs.append({"file": file, "label": "잡는 점 확인"})
    return save_checks_and_finish(d, STEP, checks, outputs)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("asset_dir", type=Path)
    ap.add_argument("--grip", nargs=2, type=int)
    args = ap.parse_args()
    sys.exit(run(args.asset_dir, args.grip))
