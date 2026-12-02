"""Check the app's immutable pose attachment against the plan and the composed draft."""
import hashlib
import json

from .dependencies import np
from .request import digest, status


def attachment(folder, spec, key, filename):
    entry = spec.get("attachments", {}).get(key)
    if entry is None:
        return None
    try:
        raw = (folder / filename).read_bytes()
    except FileNotFoundError as error:
        raise ValueError(f"{filename} 요청 사본이 없습니다. 앱에서 다시 요청하세요.") from error
    if hashlib.sha256(raw).hexdigest() != entry["sha256"]:
        raise ValueError(f"{filename}이 요청에서 확정한 사본과 다릅니다. 앱에서 다시 요청하세요.")
    data = json.loads(raw)
    if not isinstance(data, dict) or data.get("version") != 1:
        raise ValueError(f"{filename} 형식이 올바르지 않습니다.")
    return data


def rig_digest(root):
    rig_file = root / "rig.json"
    rig = json.loads(rig_file.read_bytes())
    names = sorted({slot["part"] for slot in rig["slots"] if slot["part"] is not None})
    files = [[name, digest(root / "parts" / f"{name}.json")] for name in names]
    return hashlib.sha256(json.dumps([digest(rig_file), files], ensure_ascii=False, separators=(",", ":")).encode()).hexdigest()


def fixed_poses(folder, spec):
    data = attachment(folder, spec, "userPoses", "user-poses.json")
    if data is None:
        return {}
    root = folder / "rig"
    source = {"motion": spec["sourceMotion"], "frame": spec["sourceFrame"], "sha256": spec["source"]["sha256"]}
    if spec.get("sourceJob"):
        source["job"] = spec["sourceJob"]
    if (data.get("rigSha256") != spec["attachments"]["userPoses"].get("rigSha256")
            or data["rigSha256"] != rig_digest(root) or data.get("source") != source
            or data.get("canvas") != [spec["frameWidth"], spec["frameHeight"]]):
        raise ValueError("고정 자세의 리그·기준 프레임·캔버스가 요청과 다릅니다. 앱에서 다시 요청하세요.")
    poses = data.get("poses")
    if (not isinstance(poses, list) or not 0 < len(poses) <= spec["frameCount"]
            or any(not isinstance(p, dict) or type(p.get("frame")) is not int or not 1 <= p["frame"] <= spec["frameCount"] for p in poses)
            or len({p["frame"] for p in poses}) != len(poses)):
        raise ValueError("고정 자세의 프레임 번호가 요청과 다릅니다.")
    return {p["frame"]: p for p in poses}


def geometry(rig, pose):
    """Normalize defaults that leave the solved pose unchanged."""
    slots = {s["name"]: s["part"] for s in rig["slots"]}
    bones = {b["name"] for b in rig["bones"]}
    if not bones:
        raise ValueError("고정 자세를 확인할 뼈가 없습니다.")
    names = {"rot": bones, "world": bones, "move": bones,
             "ik": rig.get("ik", {}), "attach": slots, "order": slots}
    result = {}
    coordinate_limit = max(rig["canvas"]) * 4
    for channel, valid in names.items():
        values = pose.get(channel, {})
        if not isinstance(values, dict) or not values.keys() <= set(valid):
            raise ValueError(f"{channel}에 등록 리그에 없는 이름이 있습니다.")
        clean = {}
        for name, value in values.items():
            if channel == "attach":
                if value != slots[name]:
                    raise ValueError(f"{name} 슬롯의 그림 교체는 부위 조립에서 지원하지 않습니다.")
            elif channel in ("move", "ik"):
                if not isinstance(value, list) or len(value) != 2 or not all(number_in(n, coordinate_limit) for n in value):
                    raise ValueError(f"{channel}.{name} 좌표가 올바르지 않습니다.")
                if channel == "ik" or value != [0, 0]:
                    clean[name] = value
            else:
                if not number_in(value, 3600):
                    raise ValueError(f"{channel}.{name} 값이 올바르지 않습니다.")
                if channel in ("rot", "world"):
                    value %= 360
                if channel == "world" or value:
                    clean[name] = value
        result[channel] = clean
    # Different numeric priorities can describe the same front-to-back order.
    result["order"] = sorted(slots, key=lambda n: result["order"].get(n, 0))
    for flag in ("air", "turn"):
        result[flag] = pose.get(flag, False)
        if type(result[flag]) is not bool:
            raise ValueError(f"{flag} 값은 참 또는 거짓이어야 합니다.")
    return result


def number_in(value, limit):
    return type(value) in (int, float) and abs(value) <= limit


def validate_plan(folder, spec, poses):
    fixed = fixed_poses(folder, spec)
    if fixed:
        rig = json.loads((folder / "rig" / "rig.json").read_bytes())
        for pose in poses:
            frame = pose["frame"]
            if frame not in fixed:
                continue
            try:
                expected = geometry(rig, fixed[frame])
                actual = geometry(rig, pose)
            except ValueError as error:
                raise ValueError(f"{frame}번 고정 자세: {error}") from error
            changed = next((key for key in expected if expected[key] != actual[key]), None)
            if changed:
                raise ValueError(f"{frame}번 고정 자세의 {changed} 값이 바뀌었습니다. user-poses.json의 자세를 사용하세요.")
    validate_path(folder, spec, [p.get("ms", spec["durationMs"]) for p in sorted(poses, key=lambda p: p["frame"])])
    return fixed


def validate_path(folder, spec, durations):
    data = attachment(folder, spec, "path", "path.json")
    if data is None:
        return
    start = data["startFrame"]
    if durations[start - 1:data["endFrame"] - 1] != data["intervals"]:
        raise ValueError("경로를 붙인 컷의 간격이 바뀌었습니다. path.json의 간격으로 되돌리거나 앱에서 경로를 다시 맞춰 주세요.")


def record_conflict(folder, fixed, failures, contact):
    for failure in failures:
        frames = failure.get("transition", [])
        if len(frames) >= 2 and all(n in fixed for n in frames):
            reason = failure["text"]
            conflict = {"frames": frames, "reason": reason}
            status(folder, "failed", reason, cause="pose-conflict", poseConflict=conflict, poseContact=contact)
            return conflict
    return None


def compare_fixed_frame(actual, expected, mask=None):
    """True if RGBA pixels match outside the optional boolean edit mask."""
    actual, expected = np.asarray(actual), np.asarray(expected)
    if actual.shape != expected.shape:
        return False
    visible = (actual[..., 3] != 0) | (expected[..., 3] != 0)
    if mask is not None:
        mask = np.asarray(mask, dtype=bool)
        if mask.shape != visible.shape:
            raise ValueError("표시 마스크 크기가 컷과 다릅니다.")
        visible &= ~mask
    return bool(np.array_equal(actual[visible], expected[visible]))


def check_built_poses(folder, plan, assembled, fixed):
    """Recompute placements from the approved pose, using the installed tiles' pivots."""
    import rig2d
    from rig_partrig import fixed_angle, vname

    rig = json.loads((folder / "rig" / "rig.json").read_bytes())
    slots = {slot["name"]: slot for slot in rig["slots"]}
    order = list(slots)
    built_frames = assembled.frames()
    for frame in fixed:
        pose = plan[frame - 1]
        world = rig2d.solve(rig, rig2d.pose_channels(pose))
        drawn = sorted(order, key=lambda n: pose.get("order", {}).get(n, 0))
        parts = built_frames[frame - 1]
        if sorted(part["part"] for part in parts) != sorted(order):
            raise ValueError(f"{frame}번 고정 컷의 부위 목록이 바뀌었습니다. rigbuild를 다시 실행하세요.")
        if [part["part"] for part in assembled.draw_order(parts)] != drawn:
            raise ValueError(f"{frame}번 고정 컷의 부위 그리기 순서가 바뀌었습니다. rigbuild를 다시 실행하세요.")
        for part in parts:
            name = part["part"]
            angle, at = world[slots[name]["bone"]]
            ref = assembled.shape(f"{name}.{part['variant']}")["ref"]
            pos = (np.round(at).astype(int) - ref).tolist()
            if part["variant"] != vname(fixed_angle(angle)) or part["pos"] != pos:
                raise ValueError(f"{frame}번 고정 컷의 {name} 부위 배치가 바뀌었습니다. rigbuild를 다시 실행하세요.")


def overlay_data(folder, assembled, fixed, tips):
    import rig2d
    from outline_rules import variant_deg

    rig = json.loads((folder / "rig" / "rig.json").read_bytes())
    bones = {bone["name"]: bone for bone in rig["bones"]}
    joints = {}
    for frame, pose in fixed.items():
        world = rig2d.solve(rig, rig2d.pose_channels(pose))
        joints[frame] = [[world[bone["parent"]][1].tolist(), world[name][1].tolist()]
                         for name, bone in bones.items() if bone["parent"] is not None]
    tips_by_frame = {}
    if tips:
        slots = {s["name"]: s for s in rig["slots"]}
        offsets = {}
        for name, tip in tips.items():
            slot = slots[name]
            raw = json.loads((folder / "rig" / "parts" / f"{slot['part']}.json").read_bytes())
            offsets[name] = np.array(raw["at"]) + tip - bones[slot["bone"]]["pivot"]
        for frame, parts in enumerate(assembled.frames(), 1):
            at = {}
            for part in parts:
                name = part["part"]
                if name in offsets:
                    ref = assembled.shape(f"{name}.{part['variant']}")["ref"]
                    point = np.array(part["pos"]) + ref + rig2d.rot(offsets[name], variant_deg(part["variant"]))
                    at[name] = point.tolist()
            tips_by_frame[frame] = at
    return {"joints": joints, "tips": tips_by_frame}
