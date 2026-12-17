"""Resolve quarter-view wall pieces and build their preview sprites."""
import hashlib
import io
import json
import math

from PIL import Image

from map_geometry import asset_name, position, prop_position

NEIGHBORS = ((0, -1, 1), (1, 0, 4), (0, 1, 16), (-1, 0, 64))


def piece_for(mask, masks, fallback):
    straight = {4: 68, 16: 17}.get(mask, mask)
    index = masks.get(mask, masks.get(straight))
    return (fallback, True) if index is None else (index, False)


def registered_file(root, name, filename):
    if not asset_name(name):
        raise ValueError(f"등록 에셋 이름을 확인하세요. {name}")
    folder = (root / name).resolve()
    folder.relative_to(root)
    file = (folder / filename).resolve()
    file.relative_to(folder)
    return file


def material_revision(digests):
    return hashlib.sha256(json.dumps(digests, separators=(",", ":")).encode("utf-8")).hexdigest()


def read_wall(root, s, name):
    def invalid():
        return ValueError(f"{name}: 등록 벽 세트의 조각과 타일 크기를 확인하세요.")

    metadata = registered_file(root, name, "wall.json").read_bytes()
    meta = json.loads(metadata.decode("utf-8"))
    digests = [hashlib.sha256(metadata).hexdigest()]
    w, h = s["tileSize"], s["tileSize"] // 2
    if (not isinstance(meta, dict) or meta.get("version") != 1 or meta.get("view") != "quarter"
            or meta.get("tileSize") != w or meta.get("tileWidth") != w or meta.get("tileHeight") != h):
        raise invalid()
    columns, fallback = meta.get("columns"), meta.get("fallback")
    high, low = meta.get("high"), meta.get("low")
    if (type(columns) is not int or columns < 1 or type(fallback) is not int
            or not isinstance(high, dict) or not isinstance(low, dict)):
        raise invalid()
    height, low_height = high.get("height"), low.get("height")
    pieces = meta.get("pieces")
    if type(height) is not int or type(low_height) is not int or not 1 <= low_height <= height or not isinstance(pieces, list):
        raise invalid()

    def atlas(variant, filename, extent):
        if variant.get("file") != filename:
            raise invalid()
        data = registered_file(root, name, filename).read_bytes()
        digests.append(hashlib.sha256(data).hexdigest())
        with Image.open(io.BytesIO(data)) as file:
            image = file.convert("RGBA")
        if image.width != columns * w or image.height % extent:
            raise invalid()
        return image

    atlases = (atlas(high, "walls.png", h + height), atlas(low, "walls-low.png", h + low_height))
    masks, regions = {}, {}
    for piece in pieces:
        if not isinstance(piece, dict) or not isinstance(piece.get("atlas"), list) or len(piece["atlas"]) != 2:
            raise invalid()
        index, mask = piece.get("index"), piece.get("mask")
        x, y = piece["atlas"]
        if (not all(type(n) is int for n in (index, mask, x, y)) or index < 0 or not 0 <= mask <= 85
                or not 0 <= x < columns or y < 0 or (y + 1) * (h + height) > atlases[0].height
                or (y + 1) * (h + low_height) > atlases[1].height or index in regions or mask in masks):
            raise invalid()
        masks[mask] = index
        regions[index] = (x, y)
    if masks.get(65) != fallback:
        raise invalid()
    return {"name": name, "height": height, "lowHeight": low_height,
            "masks": masks, "fallback": fallback, "atlases": atlases, "regions": regions, "revision": material_revision(digests)}


def framed_cells(exits):
    return {tuple(e["cell"]) for e in exits
            if e.get("frame") or e.get("openFrame") or (e.get("opens") == "key" and e.get("lockedFrame"))}


def resolve_pieces(walls, frames, sets, pieces, changed):
    affected = changed | {(x + dx, y + dy) for x, y in changed for dx, dy, _ in NEIGHBORS}
    rows, cols = len(walls), len(walls[0])
    result = [[-1] * cols for _ in range(rows)]
    fallbacks = 0
    for y, row in enumerate(walls):
        for x, wall in enumerate(row):
            if wall is None:
                continue
            mask = 0
            for dx, dy, bit in NEIGHBORS:
                nx, ny = x + dx, y + dy
                if (0 <= nx < cols and 0 <= ny < rows and walls[ny][nx] == wall) or (nx, ny) in frames:
                    mask |= bit
            wall_set = sets[wall.split(":")[0]]
            index, fallback = piece_for(mask, wall_set["masks"], wall_set["fallback"])
            result[y][x] = index if (x, y) in affected else pieces[y][x]
            fallbacks += fallback and result[y][x] == index
    return result, fallbacks


def wall_line(x, y, end_x, end_y):
    dx, dy = abs(end_x - x), -abs(end_y - y)
    sx, sy = (1 if x < end_x else -1), (1 if y < end_y else -1)
    error = dx + dy
    while True:
        yield x, y
        if (x, y) == (end_x, end_y):
            return
        twice = 2 * error
        if twice >= dy:
            error += dy
            x += sx
        if twice <= dx:
            error += dx
            y += sy


def wall_sprites(s, walls, pieces, sets):
    w, h = s["tileSize"], s["tileSize"] // 2
    for y, row in enumerate(walls):
        for x, wall in enumerate(row):
            if wall is None:
                continue
            name, _, level = wall.partition(":")
            wall_set = sets[name]
            region = wall_set["regions"].get(pieces[y][x])
            if region is None:
                continue
            low = level == "low"
            height = wall_set["lowHeight"] if low else wall_set["height"]
            ax, ay = region
            atlas_x, atlas_y = ax * w, ay * (h + height)
            image = wall_set["atlases"][low].crop((atlas_x, atlas_y, atlas_x + w, atlas_y + h + height))
            left, top = position(s, x, y)
            yield (0, (x + y + 1) * w / 4, -1), left, top - height, image


def exit_sprites(s, exits, props, raised=False):
    w = s["tileSize"]
    for exit in exits:
        frame = (exit.get("lockedFrame") if exit.get("opens") == "key" else None) or exit.get("frame")
        if not frame:
            continue
        prop = props[frame]
        x, y = exit["cell"]
        left, top = position(s, x, y)
        sx = left + w / 2
        sy = top + (w if s["view"] == "side" else w / 4 if s["view"] == "quarter" else w / 2)
        if raised:
            sx, sy = (x - y + s["size"][1]) * w / 2, (x + y + 1) * w / 4
        ax, ay = prop["anchor"]
        if s["view"] == "top-down" and exit.get("framePosition") == "cell":
            draw_x, draw_y = prop_position(s, {"x": x, "y": y}, {"anchor": prop["anchor"]})
            # Match the editor and Godot's rounded exit point for fitted frames.
            sy = math.floor(sy + .5)
        else:
            draw_x, draw_y = math.floor(sx - ax + .5), math.floor(sy - ay + .5)
        order = (-1, 0, math.inf) if s["view"] == "side" else (0, sy, math.inf)
        yield order, draw_x, draw_y, prop["image"]
