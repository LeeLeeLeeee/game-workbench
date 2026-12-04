"""Pixel measurements and review pictures for held items."""
import json
import math

import status
from step_state import WEAPON_POSE_ANGLES
from request_check import registered_root
import numpy as np
from PIL import Image, ImageDraw


def icon_tip(icon, grip):
    ys, xs = np.where(icon[..., 3] == 255)
    if not len(xs):
        raise ValueError("확정한 아이콘이 비어 있습니다.")
    far = np.argmax((xs - grip[0]) ** 2 + (ys - grip[1]) ** 2)
    return int(xs[far]), int(ys[far])


def icon_length(icon, grip):
    return math.dist(grip, icon_tip(icon, grip))


def shaft_width(icon, grip):
    """Count opaque pixels across the grip, perpendicular to the grip-to-tip line."""
    tip = icon_tip(icon, grip)
    dx, dy = tip[0] - grip[0], tip[1] - grip[1]
    length = math.hypot(dx, dy)
    if not length:
        return 1
    gx, gy = grip
    height, width = icon.shape[:2]
    if icon[gy, gx, 3] == 0:
        return None
    span = 1
    for direction in (-1, 1):
        for step in range(1, width + height):
            x = round(gx - direction * step * dy / length)
            y = round(gy + direction * step * dx / length)
            if not (0 <= x < width and 0 <= y < height and icon[y, x, 3]):
                break
            span += 1
    return span


def character_basis(d, made_for):
    """First frame of the registered base picture and its recorded hand, when available."""
    try:
        root = registered_root(d)
        folder = (root / made_for).resolve()
        folder.relative_to(root)
        meta = (folder / "asset.json").resolve()
        meta.relative_to(folder)
        asset = json.loads(meta.read_text(encoding="utf-8")) if meta.is_file() else {}
        base = next((name for name in ("기준그림", "base") if (folder / f"{name}.png").is_file()), None)
        if base is None:
            return None, None
        png = (folder / f"{base}.png").resolve()
        png.relative_to(folder)
        motion = asset.get("motions", {}).get(base, {})
        with Image.open(png) as image:
            width = motion.get("frameWidth", image.width)
            height = motion.get("frameHeight", image.height)
            if not (type(width) is int and 0 < width <= image.width and type(height) is int and 0 < height <= image.height):
                return None, None
            canvas = image.crop((0, 0, width, height)).convert("RGBA")
        hand = motion.get("hand") or {}
        frames = hand.get("frames")
        if (hand.get("version") != 1 or hand.get("source") not in ("rig", "hold", "marked")
                or not isinstance(frames, list) or not frames or len(frames) != motion.get("frameCount")):
            return canvas, None
        frame = frames[0]
        if not isinstance(frame, dict):
            return canvas, None
        at = frame.get("at")
        if (not isinstance(at, list) or len(at) != 2 or not all(type(v) is int for v in at)
                or not (0 <= at[0] < width and 0 <= at[1] < height)
                or frame.get("pose") not in WEAPON_POSE_ANGLES or frame.get("layer") not in ("front", "back")):
            return canvas, None
        return canvas, frame
    except (status.Stop, OSError, ValueError, TypeError, AttributeError, RuntimeError):
        return None, None


def compose_held(canvas, hand, frame, grip):
    """Same placement and drawing order as equipment, in unscaled pixels."""
    weapon = Image.fromarray(frame)
    x, y = (hand["at"][axis] - grip[axis] for axis in range(2))
    left, top = min(0, x), min(0, y)
    right, bottom = max(canvas.width, x + weapon.width), max(canvas.height, y + weapon.height)
    result = Image.new("RGBA", (right - left, bottom - top))
    if hand["layer"] == "back":
        result.alpha_composite(weapon, (x - left, y - top))
    result.alpha_composite(canvas, (-left, -top))
    if hand["layer"] == "front":
        result.alpha_composite(weapon, (x - left, y - top))
    return result


def save_held_review(d, step, canvas, hand, frame, grip, outputs):
    file = f"{step}/review/held-character.png"
    compose_held(canvas, hand, frame, grip).save(d / file)
    outputs.append({"file": file, "label": "기준 그림에 무기를 쥐어 준 모습"})


def grip_sheet(img, grip=None):
    scale, pad = 12, 24
    h, w = img.shape[:2]
    out = Image.new("RGBA", (w * scale + pad, h * scale + pad), (36, 40, 48, 255))
    out.alpha_composite(Image.fromarray(img).resize((w * scale, h * scale), Image.Resampling.NEAREST), (pad, pad))
    draw = ImageDraw.Draw(out)
    for x in range(w + 1):
        xx = pad + x * scale
        draw.line((xx, pad, xx, pad + h * scale), fill=(110, 115, 125, 110))
        if x < w and x % 2 == 0:
            draw.text((xx + 1, 8), str(x), fill="white")
    for y in range(h + 1):
        yy = pad + y * scale
        draw.line((pad, yy, pad + w * scale, yy), fill=(110, 115, 125, 110))
        if y < h and y % 2 == 0:
            draw.text((1, yy), str(y), fill="white")
    if grip is not None:
        x, y = (pad + (v + 0.5) * scale for v in grip)
        draw.ellipse((x - 7, y - 7, x + 7, y + 7), outline="#ff3b70", width=2)
        draw.line((x - 10, y, x + 10, y), fill="#ff3b70", width=2)
        draw.line((x, y - 10, x, y + 10), fill="#ff3b70", width=2)
    return out
