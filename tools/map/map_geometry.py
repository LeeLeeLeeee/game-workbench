"""Map colour sampling, terrain classification and tile-grid geometry. No sprite cleanup."""
import copy
from collections import Counter
import json
import math
import re
import struct
import zlib
from functools import cache
from pathlib import Path

import numpy as np

from map_height import RULES as HEIGHT_RULES, height_images, height_sort_y, read_height, unproject
from tileset_geometry import choose_variant, RULES, normalize_blob, tile_mask, tile_size
from prop_geometry import placed_footprint
from top_walls import BOX


# The app's stand-in characters (app/src/shared/maker/standin.ts) and their tags. They have no files.
STANDINS = [("@hero", "player"), ("@enemy", "enemy")]
STANDIN_ITEM = "@item"


def asset_name(value):
    return isinstance(value, str) and re.fullmatch(r"[a-z][a-z0-9_]{1,31}", value) is not None


def valid_settings(s):
    def names(v):
        return isinstance(v, list) and all(asset_name(n) for n in v) and len(set(v)) == len(v)
    return (isinstance(s, dict) and isinstance(s.get("size"), list) and len(s["size"]) == 2
            and all(type(n) is int and 8 <= n <= 128 for n in s["size"])
            and type(s.get("tileSize")) is int and 8 <= s["tileSize"] <= 64
            and s.get("view") in ("side", "top-down", "quarter") and not (s["view"] == "quarter" and s["tileSize"] % 2)
            and names(s.get("tilesets")) and names(s.get("props"))
            and names(s.get("wallSets", [])) and (s["view"] != "side" or not s.get("wallSets"))
            and isinstance(s.get("description"), str) and len(s["description"]) <= 2000)


def valid_brightness(value):
    return type(value) is int and 10 <= value <= 100


def valid_front_walls(s, layout):
    if "brightOutside" in layout and (s["view"] != "quarter" or type(layout["brightOutside"]) is not bool):
        return False
    return "lowFrontWalls" not in layout or (s["view"] == "quarter" and layout.get("version") in (2, 3)
                                              and type(layout["lowFrontWalls"]) is bool)


def valid_layout(s, layout, ids):
    def point(x, y):
        return type(x) is int and type(y) is int and 0 <= x < s["size"][0] and 0 <= y < s["size"][1]
    if not (isinstance(layout, dict) and (layout.get("version", 1) in (1, 2, HEIGHT_RULES["mapVersion"])
            or (layout.get("version") == 4 and s["view"] == "side"))
            and valid_brightness(layout.get("brightness", 100)) and valid_front_walls(s, layout)
            and isinstance(layout.get("terrain"), list) and len(layout["terrain"]) == s["size"][1]
            and all(isinstance(row, list) and len(row) == s["size"][0] and all(isinstance(t, str) and t in ids for t in row) for row in layout["terrain"])
            and isinstance(layout.get("props"), list) and len(layout["props"]) <= 1024
            and all(isinstance(p, dict) and asset_name(p.get("name"))
                    and (layout.get("version", 1) >= 2 or p["name"] in s["props"])
                    and point(p.get("x"), p.get("y")) for p in layout["props"])):
        return False
    if layout.get("version", 1) == 1:
        return True
    if layout.get("version") == HEIGHT_RULES["mapVersion"]:
        try:
            read_height(s, layout)
        except ValueError:
            return False
    return valid_v2(s, layout, ids, point)


# 앱의 shared/maker/map.ts mapTerrainLabel과 같은 공백 문자, 같은 길이(코드 포인트) 기준입니다.
TERRAIN_LABEL_EDGE = re.compile(r"^[\t-\r\x1c-\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]|[\t-\r\x1c-\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]$")


def terrain_label(value):
    return isinstance(value, str) and not TERRAIN_LABEL_EDGE.search(value) and 1 <= len(value) <= 20


def valid_terrain_order(layout):
    if "terrainOrder" not in layout:
        return True
    terrains, order = layout.get("terrains"), layout["terrainOrder"]
    if not (isinstance(terrains, list) and all(isinstance(t, dict) and isinstance(t.get("id"), str) for t in terrains)
            and isinstance(order, list) and all(isinstance(id, str) for id in order)):
        return False
    room_ids = {t["id"] for t in terrains}
    hidden = {t["id"] for t in terrains if t.get("draw") is False}
    return len(terrains) == len(order) == len(room_ids) and set(order) == room_ids and set(order[:len(hidden)]) == hidden


def valid_sound(value):
    """앱의 shared/motionSounds.ts isRoomMusic과 같은 기준입니다."""
    return (isinstance(value, dict) and isinstance(value.get("sound"), str)
            and re.fullmatch(r"[a-z][a-z0-9-]{0,47}", value["sound"]) is not None
            and type(value.get("volume")) is int and 0 <= value["volume"] <= 100)


PROP_STATES = ("open", "broken", "flipped")  # 앱의 shared/maker/prop.ts PROP_STATES


def play_id(value):
    return isinstance(value, str) and re.fullmatch(r"[a-z][a-z0-9-]{0,47}", value) is not None


def valid_arrival(arrival):
    """앱의 shared/maker/map.ts validArrival과 같은 기준입니다."""
    return (isinstance(arrival, dict)
            and ("prop" not in arrival or type(arrival["prop"]) is int and arrival["prop"] >= 0)
            and ("state" not in arrival or "prop" in arrival and arrival["state"] in PROP_STATES)
            and all(key not in arrival or play_id(arrival[key]) for key in ("sound", "effect"))
            and ("hide" not in arrival or arrival["hide"] is True)
            and ("hideMs" not in arrival or arrival.get("hide") is True and "prop" in arrival and "state" not in arrival
                 and type(arrival["hideMs"]) is int and arrival["hideMs"] > 0))


def valid_goal(goal, cols, rows):
    """앱의 shared/maker/map.ts isRoomGoal과 같은 기준입니다. 모을 것 없이 도착만 하면 item은 null, count는 0입니다."""
    if not valid_arrival(goal) or "item" not in goal:
        return False
    count, area = goal.get("count"), goal.get("area")
    if type(count) is not int:
        return False
    if goal["item"] is None:
        if count != 0 or "collectedSound" in goal:
            return False
    elif not (asset_name(goal["item"]) or goal["item"] == STANDIN_ITEM) or not 1 <= count <= 999:
        return False
    if not isinstance(area, list) or len(area) != 4 or any(type(n) is not int for n in area):
        return False
    x, y, width, height = area
    return (x >= 0 and y >= 0 and width >= 1 and height >= 1 and x + width <= cols and y + height <= rows
            and ("showMs" not in goal or type(goal["showMs"]) is int and 0 < goal["showMs"] <= 10000)
            and ("collectedSound" not in goal or valid_sound(goal["collectedSound"])))


def quarter_sides(style):
    if not isinstance(style, dict):
        return False
    if not all(type(style.get(k)) is int and 0 <= style[k] <= limit for k, limit in (("left", 100), ("right", 100), ("drop", 64))):
        return False
    return "color" not in style or (isinstance(style["color"], str) and bool(re.fullmatch(r"#[0-9a-f]{6}", style["color"])))


def valid_v2(s, layout, ids, in_map):
    # "hazard": walkable ground that sends the player back in play; the room editor's pass brush paints it.
    allowed = ("walk", "block", "platform", "hazard") if s["view"] == "side" else ("walk", "block", "hazard")
    cols, rows = s["size"]

    def entries(key, check):
        values = layout.get(key)
        return isinstance(values, list) and all(isinstance(v, dict) and check(v) for v in values)

    def grid(key, check):
        values = layout.get(key)
        return (isinstance(values, list) and len(values) == rows
                and all(isinstance(row, list) and len(row) == cols and all(check(v) for v in row) for row in values))

    def pair(value, *, allow_integral_floats=False):
        return (isinstance(value, list) and len(value) == 2
                and all(type(n) is int or (allow_integral_floats and type(n) is float and n.is_integer()) for n in value))

    def positive(value):
        return type(value) in (int, float) and value > 0 and value < math.inf

    def order(value):
        return type(value) is int and value >= 0

    if any(layout.get(k) != s[k] for k in ("size", "view", "tileSize")):
        return False
    if not entries("terrains", lambda t: isinstance(t.get("id"), str) and t["id"] in ids
                   and t.get("pass") in allowed and type(t.get("draw", True)) is bool
                   and type(t.get("slip", 0)) is int and 0 <= t.get("slip", 0) <= 100
                   and ("label" not in t or terrain_label(t["label"]))
                   and ("material" not in t or asset_name(t["material"]))):
        return False
    if not valid_terrain_order(layout):
        return False
    if not entries("props", lambda p: ("pass" not in p or p["pass"] in allowed) and pair(p.get("offset", [0, 0]))
                   and positive(p.get("scale", 1)) and order(p.get("order", 0)) and type(p.get("front", False)) is bool
                   and ("standLine" not in p or (layout.get("version") == 4 and p.get("pass") == "platform"
                        and isinstance(p["standLine"], list) and len(p["standLine"]) == 3
                        and all(type(v) is int and 0 <= v <= 65536 for v in p["standLine"])
                        and p["standLine"][0] < p["standLine"][1] and p["standLine"][2] < 65536))
                   and ("blockBy" not in p or (p["blockBy"] == "collision" and p.get("pass", None if s["view"] == "side" else "block") == "block"))
                   and ("swapFootprint" not in p or (s["view"] == "quarter" and p.get("facing") == "left" and type(p["swapFootprint"]) is bool))
                   and p.get("facing", "right") in ("left", "right")):
        return False
    if not entries("wallSets", lambda w: asset_name(w.get("name")) and type(w.get("height")) is int
                   and type(w.get("lowHeight")) is int and w["height"] >= w["lowHeight"] > 0):
        return False
    wall_names, quarter_boxes = set(), set()
    for wall in layout["wallSets"]:
        name = wall["name"]
        if s["view"] != "quarter" or "shape" not in wall:
            if name in quarter_boxes:
                return False
            wall_names.add(name)
            if s["view"] == "quarter":
                wall_names.add(name + ":low")
            continue
        tile = s["tileSize"]
        quarter = BOX["quarter"]
        heights = int(tile * quarter["highHeight"]), math.floor(tile * quarter["lowHeight"] + .5)
        if (wall["shape"] != "box" or name in wall_names
                or (wall["height"], wall["lowHeight"]) != heights):
            return False
        wall_names.add(name)
        quarter_boxes.add(name)
    if not grid("walls", lambda w: w is None or (s["view"] != "side" and isinstance(w, str) and w in wall_names)):
        return False
    if not grid("wallPieces", lambda p: type(p) is int and p >= -1):
        return False
    if quarter_boxes and any(
            piece >= len(BOX["roles"]) and layout["walls"][y][x] in quarter_boxes
            for y, row in enumerate(layout["wallPieces"]) for x, piece in enumerate(row)):
        return False
    if s["view"] == "quarter" and "wallPieceOverrides" in layout:
        overrides = layout["wallPieceOverrides"]
        if not isinstance(overrides, list) or not all(pair(cell) and in_map(*cell)
                and layout["walls"][cell[1]][cell[0]] not in quarter_boxes for cell in overrides):
            return False
    if not entries("exits", lambda e: isinstance(e.get("id"), str) and bool(e["id"]) and pair(e.get("cell")) and in_map(*e["cell"])
                   and ("width" not in e or type(e["width"]) is int and e["width"] > 0)
                   and ("framePosition" not in e or e["framePosition"] == "cell")
                   and ("frameFlip" not in e or e["frameFlip"] is True)
                   and ("opens" not in e or e["opens"] in ("enemy-clear", "switch", "key") or (e["opens"] == "task" and "task" in layout))
                   and ("markerEffect" not in e or play_id(e["markerEffect"])) and ("arrival" not in e or valid_arrival(e["arrival"]))
                   and all(k not in e or asset_name(e[k]) for k in ("frame", "openFrame", "lockedFrame"))):
        return False
    exits = layout["exits"]
    if len({e["id"] for e in exits}) != len(exits) or len({tuple(e["cell"]) for e in exits}) != len(exits):
        return False
    if not entries("passEdits", lambda e: in_map(e.get("x"), e.get("y")) and e.get("pass") in allowed):
        return False
    if not entries("actors", lambda a: (asset_name(a.get("asset")) or (a.get("asset"), a.get("tag")) in STANDINS) and pair(a.get("at"), allow_integral_floats=True) and positive(a.get("scale"))
                   and ("spawn" not in a or isinstance(a["spawn"], dict) and type(a["spawn"].get("nextWhenLeft", 0)) is int
                        and a["spawn"].get("nextWhenLeft", 0) >= 0)
                   and isinstance(a.get("tag"), str) and order(a.get("order"))):
        return False
    if "items" in layout and not entries("items", lambda item: (asset_name(item.get("asset")) or item.get("asset") == STANDIN_ITEM)
                                        and pair(item.get("at")) and order(item.get("order"))
                                        and ("role" not in item or item["role"] == "key")
                                        and ("pickup" not in item or item["pickup"] is False)
                                        and ("still" not in item or item["still"] is True)):
        return False
    if "task" in layout:
        task = layout["task"]
        if not isinstance(task, dict) or not ("fell" in task or "seconds" in task):
            return False
        if any(key in task and (type(task[key]) is not int or task[key] < 1) for key in ("fell", "seconds")):
            return False
        if task.get("end") != "win" and not (task.get("end") == "lose" and "fell" in task and "seconds" in task):
            return False
    if "goal" in layout and not valid_goal(layout["goal"], cols, rows):
        return False
    if any(key in layout and not valid_sound(layout[key]) for key in ("ambience", "pickupSound")):
        return False
    if not entries("tilesets", lambda t: asset_name(t.get("name")) and isinstance(t.get("upper"), str) and t["upper"] in ids
                   and "lower" in t and (t["lower"] is None or (isinstance(t["lower"], str)
                   and t["lower"] in ids and t["upper"] != t["lower"]))):
        return False
    feet = layout.get("feet")
    if not isinstance(feet, dict) or not all(asset_name(name) and pair(at) for name, at in feet.items()) or type(layout.get("seed")) is not int:
        return False
    marks = ".#=!" if s["view"] == "side" else ".#!"
    rendered = layout.get("pass")
    ground = layout.get("ground")
    if not isinstance(ground, dict):
        return False
    if "display" in ground and (s["view"] != "quarter" or ground["display"] != "smooth"):
        return False
    if "smoothOutside" in ground and (ground["smoothOutside"] is not True or "display" not in ground):
        return False
    if "smoothCliff" in ground and ("display" not in ground or not quarter_sides(ground["smoothCliff"])):
        return False
    size = list(canvas(s))
    if "floor" in ground:
        floor = ground["floor"]
        if s["view"] != "quarter" or not isinstance(floor, dict):
            return False
        depth, styles = floor.get("thickness"), floor.get("styles")
        if type(depth) is not int or not 1 <= depth <= 64 or not isinstance(styles, dict) or not styles:
            return False
        for terrain, style in styles.items():
            if terrain not in ids or not quarter_sides(style):
                return False
        size[1] += depth
    return (isinstance(rendered, list) and len(rendered) == rows
            and all(isinstance(row, str) and len(row) == cols and all(c in marks for c in row) for row in rendered)
            and {k: v for k, v in ground.items() if k not in ("motion", "floor", "display", "smoothOutside", "smoothCliff")} == {"file": "map-ground.png", "size": size})


def valid_fix(s, edits, layout):
    if not isinstance(layout, dict) or not isinstance(layout.get("terrains"), list):
        return False
    ids = {t["id"] for t in layout["terrains"] if isinstance(t, dict) and isinstance(t.get("id"), str)}
    if not valid_layout(s, layout, ids) or not isinstance(edits, dict) or set(edits) != {"terrain", "props"}:
        return False
    cells, props = edits["terrain"], edits["props"]
    if not isinstance(cells, list) or not isinstance(props, list) or not 0 < len(cells) + len(props) or len(cells) > 128 * 128 or len(props) > 1024:
        return False
    def point(p):
        return all(type(p.get(k)) is int and 0 <= p[k] < s["size"][i] for i, k in enumerate(("x", "y")))
    return (all(isinstance(c, dict) and point(c) and isinstance(c.get("terrain"), str) and c["terrain"] in ids for c in cells)
            and all(isinstance(p, dict) and point(p) and type(p.get("index")) is int and 0 <= p["index"] < len(layout["props"]) for p in props)
            and len({(c["x"], c["y"]) for c in cells}) == len(cells) and len({p["index"] for p in props}) == len(props))


def apply_fix(layout, edits):
    result = copy.deepcopy(layout)
    for c in edits["terrain"]:
        result["terrain"][c["y"]][c["x"]] = c["terrain"]
    for p in edits["props"]:
        result["props"][p["index"]].update(x=p["x"], y=p["y"])
    return result


def rgb(color):
    return tuple(int(color[i:i + 2], 16) for i in (1, 3, 5))


def representative(image):
    import numpy as np
    a = np.asarray(image.convert("RGBA"))
    opaque = a[..., :3][a[..., 3] == 255]
    if not len(opaque):
        raise ValueError("재질의 색을 읽을 수 없습니다.")
    return "#" + "".join(f"{v:02x}" for v in np.rint(opaque.mean(0)).astype(int))


def classify(image, terrains):
    import numpy as np
    pixels = np.asarray(image.convert("RGB"), dtype=np.int32)
    colors = np.array([rgb(t["color"]) for t in terrains], dtype=np.int32)
    closest = ((pixels[..., None, :] - colors) ** 2).sum(-1).argmin(-1)
    return [[terrains[i]["id"] for i in row] for row in closest]


def material_features(pixels):
    light = pixels.mean(axis=-1, keepdims=True)
    # Compare colour independently of most lighting changes. The light term
    # still distinguishes materials with similar hues, including greys.
    return np.concatenate(((pixels - light) / (light + 12), light / 510), axis=-1)


def side_ground(image, solid, air, layout, drawing, warnings=None):
    width, height = image.size
    mask = np.zeros((height, width), dtype=bool)

    def point(v):
        return (isinstance(v, list) and len(v) == 2 and all(type(i) is int for i in v)
                and 0 <= v[0] < width and 0 <= v[1] < height)

    boxes = layout.get("solid", [])
    if isinstance(boxes, list):
        for box in boxes:
            if isinstance(box, list) and len(box) == 4 and all(type(i) is int for i in box):
                x, y, right, bottom = box
                mask[max(y, 0):max(0, bottom + 1), max(x, 0):max(0, right + 1)] = True
    hints = {}
    standing = layout.get("standing", [])
    if isinstance(standing, list):
        for x, y in filter(point, standing):
            hints[x, y] = False
            if y + 1 < height:
                hints[x, y + 1] = True
    for cell in drawing:
        x, y, key = cell["x"], cell["y"], cell["key"]
        if not point([x, y]):
            continue
        if key in (solid, air, "structure:wall", "structure:hole", "structure:entrance"):
            hints[x, y] = key in (solid, "structure:wall")
        if key == "structure:entrance" and y + 1 < height:
            hints[x, y + 1] = True

    ambiguous = not mask.any()
    pixels = np.asarray(image.convert("RGB"), dtype=float)
    if warnings is not None and not ambiguous:
        edges = mask[1:] & ~mask[:-1]
        contrast = np.abs(np.diff(pixels, axis=0)).max(-1)[edges]
        if len(contrast) and (contrast < 20).mean() >= .5:
            warnings.append("적힌 땅의 윗면과 그림의 경계가 잘 맞지 않습니다. 발판과 바닥을 확인하세요.")
    if ambiguous:
        # Split the picture into two regions. Only geometry decides which is walkable.
        floor = np.median(pixels[-1], axis=0)
        other = pixels.reshape(-1, 3)[np.square(pixels - floor).sum(-1).argmax()]
        for _ in range(8):
            mask = np.square(pixels - floor).sum(-1) < np.square(pixels - other).sum(-1)
            if not mask.any() or mask.all():
                break
            floor, other = pixels[mask].mean(0), pixels[~mask].mean(0)
        votes = [1 if mask[y, x] == value else -1 for (x, y), value in hints.items()]
        score = mask[-1].mean() - mask[height // 3:2 * height // 3].mean()
        if votes and sum(votes) != 0:
            score = sum(votes) / len(votes)
        if score < 0:
            mask = ~mask
    for (x, y), value in hints.items():
        mask[y, x] = value
    return np.where(mask, solid, air).tolist(), ambiguous


def fill_decorations(grid, cells, base):
    # Grow the surrounding ground one ring at a time, independently of scan order.
    pending = set(map(tuple, cells))
    width, height = len(grid[0]), len(grid)
    while pending:
        fill = {}
        for x, y in pending:
            near = Counter(grid[j][i] for i, j in ((x-1, y), (x+1, y), (x, y-1), (x, y+1))
                           if 0 <= i < width and 0 <= j < height and (i, j) not in pending)
            if near:
                fill[x, y] = max(near, key=lambda k: (near[k], k == base))
        if not fill:
            for x, y in pending:
                grid[y][x] = base
            break
        for (x, y), key in fill.items():
            grid[y][x] = key
        pending.difference_update(fill)


def adjacent(x, y):
    return ((x-1, y), (x+1, y), (x, y-1), (x, y+1))


def pixel_components(labels):
    # Join overlapping runs of equal colour, without connecting diagonals.
    starts = np.ones_like(labels, dtype=bool)
    starts[:, 1:] = labels[:, 1:] != labels[:, :-1]
    runs = starts.cumsum(dtype=np.int32).reshape(labels.shape) - 1
    parent = np.arange(runs[-1, -1] + 1, dtype=np.int32)
    joins = (labels[1:] == labels[:-1]) & (starts[1:] | starts[:-1]) & (labels[1:] >= 0)
    a, b = runs[1:][joins], runs[:-1][joins]
    while len(a):
        np.minimum.at(parent, np.maximum(a, b), np.minimum(a, b))
        while not np.array_equal(parent, parent[parent]):
            parent = parent[parent]
        a, b = parent[a], parent[b]
        diff = a != b
        a, b = a[diff], b[diff]
    return parent[runs]


def bridges(counts, anchors):
    # Prefer fewer repainted cells, then more pixels from this component.
    import heapq
    linked = {min(anchors)}
    added = set()
    while not anchors <= linked:
        queue = [(0, 0, pos) for pos in linked]
        heapq.heapify(queue)
        previous = {}
        seen = set()
        found = None
        while queue:
            cost, shade, pos = heapq.heappop(queue)
            if pos in seen:
                continue
            seen.add(pos)
            if cost and pos in anchors:
                found = pos
                break
            if cost == 0:
                linked.add(pos)
            for cell in adjacent(*pos):
                if cell in seen or cell not in counts:
                    continue
                paint = cell not in anchors and cell not in linked
                rank = (cost + paint, shade - (counts[cell] if paint else 0))
                if cell in previous and previous[cell][0] <= rank:
                    continue
                previous[cell] = (rank, pos)
                heapq.heappush(queue, (*rank, cell))
        if found is None:
            break
        while found not in linked:
            linked.add(found)
            if found not in anchors:
                added.add(found)
            found = previous[found][1]
    return added


def reconnect(grid, labels, ids, box):
    rows, cols = len(grid), len(grid[0])
    height, width = labels.shape
    y, x = np.ogrid[:height, :width]
    if box is None:
        u, v = (x + .5) * cols / width, (y + .5) * rows / height
    else:
        bx, by, bw, bh = box
        a, b = (x + .5 - bx) * (cols + rows) / bw, (y + .5 - by) * (cols + rows) / bh
        u, v = (a + b - rows) / 2, (b - a + rows) / 2
    valid = (labels >= 0) & (u >= 0) & (u < cols) & (v >= 0) & (v < rows)
    cells = v.astype(np.int32) * cols + u.astype(np.int32)
    area = cols * rows
    code = pixel_components(labels)[valid].astype(np.int64) * area + cells[valid]
    keys, indices, sizes = np.unique(code, return_index=True, return_counts=True)
    kinds = labels[valid][indices]
    groups = {}
    for key, size, kind in zip(keys.tolist(), sizes.tolist(), kinds.tolist()):
        component, cell = divmod(key, area)
        groups.setdefault((component, ids[kind]), {})[cell % cols, cell // cols] = size
    proposed = []
    for (_, terrain), counts in groups.items():
        anchors = {(x, y) for x, y in counts if grid[y][x] == terrain}
        if len(anchors) < 2 or len(anchors) == len(counts):
            continue
        patch = bridges(counts, anchors)
        if patch:
            proposed.append((terrain, patch))
    base = Counter(cell for row in grid for cell in row).most_common(1)[0][0]
    uses = Counter(pos for _, patch in proposed for pos in patch)
    restored = []
    for terrain, patch in proposed:
        # Skip the whole crossing, including the approach on either bank.
        def crossing(x, y):
            other = grid[y][x]
            if uses[x, y] > 1 or other == base:
                return uses[x, y] > 1
            # Neighbours that only meet through this cell would be cut apart, also at a corner.
            ring = {(i, j) for j in range(max(y - 1, 0), min(y + 2, rows)) for i in range(max(x - 1, 0), min(x + 2, cols))
                    if grid[j][i] == other and (i, j) not in patch} - {(x, y)}
            sides = ring.intersection(adjacent(x, y))
            queue = [sides.pop()] if sides else []
            while queue:
                near = ring.intersection(adjacent(*queue.pop()))
                ring -= near
                sides -= near
                queue.extend(near)
            return bool(sides)
        if any(crossing(*pos) for pos in patch):
            continue
        for x, y in sorted(patch):
            restored.append({"x": x, "y": y, "terrain": grid[y][x]})
            grid[y][x] = terrain
    return restored


def material_pixels(source, foreground, references):
    # Classify distinct colours once. Unmatched pixels cannot bridge a gap.
    packed = source[..., :3].astype(np.int32) @ [65536, 256, 1]
    colors, inverse = np.unique(packed, return_inverse=True)
    features = material_features((colors[:, None] >> [16, 8, 0]) & 255)
    distances = np.stack([np.abs(features - ref).sum(1) for ref in references])
    closest = distances.argmin(0)
    delta = np.abs(features - references[closest])
    closest[(delta[:, :3].max(1) > .15) | (delta[:, 3] > .12)] = -1
    return np.where(foreground, closest[inverse].reshape(foreground.shape), -1).astype(np.int16)


def retain_regions(grid, near, others):
    # Shade along a wall can match water; a region beside unmatched cells is part of that object.
    keep = set()
    while near:
        origin, terrain = near.popitem()
        region, queue = {origin}, [origin]
        while queue:
            for cell in adjacent(*queue.pop()):
                if near.get(cell) != terrain:
                    continue
                del near[cell]
                region.add(cell)
                queue.append(cell)
        beside = sum(not others.isdisjoint(adjacent(*cell)) for cell in region)
        if len(region) >= 4 and beside * 2 < len(region):
            keep.update(region)
            for x, y in region:
                grid[y][x] = terrain
    return keep


def classify_materials(source, s, box, tiles, fallback, restored=None):
    from colorsys import rgb_to_hsv
    from pixel import sample_foreground

    cols, rows = s["size"]
    height, width = source.shape[:2]
    foreground = sample_foreground(source)[0] if box is not None else source[..., 3] > 0
    percentiles = (20, 50, 80)
    ids, references = [], []
    for terrain, image in tiles.items():
        rgba = np.asarray(image)
        pixels = rgba[..., :3][rgba[..., 3] == 255]
        if len(pixels):
            ids.append(terrain)
            references.append(np.percentile(material_features(pixels), percentiles, axis=0))
    if not references:
        return fallback, []
    decorations = []
    references = np.asarray(references)
    labels = material_pixels(source, foreground, references[:, 1])
    hues = [rgb_to_hsv(*(ref[1, :3] + 1)) for ref in references]
    near = {}
    offsets = (np.arange(12) + .5) / 12
    x = np.arange(cols)[:, None, None] + offsets[None, None, :]
    for row in range(rows):
        y = row + offsets[None, :, None]
        if box is None:
            px, py = np.broadcast_arrays(x * width / cols, y * height / rows)
        else:
            bx, by, bw, bh = box
            px = bx + (x - y + rows) * bw / (cols + rows)
            py = by + (x + y) * bh / (cols + rows)
        px, py = px.astype(int).clip(0, width - 1), py.astype(int).clip(0, height - 1)
        known = labels[py, px]
        for col, (samples, mask) in enumerate(zip(source[py, px, :3], foreground[py, px])):
            if not mask.any():
                continue
            votes = np.bincount(known[col][mask] + 1, minlength=len(ids) + 1)
            if votes[0] <= .15 * mask.sum() and (votes[1:] >= .1 * mask.sum()).sum() >= 2:
                fallback[row][col] = ids[votes[1:].argmax()]
                continue
            distribution = np.percentile(material_features(samples[mask]), percentiles, axis=0)
            distance = np.abs(references - distribution).sum(axis=(1, 2))
            best = distance.argmin()
            # Allow shifts in shading, but not a change of the dominant channel.
            ref, sample = references[best, 1], distribution[1]
            chroma = np.abs(ref[:3] - sample[:3]).max()
            shade = ref[:3].argmax() == sample[:3].argmax() and abs(ref[3] - sample[3]) <= .12
            if chroma > (.32 if shade else .15) or (abs(ref[3] - sample[3]) > .12 and chroma > .08):
                decorations.append([col, row])
                hue, sat, _ = rgb_to_hsv(*(sample[:3] + 1))
                # Desaturated water can be nearer grass by intensity. Restrict
                # the match to similar hues before comparing the full palette.
                for index in distance.argsort():
                    target, strength, _ = hues[index]
                    gap = abs(hue - target)
                    if min(gap, 1 - gap) * 360 <= 32 and sat >= .32 and strength >= .2:
                        near[col, row] = ids[index]
                        break
                continue
            fallback[row][col] = ids[best]
    counts = Counter(cell for row in fallback for cell in row if cell in ids)
    kept = retain_regions(fallback, near, {tuple(c) for c in decorations} - near.keys())
    fill_decorations(fallback, [c for c in decorations if tuple(c) not in kept],
                     max(reversed(ids), key=lambda k: counts[k]))
    if restored is not None:
        restored.extend(reconnect(fallback, labels, ids, box))
    return fallback, decorations


def rim_box(lefts, rights, cols, rows):
    spans = rights - lefts + 1
    widest = np.flatnonzero(spans >= spans.max() - 6)
    left, right = int(lefts[widest].min()), int(rights[widest].max()) + 1
    width = right - left
    height = width / 2
    top = (widest[0] + widest[-1] + 1) / 2 - height / 2
    # Check the rim away from the tips, where overhanging poles cannot obscure it.
    for fraction in (.25, .75):
        row = round(top + height * fraction)
        u = (cols + rows) * fraction
        lo, hi = max(0, u - rows), min(cols, u)
        expected = (hi - lo) * 2 / (cols + rows) * width
        if not 0 <= row < len(spans) or abs(spans[row] - expected) > max(6, width * .07):
            return None
    box = [left, float(top), width, height]
    return box if matches_front(lefts, rights, cols, rows, box) else None


def front_box(lefts, rights, cols, rows):
    # When a rear wall extends over the rim, the side and bottom tips should still be visible.
    left, right = int(lefts.min()), int(rights.max()) + 1
    bottom = int(np.flatnonzero(rights >= 0)[-1]) + 1
    width = right - left
    height = width / 2
    box = [left, bottom - height, width, height]
    return box if matches_front(lefts, rights, cols, rows, box) else None


def matches_front(lefts, rights, cols, rows, box):
    left, top, width, height = box
    bottom = top + height
    bottom_x = left + width * cols / (cols + rows)
    last_row = int(np.flatnonzero(rights >= 0)[-1])
    tile_width = 2 * width / (cols + rows)
    # A clipped tip can look small against the full map while spanning much of a tile.
    tip_tolerance = max(2, tile_width / 6)
    last_left, last_right = lefts[last_row], rights[last_row] + 1
    if abs(last_row + 1 - bottom) > tip_tolerance or last_right - last_left > max(6, tile_width / 2):
        return False

    tolerance = max(6, min(width * .035, tile_width * .75))
    intercepts = []
    for edges, x, y, slope in (
        (lefts, left, top + height * rows / (cols + rows), 2),
        (rights + 1, left + width, top + height * cols / (cols + rows), -2),
    ):
        tips = np.flatnonzero(edges == x)
        if not len(tips) or np.min(np.abs(tips + .5 - y)) > tolerance / 2:
            return False
        for fraction in (.25, .5, .75):
            row = math.floor(y + (bottom - y) * fraction)
            expected = x + slope * (row + .5 - y)
            if not 0 <= row < len(edges) or abs(edges[row] - expected) > tolerance:
                return False

        # Extrapolate the edges near the bottom without using the last scanline itself.
        start = max(0, math.floor(y + (bottom - y) * .8))
        stop = min(last_row, math.ceil(y + (bottom - y) * .98))
        if start >= stop:
            return False
        scanlines = np.arange(start, stop) + .5
        intercepts.append(np.median(edges[start:stop] - slope * scanlines))

    left_intercept, right_intercept = intercepts
    cross_x = (right_intercept + left_intercept) / 2
    cross_y = (right_intercept - left_intercept) / 4
    return (abs(cross_y - (last_row + 1)) <= tip_tolerance
            and abs(cross_x - bottom_x) <= tolerance
            and last_left - tolerance <= cross_x <= last_right + tolerance)


def valid_quarter_box(box, width, height):
    if (not isinstance(box, (list, tuple)) or len(box) != 4
            or not all(type(v) in (int, float) and -math.inf < v < math.inf for v in box)):
        return False
    x, y, w, h = box
    return (w > 0 and h > 0 and x >= 0 and y >= -2 and x + w <= width + 2 and y + h <= height + 2
            and abs(w / h / 2 - 1) <= .1)


def project_quarter(cols, rows, x, y):
    """Project logical coordinates into a unit boundary box."""
    span = cols + rows
    return (x - y + rows) / span, (x + y) / span


def sample_quarter(a, foreground, cols, rows, box):
    bx, by, bw, bh = box
    height, width = foreground.shape
    # Sample sixteen interior points per diamond. Prop detail is averaged into the tile colour.
    y, x = np.mgrid[:rows, :cols]
    samples, masks = [], []
    for dy in (.2, .4, .6, .8):
        for dx in (.2, .4, .6, .8):
            u, v = project_quarter(cols, rows, x + dx, y + dy)
            px = np.clip((bx + u * bw).astype(int), 0, width - 1)
            py = np.clip((by + v * bh).astype(int), 0, height - 1)
            samples.append(a[py, px])
            masks.append(foreground[py, px])
    weights = np.asarray(masks)
    count = weights.sum(0)
    if np.any(count <= 1):
        return None
    sampled = np.rint((np.asarray(samples) * weights[..., None]).sum(0) / count[..., None]).astype(np.uint8)
    sampled[..., 3] = 255
    return sampled


def colour_map(source, s, colors, box=None):
    """Return the sampled colour map and the source boundary used for a quarter-view map."""
    from PIL import Image
    image = Image.fromarray(source).convert("RGBA")
    cols, rows = s["size"]
    boundary = None
    if s["view"] != "quarter":
        if box is not None:
            raise ValueError("사각 맵은 전체 그림을 씁니다. --box는 쿼터뷰 마름모에만 쓰세요.")
        sampled = np.asarray(image.resize((cols, rows), Image.Resampling.BOX))
    else:
        a = np.asarray(image)
        from pixel import sample_foreground
        foreground, flat = sample_foreground(a)
        help = "마름모를 채워 디자인을 다시 요청하거나 --box X Y W H로 원본의 마름모 영역을 지정하세요."
        if box is not None:
            method = "manual"
            if not valid_quarter_box(box, image.width, image.height):
                raise ValueError("마름모 상자가 그림 밖이거나 비율이 2:1이 아닙니다. " + help)
            sampled = sample_quarter(a, foreground, cols, rows, box)
        else:
            if not flat:
                raise ValueError("불투명 배경이 한 가지 색이 아니어서 맵 경계를 찾을 수 없습니다. " + help)
            if not foreground.any():
                raise ValueError("컨셉에 맵 영역이 없습니다. " + help)
            lefts = np.where(foreground, np.arange(image.width), image.width).min(1)
            rights = np.where(foreground, np.arange(image.width), -1).max(1)
            found_boundary = False
            sampled = None
            for method, find_box in (("rim", rim_box), ("front", front_box)):
                box = find_box(lefts, rights, cols, rows)
                if not valid_quarter_box(box, image.width, image.height):
                    continue
                found_boundary = True
                sampled = sample_quarter(a, foreground, cols, rows, box)
                if sampled is not None:
                    break
            if not found_boundary:
                raise ValueError("맵 가장자리의 비율이 2:1 마름모와 다릅니다. " + help)
        if sampled is None:
            raise ValueError("맵 안에 빈 영역이 있습니다. " + help)
        boundary = {"box": list(box), "method": method}
    if np.any(sampled[..., 3] < 250):
        raise ValueError("맵 안에 빈 칸이 있습니다. 전체 지형을 채워 디자인을 다시 요청하세요.")
    classes = [{"id": c, "color": c} for c in colors]
    terrain = classify(Image.fromarray(sampled), classes)
    result = Image.fromarray(np.array([[(*rgb(c), 255) for c in row] for row in terrain], dtype=np.uint8))
    return result, boundary


def canvas(s):
    cols, rows = s["size"]
    w, h = tile_size(s)
    return (math.ceil((cols + rows) * w / 2), math.ceil((cols + rows) * h / 2)) if s["view"] == "quarter" else (cols * w, rows * h)


def position(s, x, y):
    w, h = tile_size(s)
    return (math.floor((x - y + s["size"][1] - 1) * w / 2 + .5), math.floor((x + y) * h / 2 + .5)) if s["view"] == "quarter" else (x * w, y * h)


def prop_position(s, p, prop):
    """x/y is the footprint's first cell; its projected box bottom-centre receives the saved anchor."""
    w, h = tile_size(s)
    cols, rows = prop.get("footprint", [1, 1])
    if s["view"] == "quarter":
        left = (p["x"] - p["y"] + s["size"][1] - rows) * w / 2
        width = math.ceil((cols + rows) * w / 2)
        bottom = (p["x"] + p["y"] + cols + rows) * h / 2
        target = (left + width // 2, bottom)
    else:
        target = (p["x"] * w + cols * w // 2, (p["y"] + rows) * h)
    return tuple(math.floor(v - prop["anchor"][i] + .5) for i, v in enumerate(target))


def facing_prop(prop, placement):
    """A prop placed facing left: picture, anchor and light mirrored as the editor (room.ts mirroredProp) and map.gd draw it."""
    if placement.get("facing") != "left":
        return prop
    from PIL import Image
    width = prop["image"].width
    mirrored = {**prop, "image": prop["image"].transpose(Image.Transpose.FLIP_LEFT_RIGHT),
                "anchor": [width - prop["anchor"][0], prop["anchor"][1]]}
    if placement.get("swapFootprint"):
        mirrored["footprint"] = placed_footprint(placement, prop["footprint"])
    if prop.get("light"):
        mirrored["light"] = {**prop["light"], "at": [width - prop["light"]["at"][0], prop["light"]["at"][1]]}
    return mirrored


def corner_position(s, x, y):
    """Four data cells around a corner; the layer is offset by half a tile (P6)."""
    w, h = tile_size(s)
    if s["view"] == "quarter":
        return math.floor((x - y + s["size"][1] - 1) * w / 2 + .5), math.floor((x + y - 1) * h / 2 + .5)
    return math.floor((x - .5) * w + .5), math.floor((y - .5) * h + .5)


def cell(terrain, x, y):
    return terrain[min(max(y, 0), len(terrain) - 1)][min(max(x, 0), len(terrain[0]) - 1)]


def blob_mask(terrain, x, y, neighbors=None):
    own = cell(terrain, x, y)
    if neighbors is None:
        neighbors = (cell(terrain, x + b["dx"], y + b["dy"]) for b in RULES["neighbors"])
    return normalize_blob(sum(b["bit"] for b, other in zip(RULES["neighbors"], neighbors) if other == own))


def pass_rows(layout, footprints):
    cols, rows = layout["size"]
    marks = {"walk": ".", "block": "#", "platform": "=", "hazard": "!"}
    defaults = {t["id"]: t.get("pass", "walk") for t in layout["terrains"]}
    grid = [[marks[defaults[id]] for id in row] for row in layout["terrain"]]
    for prop in layout["props"]:
        default = None if layout["view"] == "side" or layout.get("version") == 1 else "block"
        value = prop.get("pass", default)
        if value is None or prop.get("blockBy") == "collision" or (value == "platform" and "standLine" in prop):
            continue
        width, height = placed_footprint(prop, footprints.get(prop["name"], (1, 1)))
        for y in range(prop["y"], min(rows, prop["y"] + height)):
            for x in range(prop["x"], min(cols, prop["x"] + width)):
                grid[y][x] = marks[value]
    for edit in layout.get("passEdits", []):
        grid[edit["y"]][edit["x"]] = marks[edit["pass"]]
    for y, row in enumerate(layout.get("walls", [])):
        for x, wall in enumerate(row):
            if wall is not None:
                grid[y][x] = "#"
    for exit in layout.get("exits", []):
        x, y = exit["cell"]
        grid[y][x] = "."
    return ["".join(row) for row in grid]


def render_ground(s, terrain, terrains, sets, seed=1, *, color_blocks=True, materials=None,
                  bounds=None, used=None, cut=None, hidden_pixels=None, terrain_order=None, diagnostics=None,
                  motion_overlap_blocks=None, heights=None, stairs=(), defer_motion=False):
    """Paint registered ground tiles. Diagnostics are optional for callers using the legacy tuple."""
    from PIL import Image, ImageChops
    w, h = tile_size(s)
    cols, rows = s["size"]
    canvas_width, canvas_height = canvas(s)
    ox, oy, right, bottom = bounds or (0, 0, canvas_width, canvas_height)
    size = width, height = right - ox, bottom - oy
    base = Image.new("RGBA", size)

    def local(at):
        return at[0] - ox, at[1] - oy

    def overlaps(at):
        left, top = at
        return left < width and top < height and left + w > 0 and top + h > 0

    def mark_used(ts, at):
        if used is None or "motion" not in ts or not overlaps(at):
            return
        left, top = at[0] + ox, at[1] + oy
        l, t, r, b = max(left, 0), max(top, 0), min(left + w, canvas_width), min(top + h, canvas_height)
        previous = used.get(ts["name"])
        if previous:
            l, t, r, b = min(l, previous[0]), min(t, previous[1]), max(r, previous[2]), max(b, previous[3])
        used[ts["name"]] = (l, t, r, b)

    def frame_at(ts):
        return cut[1] if cut and ts is cut[0] else ts

    mask = tile_mask(s)
    colors = {t["id"]: t["color"] for t in terrains}
    layered = terrain_order is not None
    ranks = {id: rank for rank, id in enumerate(terrain_order or ())}
    thickness = s.get("floorThickness", 0) if layered and s["view"] == "quarter" and not bounds else 0
    styles = {}
    if thickness:
        occupied = {id for row in terrain for id in row}
        for t in terrains:
            terrain_id = t["id"]
            if terrain_id not in occupied or t.get("material"):
                continue
            style = next((ts["quarterSides"] for ts in sets if ts.get("quarterSides")
                          and (terrain_id == ts["upper"] or (terrain_id == ts["lower"] and not ts.get("lowerEmpty")))), None)
            if style:
                styles[terrain_id] = style
    owners = np.full((height, width), -1, dtype=np.int32) if styles else None
    if owners is not None:
        # Inverse diamond axes pick the nearest of the four cells, with ties on the positive side.
        dx = (2 * np.arange(w)[None, :] + 1 - w) * h
        dy = (2 * np.arange(h)[:, None] + 1 - h) * w
        corner_bits = np.where(dx + dy >= 0, np.where(dy - dx >= 0, 4, 2), np.where(dy - dx >= 0, 8, 1))
    direct, direct_names = {}, {}
    material_tiles = {}
    if materials:
        for t in terrains:
            name = t.get("material")
            source = materials.get(name)
            if source is not None and t.get("draw") is not False:
                direct[t["id"]] = np.asarray(source)
                direct_names[t["id"]] = name

    def material_tile(terrain_id, left, top):
        phase_x, phase_y = left % w, top % w
        key = (terrain_id, phase_x, phase_y)
        if key not in material_tiles:
            xs = (phase_x + np.arange(w)) % w
            ys = (phase_y + np.arange(h)) % w
            pixels = direct[terrain_id][np.ix_(ys, xs)]
            pixels[~mask] = 0
            material_tiles[key] = Image.fromarray(pixels)
        return material_tiles[key]

    hidden = {t["id"] for t in terrains if t.get("draw") is False}
    field = Image.new("L", size)
    footprint = Image.fromarray((mask * 255).astype("uint8"))
    pairs, directed_pairs = {}, {}
    pure = {}
    cleaned = {}
    if hidden_pixels is None:
        hidden_pixels = {}
    overlays = {}
    for ts in sets:
        if layered and ts["layout"] == 16 and (ts["lower"] is None or ts.get("lowerEmpty")):
            overlays.setdefault(ts["upper"], ts)
        if ts["lower"] is None:
            continue
        pairs.setdefault(frozenset((ts["upper"], ts["lower"])), ts)
        if layered and ts.get("lowerEmpty"):
            continue
        if layered and ts["layout"] == 16:
            directed_pairs.setdefault((ts["upper"], ts["lower"]), ts)
        pure.setdefault(ts["upper"], (ts, "upper"))
        pure.setdefault(ts["lower"], (ts, "lower"))
    for terrain_id, ts in overlays.items():
        if terrain_id not in pure or pure[terrain_id][0]["layout"] == 47:
            pure[terrain_id] = (ts, "upper")
    if layered:
        for ts in sets:
            if ts["lower"] is not None and ts.get("lowerEmpty"):
                pure.setdefault(ts["lower"], (ts, "lower"))

    def pure_tile(ts, side, x, y, vary=False):
        frame = frame_at(ts)
        variants = frame.get("variants", {}).get(side)
        index = choose_variant(seed, x, y, variants["weights"]) if vary and variants else 0
        if index:
            return variants["images"][index - 1]
        return frame["tiles"][255 if ts["layout"] == 47 else 15] if side == "upper" else frame["lowerImage"]

    def strip_hidden(ts, bitmask):
        key = (id(ts), bitmask)
        if key not in cleaned:
            matches = hidden_pixels.get(key)
            if matches is None:
                source = np.asarray(ts["tiles"][bitmask])
                matches = np.zeros(source.shape[:2], dtype=bool)
                if ts["upper"] in hidden:
                    matches |= np.all(source == np.asarray(ts["tiles"][255 if ts["layout"] == 47 else 15]), axis=-1)
                if ts["lower"] in hidden:
                    matches |= np.all(source == np.asarray(ts["lowerImage"]), axis=-1)
                hidden_pixels[key] = matches
            pixels = np.array(frame_at(ts)["tiles"][bitmask])
            pixels[matches] = 0
            cleaned[key] = Image.fromarray(pixels)
        return cleaned[key]
    def slices(at):
        left, top = at
        x0, y0, x1, y1 = max(0, left), max(0, top), min(width, left + w), min(height, top + h)
        return (np.s_[y0:y1, x0:x1], np.s_[y0 - top:y1 - top, x0 - left:x1 - left])

    # Rounding a half-row can put two adjacent diamonds on the same pixel.
    # Replace the preceding stack once, then blend the distinct layers of this corner.
    shared_edges = layered and s["view"] == "quarter" and h % 2 == 1

    def clear(at, layer=None, clip=None):
        box = (at[0], at[1], at[0] + w, at[1] + h)
        # The corner layer is clipped to the field and cannot replace pixels outside it.
        clipped = layer is not None and s["view"] == "quarter"
        erase = ImageChops.darker(footprint, field.crop(box)) if clipped else footprint
        if clip is not None:
            erase = ImageChops.darker(erase, clip)
        if shared_edges and layer is not None:
            layer.paste((0, 0, 0, 0), box, erase)
        base.paste((0, 0, 0, 0), box, erase)
        if owners is not None:
            dest, src = slices(at)
            erased = np.asarray(erase) != 0 if clipped else mask
            owners[dest][erased[src]] = -1

    def paint(target, tile, at, id, *, paired_tile=None, clip=None):
        if clip is not None:
            tile = tile.copy()
            tile.putalpha(ImageChops.darker(tile.getchannel("A"), clip))
        target.alpha_composite(tile, at)
        if owners is None:
            return
        dest, src = slices(at)
        visible = np.asarray(tile)[src][..., 3] != 0
        owner = ranks[id]
        if paired_tile:
            ts, bitmask = paired_tile
            owner = np.where(corner_bits[src] & bitmask, owner, ranks[ts["lower"]])[visible]
        owners[dest][visible] = owner

    corners = ((-1, -1, 1), (0, -1, 2), (0, 0, 4), (-1, 0, 8))

    def corner_cells(x, y, sources=corners):
        return [(min(max(x + dx, 0), cols - 1), min(max(y + dy, 0), rows - 1)) for dx, dy, _ in sources]

    split = s["view"] == "quarter" and heights and (stairs or any(row.strip("0") for row in heights))
    directions = {tuple(stair["cell"]): stair["up"] for stair in stairs}
    clips = {}

    def connected(a, b):
        # Mirror heightConnections.edge. Border cells are repeated at the map edge.
        if a == b:
            return True
        ax, ay = a
        bx, by = b
        ka, kb = int(heights[ay][ax]), int(heights[by][bx])
        up_a, up_b = directions.get(a), directions.get(b)
        if not up_a and not up_b:
            return ka == kb
        if up_a and up_b:
            return up_a == up_b and ka == kb and (ay == by if up_a == "N" else ax == bx)
        axis = ay - by if (up_a or up_b) == "N" else ax - bx
        return axis != 0 and (kb == ka + (axis > 0) if up_a else ka == kb + (axis < 0))

    def adjacent(x, y):
        own = terrain[y][x]
        for b in RULES["neighbors"]:
            u = min(max(x + b["dx"], 0), cols - 1)
            v = min(max(y + b["dy"], 0), rows - 1)
            other = terrain[v][u]
            # The mask next to an empty cell supplies the rim of the hole.
            if not split or own == other or own in hidden or other in hidden:
                yield other
                continue
            a, end = (x, y), (u, v)
            if x == u or y == v:
                yield other if connected(a, end) else own
                continue
            # Both paths to the diagonal must be open.
            yield other if all(connected(a, c) and connected(c, end) for c in ((u, y), (x, v))) else own

    def corner_row(y):
        for x in range(cols + 1):
            if not split:
                yield x, corners, None
                continue
            cells = corner_cells(x, y)
            materials_at = [terrain[v][u] for u, v in cells]
            if len(set(materials_at)) == 1:
                yield x, corners, None
                continue
            joins = [connected(c, cells[(i + 1) % 4]) for i, c in enumerate(cells)]
            if all(joins):
                yield x, corners, None
                continue
            # Clip to the projected cell, including the half-row offset of odd heights.
            left, top = corner_position(s, x, y)
            offset = (2 * left - (x - y + rows) * w, 2 * top - (x + y) * h)
            if offset not in clips:
                dx = (2 * np.arange(w)[None, :] + 1 + offset[0]) * h
                dy = (2 * np.arange(h)[:, None] + 1 + offset[1]) * w
                bits = np.where(dx + dy >= 0, np.where(dy - dx >= 0, 4, 2), np.where(dy - dx >= 0, 8, 1))
                clips[offset] = [Image.fromarray((bits == bit).astype(np.uint8) * 255) for _, _, bit in corners]
            for i, cell in enumerate(corners):
                sources = list(corners)
                nxt, prev = (i + 1) % 4, i - 1
                if not joins[i]:
                    sources[nxt] = cell
                if not joins[prev]:
                    sources[prev] = cell
                if not joins[i] or materials_at[nxt] == materials_at[i]:
                    sources[(i + 2) % 4] = sources[prev]
                elif not joins[prev] or materials_at[prev] == materials_at[i]:
                    sources[(i + 2) % 4] = sources[nxt]
                else:
                    sources[(i + 2) % 4] = cell
                yield x, sources, clips[offset][i]

    missing, blocked, junctions = set(), set(), 0
    blocked_corners, missing_overlays, missing_junction_overlays, blocked_names = 0, set(), {}, {}

    def mark_blocked(reason, name):
        names = blocked_names.setdefault(reason, set())
        if name:
            names.add(name)

    if not layered:
        for y in range(rows + 1):
            last_junction = -1
            for x, sources, _ in corner_row(y):
                around = corner_cells(x, y, sources)
                ids = {terrain[yy][xx] for xx, yy in around} - direct.keys()
                if len(ids) > 2:
                    if x != last_junction:
                        junctions += 1
                        last_junction = x
                    blocked.update(around)
                for a in ids:
                    for b in ids:
                        if a < b and frozenset((a, b)) not in pairs:
                            missing.add((a, b))
                            blocked.update(around)
    blob_pairs, blobs_by_upper = {}, {}
    for pair, ts in pairs.items():
        if ts["layout"] != 47:
            continue
        if layered and not pair & direct.keys():
            below, above = sorted(pair, key=ranks.__getitem__)
            # The pure tiles can still be used under an overlay.
            if above in overlays and (below in hidden or below in pure):
                continue
        blob_pairs[pair] = ts
        blobs_by_upper.setdefault(ts["upper"], []).append(ts)
    layer47, stops47 = None, []
    if layered and blob_pairs:
        painted = {terrain_id for row in terrain for terrain_id in row}
        candidates = [ts for ts in blob_pairs.values() if ts["upper"] in painted]
        def opaque_47(ts, side=None):
            key = ("opaque47", id(ts), side)
            if key not in hidden_pixels:
                # The still render and motion crops share this cache for the loaded tilesets.
                if side is None:
                    images = [*ts["tiles"].values(), ts["lowerImage"]]
                    for variants in ts.get("variants", {}).values():
                        images.extend(variants["images"])
                else:
                    images = []
                    for frame in (ts, *ts.get("motion", {}).get("cuts", ())):
                        images.append(frame["tiles"][255] if side == "upper" else frame["lowerImage"])
                        images.extend(frame.get("variants", {}).get(side, {}).get("images", ()))
                hidden_pixels[key] = all(image.getextrema()[3][0] == 255 for image in images)
            return hidden_pixels[key]

        def translucent_base(terrain_id):
            material = pure.get(terrain_id)
            if material is None or terrain_id in hidden or terrain_id in direct:
                return False
            ts, side = material
            return ts["layout"] == 47 and not opaque_47(ts, side)

        translucent_painted_base = bool(candidates) and any(translucent_base(terrain_id) for terrain_id in painted)
        for ts in candidates:
            upper, lower = ts["upper"], ts["lower"]
            # An unpainted lower terrain can still provide the base of a mixed corner.
            translucent = (not opaque_47(ts) or translucent_painted_base
                           or (len(painted) > 1 and translucent_base(lower)))
            reasons = [
                reason for reason, failed in (
                    ("emptyLower", ts.get("lowerEmpty")),
                    ("hidden", upper in hidden or lower in hidden),
                    ("material", upper in direct or lower in direct),
                    ("motion", "motion" in ts),
                    ("pure", pure.get(upper, (None,))[0] is not ts),
                    ("reversed", ranks[upper] < ranks[lower]),
                    ("several", len(candidates) > 1),
                    ("translucent", translucent),
                    ("view", s["view"] != "top-down"),
                ) if failed
            ]
            if reasons:
                stops47.append({"name": ts.get("name") or "", "reasons": reasons})
            else:
                layer47 = ts

    layer_upper = layer47["upper"] if layer47 is not None else None
    layer_lower = layer47["lower"] if layer47 is not None else None
    upper_rank, lower_rank = ranks.get(layer_upper), ranks.get(layer_lower)

    @cache
    def layer_blob(x, y):
        return normalize_blob(sum(b["bit"] for b in RULES["neighbors"]
                                  if ranks[cell(terrain, x + b["dx"], y + b["dy"])] >= upper_rank))

    if (layer47 is not None and layer_lower in overlays and pure[layer_lower][0] is overlays[layer_lower]
            and any(terrain[y][x] == layer_upper and layer_blob(x, y) != 255 for y in range(rows) for x in range(cols))):
        pure[layer_lower] = (layer47, "lower")

    # A legacy blob tile has one lower material for its entire eight-neighbor mask.
    drawn_blobs = set()
    for y in range(rows if layer47 is None else 0):
        for x in range(cols):
            own = terrain[y][x]
            blobs = blobs_by_upper.get(own)
            if not blobs or own in direct:
                continue
            nearby = set(adjacent(x, y)) | {own}
            ids = nearby - direct.keys()
            direct_neighbors = nearby & direct.keys()
            if len(ids) <= 2 and not (layered and direct_neighbors):
                if not overlays or direct_neighbors or len(ids) != 2:
                    continue
                ts = blob_pairs.get(frozenset(ids))
                if ts and ts["upper"] == own:
                    drawn_blobs.add(id(ts))
                continue
            matching = [ts for ts in blobs if ts["lower"] in ids]
            if not matching:
                continue
            blocked.add((x, y))
            junctions += 1
            if layered:
                for ts in matching:
                    mark_blocked("layout47", ts.get("name"))
                for terrain_id in direct_neighbors:
                    mark_blocked("directMaterial", direct_names[terrain_id])
    # Match the lower layer to its first drawn 47-tile boundary in tileset order.
    for ts in blob_pairs.values():
        if id(ts) not in drawn_blobs:
            continue
        upper_is_below = ranks[ts["upper"]] < ranks[ts["lower"]]
        below = ts["upper"] if upper_is_below else ts["lower"]
        overlay = overlays.get(below)
        if overlay is not None and pure[below][0] is overlay:
            pure[below] = (ts, "upper" if upper_is_below else "lower")

    def block(id):
        a = np.zeros((h, w, 4), np.uint8)
        a[mask] = (*rgb(colors[id]), 255)
        return Image.fromarray(a)
    blocks = {id: block(id) for id in colors} if color_blocks else {}
    for y in range(rows):
        for x in range(cols):
            terrain_id = terrain[y][x]
            at = local(position(s, x, y))
            if bounds and not overlaps(at):
                continue
            field.paste(255, (at[0], at[1], at[0] + w, at[1] + h), footprint)
            if terrain_id in hidden:
                continue
            if shared_edges:
                clear(at)
            if terrain_id in direct:
                paint(base, material_tile(terrain_id, at[0] + ox, at[1] + oy), at, terrain_id)
                continue
            tile = blocks.get(terrain_id)
            if (x, y) not in blocked and terrain_id in pure:
                ts, side = pure[terrain_id]
                vary = ts["layout"] == 47 and "variants" in frame_at(ts) and (side == "lower" or all(
                    other == terrain_id for other in adjacent(x, y)))
                tile = pure_tile(ts, side, x, y, vary)
                mark_used(ts, at)
            if tile is not None:
                paint(base, tile, at, terrain_id)
            if terrain_id == layer_upper:
                bitmask = layer_blob(x, y)
                if bitmask != 255:
                    paint(base, layer47["tiles"][bitmask], at, terrain_id)
    for y in range(rows if blob_pairs and layer47 is None else 0):
        for x in range(cols):
            at = local(position(s, x, y))
            if bounds and not overlaps(at):
                continue
            if (x, y) in blocked:
                continue
            own = terrain[y][x]
            neighbors = list(adjacent(x, y))
            nearby = set(neighbors) | {own}
            if nearby & direct.keys():
                continue
            ts = blob_pairs.get(frozenset(nearby))
            if ts and own == ts["upper"]:
                bitmask = blob_mask(terrain, x, y, neighbors)
                mark_used(ts, at)
                if hidden & nearby:
                    clear(at)
                # A 47-tile blob uses its center cell for the side style.
                paint(base, strip_hidden(ts, bitmask) if hidden & nearby else frame_at(ts)["tiles"][bitmask], at, own)

    def paint_fragments(layer, at, x, y, ts, *, side=None, bits=15):
        # In top-down view a fragment is the intersection of the cell and corner boxes.
        left, top = at
        for i in (0, 1, 3, 2):
            dx, dy, bit = corners[i]
            cx, cy = x + dx, y + dy
            if not bits & bit or not (0 <= cx < cols and 0 <= cy < rows):
                continue
            cell_left, cell_top = cx * w - ox, cy * h - oy
            x0, y0 = max(left, cell_left), max(top, cell_top)
            x1, y1 = min(left + w, cell_left + w), min(top + h, cell_top + h)
            tile = (pure_tile(ts, side, cx, cy, vary=side == "lower") if side else ts["tiles"][layer_blob(cx, cy)])
            clip = (x0 - cell_left, y0 - cell_top, x1 - cell_left, y1 - cell_top)
            fragment = tile.crop(clip)
            layer.alpha_composite(fragment, (x0, y0))

    corner_sets = [ts for ts in sets if ts["lower"] is not None and ts["layout"] == 16]
    if layered or corner_sets:
        layer = Image.new("RGBA", size)
        ids, cell_ranks, sorted_ranks = [None] * 4, [0] * 4, [0] * 4
        layers, layer_masks = [None] * 4, [0] * 4
        for y in range(rows + 1):
            last_blocked = -1
            for x, sources, clip in corner_row(y):
                at = local(corner_position(s, x, y))
                if bounds and not overlaps(at):
                    continue
                if layered:
                    count, non_direct = 0, 0
                    has_direct = False
                    for i, (dx, dy, _) in enumerate(sources):
                        xx, yy = min(max(x + dx, 0), cols - 1), min(max(y + dy, 0), rows - 1)
                        terrain_id = terrain[yy][xx]
                        rank = ranks[terrain_id]
                        ids[i], cell_ranks[i] = terrain_id, rank
                        is_direct = terrain_id in direct
                        has_direct = has_direct or is_direct
                        index = 0
                        while index < count and sorted_ranks[index] < rank:
                            index += 1
                        if index < count and sorted_ranks[index] == rank:
                            continue
                        for j in range(count, index, -1):
                            sorted_ranks[j] = sorted_ranks[j - 1]
                        sorted_ranks[index] = rank
                        count += 1
                        non_direct += not is_direct
                    lowest = terrain_order[sorted_ranks[0]]
                    has_blob = False
                    if count > 1 and blob_pairs and layer47 is None:
                        for index in range(count):
                            for blob in blobs_by_upper.get(terrain_order[sorted_ranks[index]], ()):
                                if blob["lower"] not in ids:
                                    continue
                                has_blob = True
                                mark_blocked("layout47", blob.get("name"))
                    if has_direct or has_blob:
                        if count > 1:
                            blocked_corners += last_blocked != x
                            last_blocked = x
                            junctions += non_direct > 2
                            if has_direct:
                                for terrain_id in ids:
                                    if terrain_id in direct:
                                        mark_blocked("directMaterial", direct_names[terrain_id])
                        continue
                    if count == 1:
                        material = pure.get(lowest)
                        if not material or material[0]["layout"] != 16 or lowest in hidden:
                            continue
                        ts = material[0]
                    else:
                        upper = terrain_order[sorted_ranks[1]]
                        if layer47 is not None and count == 2 and lowest == layer_lower and upper == layer_upper:
                            continue
                        ts = directed_pairs.get((upper, lowest)) if count == 2 else None
                        if count != 2 or upper in overlays or ts is None:
                            layer_count, incomplete = 0, False
                            base_pair = None
                            present, present_count = sorted_ranks, count
                            if layer47 is not None and layer_upper in ids and layer_lower not in ids:
                                present = sorted((*sorted_ranks[:count], lower_rank))
                                present_count += 1
                                lowest = terrain_order[present[0]]
                            for index in range(1, present_count):
                                rank = present[index]
                                terrain_id = terrain_order[rank]
                                if terrain_id in hidden:
                                    continue
                                overlay = layer47 if terrain_id == layer_upper else overlays.get(terrain_id)
                                if overlay is None:
                                    if count > 2:
                                        missing_junction_overlays[terrain_id] = missing_junction_overlays.get(terrain_id, 0) + 1
                                        # Keep the side-view silhouette beneath the covers that can already be drawn.
                                        if index == 1 and s["view"] == "side":
                                            base_pair = directed_pairs.get((terrain_id, lowest))
                                            if base_pair:
                                                continue
                                    else:
                                        under = lowest if layer47 is None else terrain_order[present[index - 1]]
                                        missing_overlays.add((terrain_id, under))
                                        pair = frozenset((terrain_id, under))
                                        if (layer47 is None or pair == frozenset(ids)) and pair not in pairs:
                                            missing.add((min(terrain_id, under), max(terrain_id, under)))
                                    incomplete = True
                                    continue
                                bitmask = 0
                                for i, (_, _, bit) in enumerate(corners):
                                    cell_rank = cell_ranks[i]
                                    if layer47 is not None and cell_rank == upper_rank and rank < upper_rank:
                                        cell_rank = lower_rank
                                    if cell_rank >= rank:
                                        bitmask |= bit
                                layers[layer_count], layer_masks[layer_count] = overlay, bitmask
                                layer_count += 1
                            if incomplete:
                                blocked_corners += last_blocked != x
                                last_blocked = x
                                junctions += count > 2
                                continue
                            clear(at, layer, clip)
                            if base_pair:
                                bitmask = sum(bit for i, (_, _, bit) in enumerate(corners) if cell_ranks[i] >= sorted_ranks[1])
                                tile = strip_hidden(base_pair, bitmask) if lowest in hidden else frame_at(base_pair)["tiles"][bitmask]
                                mark_used(base_pair, at)
                                paint(layer, tile, at, base_pair["upper"], clip=clip)
                            elif lowest not in hidden:
                                material = pure.get(lowest)
                                if material:
                                    ts, side = material
                                    mark_used(ts, at)
                                    fragments = layer47 is not None and ts["layout"] == 47
                                    if fragments:
                                        paint_fragments(layer, at, x, y, ts, side=side)
                                    else:
                                        paint(layer, pure_tile(ts, side, x, y, vary=True), at, lowest, clip=clip)
                                elif lowest in blocks:
                                    paint(layer, blocks[lowest], at, lowest, clip=clip)
                            for i in range(layer_count):
                                ts, bitmask = layers[i], layer_masks[i]
                                if ts is layer47:
                                    paint_fragments(layer, at, x, y, ts, bits=bitmask)
                                    continue
                                mark_used(ts, at)
                                tile = pure_tile(ts, "upper", x, y, vary=True) if bitmask == 15 else frame_at(ts)["tiles"][bitmask]
                                paint(layer, tile, at, ts["upper"], clip=clip)
                            continue
                else:
                    around = corner_cells(x, y, sources)
                    ids[:] = [terrain[yy][xx] for xx, yy in around]
                    unique = frozenset(ids)
                    if unique & direct.keys() or any(c in blocked for c in around):
                        continue
                    count = len(unique)
                    ts = (next((t for t in corner_sets if ids[0] in (t["upper"], t["lower"])), None)
                          if count == 1 else pairs.get(unique))
                if not ts or ts["layout"] != 16:
                    continue
                bitmask = 0
                for i, (_, _, bit) in enumerate(corners):
                    if ids[i] == ts["upper"]:
                        bitmask |= bit
                has_hidden = bool(hidden & {ts["upper"], ts["lower"]})
                pure_corner = layered and count == 1 and (
                    ts.get("lowerEmpty") or ts is overlays.get(ids[0]))
                if has_hidden or pure_corner or shared_edges:
                    clear(at, layer, clip)
                if has_hidden and all(terrain_id in hidden for terrain_id in ids):
                    continue
                frame = frame_at(ts)
                if count == 1 and "variants" in frame:
                    source = "upper" if bitmask == 15 else "lower"
                    tile = pure_tile(ts, source, x, y, vary=True)
                else:
                    tile = strip_hidden(ts, bitmask) if has_hidden and count > 1 else frame["tiles"][bitmask]
                mark_used(ts, at)
                paint(layer, tile, at, ids[0] if count == 1 else ts["upper"],
                      paired_tile=(ts, bitmask) if count > 1 else None, clip=clip)
        layer.putalpha(ImageChops.darker(layer.getchannel("A"), field))
        base.alpha_composite(layer)
    missing_tilesets = [{"a": a, "b": b} for a, b in sorted(missing)]
    if diagnostics is not None:
        blocked_reasons = sorted(blocked_names)
        diagnostics.update(missingTilesets=missing_tilesets, junctions=junctions,
                           missingOverlays=[{"terrain": id, "under": under} for id, under in sorted(missing_overlays)],
                           missingJunctionOverlays=[{"terrain": id, "corners": corners}
                                                    for id, corners in sorted(missing_junction_overlays.items())],
                           blockedCorners=blocked_corners, blockedCells=len(blocked) if layered else 0,
                           blockedReasons=blocked_reasons,
                           blockedTilesets=[{"reason": reason, "name": name} for reason in blocked_reasons
                                            for name in sorted(blocked_names[reason])],
                           motionOverlaps=0,
                           layer47=(layer47.get("name") or "") if layer47 is not None else None, stops47=stops47)
    if (layered and not defer_motion and cut is None and bounds is None
            and (diagnostics is not None or motion_overlap_blocks is not None)
            and sum("motion" in ts for ts in sets) > 1):
        layout = dict(terrain=terrain, terrains=terrains, terrainOrder=terrain_order, seed=seed,
                      heights=heights, stairs=stairs)
        render_ground_motion(s, layout, sets, color_blocks=color_blocks, materials=materials, base=base, used=used,
                             hidden_pixels=hidden_pixels, motion_overlap_blocks=motion_overlap_blocks, diagnostics=diagnostics)
    if styles:
        floor = {"thickness": thickness, "styles": styles}
        base = paint_ground_sides(s, base, floor, owners, terrain_order, heights, stairs)
        base.info["floor"] = floor
    return base, missing_tilesets, junctions


def paint_ground_sides(s, ground, floor, owners, order, heights, stairs):
    from PIL import Image

    w, h = ground.size
    depth, styles = floor["thickness"], floor["styles"]
    out = np.zeros((h + depth, w, 4), dtype=np.uint8)
    out[:h] = np.asarray(ground)
    edges = (out[:h, :, 3] != 0) & (out[1:h + 1, :, 3] == 0)
    cols, rows = s["size"]
    stairs = {tuple(stair["cell"]) for stair in stairs}

    def at(x, y):
        u, v = map(math.floor, unproject(s, (x, y)))
        return (u, v) if 0 <= u < cols and 0 <= v < rows else None

    def raised(cell):
        x, y = cell
        return cell in stairs or bool(heights and int(heights[y][x]) > 0)

    def nearby_edge(x, y):
        if 0 <= x < w:
            return next((y + d for d in (0, -1, 1, -2, 2, -3, 3)
                         if 0 <= y + d < h and edges[y + d, x]), None)

    for y, x in reversed(np.argwhere(edges)):
        cell = at(x + .5, y + .5) or at(x + .5, y)
        below = at(x + .5, y + 1.5)
        if not cell or raised(cell) or (below and raised(below)):
            continue
        owner = owners[y, x]
        style = styles.get(order[owner]) if owner >= 0 else None
        if not style:
            continue
        yl, yr = nearby_edge(x - 1, y), nearby_edge(x + 1, y)
        left = yr > yl if yl is not None and yr is not None and yl != yr else x < position(s, *cell)[0] + s["tileSize"] / 2
        shade = style["left"] if left else style["right"]
        source = out[y, x, :3].astype(int)
        tint = np.array(rgb(style["color"])) if style.get("color") else source
        for d in range(1, depth + 1):
            if out[y + d, x, 3]:
                break
            out[y + d, x, :3] = source if d <= style["drop"] else (tint * shade + 50) // 100
            out[y + d, x, 3] = out[y, x, 3]
    return Image.fromarray(out)


def render_ground_motion(s, layout, sets, *, color_blocks=True, materials=None, base=None,
                         used=None, hidden_pixels=None, motion_overlap_blocks=None, diagnostics=None):
    from PIL import Image

    animated = sorted((ts for ts in sets if "motion" in ts), key=lambda ts: ts["name"])
    if not animated or (s["view"] == "side" and not color_blocks):
        return None
    if hidden_pixels is None:
        hidden_pixels = {}
    # Animation only replaces the top pixels. Thickness belongs to the still image.
    args = ({**s, "floorThickness": 0}, layout["terrain"], layout["terrains"], sets, layout.get("seed", 1))
    order = layout.get("terrainOrder")
    geometry = dict(heights=layout.get("heights"), stairs=layout.get("stairs", []))
    if used is None or base is None or base.info.get("floor"):
        used = {}
        first, _, _ = render_ground(*args, color_blocks=color_blocks, materials=materials, used=used,
                                    hidden_pixels=hidden_pixels, terrain_order=order, **geometry)
        if base is None or base.info.get("floor"):
            base = first
    ground = np.asarray(base)
    w, h = tile_size(s)
    motion = {"version": 1, "file": "map-ground-motion.png", "block": [w, h], "groups": []}
    rows = []
    max_cuts = 0
    heights = layout.get("heights")
    stairs = {tuple(stair["cell"]) for stair in layout.get("stairs", [])}
    for ts in animated:
        bounds = used.get(ts["name"])
        if bounds is None:
            continue
        left, top, right, bottom = bounds
        durations, cuts = ts["motion"]["durations"], ts["motion"]["cuts"]
        first = ground[top:bottom, left:right]
        frames = [first]
        opaque = first[:, :, 3] == 255
        changed = np.zeros(first.shape[:2], dtype=bool)
        for cut in cuts[1:]:
            image, _, _ = render_ground(*args, color_blocks=color_blocks, materials=materials, bounds=bounds,
                                        cut=(ts, cut), hidden_pixels=hidden_pixels, terrain_order=order, **geometry)
            frame = np.asarray(image)
            changed |= np.any(frame != first, axis=2)
            opaque &= frame[:, :, 3] == 255
            frames.append(frame)
        changed &= opaque
        if s["view"] == "quarter" and (heights or stairs):
            for py, px in np.argwhere(changed):
                u, v = map(math.floor, unproject(s, (px + left + .5, py + top + .5)))
                if (u, v) in stairs or (heights and 0 <= v < len(heights) and 0 <= u < len(heights[v]) and heights[v][u] > "0"):
                    changed[py, px] = False

        places, matching = [], {}
        first_row = len(rows)
        for y in range(top // h * h, bottom, h):
            for x in range(left // w * w, right, w):
                x0, y0 = max(x, left), max(y, top)
                x1, y1 = min(x + w, right), min(y + h, bottom)
                inside = (slice(y0 - top, y1 - top), slice(x0 - left, x1 - left))
                mask = changed[inside]
                if not mask.any():
                    continue
                sequence = np.zeros((len(cuts), h, w, 4), dtype=np.uint8)
                for k, frame in enumerate(frames):
                    sequence[k, y0 - y:y1 - y, x0 - x:x1 - x][mask] = frame[inside][mask]
                key = sequence.tobytes()
                if key not in matching:
                    matching[key] = len(rows) - first_row
                    rows.append(sequence)
                places.append([x, y, matching[key]])
        if places:
            motion["groups"].append({"tileset": ts["name"], "durations": durations,
                                     "rows": [first_row, len(rows) - first_row], "places": places})
            max_cuts = max(max_cuts, len(cuts))
    if order is not None and len(motion["groups"]) > 1:
        collisions = {}
        seen = {}
        for group in motion["groups"]:
            for x, y, index in group["places"]:
                # The first cut contains only opaque pixels that change in the final composite.
                mask = rows[group["rows"][0] + index][0, :, :, 3] != 0
                if (x, y) in seen:
                    overlap = mask & seen[x, y]
                    if overlap.any():
                        if (x, y) in collisions:
                            collisions[x, y] |= overlap
                        else:
                            collisions[x, y] = overlap
                    seen[x, y] |= mask
                else:
                    seen[x, y] = mask
        if collisions:
            if motion_overlap_blocks is not None:
                motion_overlap_blocks.update(collisions)
            rows, cells = remove_motion_overlaps(s, motion, rows, collisions)
            if diagnostics is not None:
                diagnostics["motionOverlaps"] = sum(int(mask.sum()) for mask in collisions.values())
                diagnostics["motionOverlapCells"] = cells
            max_cuts = max((len(g["durations"]) for g in motion["groups"]), default=0)
    if not rows:
        return None
    atlas = np.zeros((len(rows) * h, max_cuts * w, 4), dtype=np.uint8)
    for r, row in enumerate(rows):
        for k, frame in enumerate(row):
            atlas[r * h:(r + 1) * h, k * w:(k + 1) * w] = frame
    return Image.fromarray(atlas), motion


def remove_motion_overlaps(s, motion, raw, collisions):
    """Mask each placement separately, then share identical atlas rows again."""
    w, h = motion["block"]
    cols, height = s["size"]
    affected, rows = {}, []
    for group in motion["groups"]:
        places, matching = [], {}
        start = len(rows)
        for x, y, index in group["places"]:
            sequence = raw[group["rows"][0] + index]
            mask = collisions.get((x, y))
            if mask is not None:
                sequence = sequence.copy()
                for dy, dx in np.argwhere(mask & (sequence[0, :, :, 3] != 0)):
                    px, py = x + int(dx) + .5, y + int(dy) + .5
                    u, v = unproject(s, (px, py)) if s["view"] == "quarter" else (px / w, py / h)
                    cell = (max(0, min(height - 1, math.floor(v))), max(0, min(cols - 1, math.floor(u))))
                    affected.setdefault(cell, set()).add(group["tileset"])
                sequence[:, mask] = 0
                if not sequence[0].any():
                    continue
            key = sequence.tobytes()
            if key not in matching:
                matching[key] = len(rows) - start
                rows.append(sequence)
            places.append([x, y, matching[key]])
        group.update(places=places, rows=[start, len(rows) - start])
    motion["groups"] = [group for group in motion["groups"] if group["places"]]
    return rows, [{"cell": [x, y], "tilesets": sorted(names)} for (y, x), names in sorted(affected.items())]


def ground_motion_png(image):
    """Same RGBA, no-filter, level-6 RLE encoding as pngjs in the room editor."""
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))

    width, height = image.size
    raw = np.zeros((height, width * 4 + 1), dtype=np.uint8)
    raw[:, 1:] = np.asarray(image).reshape(height, width * 4)
    encoder = zlib.compressobj(6, strategy=zlib.Z_RLE)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", encoder.compress(raw) + encoder.flush()) + chunk(b"IEND", b""))


def scaled_sprite(image, scale, *, exact_centers=False):
    from PIL import Image
    if scale == 1:
        return image
    size = tuple(max(1, math.floor(value * scale + .5)) for value in image.size)
    if not exact_centers:
        return image.resize(size, Image.Resampling.NEAREST)
    # Match the TypeScript preview at exact source-pixel boundaries.
    width, height = size
    xs = [(2 * x + 1) * image.width // (2 * width) for x in range(width)]
    ys = [(2 * y + 1) * image.height // (2 * height) for y in range(height)]
    pixels = image.load()
    resized = Image.new(image.mode, size)
    resized.putdata([pixels[x, y] for y in ys for x in xs])
    return resized


def actor_sprites(s, placements, actors, feet, heights=None):
    for entry in placements:
        asset = entry["asset"]
        if asset not in actors:
            continue
        actor = actors[asset]
        ax, ay = feet.get(asset, actor["anchor"])
        x, y = entry["at"]
        scale = entry.get("scale", 1)
        rise = heights.at((x, y)) if heights else 0
        # As roomSprites in the app: in a side room the hero is drawn over the enemies.
        hero = s["view"] == "side" and entry.get("tag") == "player"
        order = (0, 0 if s["view"] == "side" else height_sort_y(y, rise), math.inf if hero else entry["order"])
        yield order, math.floor(x - ax * scale + .5), math.floor(y - rise - ay * scale + .5), scaled_sprite(actor["image"], scale, exact_centers=heights is not None)


LIGHT_RULES = json.loads((Path(__file__).resolve().parents[2] / "app/src/shared/maker/roomLightRules.json").read_text(encoding="utf-8"))


def _round(value):
    """JavaScript's Math.round, so the preview matches the app stage (roomLight.ts)."""
    return np.floor(value + 0.5)


def outside_floor(stage, ground, s, left, top, width, height):
    """roomOutsideFloor over a preview rectangle: the floor, 42% darker, in the eight rooms around a quarter room."""
    from PIL import Image
    image = Image.new("RGBA", (width, height))
    if s["view"] == "quarter":
        levels = [math.floor(value * LIGHT_RULES["outsideFloor"] + 0.5) for value in range(256)]
        dark = ground.convert("RGBA").point(levels * 3 + list(range(256)))
        cols, rows = s["size"]
        half, quarter = s["tileSize"] / 2, s["tileSize"] / 4
        for i in (-1, 0, 1):
            for j in (-1, 0, 1):
                if i or j:
                    x, y = int(i * cols * half - j * rows * half), int(i * cols * quarter + j * rows * quarter)
                    image.alpha_composite(dark, dest=(max(0, x - left), max(0, y - top)),
                                          source=(max(0, left - x), max(0, top - y)))
    image.alpha_composite(stage, dest=(-left, -top))
    return image


def light_image(image, left, top, lights, brightness):
    """lightRoomImage: brightness + Σ light colour × energy × attenuation on a flat quarter-view ellipse."""
    from PIL import Image
    if brightness == 100 and not lights:
        return image
    source = image if image.mode == "RGBA" else image.convert("RGBA")
    ambient = brightness / 100
    if not lights:
        levels = [math.floor(255 * (value / 255 * ambient) + 0.5) for value in range(256)]
        out = source.point(levels * 3 + list(range(256)))
        out.paste((0, 0, 0, 0), mask=source.getchannel("A").point([255] + [0] * 255))
        return out

    width, height = source.size
    flatten = LIGHT_RULES["lightFlatten"]
    boxes = []
    for (lx, ly), color, radius in lights:
        reach = radius - 0.5
        x0 = max(0, math.floor(lx - reach - left))
        x1 = min(width, math.ceil(lx + reach - left) + 1)
        y0 = max(0, math.floor(ly - reach * flatten - top))
        y1 = min(height, math.ceil(ly + reach * flatten - top) + 1)
        if x0 < x1 and y0 < y1:
            boxes.append((x0, x1, y0, y1, lx, ly, np.asarray(color), reach))

    out = Image.new("RGBA", source.size)
    rows = max(1, 65536 // max(1, width))
    xs = np.arange(width)[None, :] + left + 0.5
    for start in range(0, height, rows):
        end = min(start + rows, height)
        total = np.full((end - start, width, 3), ambient)
        for x0, x1, y0, y1, lx, ly, color, reach in boxes:
            lo, hi = max(start, y0), min(end, y1)
            if lo >= hi:
                continue
            ys = np.arange(lo, hi)[:, None] + top + 0.5
            distance = np.hypot(xs[:, x0:x1] - lx, (ys - ly) / flatten)
            att = _round(np.clip(1 - distance / reach, 0, 1) * 255) / 255
            total[lo - start:hi - start, x0:x1] += att[..., None] * color
        data = np.array(source.crop((0, start, width, end)))
        data[..., :3] = _round(255 * np.clip((data[..., :3] / 255) * total, 0, 1))
        data[data[..., 3] == 0] = 0
        out.paste(Image.fromarray(data), (0, start))
    return out


def preview_picture(source, resolution, x, y, width, height, repeat=False):
    """Average the covered source area in premultiplied RGBA (roomLight.ts)."""
    from PIL import Image
    left = np.arange(x, x + width) * resolution
    right = left + resolution
    if not repeat:
        left, right = np.minimum(source.width, left), np.minimum(source.width, right)
    first, last = np.floor(left).astype(int), np.floor(right).astype(int)
    start, end = first[0], last[-1]
    first, last = first - start, last - start
    out = np.zeros((height, width, 4), dtype=np.uint8)
    for row in range(height):
        top = (y + row) * resolution
        bottom = min(source.height, top + resolution)
        if bottom <= top:
            continue
        rows = np.arange(math.floor(top), math.ceil(bottom))
        weights = np.minimum(bottom, rows + 1) - np.maximum(top, rows)
        if repeat:
            strip = np.asarray(source.crop((0, rows[0], source.width, rows[-1] + 1)), dtype=np.float64)
            pixels = strip[:, np.arange(start, end + 1) % source.width]
        else:
            pixels = np.array(source.crop((start, rows[0], end + 1, rows[-1] + 1)), dtype=np.float64)
        pixels[:, :, :3] *= pixels[:, :, 3:]
        vertical = np.sum(pixels * weights[:, None, None], axis=0)
        sums = np.concatenate((np.zeros((1, 4)), np.cumsum(vertical, axis=0)))
        rgba = (sums[last] + vertical[last] * (right % 1)[:, None]
                - sums[first] - vertical[first] * (left % 1)[:, None])
        alpha = rgba[:, 3:]
        out[row, :, :3] = np.clip(_round(rgba[:, :3] / np.where(alpha > 0, alpha, 1)), 0, 255)
        out[row, :, 3:] = np.clip(_round(alpha / (resolution * resolution)), 0, 255)
    return Image.fromarray(out)


def is_design_background(picture):
    return isinstance(picture.get("id"), str) and re.fullmatch(r"design-background(?:--[0-9]+)?", picture["id"]) is not None


def render_preview(s, ground, placements, props, extra_sprites=(), actors=(), heights=None, corner=None,
                   brightness=100, pictures=(), backdrop=None):
    from PIL import Image
    size = ground.size
    sprites = list(extra_sprites)
    stamps, lights = {}, []
    for index, p in enumerate(placements):
        prop = facing_prop(props[p["name"]], p)
        px, py = prop_position(s, p, prop)
        ax, ay = prop["anchor"]
        dx, dy = p.get("offset", (0, 0))
        scale = p.get("scale", 1)
        image = scaled_sprite(prop["image"], scale, exact_centers=heights is not None)
        sort_y = py + ay + dy
        layer = (1 if p.get("front", False) else -2) if s["view"] == "side" else 0
        rise = heights.level((p["x"], p["y"])) * heights.step if heights else 0
        order = (layer, 0 if s["view"] == "side" else height_sort_y(sort_y, rise), p.get("order", index))
        sprite_x = math.floor(px + dx + ax * (1 - scale) + .5)
        sprite_y = math.floor(py + dy + ay * (1 - scale) - rise + .5)
        sprites.append((order, sprite_x, sprite_y, image))
        light = prop.get("light")
        if s["view"] == "quarter" and light:
            rgb = [int(light["color"][k:k + 2], 16) / 255 * LIGHT_RULES["lightEnergy"] for k in (1, 3, 5)]
            # The stage puts the light at the scaled picture's point (roomLights), not the 1× one.
            factor = image.width / prop["image"].width
            lights.append(((sprite_x + light["at"][0] * factor, sprite_y + light["at"][1] * factor), rgb, light["radius"]))
    sprites.extend(actors)
    floor_image = ground
    if heights:
        floor_image, raised = height_images(ground, heights, corner)
        sprites.extend(raised)
    left = min([0, *(x for _, x, _, _ in sprites)])
    top = min([0, *(y for _, _, y, _ in sprites)])
    right = max([size[0], *(x + img.width for _, x, _, img in sprites)])
    bottom = max([size[1], *(y + img.height for _, _, y, img in sprites)])
    quarter = s["view"] == "quarter"
    if not quarter:
        brightness, lights = 100, []
    pictures = sorted(pictures, key=lambda item: item[0]["order"])
    back = any(p["layer"] == "back" for p, _ in pictures)
    if quarter:
        # Include a design's extra rim, without enlarging the room for unrelated pictures.
        for picture, source in pictures:
            if (not is_design_background(picture) or picture["layer"] != "back" or "crop" in picture
                    or "repeat" in picture or picture.get("resolution", 1) != 1):
                continue
            x, y = picture["at"]
            tile = s["tileSize"]
            left, top = min(left, max(-tile, x)), min(top, max(-tile, y))
            right = max(right, min(size[0] + tile, x + source.width))
            bottom = max(bottom, min(size[1] + tile, y + source.height))
        floor = Image.new("RGBA", (1, 1)) if back else floor_image
        preview = light_image(outside_floor(floor, ground, s, left, top, right - left, bottom - top), left, top, lights, brightness)
    else:
        preview = Image.new("RGBA", (right - left, bottom - top))

    def draw_pictures(layer):
        for picture, source in pictures:
            if picture["layer"] != layer:
                continue
            x, y = picture["at"]
            resolution, repeat = picture.get("resolution", 1), "repeat" in picture
            if "crop" in picture:
                cx, cy, cw, ch = picture["crop"]
                source = source.crop((cx, cy, cx + cw, cy + ch))
            dx, dy = left if repeat else max(left, x), max(top, y)
            w = (right if repeat else min(right, x + math.ceil(source.width / resolution))) - dx
            h = min(bottom, y + math.ceil(source.height / resolution)) - dy
            if w <= 0 or h <= 0:
                continue
            if resolution == 1 and not repeat:
                scaled = source.crop((dx - x, dy - y, dx - x + w, dy - y + h))
            else:
                scaled = preview_picture(source, resolution, dx - x, dy - y, w, h, repeat)
            scaled = light_image(scaled, dx, dy, (), picture.get("brightness", 100))
            # map.ts MapPicture.lit: no value is the older look, darkened but without lamps.
            lit = picture.get("lit")
            if lit is not False:
                scaled = light_image(scaled, dx, dy, lights if lit else (), brightness)
            preview.alpha_composite(scaled, (dx - left, dy - top))

    if backdrop:
        base = light_image(Image.new("RGBA", preview.size, backdrop), left, top, lights, brightness)
        base.alpha_composite(preview)
        preview = base
    draw_pictures("back")
    if back:
        preview.alpha_composite(light_image(floor_image, 0, 0, lights, brightness), (-left, -top))
    elif not quarter and backdrop:
        preview.alpha_composite(floor_image, (-left, -top))
    elif not quarter:
        preview.paste(floor_image, (-left, -top))
    for _, x, y, image in sorted(sprites, key=lambda v: v[0]):
        preview.alpha_composite(light_image(image, x, y, lights, brightness), (x - left, y - top))
    draw_pictures("front")
    return preview, {"size": list(preview.size), "origin": [-left, -top]}
