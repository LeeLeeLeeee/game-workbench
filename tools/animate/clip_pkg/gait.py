"""Plan and settle a repeating gait."""
import json
import math
from .dependencies import np
from pathlib import Path

from .request import write_json


def stride_band(hip, bounds, ground, outward):
    """Continuous ground interval on the leg's side, with a whole-cell front edge."""
    inner, reach = bounds
    dy = ground - hip[1]
    if reach <= abs(dy):
        return None
    near, far = math.sqrt(max(0.0, inner ** 2 - dy ** 2)), math.sqrt(reach ** 2 - dy ** 2)
    if near == 0:
        left, right = hip[0] - far, hip[0] + far
    elif outward > 0:
        left, right = hip[0] + near, hip[0] + far
    else:
        left, right = hip[0] - far, hip[0] - near
    return left, math.floor(right + 1e-9)


def shift_in_band(band, front, length):
    if band is None:
        return None
    left, last = band
    first = math.ceil(left + length - 1e-9)
    if first > last:
        return None
    return int(min(max(front, first), last) - front)


def stride_shift(hip, bounds, front, length, ground, outward):
    """Whole cells to shift a planted stride, or 0 when it already fits or cannot fit."""
    return shift_in_band(stride_band(hip, bounds, ground, outward), front, length) or 0


def body_bottom(rig_dir, rig, leg_bones):
    """Lowest painted row of a setup attachment that will move down with the body."""
    solid = {symbol for symbol, colour in rig["symbols"].items() if colour is not None}
    body_parts = {s["part"] for s in rig["slots"] if s["part"] is not None and s["bone"] not in leg_bones}
    rows = []
    for name in body_parts:
        part = json.loads((rig_dir / "parts" / f"{name}.json").read_text(encoding="utf-8"))
        rows.extend(part["at"][1] + y for y, row in enumerate(part["rows"]) if solid.intersection(row))
    return max(rows, default=None)


def gait(folder, spec, groups, travel, lift, out, centre=None):
    """Branch rig, a walk plan to start from (2026-11-22): the IK chains in groups ("a,b|c,d") take turns. A group is
    planted for N - N/groups + 1 frames, its ends going back `travel` cells a frame on the ground, then lifted on an arc
    `lift` cells high back to the front; the groups start N/groups frames apart, so two of them are down at each
    change. Each end steps around its own registered end (centre "own", the default for a custom body: a spider's
    staggered legs stay apart) or the middle of its and its near/far twin's ("pair", the default for two and four legs,
    whose assembly pose spread the feet apart). Bones hanging from a chain's end (a foot) keep their drawn angle. A
    stride whose planted part (front to back on the ground) leaves what the limb reaches, too far or too near the hip (a
    long lower leg cannot fold under it), is moved along the ground once, whole, so every planted frame still goes back
    `travel` cells (2026-11-22: a spider leg pointing at the camera stands at the edge of its fold and slid when each
    frame was pushed out on its own); its chain and cells are listed in `moved`. An end still out of reach (a lifted one,
    or a stride longer than the reach) is moved to the edge in that frame alone and listed in `pulled`. Writes poses.json
    for look plan and rigplan."""
    rig_file = folder / "rig" / "rig.json"
    if not rig_file.is_file():
        raise ValueError("이 에셋에는 부위(rig/)가 없습니다. draw 갈래로 만드세요.")
    target = Path(out) if Path(out).is_absolute() else folder / out
    if target.exists():
        raise ValueError(f"{target.name}이 이미 있습니다. 손으로 고친 계획을 덮지 않습니다. --out으로 다른 이름을 주세요.")
    rig = json.loads(rig_file.read_text(encoding="utf-8"))
    centre = centre or ("own" if rig.get("body") == "custom" else "pair")
    sets = [[c.strip() for c in g.split(",") if c.strip()] for g in groups.split("|")]
    chains = [c for g in sets for c in g]
    if len(sets) < 2 or any(not g for g in sets) or len(set(chains)) != len(chains):
        raise ValueError("--groups는 \"사슬,사슬|사슬,사슬\"처럼 묶음 둘 이상, 사슬은 한 번씩입니다.")
    unknown = [c for c in chains if c not in rig.get("ik", {})]
    if unknown:
        raise ValueError(f"없는 IK 사슬: {', '.join(unknown)}. 있는 것: {', '.join(rig.get('ik', {}))}")
    if travel <= 0 or lift < 0:
        raise ValueError("--travel은 0보다 크고 --lift는 0 이상입니다.")
    n, k = spec["frameCount"], len(sets)
    if n < 2 * k:
        raise ValueError(f"묶음 {k}개에는 프레임이 {2 * k}개 이상 필요합니다(지금 {n}).")
    pivot = {b["name"]: b["pivot"] for b in rig["bones"]}
    held = {c: [b["name"] for b in rig["bones"] if b["parent"] == rig["ik"][c]["bones"][1]] for c in chains}
    planted = n - n // k + 1   # frames each group is down, both ends counted: one frame shared with the next group

    def twin(c):
        words = c.split("_")
        other = "_".join({"near": "far", "far": "near"}.get(w, w) for w in words)
        return other if other != c and other in chains else c

    stride_length = travel * (planted - 1)
    places, drop_limits = {}, []
    for c in chains:
        up, lo = rig["ik"][c]["bones"]
        end = rig["ik"][c]["end"]
        hip, knee = np.array(pivot[up], float), np.array(pivot[lo], float)
        l1, l2 = np.linalg.norm(knee - hip), np.linalg.norm(np.array(end, float) - knee)
        middle = end[0] if centre == "own" else (end[0] + rig["ik"][twin(c)]["end"][0]) / 2
        front = round(middle + stride_length / 2)
        inner, reach = abs(l1 - l2) + 0.25, l1 + l2 - 0.25
        outward = np.sign(end[0] - hip[0]) or 1
        places[c] = (hip, (inner, reach), front, end[1], outward)
        drop_limits.extend(((l1 + l2) / 4, end[1] - hip[1] - 1))

    chain_bones = {c: rig["ik"][c]["bones"] + held[c] for c in chains}
    children = {}
    for bone in rig["bones"]:
        children.setdefault(bone["parent"], []).append(bone["name"])
    leg_bones = set()
    pending = [rig["ik"][c]["bones"][0] for c in chains]
    while pending:
        bone = pending.pop()
        leg_bones.add(bone)
        pending.extend(children.get(bone, ()))
    bottom = body_bottom(rig_file.parent, rig, leg_bones)
    if bottom is not None:
        drop_limits.append(rig["ground_y"] - bottom)
    max_drop = max(0, math.floor(min(drop_limits)))

    lowered, best_length, warning = 0, 0, None
    first_fit = None
    for drop in range(max_drop + 1):
        bands = {c: stride_band(hip + [0, drop], bounds, ground, outward)
                 for c, (hip, bounds, _, ground, outward) in places.items()}
        shifts = {c: shift_in_band(bands[c], front, stride_length)
                  for c, (_, _, front, _, _) in places.items()}
        if drop == 0:
            original_shifts = shifts
        if any(shift is None for shift in shifts.values()):
            common_length = min(0 if band is None else band[1] - band[0] for band in bands.values())
            best_length = max(best_length, common_length)
            continue
        if centre == "own" or all(shift == 0 for shift in shifts.values()):
            lowered = drop
            break
        if first_fit is None:
            first_fit = drop, shifts
    else:
        if first_fit is not None:
            lowered, shifts = first_fit
        else:
            shifts = original_shifts
            limit = math.floor(best_length * 10 / (planted - 1)) / 10
            suggestion = f"--travel {limit:.1f} 이하로 줄이세요." if limit > 0 else "프레임 수나 다리 묶음을 조정하세요."
            warning = f"몸을 {max_drop}칸까지 낮춰도 모든 다리가 이 보폭에 닿지 않습니다. {suggestion}"

    moved = []
    for c, (hip, bounds, front, ground, outward) in places.items():
        shift = shifts[c] or 0
        if shift:
            moved.append(f"{c} {shift:+d}칸")
        places[c] = (hip + [0, lowered], bounds, front + shift, ground, outward)
    root_move = {b["name"]: [0, lowered] for b in rig["bones"] if b["parent"] is None} if lowered else {}
    poses, pulled = [], []
    for f in range(n):
        ik, down, up_now = {}, [], []
        for g, members in enumerate(sets):
            phase = (f - round(g * n / k)) % n
            for c in members:
                hip, (inner, reach), front, ground, outward = places[c]
                if phase < planted:
                    x, y = front - travel * phase, ground
                    down.append(c)
                else:
                    u = (phase - planted + 1) / (n - planted + 1)   # 0 at the last planted frame, 1 at the next landing
                    back = front - travel * (planted - 1)
                    x, y = back + (front - back) * u, ground - lift * 4 * u * (1 - u)
                    up_now.append(c)
                d = np.array([x, y]) - hip
                if np.linalg.norm(d) > reach:
                    pulled.append(f"{f + 1}번 {c}")
                    if abs(d[1]) < reach:
                        x = hip[0] + math.copysign(math.sqrt(reach ** 2 - d[1] ** 2), d[0])
                    else:
                        x, y = hip + d / np.linalg.norm(d) * reach
                elif np.linalg.norm(d) < inner:   # too near: out along the ground, on the side the leg stands
                    pulled.append(f"{f + 1}번 {c}")
                    side = np.sign(d[0]) or outward
                    x = hip[0] + side * math.sqrt(max(0.0, inner ** 2 - d[1] ** 2))
                ik[c] = [int(round(x)), int(round(y))]
        poses.append({"frame": f + 1, "note": f"디딤: {', '.join(down)}" + (f" · 듦: {', '.join(up_now)}" if up_now else ""),
                      "ik": ik, "world": {b: 0 for c in chains for b in held[c]}})
        if root_move:
            poses[-1]["move"] = root_move
    plan = {"loop": bool(spec.get("loop", True)), "travel": travel, "poses": poses}
    raised = gait_settle(folder, rig, plan, chain_bones)
    write_json(target, plan)
    result = {"poses": target.name, "frames": n, "groups": sets, "centre": centre, "planted": planted,
              "lowered": lowered, "moved": moved, "pulled": pulled, "raised": raised,
              "next": f"look plan {target.name} → rigplan {target.name}. 걸음에 맞는 몸 오르내림·기울기와 팔은 손으로 더합니다"}
    if warning is not None:
        result["warning"] = warning
    return result


def gait_settle(folder, rig, plan, chain_bones, tries=3):
    """The plan built as rigbuild builds it (partrig places each turned shape on whole cells), and every IK target
    raised in the frames where its leg then reaches under the ground row, by that many cells (2026-11-22 spider walk:
    a leg with no foot turns about its tip, and 5 of 8 frames stood a cell into the ground). Changes plan in place;
    returns ["<frame>번 <chain> +<cells>"]."""
    import tempfile
    import motion_check
    import rig_partrig
    ground, raised = rig["ground_y"], []
    parts = {c: [sl["name"] for sl in rig["slots"] if sl["bone"] in bones] for c, bones in chain_bones.items()}
    for _ in range(tries):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "plan.json"
            path.write_text(json.dumps(plan), encoding="utf-8")
            rig_partrig.build(folder / "rig", path, tmp, "gait", "walk")
            built = motion_check.built_reference(motion_check.Plan(folder / "rig", plan), Path(tmp) / "gait",
                                                 Path(tmp) / "palettes" / "gait.gpl")
        moved = False
        for pose, f in zip(plan["poses"], built.frames):
            for c, target in pose["ik"].items():
                rows = [int(np.nonzero(f["layers"][x].any(1))[0].max()) for x in parts[c] if x in f["layers"] and f["layers"][x].any()]
                below = max(rows, default=ground) - ground
                if below > 0:
                    target[1] -= below
                    raised.append(f"{pose['frame']}번 {c} +{below}")
                    moved = True
        if not moved:
            break
    return raised
