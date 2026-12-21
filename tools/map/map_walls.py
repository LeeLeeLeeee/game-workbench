"""Read registered wall sets and build wall and door preview sprites."""
import hashlib
import io
import json
import math
import re

from PIL import Image

from map_geometry import asset_name, facing_prop, position, prop_position
from top_walls import BOX, E, FRONT, N, S, SIDES, W, TopWallRoom, box_choice, neighbor

QUARTER = BOX["quarter"]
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


def json_integer(value):
    return type(value) is int or (type(value) is float and value.is_integer())


def read_wall(root, s, name):
    def invalid():
        return ValueError(f"{name}: 등록 벽 세트의 조각과 타일 크기를 확인하세요.")

    metadata = registered_file(root, name, "wall.json").read_bytes()
    meta = json.loads(metadata.decode("utf-8"))
    digests = [hashlib.sha256(metadata).hexdigest()]
    w, h = s["tileSize"], s["tileSize"] // 2
    if s["view"] == "top-down":
        return read_top_wall(root, name, w, meta, digests, invalid)
    if isinstance(meta, dict) and all(meta.get(key) == value for key, value in QUARTER["format"].items()):
        return read_quarter_box_wall(root, name, w, meta, digests, invalid)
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


def box_regions(entries, roles, invalid):
    if not isinstance(entries, list) or len(entries) != len(roles):
        raise invalid()
    for index, (entry, role) in enumerate(zip(entries, roles)):
        if (not isinstance(entry, dict) or not json_integer(entry.get("index")) or entry["index"] != index
                or entry.get("role") != role or "flipX" in entry or entry.get("atlas") != [index, 0]
                or not isinstance(entry["atlas"], list) or not all(map(json_integer, entry["atlas"]))):
            raise invalid()
    return {index: (index, False) for index in range(len(roles))}


def read_box_atlas(root, name, filename, size, files, digests, invalid):
    path = registered_file(root, name, filename)
    data = path.read_bytes()
    files.append(path)
    digests.append(hashlib.sha256(data).hexdigest())
    with Image.open(io.BytesIO(data)) as file:
        if file.format != "PNG" or file.size != size:
            raise invalid()
        return file.convert("RGBA")


def append_legacy_shade_digest(root, name, meta, digests):
    shade = meta.get("shade")
    if isinstance(shade, dict) and shade.get("file") == "shade.png":
        path = registered_file(root, name, "shade.png")
        if path.is_file():
            digests.append(hashlib.sha256(path.read_bytes()).hexdigest())


def read_quarter_box_wall(root, name, tile, meta, digests, invalid):
    height = tile * 3 // 2
    low = (tile + 4) // 8
    columns = len(BOX["roles"])
    variants = meta.get("variants")
    fields = {"tileSize": tile, "tileWidth": tile, "tileHeight": tile // 2, "highHeight": height,
              "lowHeight": low, "anchor": [tile // 2, height + (tile + 2) // 4], "file": "walls.png", "columns": columns}
    if (not 8 <= tile <= 64 or tile % 2 or any(meta.get(key) != value for key, value in fields.items())
            or any(key in meta for key in ("frontHeight", "fallback", "flipX", "high", "low"))
            or not isinstance(variants, dict) or not json_integer(variants.get("count"))
            or not 1 <= variants["count"] <= BOX["variants"]["max"] or variants.get("pick") != BOX["variants"]["pick"]):
        raise invalid()
    count = int(variants["count"])
    regions = box_regions(meta.get("pieces"), BOX["roles"], invalid)
    files = [registered_file(root, name, "wall.json")]
    image = read_box_atlas(root, name, "walls.png", (columns * tile, 4 * tile * count), files, digests, invalid)
    append_legacy_shade_digest(root, name, meta, digests)
    return {"name": name, "shape": "box", "height": height, "lowHeight": low, "atlas": image,
            "regions": regions, "variants": count, "files": files,
            "revision": material_revision(digests)}


def read_top_wall(root, name, tile, meta, digests, invalid):
    if not isinstance(meta, dict) or meta.get("tileSize") != tile or meta.get("file") != "walls.png":
        raise invalid()
    columns, pieces = meta.get("columns"), meta.get("pieces")
    if not json_integer(columns) or columns < 1 or not isinstance(pieces, list):
        raise invalid()
    columns = int(columns)
    files = [registered_file(root, name, "wall.json")]

    def atlas(filename, size):
        return read_box_atlas(root, name, filename, size, files, digests, invalid)

    if all(meta.get(key) == value for key, value in BOX["format"].items()):
        variants = meta.get("variants")
        if (columns != len(BOX["roles"]) or not isinstance(variants, dict)
                or not json_integer(variants.get("count")) or not 1 <= variants["count"] <= BOX["variants"]["max"]
                or variants.get("pick") != BOX["variants"]["pick"]):
            raise invalid()
        height, count = tile, int(variants["count"])
        regions = box_regions(pieces, BOX["roles"], invalid)
        image = atlas("walls.png", (columns * tile, count * tile))
        append_legacy_shade_digest(root, name, meta, digests)
        extra = {"shape": BOX["format"]["shape"], "variants": count}
    else:
        front_height, fallback = meta.get("frontHeight"), meta.get("fallback")
        front_height = 1 if front_height is None else front_height
        if (meta.get("version") != 2 or meta.get("view") != "top-down" or "shape" in meta
                or not json_integer(front_height) or front_height not in (1, 2) or not json_integer(fallback)):
            raise invalid()
        height = int(front_height) * tile
        regions = {}
        previous = -1
        for piece in pieces:
            if not isinstance(piece, dict):
                raise invalid()
            index, xy, flip = piece.get("index"), piece.get("atlas"), piece.get("flipX")
            if (not json_integer(index) or not previous < index < len(FRONT["pieces"])
                    or piece.get("role") != FRONT["pieces"][int(index)] or type(flip) is not bool
                    or not isinstance(xy, list) or len(xy) != 2 or not all(map(json_integer, xy))
                    or not 0 <= xy[0] < columns or xy[1] != 0):
                raise invalid()
            regions[int(index)] = int(xy[0]), flip
            previous = index
        if not set(range(FRONT["required"])).issubset(regions) or fallback not in regions:
            raise invalid()
        image = atlas("walls.png", (columns * tile, height))
        extra = {"fallback": int(fallback), "variants": 1}
    return {"name": name, "height": height, "lowHeight": height, "atlas": image, "regions": regions, "files": files,
            "revision": material_revision(digests), **extra}


def framed_cells(exits):
    return {tuple(e["cell"]) for e in exits
            if e.get("frame") or e.get("openFrame") or (e.get("opens") == "key" and e.get("lockedFrame"))}


def top_room(walls, exits):
    return TopWallRoom(walls, {tuple(exit["cell"]) for exit in exits}, framed_cells(exits))


DOOR_CELL_ID = re.compile(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")


def installed_door_cell(root, name):
    try:
        raw = json.loads(registered_file(root, name, ".workbench-registration").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    source = raw.get("source") if isinstance(raw, dict) and raw.get("kind") == "prop" else None
    if not isinstance(source, dict) or source.get("type") != "asset-tool":
        return None
    library, cell, version = (source.get(key) for key in ("libraryId", "assetId", "exportVersion"))
    if (not isinstance(library, str) or not library.strip() or not isinstance(cell, str)
            or not DOOR_CELL_ID.fullmatch(cell) or type(version) is not int or not 1 <= version <= 2**53 - 1):
        return None
    publication = raw.get("aixelDoorSet")
    if isinstance(publication, dict) and type(publication.get("hasLocked")) is bool:
        cells = publication.get("cells")
        evidence_version = publication.get("exportVersion", version)
        if (type(evidence_version) is int and 1 <= evidence_version <= version
                and isinstance(cells, list) and len(cells) in (12, 18)
                and all(isinstance(key, str) and DOOR_CELL_ID.fullmatch(key) for key in cells)
                and len(set(cells)) == len(cells) and cell in cells):
            return library, cell, (evidence_version, publication["hasLocked"], cells)
    return library, cell, None


def withdrawn_door_cells(cells):
    latest = {}
    for library, _, publication in cells.values():
        if not publication:
            continue
        version, has_locked, ids = publication
        for cell in ids:
            key = (library, cell)
            latest[key] = max(latest.get(key, (0, False)), (version, has_locked))
    return {name for name, (library, cell, _) in cells.items()
            if (evidence := latest.get((library, cell))) and not evidence[1]}


def registered_door_frames(root, tile, *, quarter=False):
    frames, cells = {}, {}
    if not root.is_dir():
        return frames, set()
    for folder in sorted(root.iterdir()):
        if not folder.is_dir() or folder.is_symlink() or not asset_name(folder.name):
            continue
        try:
            meta = json.loads(registered_file(root, folder.name, "prop.json").read_text(encoding="utf-8"))
            if not isinstance(meta, dict) or meta.get("exitFrame") is not True:
                continue
            footprint = meta.get("footprint")
            if (footprint != [1, 1] or any(type(n) is not int for n in footprint)
                    or not (meta.get("tileSize") == tile or (meta.get("version") == 1 and "tileSize" not in meta))
                    or not asset_name(meta.get("exitSet")) or meta.get("exitSide") not in ("up", "down", "side", "side-right")
                    or meta.get("exitState") not in ("closed", "open", "locked")):
                continue
            height = meta.get("exitWallHeight")
            if "exitWallHeight" in meta and (height not in ("high", "low") or "exitLayer" in meta):
                continue
            anchor = meta.get("anchor")
            if not isinstance(anchor, list) or len(anchor) != 2 or any(type(n) is not int for n in anchor):
                continue
            with Image.open(registered_file(root, folder.name, f"{folder.name}.png")) as image:
                if image.format != "PNG":
                    continue
                size = image.size
                image.load()
        except (OSError, ValueError):
            continue
        if cell := installed_door_cell(root, folder.name):
            cells[folder.name] = cell
        if quarter and "exitLayer" in meta:
            continue
        if height and (not quarter or meta.get("tileSize") != tile or size != (tile, tile * 2)
                       or anchor != [tile // 2, tile * 3 // 2 + (tile + 2) // 4]):
            continue
        values = meta["exitSet"], meta["exitSide"], meta["exitState"]
        frames[folder.name] = (*values, height) if quarter else (*values, meta.get("exitLayer") == "floor")
    return frames, {name for name in withdrawn_door_cells(cells) if name in frames and frames[name][2] == "locked"}


def side_frames(names, frame_set, side):
    closed = names.get((frame_set, side, "closed"))
    if not closed:
        return {}
    frames = {"frame": closed, "lockedFrame": names.get((frame_set, side, "locked"), closed)}
    if opened := names.get((frame_set, side, "open")):
        frames["openFrame"] = opened
    return frames


def pick_top_closed_frame(exit, choices, props, names):
    frame = exit.get("frame")
    if not frame:
        return exit
    frame_set, side = props.get(frame, (None, None))[:2]
    picked = exit.copy()
    for key in ("openFrame", "lockedFrame"):
        if (name := picked.get(key)) and props.get(name, (None,))[0] != frame_set:
            picked.pop(key)
    if not frame_set or not (frames := side_frames(names, frame_set, side)):
        return picked
    picked.pop("openFrame", None)
    picked.update(frames, frame=frame)
    for wanted_side, flip in choices:
        if names.get((frame_set, wanted_side, "closed")) != frame:
            continue
        if flip:
            picked["frameFlip"] = True
        else:
            picked.pop("frameFlip", None)
        break
    return picked


def first_side_frames(names, frame_set, choices):
    for side, flip in choices:
        frames = side_frames(names, frame_set, side)
        if not frames:
            continue
        if flip:
            frames["frameFlip"] = True
        return frames
    return {}


def new_exit_frames(walls, exits, exit, props, choices, wall_sets, names, frame_sets):
    used = {props[other["frame"]][0] for other in exits if other.get("frame") in props}
    if len(used) == 1 and (inherited := first_side_frames(names, next(iter(used)), choices)):
        return inherited

    x, y = exit["cell"]
    adjacent = ((x - 1, y), (x + 1, y)) if choices[0][0] in ("up", "down") else ((x, y - 1), (x, y + 1))
    nearby = [walls[ny][nx] for nx, ny in adjacent if 0 <= ny < len(walls) and 0 <= nx < len(walls[ny]) and walls[ny][nx]]
    wall_names = {wall.split(":")[0] for wall in (nearby or [wall for row in walls for wall in row if wall])}
    layers = {wall_sets[name].get("shape") == BOX["format"]["shape"] if name in wall_sets else None for name in wall_names}
    if len(layers) != 1 or None in layers:
        return {}
    floor, = layers
    matching = [frames for frame_set in frame_sets if (frames := first_side_frames(names, frame_set, choices))
                and props[frames["frame"]][3] == floor]
    return matching[0] if len(matching) == 1 else {}


def reframe_top_exits(walls, exits, previous, old_exits, props, manual, wall_sets, *, withdrawn=frozenset()):
    if not props:
        return exits
    frame_sets = {frame[0] for frame in props.values()}
    only_set = next(iter(frame_sets)) if len(frame_sets) == 1 else None
    names = {}
    for name, fields in sorted(props.items()):
        if name not in withdrawn:
            names.setdefault(fields[:3], name)
    now, then = top_room(walls, exits), top_room(previous, old_exits)
    old_by_id = {exit["id"]: exit for exit in old_exits}
    current_ids = {exit["id"] for exit in exits}
    renamed_by_cell = {tuple(exit["cell"]): exit for exit in old_exits if exit["id"] not in current_ids}
    # Existing doors are visible before any new door is placed. Process new doors in input order.
    matched = {exit["id"]: old_by_id.get(exit["id"], renamed_by_cell.get(tuple(exit["cell"]))) for exit in exits}
    placed = {exit["id"]: exit for exit in exits if matched[exit["id"]] is not None}
    for exit in exits:
        name = exit["id"]
        cell = tuple(exit["cell"])
        choices = now.exit_sides(cell)
        placed[name] = exit
        if name in manual:
            placed[name] = pick_top_closed_frame(exit, choices, props, names)
            continue
        old = matched[name]
        if not choices or (old is not None and choices[-1:] == then.exit_sides(tuple(old["cell"]))[-1:]):
            continue
        frame = exit.get("frame")
        frame_set = props.get(frame, (None,))[0] if frame else only_set
        frames = {}
        if frame_set:
            frames = first_side_frames(names, frame_set, choices)
        elif old is None and not (frame or exit.get("openFrame") or exit.get("lockedFrame")):
            frames = new_exit_frames(walls, placed.values(), exit, props, choices, wall_sets, names, frame_sets)
        if frames:
            non_frame = {key: value for key, value in exit.items() if key not in ("frame", "openFrame", "lockedFrame", "frameFlip")}
            placed[name] = non_frame | frames
    return [placed[exit["id"]] for exit in exits]


def quarter_exit_height(room, cell, facing, sets, low_front):
    if not low_front or facing not in QUARTER["front"]:
        return "high", False
    along = (E, W) if facing == "bottom" else (N, S)
    back = {"top", "left", "outer-top-left", "inner-top-left"}
    for bit in along:
        other = neighbor(cell, bit)
        if room.walls.get(other) in sets and box_choice(room.box_floor(other)[0])[0] in back:
            return "high", True
    return "low", False


def reframe_quarter_exits(walls, exits, previous, old_exits, props, manual, requested, sets, low_front, height_changed,
                          *, withdrawn=frozenset()):
    room, old_room = top_room(walls, exits), top_room(previous, old_exits)
    old_by_id = {entry["id"]: entry for entry in old_exits}
    current_ids = {entry["id"] for entry in exits}
    renamed = {tuple(entry["cell"]): entry for entry in old_exits if entry["id"] not in current_ids}
    names = {}
    for name, fields in sorted(props.items()):
        if name not in withdrawn:
            names.setdefault(fields, name)
    groups = sorted({fields[0] for fields in props.values()})
    reasons = []

    def facing_at(room, cell):
        attached = [room.walls[neighbor(cell, bit)] for bit in SIDES if neighbor(cell, bit) in room.walls]
        if not attached or any(wall not in sets for wall in attached):
            return None
        return room.exit_wall_compass(cell)

    def candidates(group, side, height, *, legacy=True):
        choices = [(side, height, False)]
        if legacy:
            legacy_side = "up" if side in ("up", "side") else "down"
            choices.append((legacy_side, None, side in ("side", "side-right")))
        for facing, level, flip in choices:
            closed = names.get((group, facing, "closed", level))
            if not closed:
                continue
            opened = names.get((group, facing, "open", level))
            locked = names.get((group, facing, "locked", level))
            return {**({"openFrame": opened} if opened else {}), "frame": closed,
                    "lockedFrame": locked or closed, **({"frameFlip": True} if flip else {})}
        return {}

    picked = []
    for entry in exits:
        name = entry["id"]
        cell = tuple(entry["cell"])
        old = old_by_id.get(name, renamed.get(cell))
        frame = entry.get("frame")
        source = props.get(frame or (old or {}).get("frame"))
        if name in manual:
            # A hand-picked picture supplies its own side and height, even at an ambiguous corner.
            chosen = entry.copy()
            registered = frame and source is not None and source[2] == "closed"
            if not frame or registered:
                chosen.pop("lockedFrame", None)
                chosen.pop("frameFlip", None)
            if registered:
                group, side, _, height = source
                locked = names.get((group, side, "locked", height))
                chosen["lockedFrame"] = locked or frame
                if "openFrame" not in requested[name]:
                    if opened := names.get((group, side, "open", height)):
                        chosen["openFrame"] = opened
                if not locked and entry.get("opens") == "key":
                    reasons.append(f"{name} 잠김 그림 없음")
            picked.append(chosen)
            continue
        facing = facing_at(room, cell)
        if not facing:
            picked.append(entry)
            continue
        side = QUARTER["exitSide"][facing]
        height, mixed = quarter_exit_height(room, cell, facing, sets, low_front)
        if mixed:
            reasons.append(f"{name} 높이 이음 없는 문")
        old_facing = facing_at(old_room, tuple(old["cell"])) if old else None
        old_height, _ = quarter_exit_height(old_room, tuple(old["cell"]), old_facing, sets,
                                            not low_front if height_changed else low_front) if old else (None, False)
        if old_facing == facing and old_height == height and name not in requested:
            if source is not None and source[3] not in (None, height) and not candidates(source[0], side, height):
                reasons.append(f"{name} 맞는 닫힘 그림 없음")
            if frame and entry.get("opens") == "key" and entry.get("lockedFrame") in (None, frame):
                reasons.append(f"{name} 잠김 그림 없음")
            picked.append(entry)
            continue
        if source:
            frames = candidates(source[0], side, height)
        elif old is not None and (frame or old.get("frame")):
            frames = {}
        else:
            inherited = {props[other["frame"]][0] for other in exits if other is not entry and other.get("frame") in props}
            options = [candidates(group, side, height, legacy=False) for group in groups]
            group = next(iter(inherited)) if len(inherited) == 1 else groups[0] if len(groups) == 1 else None
            matches = [option for option in options if option]
            frames = candidates(group, side, height) if group else matches[0] if len(matches) == 1 else {}
        if not frames:
            reasons.append(f"{name} 맞는 닫힘 그림 없음")
            picked.append(entry if frame or not old else {
                **entry, **{key: old[key] for key in ("frame", "openFrame", "lockedFrame", "frameFlip") if key in old}
            })
            continue
        if frames["lockedFrame"] == frames["frame"] and entry.get("opens") == "key":
            reasons.append(f"{name} 잠김 그림 없음")
        picked.append({key: value for key, value in entry.items()
                       if key not in ("frame", "openFrame", "lockedFrame", "frameFlip", "framePosition")} | frames)
    return picked, reasons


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
            if wall_set.get("shape") == "box":
                continue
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


def top_wall_sprites(s, walls, pieces, sets):
    w = s["tileSize"]
    for y, row in enumerate(walls):
        for x, name in enumerate(row):
            if name is None:
                continue
            wall_set = sets[name]
            region = wall_set["regions"].get(pieces[y][x])
            if region is None:
                continue
            column, flip = region
            height = wall_set["height"]
            left, top = column * w, (x + y) % wall_set["variants"] * height
            image = wall_set["atlas"].crop((left, top, left + w, top + height))
            if flip:
                image = image.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
            layer = -2 if wall_set.get("shape") == BOX["format"]["shape"] else 0
            yield (layer, math.floor((y + .5) * w + .5), -1), x * w, (y + 1) * w - height, image


def wall_sprites(s, walls, pieces, sets, low_front=False):
    if s["view"] == "top-down":
        yield from top_wall_sprites(s, walls, pieces, sets)
        return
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
            if wall_set.get("shape") == "box":
                height, count = wall_set["height"], wall_set["variants"]
                column = region[0]
                bank_row = (x + y) % count + (count if low_front else 0)
                atlas_x, atlas_y = column * w, bank_row * 2 * w
                image = wall_set["atlas"].crop((atlas_x, atlas_y, atlas_x + w, atlas_y + 2 * w))
            else:
                low = level == "low"
                height = wall_set["lowHeight"] if low else wall_set["height"]
                ax, ay = region
                atlas_x, atlas_y = ax * w, ay * (h + height)
                image = wall_set["atlases"][low].crop((atlas_x, atlas_y, atlas_x + w, atlas_y + h + height))
            left, top = position(s, x, y)
            yield (0, (x + y + 1) * w / 4, -1), left, top - height, image


def exit_sprites(s, exits, props, raised=False, quarter_box=False):
    w = s["tileSize"]
    for exit in exits:
        frame = (exit.get("lockedFrame") if exit.get("opens") == "key" else None) or exit.get("frame")
        if not frame:
            continue
        prop = props[frame]
        box_frame = s["view"] == "quarter" and prop.get("exitWallHeight") in ("high", "low")
        if exit.get("frameFlip") and (s["view"] == "top-down" or quarter_box and not box_frame):
            prop = facing_prop(prop, {"facing": "left"})
        x, y = exit["cell"]
        left, top = position(s, x, y)
        sx = left + w / 2
        sy = top + (w if s["view"] == "side" else w / 4 if s["view"] == "quarter" else w / 2)
        if raised:
            sx, sy = (x - y + s["size"][1]) * w / 2, (x + y + 1) * w / 4
        ax, ay = prop["anchor"]
        if box_frame:
            sy = (x + y + 1) * w / 4
            draw_x, draw_y = left + w // 2 - ax, top + (w + 2) // 4 - ay
        elif s["view"] == "top-down" and exit.get("framePosition") == "cell":
            draw_x, draw_y = prop_position(s, {"x": x, "y": y}, {"anchor": prop["anchor"]})
        else:
            draw_x, draw_y = math.floor(sx - ax + .5), math.floor(sy - ay + .5)
        if s["view"] == "top-down":
            sy = math.floor(sy + .5)
        floor_frame = props.get(exit.get("frame"), {}).get("exitLayer") == "floor"
        order = (-1, 0, math.inf) if s["view"] == "side" else (-1 if floor_frame else 0, sy, math.inf)
        yield order, draw_x, draw_y, prop["image"]
