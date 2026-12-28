"""Map height fields, shared by the drawing and validation paths."""
import json
import re
from pathlib import Path

from prop_geometry import placed_footprint
from top_walls import BOX

RULES = json.loads((Path(__file__).resolve().parents[2] / "app/src/shared/maker/heightRules.json").read_text(encoding="utf-8"))
FIELDS = ("heightStep", "heights", "stairs", "heightFaces")
UP = {"N": (0, -1), "W": (-1, 0)}


def limited_palette(colors):
    unique = list(dict.fromkeys(colors))
    return unique if len(unique) <= 64 else []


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
        return limited_palette(re.findall(r"#[0-9a-f]{6}\b", text.lower()))
    colors = []
    for line in text.splitlines():
        fields = line.split(maxsplit=3)
        if len(fields) < 3 or fields[3:] == ["transparent"] or not all(re.fullmatch(r"[0-9]{1,3}", v) for v in fields[:3]):
            continue
        rgb = tuple(map(int, fields[:3]))
        if max(rgb) <= 255:
            colors.append("#%02x%02x%02x" % rgb)
    return limited_palette(colors)


def height_face_colors(palette):
    if not isinstance(palette, (list, tuple)):
        return None
    colors = [color.lower() for color in palette if isinstance(color, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", color)]
    if not colors:
        return None

    def luma(color):
        return sum(value * weight for value, weight in zip(bytes.fromhex(color[1:]), (2126, 7152, 722)))

    return [min(colors, key=luma), max(colors, key=luma)]


def read_height(settings, layout):
    step, rows, stairs, faces = (layout.get(name) for name in FIELDS)
    w, h = settings["size"]
    # Empty heightFaces selects solid paint without a wall dependency.
    if (settings["view"] != "quarter" or type(step) is not int or not RULES["treads"] <= step <= settings["tileSize"]
            or not isinstance(faces, str) or (faces and not re.fullmatch(r"[a-z][a-z0-9_]{1,31}", faces))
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
        height = dict(zip(FIELDS, (step, rows, stairs, faces)))
        colors = layout.get("heightFaceColors")
        if isinstance(colors, list) and len(colors) == 2 and all(
                isinstance(color, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", color) for color in colors):
            height["heightFaceColors"] = colors
        if layout.get("autoHeightColors") is True:
            height["autoHeightColors"] = True
        return height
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
                wall_set = wall_sets[name]
                low = variant == "low"
                if wall_set.get("shape") == "box":
                    piece = layout["wallPieces"][b][a]
                    role = BOX["roles"][piece] if 0 <= piece < len(BOX["roles"]) else None
                    # A stepped corner still reaches the back height.
                    low = layout.get("lowFrontWalls") is True and role is not None and all(
                        side in BOX["quarter"]["front"] for side in role.removeprefix("outer-").removeprefix("inner-").split("-"))
                height = wall_set["lowHeight" if low else "height"]
                if height > (k + bool(stair)) * step:
                    raise ValueError(f"({a}, {b})의 벽이 ({x}, {y})의 단·계단보다 높습니다. 앞쪽 벽을 낮추거나 지우세요.")
    for prop in layout["props"]:
        x, y, name = prop["x"], prop["y"], prop["name"]
        width, length = placed_footprint(prop, footprints.get(name, (1, 1)))
        for b in range(y, min(h, y + length)):
            for a in range(x, min(w, x + width)):
                if (a, b) in stairs or levels[b][a] != levels[y][x]:
                    raise ValueError(f"({a}, {b})의 {name} 프롭을 계단이 없는 같은 높이의 칸으로 옮기세요.")
    if not layout["heightFaces"]:
        return
    faces = wall_sets.get(layout["heightFaces"], {})
    expected = layout["tileSize"] // 2 if faces.get("shape") == "box" else faces.get("lowHeight")
    if expected != step:
        raise ValueError(f"한 단이 {step}px인 벽 세트를 단과 계단의 옆면으로 고르세요.")


def project(layout, point, height=0):
    x, y = point
    t = layout["tileSize"]
    return (x - y + layout["size"][1]) * t / 2, (x + y) * t / 4 - height


def unproject(layout, point):
    x, y = point
    t = layout["tileSize"]
    difference = x * 2 / t - layout["size"][1]
    total = y * 4 / t
    return (total + difference) / 2, (total - difference) / 2


def height_sort_y(ground_y, height):
    return ground_y + height * RULES["sortHeightRatio"]


def add(a, b):
    return a[0] + b[0], a[1] + b[1]


class HeightGrid:
    def __init__(self, layout):
        self.layout = layout
        self.stairs = {tuple(entry["cell"]): entry["up"] for entry in layout["stairs"]}
        self.step = layout["heightStep"]

    def inside(self, cell):
        x, y = cell
        return 0 <= x < self.layout["size"][0] and 0 <= y < self.layout["size"][1]

    def level(self, cell):
        x, y = cell
        return int(self.layout["heights"][y][x]) if self.inside(cell) else 0

    def at(self, point):
        from math import floor
        u, v = unproject(self.layout, point)
        cell = floor(u), floor(v)
        up = self.stairs.get(cell)
        fraction = {"N": 1 - (v - cell[1]), "W": 1 - (u - cell[0])}.get(up, 0)
        return (self.level(cell) + fraction) * self.step


def tile_surfaces(layout, grid=None):
    from math import ceil, floor
    grid = grid or HeightGrid(layout)
    step = grid.step
    count = RULES["treads"]
    floor_info = layout.get("ground", {}).get("floor", {})
    hidden = {t["id"] for t in layout.get("terrains", ()) if t.get("draw") is False}
    cols, rows = layout["size"]
    directions = ((0, -1), (1, 0), (0, 1), (-1, 0))

    def tile(cell, level, up):
        x, y = cell
        surfaces = []

        def p(u, v, h=0):
            return project(layout, (x + u, y + v), h)

        def neighbor(dx, dy):
            return grid.level(add(cell, (dx, dy))) * step

        def face(kind, u, v, start, end, low, high):
            a, b = ((start, v), (end, v)) if kind == "south" else ((u, start), (u, end))
            bottom = low
            while bottom < high:
                top = min((bottom // step + 1) * step, high)
                surfaces.append(dict(kind=kind, low=bottom, high=top, rise=high, span=(start, end), start=p(*a), end=p(*b),
                                     points=(p(*a, top), p(*b, top), p(*b, bottom), p(*a, bottom))))
                bottom = top

        def top(u0, v0, u1, v1, height, rims=()):
            surfaces.append(dict(kind="top", height=height, rims=rims,
                                 points=(p(u0, v0, height), p(u1, v0, height), p(u1, v1, height), p(u0, v1, height))))

        if not up:
            height = level * step
            def bottom(dx, dy):
                low = neighbor(dx, dy)
                if not floor_info or layout["terrain"][y][x] not in floor_info["styles"]:
                    return low
                other = add(cell, (dx, dy))
                base = height - floor_info["thickness"]
                if not grid.inside(other) or layout["terrain"][y + dy][x + dx] in hidden:
                    return base
                up = grid.stairs.get(other)
                reaches = (up == "N" and dy == 1) or (up == "W" and dx == 1)
                return max(base, low + reaches * step)

            face("south", 0, 1, 0, 1, bottom(0, 1), height)
            face("east", 1, 0, 0, 1, bottom(1, 0), height)
            rims = []
            for i, (dx, dy) in enumerate(directions):
                other = grid.stairs.get(add(cell, (dx, dy)))
                reaches_top = (other == "N" and dy == 1) or (other == "W" and dx == 1)
                if neighbor(dx, dy) + reaches_top * step < height:
                    rims.append(i)
            top(0, 0, 1, 1, height, rims)
        else:
            north = up == "N"
            side = add(cell, (1, 0) if north else (0, 1))
            joined = grid.stairs.get(side) == up and grid.level(side) == level

            def boundary(i):
                return level * step + floor(i * step / count + .5)

            for i in range(count, 0, -1):
                start, end = 1 - i / count, 1 - (i - 1) / count
                high, low = boundary(i), boundary(i - 1)
                if not joined:
                    face("east" if north else "south", 1, 1, start, end, grid.level(side) * step, high)
                face("south" if north else "east", end, end, 0, 1, low, high)
                top(0, start, 1, end, high) if north else top(start, 0, end, 1, high)
        bands = {}
        for surface in surfaces:
            band = ceil(surface["height"] / step) - 1 if surface["kind"] == "top" else max(0, floor(surface["low"] / step))
            bands.setdefault(band, []).append(surface)
        center_y = p(.5, .5)[1]
        return [dict(cell=cell, sortY=height_sort_y(center_y, band * step), surfaces=surfaces)
                for band, surfaces in bands.items()]

    return sorted((band for y in range(rows) for x in range(cols)
                   if (up := grid.stairs.get(cell := (x, y))) or grid.level(cell)
                   for band in tile(cell, grid.level(cell), up)), key=lambda item: item["sortY"])


def inside_surface(points, at):
    x, y = at
    signs = [(bx - ax) * (y - ay) - (by - ay) * (x - ax)
             for (ax, ay), (bx, by) in zip(points, (*points[1:], points[0]))]
    return max(signs) <= 1e-9 or min(signs) >= -1e-9


def height_images(ground, grid, corner):
    """Move the ground texture to each visible top, then draw the risers."""
    from math import ceil, floor, hypot
    from PIL import Image

    def bounds(points):
        xs, ys = zip(*points)
        return floor(min(xs)), floor(min(ys)), ceil(max(xs)), ceil(max(ys))

    layout, step = grid.layout, grid.step
    width, height = ground.size
    tiles = tile_surfaces(layout, grid)
    pixels = ground.load()
    base = ground.copy()
    base_pixels = base.load()
    for u, v in dict.fromkeys(tile["cell"] for tile in tiles):
        polygon = [project(layout, p) for p in ((u, v), (u + 1, v), (u + 1, v + 1), (u, v + 1))]
        x0, y0, x1, y1 = bounds(polygon)
        for y in range(max(0, y0), min(height, y1)):
            for x in range(max(0, x0), min(width, x1)):
                a, b = unproject(layout, (x + .5, y + .5))
                if floor(a) == u and floor(b) == v:
                    base_pixels[x, y] = (0, 0, 0, 0)
    dark, light = (tuple(bytes.fromhex(color[1:])) + (255,)
                   for color in layout.get("heightFaceColors", ("#262626", "#e6e6e6")))
    corner_pixels = corner.load() if corner is not None else None
    t = layout["tileSize"]
    styles = layout.get("ground", {}).get("floor", {}).get("styles", {})
    hidden = {t["id"] for t in layout.get("terrains", ()) if t.get("draw") is False}
    sprites = []
    for tile in tiles:
        cx, cy = tile["cell"]
        terrain = layout["terrain"][cy][cx] if styles else None
        style = None if tile["cell"] in grid.stairs and terrain in hidden else styles.get(terrain)
        left, top, right, bottom = bounds([p for s in tile["surfaces"] for p in s["points"]])
        piece = Image.new("RGBA", (right - left, bottom - top))
        rendered = piece.load()
        for s in tile["surfaces"]:
            x0, y0, x1, y1 = bounds(s["points"])
            for y in range(y0, y1):
                for x in range(x0, x1):
                    px, py = x + .5, y + .5
                    if not inside_surface(s["points"], (px, py)):
                        continue
                    out = x - left, y - top
                    if s["kind"] == "top":
                        sy = y + s["height"]
                        if not (0 <= x < width and 0 <= sy < height):
                            continue
                        rendered[out] = pixels[x, sy]
                        for edge in s["rims"]:
                            (ax, ay), (bx, by) = s["points"][edge], s["points"][(edge + 1) % 4]
                            cross = (bx - ax) * (py - ay) - (by - ay) * (px - ax)
                            if abs(cross) <= hypot(bx - ax, by - ay):
                                rendered[out] = light if edge in (1, 2) else dark
                    else:
                        (ax, ay), (bx, by) = s["start"], s["end"]
                        u = (px - ax) / (bx - ax)
                        if style:
                            edge = ceil(ay + u * (by - ay) - .5) - 1
                            color = pixels[x, edge]
                            if y + s["rise"] - edge > style["drop"]:
                                tint = bytes.fromhex(style["color"][1:]) if "color" in style else color[:3]
                                lightness = style["left" if s["kind"] == "south" else "right"]
                                color = tuple((c * lightness + 50) // 100 for c in tint) + (color[3],)
                            rendered[out] = color
                            continue
                        f = s["span"][0] + u * (s["span"][1] - s["span"][0])
                        sx = min(t - 1, max(0, floor(f * t / 2 if s["kind"] == "south" else t - f * t / 2)))
                        sy = floor(t / 4 + f * t / 4 + py - (ay + u * (by - ay)) + step + s["low"])
                        if corner_pixels is None:
                            rendered[out] = dark
                        elif 0 <= sy < corner.height:
                            rendered[out] = corner_pixels[sx, sy]
        sprites.append(((0, tile["sortY"], -1), left, top, piece))
    return base, sprites
