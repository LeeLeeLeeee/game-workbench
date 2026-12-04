"""Track the near hand in animation frames and preview an interchangeable weapon."""
import hashlib
import json
import math

import aseprite_io
from _common.animation_scope import BASELINE, target_frames

from .dependencies import Image
from .request import has_direction_reference, registered_original, write_json
from .scope import require_frames, split_export

POSE_ANGLES = {"held": -30, "raised": 110, "swing_a": 20, "swing_b": -70}
LAYERS = ("front", "back")


def valid_frame(frame, width, height):
    if frame is None:
        return True
    if not isinstance(frame, dict):
        return False
    at = frame.get("at")
    return (isinstance(at, list) and len(at) == 2
            and all(type(p) is int and 0 <= p < bound for p, bound in zip(at, (width, height)))
            and frame.get("pose") in tuple(POSE_ANGLES) and frame.get("layer") in LAYERS)


def parse_hand(raw, count, width, height):
    if not (isinstance(raw, dict) and type(raw.get("version")) is int and raw["version"] == 1
            and raw.get("source") in ("rig", "hold", "marked")):
        return None
    frames = raw.get("frames")
    if isinstance(frames, list) and len(frames) == count and all(valid_frame(f, width, height) for f in frames):
        return raw
    return None


def read_hand(file, count, width, height):
    try:
        data = file.read_bytes()
        hand = parse_hand(json.loads(data), count, width, height)
        return (hand, hashlib.sha256(data).hexdigest()) if hand is not None else (None, None)
    except (OSError, ValueError):
        return None, None


def load_hand(folder, spec):
    return read_hand(folder / "hand.json", spec["frameCount"], spec["frameWidth"], spec["frameHeight"])


def rig_hand(rig, pose):
    import rig2d

    override = pose.get("hand", {})
    if "hand" in pose and not (override is None or (
            isinstance(override, dict) and override.get("pose") in tuple(POSE_ANGLES) and override.get("layer") in LAYERS)):
        raise ValueError(f"{pose.get('frame', '?')}번 hand는 {{pose, layer}} 또는 null이어야 합니다.")
    chain = rig.get("ik", {}).get("arm_near")
    if override is None or not chain:
        return None
    sampled = rig2d.pose_channels(pose)
    world = rig2d.solve(rig, sampled)
    lower = chain["bones"][1]
    at = [round(float(p)) for p in rig2d.ik_ends(rig, world)["arm_near"]]
    angle = POSE_ANGLES["held"] + world[lower][0]
    nearest = min(POSE_ANGLES, key=lambda name: abs(((angle - POSE_ANGLES[name] + 180) % 360) - 180))
    slots = sorted(enumerate(rig["slots"]), key=lambda slot: (sampled["order"].get(slot[1]["name"], 0), slot[0]))
    near = next((i for i, (_, slot) in enumerate(slots) if slot["bone"] == lower), None)
    torso = next((i for i, (_, slot) in enumerate(slots) if slot["name"] == "torso" or slot["bone"] == "torso"), None)
    layer = "back" if near is not None and torso is not None and near < torso else "front"
    return {"at": at, "pose": override.get("pose", nearest), "layer": override.get("layer", layer)}


def row_hand(base, rows):
    if base is None:
        return None
    x, y = base["at"]
    for top, bottom, dy in rows:
        if top <= y <= bottom:
            y += dy
    return {**base, "at": [x, y]}


def held_base(folder, spec):
    width, height = spec["frameWidth"], spec["frameHeight"]
    snapshot, _ = read_hand(folder / "hand-reference.json", 1, width, height)
    if snapshot is not None:
        return snapshot["frames"][0]
    if has_direction_reference(spec):
        return None
    original = registered_original(folder, spec["asset"])
    if original:
        try:
            entry = json.loads(original.with_name("asset.json").read_bytes())["motions"]["기준그림"]
            hand = parse_hand(entry.get("hand"), 1, width, height)
            if hand is not None:
                return hand["frames"][0]
        except (OSError, ValueError, KeyError, TypeError, AttributeError):
            pass
    return None


def hand_update(folder, spec, source, updates):
    previous, _ = load_hand(folder, spec)
    frames = previous["frames"].copy() if previous else [None] * spec["frameCount"]
    for n, frame in updates:
        # A hand outside the drawing cannot hold a weapon in this frame.
        frames[n - 1] = frame if valid_frame(frame, spec["frameWidth"], spec["frameHeight"]) else None
    return {"version": 1, "source": source, "frames": frames}


def reviewed_hand(folder, spec, file=None):
    if spec.get("hand") is not True:
        return {}, None
    hand, sha = (read_hand(file, spec["frameCount"], spec["frameWidth"], spec["frameHeight"]) if file is not None
                 else load_hand(folder, spec))
    if hand is None:
        return {}, "손 정보(hand.json)가 없거나 프레임 수·좌표·자세가 맞지 않습니다."
    if (selected := target_frames(spec)) is not None:
        before, _ = load_hand(folder / BASELINE, spec)
        previous = before["frames"] if before else [None] * spec["frameCount"]
        require_frames(spec, [i for i, (old, new) in enumerate(zip(previous, hand["frames"]), 1) if old != new])
    return {"handSha256": sha}, None


def hand_command(folder, spec, mark):
    if mark is not None:
        n, x, y = map(int, mark[:3])
        frame = {"at": [x, y], "pose": mark[3], "layer": mark[4]}
        if not (1 <= n <= spec["frameCount"] and valid_frame(frame, spec["frameWidth"], spec["frameHeight"])):
            raise ValueError("--set은 요청 범위 안의 프레임과 픽셀, 네 자세 이름, front 또는 back을 받습니다.")
        require_frames(spec, [n])
        write_json(folder / "hand.json", hand_update(folder, spec, "marked", [(n, frame)]))
        return {"file": "hand.json", "frame": n}

    hand, _ = load_hand(folder, spec)
    if hand is None:
        raise ValueError("유효한 hand.json이 없습니다. rigbuild, hold 또는 hand --set으로 만드세요.")
    sheet, data = aseprite_io.retry_aseprite(aseprite_io.export_animation, folder / "draft.aseprite")
    _, images = split_export(spec, sheet, data)
    item = {}
    weapon = None
    if (folder / "hand-weapon.png").is_file() and (folder / "hand-weapon.json").is_file():
        item = json.loads((folder / "hand-weapon.json").read_bytes())
        weapon = Image.open(folder / "hand-weapon.png").convert("RGBA")

    from PIL import ImageDraw
    w, h = spec["frameWidth"], spec["frameHeight"]
    pad = item.get("size", 16)
    columns = min(4, len(images))
    cw, ch = w + 2 * pad, h + 2 * pad
    preview = Image.new("RGBA", (columns * cw * 3, math.ceil(len(images) / columns) * ch * 3), "#242833")
    for i, (image, frame) in enumerate(zip(images, hand["frames"])):
        tile = Image.new("RGBA", (cw, ch))
        tile.alpha_composite(image, (pad, pad))
        if frame:
            x, y = (p + pad for p in frame["at"])
            pose = frame["pose"]
            if weapon:
                cell = item["poseSet"]["poses"][pose]
                start = cell["cell"] * pad
                gx, gy = cell["grip"]
                weapon_layer = Image.new("RGBA", tile.size)
                weapon_layer.alpha_composite(weapon.crop((start, 0, start + pad, pad)), (x - gx, y - gy))
                tile = (Image.alpha_composite(tile, weapon_layer) if frame["layer"] == "front"
                        else Image.alpha_composite(weapon_layer, tile))
            else:
                a = math.radians(POSE_ANGLES[pose])
                ImageDraw.Draw(tile).line((x, y, x + round(11 * math.cos(a)), y - round(11 * math.sin(a))), fill="#ffd166")
            draw = ImageDraw.Draw(tile)
            draw.line((x - 2, y, x + 2, y), fill="#ff528b")
            draw.line((x, y - 2, x, y + 2), fill="#ff528b")
        image = tile.resize((cw * 3, ch * 3), Image.Resampling.NEAREST)
        # Number each card without drawing over the weapon or the cross.
        dest = (i % columns * cw * 3, i // columns * ch * 3)
        preview.alpha_composite(image, dest)
        ImageDraw.Draw(preview).text((dest[0] + 4, dest[1] + 4), str(i + 1), fill="white")
    preview.save(folder / "hand-check.png")
    return {"file": "hand-check.png"}
