"""Parse and run clip commands."""
import argparse
import json
import subprocess
import sys

import aseprite_io
from _common.vlm_review import LOOK_MODELS
from _common.animation_scope import ScopeConflict, recorded_conflict
from .dependencies import IMPORT_ERROR, np
from pathlib import Path

from .frame_import import guide, import_frames
from .gait import gait
from .hold import hold
from .hand import hand_command
from .request import UnreviewedSave, elapsed, load, start, status
from .review import look, recheck, review
from .restore import restore_cut, undo_restore
from .scope import patch_import
from .rig_ops import pose, rig_build, rig_outline, rig_plan, rig_where


# The app's own checks of a job in review: a failure leaves the job in review, as it was.
CHECKS = ("recheck", "restore-cut")


def main(description):
    parser = argparse.ArgumentParser(description=description)
    sub = parser.add_subparsers(dest="command", required=True)
    for command in ("start", "heartbeat", "fail", "import", "patch-frames", "hold", "hand", "review", "recheck", "restore-cut", "guide", "pose", "gait", "rigplan", "rigbuild", "rigwhere", "rigoutline", "look"):
        p = sub.add_parser(command)
        p.add_argument("folder", type=Path)
        if command in ("rigplan", "rigbuild"):
            p.add_argument("poses", type=Path, help="poses.json (작업 폴더 기준, 1..N번 프레임 모두)")
        if command == "rigbuild":
            p.add_argument("--restart", action="store_true", help="이어받은 작업본을 draft-previous-N에 두고 새로 만듦")
        if command == "look":
            p.add_argument("stage", choices=("plan", "frames"), help="plan: poses.json의 계획 자세, frames: 지금 draft.aseprite")
            p.add_argument("poses", nargs="?", help="plan일 때 poses.json (작업 폴더 기준)")
            p.add_argument("--by", choices=sorted(LOOK_MODELS), required=True, help="나와 다른 쪽: Claude가 실행 중이면 codex")
        if command == "gait":
            p.add_argument("--groups", required=True, help="번갈아 디디는 IK 사슬 묶음: \"leg_near|leg_far\", 거미는 \"leg1_near,leg3_near,leg2_far,leg4_far|…\"")
            p.add_argument("--travel", type=float, default=2, help="디딘 끝이 프레임마다 뒤로 가는 칸")
            p.add_argument("--lift", type=float, default=3, help="든 끝의 가장 높은 칸")
            p.add_argument("--out", default="poses.json", help="쓸 계획 파일(작업 폴더 기준, 있으면 덮지 않음)")
            p.add_argument("--centre", choices=("own", "pair"), help="보폭 가운데: own 다리마다 자기 등록 끝(custom 몸 기본), pair 짝과의 가운데(두 발·네 발 기본)")
        if command == "rigwhere":
            p.add_argument("frame", type=int)
            p.add_argument("x", type=int)
            p.add_argument("y", type=int)
        if command == "fail":
            p.add_argument("reason")
        if command == "restore-cut":
            p.add_argument("frame", type=int, nargs="?", help="수정 전 그림으로 되돌릴 컷(1부터, 이 요청에서 새로 그린 컷)")
            p.add_argument("--undo", action="store_true", help="마지막 컷 되돌리기를 취소하고 그 전 검사 결과로")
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
        if command == "patch-frames":
            p.add_argument("out", help="import --only에서 만든 --out 폴더 이름")
        if command == "hold":
            p.add_argument("plan", type=Path, help="hold.json (작업 폴더 기준)")
            p.add_argument("--restart", action="store_true", help="수정 요청에서 이어받은 draft를 draft-previous-N으로 두고 새로 만듦")
        if command == "hand":
            p.add_argument("--set", nargs=5, metavar=("FRAME", "X", "Y", "POSE", "LAYER"))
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
        if "targetFrames" in spec and (conflict := recorded_conflict(folder)):
            print(json.dumps({**conflict, "ok": False, "error": conflict.get("message")}, ensure_ascii=False))
            raise SystemExit(1)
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
        elif args.command == "patch-frames":
            extra = patch_import(folder, spec, args.out)
        elif args.command == "hold":
            extra = hold(folder, spec, args.plan, args.restart)
        elif args.command == "hand":
            extra = hand_command(folder, spec, args.set)
        elif args.command == "guide":
            extra = guide(folder, spec, args.columns, args.cell, args.poses)
        elif args.command == "pose":
            if not args.list and not args.poses:
                raise ValueError("pose에는 poses.json이나 --list가 필요합니다.")
            extra = pose(folder, spec, args.poses, args.list)
        elif args.command == "gait":
            extra = gait(folder, spec, args.groups, args.travel, args.lift, args.out, args.centre)
        elif args.command == "rigplan":
            extra = rig_plan(folder, spec, args.poses)
        elif args.command == "rigbuild":
            extra = rig_build(folder, spec, args.poses, args.restart)
        elif args.command == "rigwhere":
            extra = rig_where(folder, spec, args.frame, args.x, args.y)
        elif args.command == "rigoutline":
            extra = rig_outline(folder, spec)
        elif args.command == "look":
            extra = look(folder, spec, args.stage, args.poses, args.by)
        elif args.command == "recheck":
            extra = recheck(folder, spec)
        elif args.command == "restore-cut":
            if (args.frame is None) == (not args.undo):
                raise ValueError("restore-cut에는 컷 번호나 --undo 중 하나만 주세요.")
            extra = undo_restore(folder, spec) if args.undo else restore_cut(folder, spec, args.frame)
        else:
            extra = review(folder, spec, args.notes, args.verdict, args.open)
        print(json.dumps({"ok": True, "command": args.command, **extra}, ensure_ascii=False))
    except ScopeConflict as error:
        message = str(error)
        if args.command == "recheck":
            changed = ", ".join(str(frame) for frame in error.details["affectedFrames"])
            message = f"수정 범위 밖의 {changed}번 컷도 바뀌었습니다. 그 컷을 원래대로 되돌리고 다시 검사하세요."
            status(folder, "review", message, cause="recheck-scope", **error.details)
        elif args.command not in CHECKS:
            error.record(folder)
        print(json.dumps({"ok": False, "error": message, "cause": "scope", **error.details}, ensure_ascii=False))
        raise SystemExit(1)
    except (OSError, ValueError, KeyError, TypeError, subprocess.TimeoutExpired) as error:
        # A guide, a pose, a hold plan or a replacement frame that fails leaves the job as it was: the agent tries again.
        message = str(error)
        if args.command in CHECKS and isinstance(error, (OSError, subprocess.TimeoutExpired)):
            print(message, file=sys.stderr)
            message = ("Aseprite 그림을 읽지 못했습니다. 저장을 마치고 다시 검사하세요."
                       if isinstance(error, aseprite_io.AsepriteError) else "검사 결과를 저장하지 못했습니다. 다시 시도하세요.")
        if folder and args.command not in CHECKS and isinstance(error, aseprite_io.AsepriteError):
            status(folder, "failed", message, cause="tool")
        elif folder and not isinstance(error, UnreviewedSave) and args.command not in ("guide", "pose", "hold", "hand", "patch-frames", "gait", "rigplan", "rigbuild", "rigwhere", "rigoutline", "look", *CHECKS) and not getattr(args, "only", None):
            status(folder, "failed", message)
        print(json.dumps({"ok": False, "error": message}, ensure_ascii=False))
        raise SystemExit(1)
