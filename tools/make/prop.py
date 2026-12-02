"""05-prop: export a grounded prop, anchor, collision box, Aseprite and tile-grid review sheets.

  python3 tools/make/prop.py <asset_dir> [--anchor X Y] [--collision X Y WIDTH HEIGHT]

The agent adjusts the box to the solid base. Only app-owned fields in 05-prop/placement.json take priority.
The confirmed 04 picture is read only. Coordinates are integer canvas edges, including the bottom/right edge.
"""
import argparse
import json
import sys
from pathlib import Path

import status
from kinds.finalize import aseprite_check, begin, final_picture, picture_checks, review_sheets, save_checks_and_finish
from pixel import prop_fits_check
from prop_geometry import default_light_at, default_placement, prop_light, valid_anchor, valid_collision, valid_light, valid_light_settings
from prop_preview import collision_hint, tile_sheet

STEP = "05-prop"


def run(d, anchor=None, collision=None):
    d = Path(d)
    spec = begin(d, "prop", STEP, "프롭 요청에서만 마무리할 수 있습니다.")
    settings, colors = spec["prop"], spec["criteria"]["palette"]["colors"]
    placement = default_placement(settings)
    if settings.get("exitFrame"):
        placement["exitFrame"] = True
    if anchor is not None:
        placement["anchor"] = list(anchor)
    if collision is not None:
        placement["collision"] = dict(zip(("x", "y", "width", "height"), collision))
    carried = d / STEP / "placement.json"
    light_at = None
    saved = {}
    if carried.exists():
        fix = json.loads(carried.read_text(encoding="utf-8"))
        source = fix.get("source", {})
        owned = {key: fix[key] for key in ("anchor", "collision", "light", "glow") if key in fix
                 and (source == "app" or isinstance(source, dict) and source.get(key) == "app")}
        light_at = owned.pop("light", None)
        if isinstance(source, dict) and source.get("savedLight") == "app" and "savedLight" in fix:
            saved = {"light": fix["savedLight"]}
        if "glow" in owned:
            glow = owned.pop("glow")
            if glow is not None and not valid_light_settings(glow, allow_custom_range=True):
                return save_checks_and_finish(d, STEP, [
                    {"id": "glow", "ok": False, "detail": "05-prop/placement.json의 빛 설정을 확인하세요."},
                ], [])
            if "light" not in saved:
                # The finishing screen changed the light; the request's setting no longer applies.
                settings = {**{k: v for k, v in settings.items() if k != "light"}, **({"light": glow} if glow is not None else {})}
        placement.update(owned)
        if owned or light_at is not None:
            print("앱에서 보낸 항목만 우선 적용합니다: " + ", ".join([*owned, *(["light"] if light_at is not None else []),
                                                         *(["glow"] if "glow" in fix else [])]), file=sys.stderr)
    point, box = placement["anchor"], placement["collision"]
    anchor_ok, collision_ok = valid_anchor(settings, point), valid_collision(settings, box)
    img, png, ase = final_picture(d, spec)
    if "light" in saved:
        if valid_light(saved["light"]):
            placement["light"] = saved["light"]
    elif "light" in settings:
        if light_at is None or not valid_anchor(settings, light_at):
            light_at = default_light_at(img)
        placement["light"] = prop_light(settings["light"], light_at)
    outputs = [{"file": png.name, "label": "프롭"}]
    if anchor_ok and collision_ok:
        status.write_json_atomic(d / "prop.json", placement)
        outputs.append({"file": "prop.json", "label": "프롭 정보"})
    else:
        (d / "prop.json").unlink(missing_ok=True)
    print(collision_hint(img, settings))
    checks = [
        prop_fits_check(img, settings),
        *picture_checks(img, spec),
        {"id": "anchor", "ok": anchor_ok, "detail": f"바닥 기준점 {point}" if anchor_ok else "기준점을 그림 안에 놓으세요."},
        {"id": "collision", "ok": collision_ok, "detail": "부딪히는 영역을 저장함" if collision_ok else "부딪히는 영역을 차지하는 칸 안에 놓으세요."},
    ]
    checks.append(aseprite_check(ase, img, colors, outputs))
    review_sheets(d, STEP, "placement", lambda scale, bg: tile_sheet(img, settings, point if anchor_ok else None, box if collision_ok else None, scale, bg),
                  " · 기준점과 영역", outputs)
    return save_checks_and_finish(d, STEP, checks, outputs)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("asset_dir", type=Path)
    ap.add_argument("--anchor", nargs=2, type=int)
    ap.add_argument("--collision", nargs=4, type=int, metavar=("X", "Y", "WIDTH", "HEIGHT"))
    args = ap.parse_args()
    sys.exit(run(args.asset_dir, args.anchor, args.collision))
