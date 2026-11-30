"""Map height fields, shared by the drawing and validation paths."""
import json
import re
from pathlib import Path

RULES = json.loads((Path(__file__).resolve().parents[2] / "app/src/shared/maker/heightRules.json").read_text(encoding="utf-8"))
FIELDS = ("heightStep", "heights", "stairs", "heightFaces")
UP = {"N": (0, -1), "W": (-1, 0)}


def read_height(settings, layout):
    step, rows, stairs, faces = (layout.get(name) for name in FIELDS)
    w, h = settings["size"]
    if (settings["view"] != "quarter" or type(step) is not int or step != settings["tileSize"] * RULES["stepRatio"]
            or not isinstance(faces, str) or not re.fullmatch(r"[a-z][a-z0-9_]{1,31}", faces)
            or not isinstance(rows, list) or len(rows) != h
            or not all(isinstance(row, str) and len(row) == w
                       and all("0" <= level <= str(RULES["maxLevel"]) for level in row) for row in rows)
            or not isinstance(stairs, list) or len(stairs) > w * h):
        raise ValueError("방의 높이 배치 형식을 읽을 수 없습니다.")
    seen = set()
    for stair in stairs:
        cell = stair.get("cell") if isinstance(stair, dict) else None
        if (not isinstance(cell, list) or len(cell) != 2 or not all(type(n) is int for n in cell)
                or not (0 <= cell[0] < w and 0 <= cell[1] < h) or tuple(cell) in seen
                or stair.get("up") not in RULES["stairDirections"]):
            raise ValueError("방의 계단 배치 형식을 읽을 수 없습니다.")
        seen.add(tuple(cell))
    if stairs or any(any(level != "0" for level in row) for row in rows):
        return dict(zip(FIELDS, (step, rows, stairs, faces)))
    return {}


def check_height(layout, footprints, wall_sets):
    w, h = layout["size"]
    step = layout["heightStep"]
    stairs = {tuple(stair["cell"]): stair["up"] for stair in layout["stairs"]}
    exits = {tuple(entry["cell"]) for entry in layout["exits"]}
    walls = layout["walls"]
    levels = layout["heights"]

    def inside(x, y):
        return 0 <= x < w and 0 <= y < h

    def landing(x, y, k):
        return inside(x, y) and int(levels[y][x]) == k and (x, y) not in stairs

    for y, row in enumerate(levels):
        for x, level in enumerate(row):
            k, stair = int(level), stairs.get((x, y))
            if not k and not stair:
                continue
            if walls[y][x]:
                raise ValueError(f"({x}, {y})에 벽이 있습니다. 벽을 지우거나 이 칸의 높이와 계단을 지우세요.")
            if (x, y) in exits:
                raise ValueError(f"({x}, {y})에 출구가 있습니다. 출구를 옮기거나 이 칸의 높이와 계단을 지우세요.")
            if stair:
                dx, dy = UP[stair]
                if k >= RULES["maxLevel"] or not landing(x + dx, y + dy, k + 1) or not landing(x - dx, y - dy, k):
                    raise ValueError(f"({x}, {y})의 계단 위에는 한 단 높은 평지, 아래에는 같은 높이의 평지 한 칸을 두세요.")
            for a, b in ((x + 1, y), (x, y + 1)):
                if not inside(a, b) or not (wall := walls[b][a]):
                    continue
                name, _, variant = wall.partition(":")
                height = wall_sets[name]["lowHeight" if variant == "low" else "height"]
                if height > (k + bool(stair)) * step:
                    raise ValueError(f"({a}, {b})의 벽이 ({x}, {y})의 단·계단보다 높습니다. 앞쪽 벽을 낮추거나 지우세요.")
    for prop in layout["props"]:
        x, y, name = prop["x"], prop["y"], prop["name"]
        width, length = footprints.get(name, (1, 1))
        for b in range(y, min(h, y + length)):
            for a in range(x, min(w, x + width)):
                if (a, b) in stairs or levels[b][a] != levels[y][x]:
                    raise ValueError(f"({a}, {b})의 {name} 프롭을 계단이 없는 같은 높이의 칸으로 옮기세요.")
    if wall_sets.get(layout["heightFaces"], {}).get("lowHeight") != step:
        raise ValueError(f"낮은 조각 높이가 {step}px인 벽 세트를 단과 계단의 옆면으로 고르세요.")
