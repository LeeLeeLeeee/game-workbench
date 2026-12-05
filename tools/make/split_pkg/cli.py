"""Run the joint and part stages."""
import argparse
import json
import sys
from pathlib import Path

import material
import rig2d
import status
from _common.files import replace_bytes
from _common.vlm_review import LOOK_MODELS
from pixel import darkest, load_rgba

from .flex_review import review_parts
from .geometry import fitted, joint_points, on_canvas, read
from .hidden_fill import DRAW_MATCH, DRAW_MIN, complete, draw_inputs, limbs, take_drawn
from .joints import joint_checks, joints_image, propose
from .moves import stage_moves
from .prepare_review import prepare_review
from .segment import cut


def propose_joints(d, out, spec, sent, line):
    if (out / "fit.json").exists():
        print(f"{out / 'fit.json'} already exists: left as it is")
        return 0
    out.mkdir(parents=True, exist_ok=True)
    fit = propose(load_rgba(d / "04-touch" / "base.png"), sent, line, material.load(d, spec))
    replace_bytes(out / "fit.json", (json.dumps(fit, indent=1) + "\n").encode("utf-8"))
    print(out / "fit.json")
    return 0


def review_joints(d, out, spec, sent, skeleton, line, joints):
    (out / "review").mkdir(parents=True, exist_ok=True)
    base = load_rgba(d / "04-touch" / "base.png")
    joints_image(base, skeleton, 8, grid=True).save(out / "review" / "joints-8x.png")
    made = [out / "review" / "joints-8x.png"]
    if isinstance(joints, str):
        zoom = joints_image(base, skeleton, 16, grid=True, only=joints)
        if zoom is None:
            sys.exit(f"--joints {joints}: 이 이름으로 시작하는 뼈가 없습니다")
        zoom.save(out / "review" / f"joints-{joints}-16x.png")
        made.append(out / "review" / f"joints-{joints}-16x.png")
    checks = joint_checks(base, skeleton, sent, line, material.load(d, spec))
    status.write_json_atomic(out / "checks.json", checks)
    print(json.dumps({"checks": checks, "images": [str(f) for f in made]}, ensure_ascii=False, indent=1))
    return 0


def draw_hidden(d, out, spec, rig, slots, images, base, draw):
    names0 = [s["part"] for s in slots]
    only = None if draw.isdigit() else draw.split(",")
    if only and set(only) - set(names0):
        sys.exit(f"--draw-hidden: 없는 부위 {', '.join(sorted(set(only) - set(names0)))}")
    made = draw_inputs(out, rig, slots, images, base, spec["criteria"].get("description") or spec["char"],
                       int(draw) if only is None else 1, only)
    print(json.dumps({"draw": made, "next": [f'tools/make/gen.sh "{d}" 06-parts/draw/{m["name"]} "{out}/draw/{m["name"]}.in.png" "{out}/draw/whole.png"'
                                             for m in made]}, ensure_ascii=False, indent=1))
    return 0


def import_hidden(out, rig, slots, images, take, line):
    taken = take_drawn(out, rig, slots, images, take, line)
    print(json.dumps({"take": taken}, ensure_ascii=False))
    if not taken["ok"]:
        print(f"{take}: 보이는 칸이 {taken['match']:.0%}만 원래와 같아(기준 {DRAW_MATCH:.0%}) 쓰지 않았습니다. 다시 그리거나 지금 채움을 둡니다.", file=sys.stderr)
        return False
    return True


def run(d, recut=False, joints=False, proposal=False, fill=False, by=None, draw=None, take=None, moves=None, staging=None, prepare=False, move_mode="selected"):
    d = Path(d)
    try:
        _, spec, sent, progress, _ = status.load(d)
    except status.Stop as e:
        sys.exit(str(e))
    if "05-joints" not in progress["steps"]:
        sys.exit("부위 없이 요청한 캐릭터라 관절과 부위 단계가 없습니다. 픽셀 그림을 확정하면 끝납니다.")
    step = "05-joints" if joints or proposal else "06-parts"
    fit_step = "05-joints"
    out = d / step
    if progress["steps"]["04-touch"]["state"] != "done":
        sys.exit("픽셀 그림을 앱에서 확정한 뒤 관절과 부위를 만듭니다.")
    if step == "06-parts" and (progress["steps"]["05-joints"]["state"] != "done" or not (d / fit_step / "fit.json").exists()):
        sys.exit("관절을 앱에서 확정한 뒤 부위를 자릅니다.")
    ase, rec = d / "04-touch" / "base.aseprite", d / "04-touch" / "touch.json"
    if ase.exists() and rec.exists() and status.sha256(ase) != read(rec, {}).get("aseprite"):
        sys.exit("확정한 픽셀 그림이 바뀌었습니다. 앱에서 픽셀 그림을 다시 요청합니다. 관절과 부위 단계에서는 기준 그림을 고치지 않습니다.")
    colors = spec["criteria"]["palette"]["colors"]
    line = darkest(colors) if spec["criteria"]["outline"] == "darkest" else None
    if proposal:
        return propose_joints(d, out, spec, sent, line)
    skeleton = fitted(d, sent, fit_step)
    if joints:
        return review_joints(d, out, spec, sent, skeleton, line, joints)
    edits = read(out / "edits.json", [])
    cutting = recut or not (out / "rig.json").exists()
    if moves is not None or prepare:
        state = progress["steps"]["06-parts"]["state"]
        directions = progress["steps"].get("07-directions", {})
        if state not in ("needs_review", "failed") or directions.get("state", "pending") != "pending":
            sys.exit("확인 대기 중이거나 실패한 부위 그림만 고칠 수 있습니다.")
        if cutting:
            sys.exit("현재 부위 지도를 읽을 수 없습니다.")
    if cutting:
        cut(d, out, skeleton, colors, line, material.load(d, spec), edits)
    rig, parts = rig2d.load(out)
    if joint_points(rig) != joint_points(skeleton) or rig.get("edits", []) != edits:
        sys.exit(f"{fit_step}/fit.json or {step}/edits.json changed after the cut: run again with --recut")
    if prepare:
        try:
            staging = staging.resolve()
            if staging == out.resolve() or out.resolve() in staging.parents:
                raise ValueError("검사용 폴더는 원래 부위 폴더 밖에 만들어야 합니다.")
            prepare_review(out, staging, rig, parts, line)
        except (OSError, ValueError) as error:
            sys.exit(str(error))
        return 0
    canvas = rig["canvas"]
    if moves is not None:
        try:
            receipt = read(out / "aseprite-sha256.json", {})
            sprite = out / f"{rig['char']}.aseprite"
            if not receipt.get("sha256") or not sprite.is_file() or status.sha256(sprite) != receipt["sha256"]:
                raise ValueError("Aseprite 파일을 대조할 수 없습니다. 부위 화면에서 이 시도를 확인하세요.")
            planned = stage_moves(out, staging, rig, parts, edits, read(moves, None), line, move_mode)
            if move_mode == "preview":
                print(json.dumps({"changes": planned}, ensure_ascii=False))
                return 0
            rig, parts = planned
        except (OSError, ValueError) as error:
            sys.exit(str(error))
        return review_parts(d, staging, spec, sent, rig, parts, load_rgba(d / "04-touch" / "base.png"), line, colors, None)
    base = load_rgba(d / "04-touch" / "base.png")
    if draw is not None or take is not None:
        slots0 = [s for s in rig["slots"] if s["part"]]
        images0 = [on_canvas(parts[s["part"]], canvas) for s in slots0]
        if draw is not None:
            return draw_hidden(d, out, spec, rig, slots0, images0, base, draw)
        if not import_hidden(out, rig, slots0, images0, take, line):
            return 1
        rig, parts = rig2d.load(out)
    if cutting or fill:
        slots0 = [s for s in rig["slots"] if s["part"]]
        images0 = [on_canvas(parts[s["part"]], canvas) for s in slots0]
        if "thickness" not in rig:
            rig["thickness"] = {slots0[i]["part"]: round(r, 2) for i, (_, r) in limbs(rig, slots0, images0).items()}
            status.write_json_atomic(out / "rig.json", rig)
        if complete(rig, slots0, images0, line, out / "parts"):
            rig, parts = rig2d.load(out)
    return review_parts(d, out, spec, sent, rig, parts, base, line, colors, by)


def main(description):
    ap = argparse.ArgumentParser(description=description, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("char_dir", type=Path)
    how = ap.add_mutually_exclusive_group()
    how.add_argument("--recut", action="store_true", help="cut again from 04-touch/base.png (drops edits to the parts' rows)")
    how.add_argument("--joints", nargs="?", const=True, default=False, metavar="PREFIX",
                     help="only draw the joint review at 8x (05-joints/review/joints-8x.png) and write 05-joints/checks.json; "
                          "with PREFIX also the limbs whose bone names start with it at 16x (joints-PREFIX-16x.png)")
    how.add_argument("--propose", action="store_true", help="only write a first 05-joints/fit.json when there is none")
    how.add_argument("--fill-hidden", action="store_true", help="fill every part's hidden cells up to its whole shape (rows only, the picture stays)")
    how.add_argument("--draw-hidden", nargs="?", const=str(DRAW_MIN), default=None, metavar="MIN|PARTS",
                     help=f"only write 06-parts/draw/ pictures for the image model: parts with at least MIN (default {DRAW_MIN}) "
                          "hidden cells, or the parts named (comma separated, e.g. one the look found flat)")
    how.add_argument("--take-drawn", metavar="NAME",
                     help="lay the image model's 06-parts/draw/NAME.png over that part's hidden cells (the picture stays), then check and save")
    how.add_argument("--move-cells", type=Path, metavar="MOVES",
                     help="move visible cells or erase covered crumbs on a copy in --staging")
    how.add_argument("--prepare-part-review", action="store_true",
                     help="verify old Aseprite layers and write only review metadata to --staging")
    ap.add_argument("--move-mode", choices=("preview", "selected", "together"), default="selected",
                    help="preview extra moves without writing, or apply selected cells with or without those extra moves")
    ap.add_argument("--staging", type=Path, metavar="DIR", help="new directory for part edit or preparation results")
    ap.add_argument("--look", nargs="?", const="codex", choices=sorted(LOOK_MODELS),
                    help="after the run, another model judges each part alone (codex unless claude); OUT/look.json")
    a = ap.parse_args()
    editing = a.move_cells is not None or a.prepare_part_review
    stages = editing and a.move_mode != "preview"
    if a.move_mode != "selected" and a.move_cells is None:
        ap.error("--move-mode requires --move-cells")
    if stages != (a.staging is not None) or editing and a.look is not None:
        ap.error("part edits require --staging except for preview, and cannot use --look")
    sys.exit(run(a.char_dir, a.recut, a.joints, a.propose, a.fill_hidden, a.look, a.draw_hidden, a.take_drawn,
                 a.move_cells, a.staging, a.prepare_part_review, a.move_mode))
