"""Pixel ellipse shared by the Python map preview and the room editor."""
import json
import math
import re
from pathlib import Path

_RULES_PATH = Path(__file__).resolve().parents[2] / "app/src/shared/maker/shadowRules.json"
RULES = json.loads(_RULES_PATH.read_text(encoding="utf-8"))


def game_palette(game):
    """Read the configured game palette. Use the usual path in manually wired projects."""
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
        return re.findall(r"#[0-9a-fA-F]{6}\b", text)
    colors = []
    for line in text.splitlines():
        fields = line.split(maxsplit=3)
        if len(fields) < 3 or fields[3:] == ["transparent"] or not all(re.fullmatch(r"[0-9]{1,3}", v) for v in fields[:3]):
            continue
        rgb = tuple(map(int, fields[:3]))
        if max(rgb) <= 255:
            colors.append("#%02x%02x%02x" % rgb)
    return colors


def shadow_stamp(tile_width, footprint, palette):
    colors = (tuple(bytes.fromhex(c[1:])) for c in palette if re.fullmatch(r"#[0-9a-fA-F]{6}", c))
    darkest = min(colors, key=lambda c: sum(v * w for v, w in zip(c, RULES["luma"])), default=None)
    if darkest is None:
        return None

    span = sum(footprint) * tile_width / 2
    width = max(1, math.floor(span * RULES["widthRatio"] + .5))
    height = max(1, math.floor(span / 2 * RULES["heightRatio"] + .5))
    rgba = bytearray(width * height * 4)
    fill = bytes((*darkest, RULES["alpha"]))
    radius_squared = (width * height) ** 2
    for y in range(height):
        for x in range(width):
            dx = (2 * x + 1 - width) * height
            dy = (2 * y + 1 - height) * width
            if dx * dx + dy * dy <= radius_squared:
                start = (y * width + x) * 4
                rgba[start:start + 4] = fill
    return (width, height), (-(width // 2), -(height // 2)), rgba
