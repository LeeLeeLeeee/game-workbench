"""Map colour sampling, terrain classification and tile-grid geometry. No sprite cleanup."""
import copy
import math
import re

from tileset_geometry import RULES, normalize_blob, tile_mask, tile_size


def valid_settings(s):
    def names(v):
        return isinstance(v, list) and all(isinstance(n, str) and re.fullmatch(r"[a-z][a-z0-9_]{1,31}", n) for n in v) and len(set(v)) == len(v)
    return (isinstance(s, dict) and isinstance(s.get("size"), list) and len(s["size"]) == 2
            and all(type(n) is int and 8 <= n <= 128 for n in s["size"])
            and type(s.get("tileSize")) is int and 8 <= s["tileSize"] <= 64
            and s.get("view") in ("side", "top-down", "quarter") and not (s["view"] == "quarter" and s["tileSize"] % 2)
            and names(s.get("tilesets")) and names(s.get("props")) and isinstance(s.get("description"), str) and len(s["description"]) <= 2000)


def valid_layout(s, layout, ids):
    def point(x, y):
        return type(x) is int and type(y) is int and 0 <= x < s["size"][0] and 0 <= y < s["size"][1]
    return (isinstance(layout, dict) and isinstance(layout.get("terrain"), list) and len(layout["terrain"]) == s["size"][1]
            and all(isinstance(row, list) and len(row) == s["size"][0] and all(isinstance(t, str) and t in ids for t in row) for row in layout["terrain"])
            and isinstance(layout.get("props"), list) and len(layout["props"]) <= 1024
            and all(isinstance(p, dict) and p.get("name") in s["props"] and point(p.get("x"), p.get("y")) for p in layout["props"]))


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


def colour_map(source, s, colors, box=None):
    """Area sampling in logical tile coordinates; quarter view unprojects the diamond field."""
    import numpy as np
    from PIL import Image
    image = Image.fromarray(source).convert("RGBA")
    cols, rows = s["size"]
    if s["view"] != "quarter":
        if box is not None:
            raise ValueError("사각 맵은 전체 그림을 씁니다. --box는 쿼터뷰 마름모에만 쓰세요.")
        sampled = np.asarray(image.resize((cols, rows), Image.Resampling.BOX))
    else:
        a = np.asarray(image)
        from pixel import sample_foreground
        foreground, flat = sample_foreground(a)
        help = "마름모를 채워 디자인을 다시 요청하거나 --box X Y W H로 원본의 마름모 영역을 지정하세요."
        if box is None:
            if not flat:
                raise ValueError("불투명 배경이 한 가지 색이 아니어서 맵 경계를 찾을 수 없습니다. " + help)
            widths = foreground.sum(1)
            if not widths.any():
                raise ValueError("컨셉에 맵 영역이 없습니다. " + help)
            # A pole above the top tip never changes the widest rim rows.
            lefts = np.where(foreground, np.arange(image.width), image.width).min(1)
            rights = np.where(foreground, np.arange(image.width), -1).max(1)
            spans = rights - lefts + 1
            widest = np.flatnonzero(spans >= spans.max() - 6)
            left, right = int(lefts[widest].min()), int(rights[widest].max()) + 1
            width = right - left
            height = width / 2
            middle = (widest[0] + widest[-1] + 1) / 2
            box = [left, middle - height / 2, width, height]
            # Check the rim away from the tips, where overhanging poles cannot obscure it.
            for fraction in (.25, .75):
                row = round(box[1] + height * fraction)
                u = (cols + rows) * fraction
                lo, hi = max(0, u - rows), min(cols, u)
                expected = (hi - lo) * 2 / (cols + rows) * width
                if not 0 <= row < image.height or abs(spans[row] - expected) > max(6, width * .07):
                    raise ValueError("맵 가장자리의 비율이 2:1 마름모와 다릅니다. " + help)
        if len(box) != 4 or any(not isinstance(v, (int, float)) for v in box):
            raise ValueError("마름모 상자는 X Y W H 네 원본 픽셀 값이어야 합니다. " + help)
        bx, by, bw, bh = box
        if bw <= 0 or bh <= 0 or bx < 0 or by < -2 or bx + bw > image.width + 2 or by + bh > image.height + 2 or abs(bw / bh / 2 - 1) > .1:
            raise ValueError("마름모 상자가 그림 밖이거나 비율이 2:1이 아닙니다. " + help)
        # Sample sixteen interior points per diamond. Prop detail is averaged into the tile colour.
        y, x = np.mgrid[:rows, :cols]
        samples, masks = [], []
        for dy in (.2, .4, .6, .8):
            for dx in (.2, .4, .6, .8):
                px = np.clip((bx + (x + dx - y - dy + rows) / (cols + rows) * bw).astype(int), 0, image.width - 1)
                py = np.clip((by + (x + dx + y + dy) / (cols + rows) * bh).astype(int), 0, image.height - 1)
                samples.append(a[py, px])
                masks.append(foreground[py, px])
        weights = np.asarray(masks)
        count = weights.sum(0)
        if np.any(count <= 1):
            raise ValueError("맵 안에 빈 영역이 있습니다. " + help)
        sampled = np.rint((np.asarray(samples) * weights[..., None]).sum(0) / count[..., None]).astype(np.uint8)
        sampled[..., 3] = 255
    if np.any(sampled[..., 3] < 250):
        raise ValueError("맵 안에 빈 칸이 있습니다. 전체 지형을 채워 디자인을 다시 요청하세요.")
    classes = [{"id": c, "color": c} for c in colors]
    terrain = classify(Image.fromarray(sampled), classes)
    return Image.fromarray(np.array([[(*rgb(c), 255) for c in row] for row in terrain], dtype=np.uint8))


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


def corner_position(s, x, y):
    """Four data cells around a corner; the layer is offset by half a tile (P6)."""
    w, h = tile_size(s)
    if s["view"] == "quarter":
        return math.floor((x - y + s["size"][1] - 1) * w / 2 + .5), math.floor((x + y - 1) * h / 2 + .5)
    return math.floor((x - .5) * w + .5), math.floor((y - .5) * h + .5)


def cell(terrain, x, y):
    return terrain[min(max(y, 0), len(terrain) - 1)][min(max(x, 0), len(terrain[0]) - 1)]


def blob_mask(terrain, x, y):
    own = cell(terrain, x, y)
    return normalize_blob(sum(b["bit"] for b in RULES["neighbors"] if cell(terrain, x + b["dx"], y + b["dy"]) == own))


def corner_mask(terrain, x, y, upper):
    # P6 corners are NW=1 NE=2 SE=4 SW=8, around the corner at x,y.
    return sum(bit for dx, dy, bit in ((-1, -1, 1), (0, -1, 2), (0, 0, 4), (-1, 0, 8)) if cell(terrain, x + dx, y + dy) == upper)


def render(s, terrain, terrains, sets, placements, props):
    """Actual tiles when their pair covers the boundary, otherwise honest colour blocks."""
    import numpy as np
    from PIL import Image, ImageChops
    w, h = tile_size(s)
    cols, rows = s["size"]
    size = canvas(s)
    base = Image.new("RGBA", size)
    mask = tile_mask(s)
    colors = {t["id"]: t["color"] for t in terrains}
    pairs = {}
    pure = {}
    for tileset in sets:
        pairs.setdefault(frozenset((tileset["upper"], tileset["lower"])), tileset)
        pure.setdefault(tileset["upper"], tileset["tiles"][255 if tileset["layout"] == 47 else 15])
        pure.setdefault(tileset["lower"], tileset["lowerImage"])
    missing, blocked, junctions = set(), set(), set()
    for y in range(rows + 1):
        for x in range(cols + 1):
            around = {(min(max(xx, 0), cols - 1), min(max(yy, 0), rows - 1)) for xx, yy in ((x - 1, y - 1), (x, y - 1), (x, y), (x - 1, y))}
            ids = {terrain[yy][xx] for xx, yy in around}
            if len(ids) > 2:
                junctions.add((x, y))
                blocked.update(around)
            for a in ids:
                for b in ids:
                    if a < b and frozenset((a, b)) not in pairs:
                        missing.add((a, b))
                        blocked.update(around)
    # A blob tile has one lower material. A one-cell strip between two lower materials cannot use either pair honestly.
    for y in range(rows):
        for x in range(cols):
            own = terrain[y][x]
            nearby = {cell(terrain, x + b["dx"], y + b["dy"]) for b in RULES["neighbors"]} | {own}
            if len(nearby) > 2 and any(t["layout"] == 47 and t["upper"] == own and t["lower"] in nearby for t in pairs.values()):
                blocked.add((x, y))
                junctions.add((x + .5, y + .5))
    def block(id):
        a = np.zeros((h, w, 4), np.uint8)
        a[mask] = (*rgb(colors[id]), 255)
        return Image.fromarray(a)
    blocks = {id: block(id) for id in colors}
    for y in range(rows):
        for x in range(cols):
            id = terrain[y][x]
            base.alpha_composite(blocks[id] if (x, y) in blocked else pure.get(id, blocks[id]), position(s, x, y))
    # Capture the diamond field alpha before adding the shifted dual-grid layer.
    field = base.getchannel("A")
    for y in range(rows):
        for x in range(cols):
            if (x, y) in blocked:
                continue
            own = terrain[y][x]
            nearby = {cell(terrain, x + b["dx"], y + b["dy"]) for b in RULES["neighbors"]} | {own}
            ts = pairs.get(frozenset(nearby))
            if ts and ts["layout"] == 47 and own == ts["upper"]:
                base.alpha_composite(ts["tiles"][blob_mask(terrain, x, y)], position(s, x, y))
    if any(t["layout"] == 16 for t in sets):
        layer = Image.new("RGBA", size)
        for y in range(rows + 1):
            for x in range(cols + 1):
                around = [(min(max(xx, 0), cols - 1), min(max(yy, 0), rows - 1)) for xx, yy in ((x - 1, y - 1), (x, y - 1), (x, y), (x - 1, y))]
                if any(c in blocked for c in around):
                    continue
                ids = frozenset(terrain[yy][xx] for xx, yy in around)
                ts = pairs.get(ids)
                if len(ids) == 1:
                    ts = next((t for t in sets if t["layout"] == 16 and next(iter(ids)) in (t["upper"], t["lower"])), None)
                if ts and ts["layout"] == 16:
                    layer.alpha_composite(ts["tiles"][corner_mask(terrain, x, y, ts["upper"])], corner_position(s, x, y))
        layer.putalpha(ImageChops.darker(layer.getchannel("A"), field))
        base.alpha_composite(layer)
        del layer
    del field
    sprites = []
    for p in placements:
        prop = props[p["name"]]
        px, py = prop_position(s, p, prop)
        cols, rows = prop.get("footprint", [1, 1])
        sprites.append((p["x"] + p["y"] + cols + rows if s["view"] == "quarter" else p["y"] + rows, px, py, prop["image"]))
    left = min([0, *(x for _, x, _, _ in sprites)])
    top = min([0, *(y for _, _, y, _ in sprites)])
    right = max([size[0], *(x + img.width for _, x, _, img in sprites)])
    bottom = max([size[1], *(y + img.height for _, _, y, img in sprites)])
    preview = base
    if (left, top, right, bottom) != (0, 0, *size):
        preview = Image.new("RGBA", (right - left, bottom - top))
        preview.alpha_composite(base, (-left, -top))
    for _, x, y, image in sorted(sprites, key=lambda v: v[0]):
        preview.alpha_composite(image, (x - left, y - top))
    return preview, {"size": list(preview.size), "origin": [-left, -top]}, [{"a": a, "b": b} for a, b in sorted(missing)], len(junctions)
