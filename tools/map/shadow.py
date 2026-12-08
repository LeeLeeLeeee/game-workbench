"""Pixel ellipse shared by the Python map preview and the room editor."""
import json
import math
import re
from pathlib import Path

_RULES_PATH = Path(__file__).resolve().parents[2] / "app/src/shared/maker/shadowRules.json"
RULES = json.loads(_RULES_PATH.read_text(encoding="utf-8"))


def game_palette(game):
    """Read the configured game palette. Use the usual path in manually wired projects."""
    game = game.resolve()
    config = game / ".workbench/settings.json"
    try:
        settings = json.loads(config.read_text(encoding="utf-8")) if config.is_file() else {}
        name = settings.get("palette") if isinstance(settings, dict) else None
        file = (game / (name if isinstance(name, str) and name else "palettes/game.gpl")).resolve()
        file.relative_to(game)
        text = file.read_text(encoding="utf-8")
    except (OSError, ValueError):
        return []
    if file.suffix.lower() != ".gpl":
        return re.findall(r"#[0-9a-f]{6}\b", text.lower())
    colors = []
    for line in text.splitlines():
        fields = line.split(maxsplit=3)
        if len(fields) < 3 or fields[3:] == ["transparent"] or not all(re.fullmatch(r"[0-9]{1,3}", v) for v in fields[:3]):
            continue
        rgb = tuple(map(int, fields[:3]))
        if max(rgb) <= 255:
            colors.append("#%02x%02x%02x" % rgb)
    return colors


def shadow_stamp(tile_width, footprint):
    span = sum(footprint) * tile_width / 2
    width = max(1, math.floor(span * RULES["widthRatio"] + .5))
    height = max(1, math.floor(span / 2 * RULES["heightRatio"] + .5))
    mask = bytearray(width * height)
    radius_squared = (width * height) ** 2
    for y in range(height):
        for x in range(width):
            dx = (2 * x + 1 - width) * height
            dy = (2 * y + 1 - height) * width
            if dx * dx + dy * dy <= radius_squared:
                mask[y * width + x] = 1
    return (width, height), (-(width // 2), -(height // 2)), mask


def _light(rgb):
    return sum(v * w for v, w in zip(rgb, RULES["luma"]))


def shade_ground(ground, stamps, palette):
    """Replace opaque pixels under the stamps, always reading the original ground."""
    colors = [tuple(bytes.fromhex(c[1:])) for c in palette if re.fullmatch(r"#[0-9a-fA-F]{6}", c)]
    if not colors or not stamps:
        return ground
    levels = [(rgb, _light(rgb)) for rgb in colors]
    darkest = min(levels, key=lambda entry: entry[1])[0]
    strength = RULES["strength"]
    mapped = {}
    shaded = ground.copy()
    source, target = ground.load(), shaded.load()
    for (width, height), mask, left, top in stamps:
        for y in range(max(0, -top), min(height, ground.height - top)):
            for x in range(max(0, -left), min(width, ground.width - left)):
                if not mask[y * width + x]:
                    continue
                at = (left + x, top + y)
                pixel = source[at]
                if pixel[3] != 255:
                    continue
                if pixel not in mapped:
                    light = _light(pixel)
                    aim = [v * (255 - strength) + d * strength for v, d in zip(pixel, darkest)]
                    darker = (rgb for rgb, level in levels if level < light)
                    rgb = min(darker, key=lambda c: sum((v * 255 - t) ** 2 for v, t in zip(c, aim)), default=pixel[:3])
                    mapped[pixel] = (*rgb, 255)
                target[at] = mapped[pixel]
    return shaded
