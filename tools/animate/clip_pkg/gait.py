"""Plan and settle a repeating gait."""
import json
import math
from .dependencies import np
from pathlib import Path

from .request import write_json


def stride_shift(hip, bounds, front, length, ground, outward):
    """Whole cells to move a planted stride (ground row, x from front - length to front) so all of it is between the
    limb's fold and its reach from the hip, on the side the leg stands (outward); 0 when it already is or cannot be."""
    inner, reach = bounds
    dy = ground - hip[1]
    if reach <= abs(dy):
        return 0
    near, far = math.sqrt(max(0.0, inner ** 2 - dy ** 2)), math.sqrt(reach ** 2 - dy ** 2)
    # the ground x the end can stand on: one band on each side of the hip, or one band across it when the fold is short
    lo, hi = (hip[0] - far, hip[0] + far) if near == 0 else (hip[0] + near, hip[0] + far) if outward > 0 else (hip[0] - far, hip[0] - near)
    first, last = math.ceil(lo + length - 1e-9), math.floor(hi + 1e-9)
    if first > last:
        return 0
    return int(min(max(front, first), last) - front)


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

    places, moved = {}, []
    for c in chains:
        up, lo = rig["ik"][c]["bones"]
        end = rig["ik"][c]["end"]
        hip, knee = np.array(pivot[up], float), np.array(pivot[lo], float)
        l1, l2 = np.linalg.norm(knee - hip), np.linalg.norm(np.array(end, float) - knee)
        middle = end[0] if centre == "own" else (end[0] + rig["ik"][twin(c)]["end"][0]) / 2
        front = round(middle + travel * (planted - 1) / 2)
        inner, reach = abs(l1 - l2) + 0.25, l1 + l2 - 0.25
        outward = np.sign(end[0] - hip[0]) or 1
        shift = stride_shift(hip, (inner, reach), front, travel * (planted - 1), end[1], outward)
        if shift:
            moved.append(f"{c} {shift:+d}칸")
            front += shift
        places[c] = (hip, (inner, reach), front, end[1], outward)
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
    plan = {"loop": bool(spec.get("loop", True)), "travel": travel, "poses": poses}
    raised = gait_settle(folder, rig, plan, {c: rig["ik"][c]["bones"] + held[c] for c in chains})
    write_json(target, plan)
    return {"poses": target.name, "frames": n, "groups": sets, "centre": centre, "planted": planted, "moved": moved, "pulled": pulled, "raised": raised,
            "next": f"look plan {target.name} → rigplan {target.name}. 몸 높이·기울기와 팔은 손으로 더합니다"}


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
