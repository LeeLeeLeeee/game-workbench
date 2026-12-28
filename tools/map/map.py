"""05-map: a picture and a draft tile/prop layout for the user to place in Godot.

  python3 tools/map/map.py <asset_dir> [--prop NAME X Y]... [--no-props] [--terrain X Y TERRAIN]...
      [--wall SET[:low] X1 Y1 X2 Y2]... [--exit ID X Y [FRAME [OPEN_FRAME]]]...

The agent reads the concept and supplies prop positions. No semantic image recognition or engine import.
Without flags the working layout is kept. Prop flags replace its prop list; terrain flags change cells.
"""
import argparse
import hashlib
import io
import json
import math
import os
import re
import sys
from collections import Counter
from decimal import Decimal
from pathlib import Path

import numpy as np
from PIL import Image

import decisions as map_decisions
import status
from request_check import UnsupportedMapVersion, registered_root, require_supported_map
from step_state import json_bytes
from _common.files import replace_bytes, write_png_atomic
from map_height import RULES as HEIGHT_RULES, HeightGrid, check_height, game_palette, height_face_colors, height_sort_y, read_height
from map_geometry import (is_design_background, STANDIN_ITEM, STANDINS, actor_sprites, asset_name, canvas, ground_motion_png, pass_rows, facing_prop, prop_position, representative,
                          render_ground, render_ground_motion, render_preview, valid_brightness, valid_front_walls, valid_layout, valid_terrain_order)
from map_terrain import TERRAIN, backup_placement_file, merge_cells, merge_paint, migration_note, overwrite_note, painted, placement, placement_sources, recent_files, saved_room_terrains, table, update_painted
from material_geometry import valid_settings as valid_material_settings
from map_walls import (exit_sprites, framed_cells, material_revision, read_wall, reframe_quarter_exits, reframe_top_exits,
                       registered_door_frames,
                       registered_file, resolve_pieces, top_room, wall_line, wall_sprites)
from prop_geometry import MAX_FOOTPRINT, canvas as prop_canvas, valid_footprint, valid_placement as valid_prop_placement, valid_settings as valid_prop_settings
from tileset_geometry import RULES, entries as tile_entries, material_id, tile_size, valid_settings as valid_tileset_settings, valid_variants
from top_walls import top_wall_pieces

STEP = "05-map"
EMPTY_LOWER = "empty:lower"


def prop_light_entry(meta):
    """The light of a light-giving prop (prop.json "light"), for the room preview; nothing for other props."""
    light = meta.get("light") if isinstance(meta, dict) else None
    if (isinstance(light, dict) and isinstance(light.get("color"), str) and re.fullmatch(r"#[0-9a-fA-F]{6}", light["color"])
            and type(light.get("radius")) in (int, float) and light["radius"] > 0
            and isinstance(light.get("at"), list) and len(light["at"]) == 2 and all(type(n) is int for n in light["at"])):
        return {"light": light}
    return {}


def prop_light_hash(prop):
    light = prop.get("light")
    if not light:
        return None
    radius = float(light["radius"])
    digits = repr(radius)
    # Match JSON.stringify's decimal range and exponent spelling for the shared hash.
    if 1e-6 <= radius < 1e21:
        digits = format(Decimal(digits), "f")
        if "." in digits:
            digits = digits.rstrip("0").rstrip(".")
    elif "e" in digits:
        coefficient, exponent = digits.split("e")
        digits = f"{coefficient}e{int(exponent):+d}"
    point = json.dumps(light["at"], separators=(",", ":"))
    data = f'["{light["color"].lower()}",{digits},{point}]'
    return hashlib.sha256(data.encode()).hexdigest()


def read_layout(path, label="배치 파일"):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        raise ValueError(f"{label}을 읽을 수 없습니다. 앱에서 배치 초안을 다시 요청하세요.") from None


def registered_materials(d, settings, terrains):
    names = dict.fromkeys(t["material"] for t in terrains if "material" in t)
    images, inputs = {}, []
    if not names:
        return images, inputs
    d = d.resolve()
    root = registered_root(d)
    for name in names:
        try:
            metadata = registered_file(root, name, "material.json")
            image = registered_file(root, name, "tiles.png")
            meta = read_layout(metadata, name)
            if not valid_material_settings(meta) or meta.get("version") != 1 or meta["tileSize"] != settings["tileSize"]:
                raise ValueError()
            size = meta["tileSize"]
            with Image.open(image) as strip:
                if strip.size != (size * meta["variants"], size):
                    raise ValueError()
                images[name] = strip.crop((0, 0, size, size)).convert("RGBA")
            inputs.extend(os.path.relpath(path, d) for path in (metadata, image))
        except (ValueError, OSError):
            raise ValueError(f"{name}: 등록 재질의 정보를 읽을 수 없습니다. 에셋에서 등록 상태를 확인하세요.") from None
    return images, inputs


def registered_tile_materials(root, name, meta):
    marker = registered_file(root, name, ".workbench-registration")
    if marker.is_file():
        entry = read_layout(marker, name)
        source = entry.get("source") if isinstance(entry, dict) else None
        materials = entry.get("materials") if isinstance(entry, dict) else None
        if (isinstance(source, dict) and source.get("type") == "asset-tool" and entry.get("version") == 1
                and entry.get("kind") == "tileset" and isinstance(source.get("libraryId"), str)
                and source["libraryId"].strip() and isinstance(materials, dict)):
            pair = {}
            for side in ("upper", "lower"):
                choice = materials.get(side)
                if not isinstance(choice, dict):
                    break
                if side == "lower" and choice.get("source") == "empty":
                    pair[side] = (EMPTY_LOWER, "빈 곳")
                elif choice.get("source") == "words" and isinstance(choice.get("description"), str) and choice["description"].strip():
                    label = choice["description"].strip()
                    pair[side] = ("words:" + label, label)
                elif (choice.get("source") == "asset" and isinstance(choice.get("assetId"), str)
                        and re.fullmatch(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", choice["assetId"])
                        and isinstance(choice.get("name"), str) and choice["name"].strip()):
                    pair[side] = (f'aixel:{source["libraryId"]}/{choice["assetId"]}', choice["name"].strip())
            if len(pair) == 2:
                return pair
    pair = meta.get("materials")
    if isinstance(pair, dict) and all(isinstance(pair.get(side), str) and pair[side] for side in ("upper", "lower")):
        return {side: (pair[side], pair[side].split(":", 1)[-1]) for side in ("upper", "lower")}
    return None


def cut_tiles(atlas, masks, w, h):
    return {mask: atlas.crop((i % 8 * w, i // 8 * h, (i % 8 + 1) * w, (i // 8 + 1) * h)) for i, mask in enumerate(masks)}


def cut_variants(strip, variants, w, h):
    result = {}
    start = 0
    for side in ("upper", "lower"):
        end = start + variants[side]
        result[side] = {"weights": variants["weights"][side],
                        "images": [strip.crop((i * w, 0, (i + 1) * w, h)) for i in range(start, end)]}
        start = end
    return result


def tileset_motion(name, motion, variants, masks, w, h, images, read_images):
    files = {"tiles": "motion/tiles.png", "lower": "motion/lower.png"}
    if variants:
        files["variants"] = "motion/variants.png"
    if (not isinstance(motion, dict) or motion.keys() - {"version", "side", "cuts", "durations", "files"}
            or type(motion.get("version")) is not int or motion["version"] != 1 or motion.get("side") not in ("upper", "lower")
            or type(motion.get("cuts")) is not int or motion["cuts"] not in (4, 8, 16)
            or not isinstance(motion.get("durations"), list) or len(motion["durations"]) != motion["cuts"]
            or any(type(ms) is not int or not 20 <= ms <= 10000 for ms in motion["durations"])
            or motion.get("files") != files):
        raise ValueError(f"{name}: 타일셋 물결 컷 수와 시간을 확인하세요.")
    frames = {}
    for part, image in zip(files, read_images(files.values())):
        width, height = images[part].size
        if image.size != (width, height * motion["cuts"]):
            raise ValueError(f"{name}: 타일셋 물결 그림 크기가 다릅니다.")
        bands = [image.crop((0, k * height, width, (k + 1) * height)) for k in range(motion["cuts"])]
        if bands[0].tobytes() != images[part].tobytes():
            raise ValueError(f"{name}: 타일셋 물결 그림의 첫 컷이 다릅니다.")
        frames[part] = bands
    cuts = []
    for k in range(motion["cuts"]):
        cut = {"tiles": cut_tiles(frames["tiles"][k], masks, w, h), "lowerImage": frames["lower"][k]}
        if variants:
            cut["variants"] = cut_variants(frames["variants"][k], variants, w, h)
        cuts.append(cut)
    return {"durations": motion["durations"], "cuts": cuts}


def previous_empty_palette_ids(d):
    # Old rooms already classified their empty lower into a named terrain. Keep that ID on redraw.
    sources = recent_files(d / TERRAIN)
    for path in reversed(sources or placement_sources(d)):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            palette = data.get("terrains", []) if isinstance(data, dict) else []
        except (OSError, ValueError):
            continue
        if isinstance(palette, list):
            return {t["id"] for t in palette if isinstance(t, dict) and isinstance(t.get("id"), str)
                    and t.get("color") == "#000000"}
    return set()


def resources(d, s, *, tile_hashes=None, record_revisions=False, preserve_legacy_empty=True):
    # Registered paths are resolved. Use the same base for relative input hashes.
    d = d.resolve()
    terrains, sets, props, inputs = {}, [], {}, []
    previous_ids = None
    def read(name, file):
        path = d.parent / name / file
        inputs.append(str(Path("..") / name / file))
        if not path.is_file():
            raise ValueError(f"{name}이 없어 이 맵을 이어 만들 수 없습니다. 같은 이름으로 다시 만들어 완성하거나 새 맵을 만드세요.")
        return path
    def record_tile(path, data):
        source = os.path.relpath(path, d)
        inputs.append(source)
        if tile_hashes is not None or record_revisions:
            digest = hashlib.sha256(data).hexdigest()
            if tile_hashes is not None:
                tile_hashes[source] = digest
            if record_revisions:
                digests.append(digest)

    def tile_image(name, file):
        path = tile_path(name, file)
        data = path.read_bytes()
        record_tile(path, data)
        return Image.open(io.BytesIO(data)).convert("RGBA")

    def motion_images(files):
        # Record the optional strips as one group, in the same order as the editor.
        paths = [tile_path(name, file) for file in files]
        payloads = [path.read_bytes() for path in paths]
        for path, data in zip(paths, payloads):
            record_tile(path, data)
        return [Image.open(io.BytesIO(data)).convert("RGBA") for data in payloads]

    def available(name, kind, states=("done",)):
        spec = read_layout(read(name, "spec.json"), name)
        state = read_layout(read(name, "status.json"), name)
        step = state.get("steps", {}).get(f"05-{kind}") if isinstance(state, dict) and isinstance(state.get("steps"), dict) else None
        if not isinstance(spec, dict) or spec.get("kind") != kind or not isinstance(step, dict) or step.get("state") not in states:
            raise ValueError(f"{name}을 다시 완성한 뒤 다시 요청하세요.")
        return spec
    for name in s["tilesets"]:
        root = registered_root(d)
        if not registered_file(root, name, "tileset.json").is_file():
            root = None

        def tile_path(name, file):
            path = d.parent / name / file if root is None else registered_file(root, name, file)
            if not path.is_file():
                raise ValueError(f"{name}: 타일셋의 {file}을 읽을 수 없습니다.")
            return path

        ts = available(name, "tileset", ("done", "needs_review")).get("tileset") if root is None else None
        metadata = tile_path(name, "tileset.json")
        inputs.append(os.path.relpath(metadata, d))
        digests = []
        if record_revisions:
            data = metadata.read_bytes()
            try:
                meta = json.loads(data.decode("utf-8"))
            except ValueError:
                raise ValueError(f"{name}을 읽을 수 없습니다. 앱에서 배치 초안을 다시 요청하세요.") from None
            digests.append(hashlib.sha256(data).hexdigest())
        else:
            meta = read_layout(metadata, name)
        if not isinstance(meta, dict):
            raise ValueError(f"{name}: 타일 구성을 읽을 수 없습니다.")
        if root is not None:
            ts = {**meta, "upper": {"source": "words", "description": ""},
                  "lower": {"source": "words", "description": ""}}
        if not valid_tileset_settings(ts) or ts["tileSize"] != s["tileSize"] or ts["view"] != s["view"]:
            raise ValueError(f"{name}: 맵과 타일 크기·시점이 다릅니다.")
        w, h = tile_size(ts)
        masks = RULES["layouts"][str(ts["layout"])]
        entries = meta.get("tiles", [])
        if (meta.get("version") != 1 or any(meta.get(k) != ts[k] for k in ("layout", "tileSize", "view"))
                or meta.get("tileWidth") != w or meta.get("tileHeight") != h or meta.get("columns") != 8
                or type(meta.get("pairs")) is not int or meta["pairs"] < 0 or not isinstance(meta.get("mismatches"), list)
                or not isinstance(entries, list) or len(entries) != len(masks)
                or any(not isinstance(e, dict) or any(e.get(k) != expected[k] for k in ("index", "bitmask", "atlas", "source")) for e, expected in zip(entries, tile_entries(ts)))):
            raise ValueError(f"{name}: 타일 구성을 읽을 수 없습니다.")
        atlas = tile_image(name, "tiles.png")
        if atlas.size != (w * 8, ((ts["layout"] + 7) // 8) * h):
            raise ValueError(f"{name}: 타일 그림 크기가 다릅니다.")
        tiles = cut_tiles(atlas, masks, w, h)
        lower = tile_image(name, "lower.png") if ts["layout"] == 47 else tiles[0]
        if lower.size != (w, h):
            raise ValueError(f"{name}: 바탕 타일 크기가 다릅니다.")
        registered = registered_tile_materials(root, name, meta) if root is not None else None
        if root is not None and registered is None:
            if "materials" in meta or not (d.parent / name).is_dir():
                raise ValueError(f"{name}: 타일셋의 재질 연결을 다시 확인하세요.")
            maker = available(name, "tileset").get("tileset")
            if not valid_tileset_settings(maker):
                raise ValueError(f"{name}: 타일셋의 재질 연결을 다시 확인하세요.")
            ts = {**ts, "upper": maker["upper"], "lower": maker["lower"]}
        ids, labels = {}, {}
        for part in ("upper", "lower"):
            if registered is not None:
                ids[part], labels[part] = registered[part]
            else:
                choice = ts[part]
                ids[part] = material_id(choice)
                labels[part] = choice["name"] if choice["source"] == "asset" else choice["description"].strip()
        if ids["upper"] == ids["lower"]:
            raise ValueError(f"{name}: 서로 다른 두 재질이 필요합니다.")
        if not all(labels.values()):
            raise ValueError(f"{name}: 재질 설명이 비어 있습니다.")
        if root is None and "materials" in meta and meta["materials"] != ids:
            raise ValueError(f"{name}: 타일셋의 재질 연결을 다시 확인하세요.")
        loaded = {"name": name, "layout": ts["layout"], "tiles": tiles, "lowerImage": lower}
        sides = meta.get("quarterSides")
        if (s["view"] == "quarter" and isinstance(sides, dict)
                and all(type(sides.get(k)) is int and 0 <= sides[k] <= limit
                        for k, limit in (("left", 100), ("right", 100), ("drop", 64)))
                and ("color" not in sides or (isinstance(sides["color"], str) and re.fullmatch(r"#[0-9a-f]{6}", sides["color"])))):
            loaded["quarterSides"] = sides
        images = {"tiles": atlas, "lower": lower}
        variants = meta.get("variants")
        if "variants" in meta:
            if not valid_variants(variants):
                raise ValueError(f"{name}: 타일 변형 구성을 읽을 수 없습니다.")
            strip = tile_image(name, variants["file"])
            if strip.size != (w * (variants["upper"] + variants["lower"]), h):
                raise ValueError(f"{name}: 타일 변형 그림 크기가 다릅니다.")
            loaded["variants"] = cut_variants(strip, variants, w, h)
            images["variants"] = strip
        if "motion" in meta:
            try:
                loaded["motion"] = tileset_motion(name, meta["motion"], variants, masks, w, h, images, motion_images)
            except (OSError, ValueError, Image.DecompressionBombError):
                print(f"{name}: 물결 그림을 읽지 못해 정지 그림으로 계속합니다.", file=sys.stderr)
        cuts = loaded.get("motion", {}).get("cuts", [])
        lower_pictures = [lower, *(cut["lowerImage"] for cut in cuts)]
        if ts["layout"] == 16:
            lower_pictures.extend(cut["tiles"][0] for cut in cuts)
        lower_empty = all(image.getchannel("A").getbbox() is None for image in lower_pictures)
        upper_id, lower_id = ids["upper"], ids["lower"]
        if upper_id not in terrains:
            terrains[upper_id] = {"id": upper_id, "name": labels["upper"], "color": representative(tiles[masks[-1]])}
        legacy_id = "words:빈 곳" if lower_id == EMPTY_LOWER else lower_id
        if lower_empty and preserve_legacy_empty and previous_ids is None:
            previous_ids = previous_empty_palette_ids(d)
        if lower_empty and legacy_id != upper_id and legacy_id in (previous_ids or ()):
            lower_id = legacy_id
            terrains.setdefault(lower_id, {"id": lower_id, "name": labels["lower"], "color": "#000000"})
        elif lower_empty and s["view"] == "side":
            lower_id = EMPTY_LOWER
            terrains.setdefault(lower_id, {"id": lower_id, "name": "빈 곳", "color": "#000000", "draw": False})
        elif lower_empty:
            lower_id = None
        elif lower_id not in terrains:
            opaque = next((image for image in lower_pictures if image.getchannel("A").getextrema()[1] == 255), None)
            terrains[lower_id] = {"id": lower_id, "name": labels["lower"],
                                  "color": representative(opaque) if opaque is not None else "#000000"}
        loaded.update(upper=upper_id, lower=lower_id, lowerEmpty=lower_empty)
        if record_revisions:
            loaded["revision"] = material_revision(digests)
        sets.append(loaded)
    for name in s["props"]:
        if not (d.parent / name).is_dir():
            # A registered prop without a maker folder (an aixel prop): the same reading as placed registered props.
            props.update(registered_props(d, s, [{"name": name}], {}))
            # Record its files as inputs, as maker props are: the app tells a later picture change by this hash.
            root = registered_root(d)
            inputs.extend(os.path.relpath(registered_file(root, name, file), d) for file in ("prop.json", f"{name}.png"))
            continue
        spec = available(name, "prop")
        prop = spec.get("prop")
        meta = read_layout(read(name, "prop.json"), name)
        if (not isinstance(meta, dict) or not valid_prop_settings(prop) or prop["tileSize"] != s["tileSize"] or prop.get("view", "side") != s["view"]
                or meta.get("tileSize") != prop["tileSize"] or meta.get("footprint") != prop["footprint"]
                or not valid_prop_placement(prop, meta.get("anchor"), meta.get("collision"))):
            raise ValueError(f"{name}: 프롭의 크기·시점·기준점을 다시 확인하세요.")
        image = Image.open(read(name, f"{name}.png")).convert("RGBA")
        from prop_geometry import canvas
        if image.size != tuple(canvas(prop)):
            raise ValueError(f"{name}: 프롭 그림 크기가 다릅니다.")
        props[name] = {"image": image, "anchor": meta["anchor"], "footprint": meta["footprint"], **prop_light_entry(meta)}
    return list(terrains.values()), sets, props, inputs


def palette_terrains(spec):
    return [{"id": f"color:{c.lower()}", "name": f"색 {i + 1}", "color": c.lower()}
            for i, c in enumerate(dict.fromkeys(spec["criteria"]["palette"]["colors"]))]


def registered_props(d, s, paths, maker_props, frames=()):
    extra = ({p["name"] for p in paths} - maker_props.keys()) | set(frames)
    if not extra:
        return maker_props
    registered = registered_root(d)
    result = maker_props.copy()
    for name in sorted(extra):
        meta_file = registered_file(registered, name, "prop.json")
        image_file = registered_file(registered, name, f"{name}.png")
        meta = read_layout(meta_file, name)
        if not isinstance(meta, dict):
            raise ValueError(f"{name}: 등록한 프롭 정보를 읽을 수 없습니다.")
        footprint, anchor = meta.get("footprint"), meta.get("anchor")
        legacy_size = meta.get("version") == 1 and "tileSize" not in meta
        if (not valid_footprint(footprint)
                or not isinstance(anchor, list) or len(anchor) != 2 or any(type(n) is not int for n in anchor)
                or (meta.get("tileSize") != s["tileSize"] and not legacy_size)):
            raise ValueError(f"{name}: 등록한 프롭의 타일 크기·기준점을 다시 확인하세요.")
        with Image.open(image_file) as file:
            result[name] = {"image": file.convert("RGBA"), "anchor": anchor, "footprint": footprint, **prop_light_entry(meta)}
        if s["view"] == "top-down" and footprint == [1, 1] and meta.get("exitFrame") is True and meta.get("exitLayer") == "floor":
            result[name]["exitLayer"] = "floor"
        if s["view"] == "quarter" and footprint == [1, 1] and meta.get("exitFrame") is True:
            result[name]["exitWallHeight"] = meta.get("exitWallHeight")
    return result


def registered_actors(d, actors):
    names = {entry["asset"] for entry in actors}
    if not names:
        return {}
    root = registered_root(d)
    result = {}
    for name in sorted(names):
        try:
            meta = read_layout(registered_file(root, name, "asset.json"), name)
            if not isinstance(meta, dict) or not isinstance(motions := meta.get("motions"), dict):
                continue
            kind = meta.get("kind")
            if kind is None:
                kind = "prop" if registered_file(root, name, "prop.json").is_file() else "character"
            if kind != "character":
                continue
            motion = next((key for key in ("idle", "stand", *motions) if key in motions and re.fullmatch(r"[a-z0-9_-]+", key)
                           and registered_file(root, name, f"{key}.png").is_file()), None)
            frame = motions.get(motion)
            if not isinstance(frame, dict):
                continue
            width, height = frame.get("frameWidth"), frame.get("frameHeight")
            if type(width) is not int or type(height) is not int or width < 1 or height < 1:
                continue
            anchor = frame.get("anchor")
            if isinstance(anchor, dict):
                anchor = [anchor.get("x"), anchor.get("y")]
            if not isinstance(anchor, list) or len(anchor) != 2 or any(type(n) is not int for n in anchor):
                anchor = [width // 2, height]
            with Image.open(registered_file(root, name, f"{motion}.png")) as sheet:
                if width <= sheet.width and height <= sheet.height:
                    result[name] = {"image": sheet.crop((0, 0, width, height)).convert("RGBA"), "anchor": anchor}
        except (OSError, ValueError):
            continue
    return result


def registered_items(d, items):
    if not items:
        return {}
    root = registered_root(d)
    result = {}
    for name in sorted({entry["asset"] for entry in items}):
        try:
            if not registered_file(root, name, "item.json").is_file():
                continue
            with Image.open(registered_file(root, name, f"{name}.png")) as file:
                result[name] = {"image": file.convert("RGBA"), "anchor": [file.width // 2, file.height]}
        except (OSError, ValueError):
            continue
    return result


def point(s, x, y, label):
    w, h = s["size"]
    try:
        x = int(x) if isinstance(x, str) else x
        y = int(y) if isinstance(y, str) else y
    except ValueError:
        pass
    if type(x) is not int or type(y) is not int or not (0 <= x < w and 0 <= y < h):
        raise ValueError(f"{label} ({x}, {y}): X는 0–{w - 1}, Y는 0–{h - 1}의 정수 칸이어야 합니다.")
    return x, y


def arguments(s, placements, no_props, cells, terrains, has_layout):
    if placements is not None and no_props:
        raise ValueError("--prop이나 --scaled-prop은 --no-props와 함께 쓸 수 없습니다.")
    if not has_layout and placements is None and not no_props:
        raise ValueError("첫 배치에는 --prop 이름 X Y 또는 --no-props가 필요합니다.")
    if placements is not None and len(placements) > 1024:
        raise ValueError("프롭은 0–1024개까지 놓을 수 있습니다.")
    parsed = [] if placements is not None else None
    for p in placements or []:
        if p["name"] not in s["props"]:
            raise ValueError(f"프롭 '{p['name']}': 쓸 수 있는 이름은 {', '.join(s['props']) or '없음'}입니다.")
        x, y = point(s, p["x"], p["y"], p["name"])
        scale = str(p.get("scale", 1))
        if scale not in ("1", "2", "3", "4"):
            raise ValueError("도트 소품 배율은 1~4 사이의 정수로 적으세요.")
        item = {"name": p["name"], "x": x, "y": y}
        if scale != "1":
            item["scale"] = int(scale)
        parsed.append(item)
    resolved = []
    for x, y, name in cells or []:
        x, y = point(s, x, y, f"지형 {name}")
        terrain = next((t for t in terrains if t["id"] == name), None) or next((t for t in terrains if t["name"] == name), None)
        if terrain is None:
            allowed = ', '.join(f"{t['name']} ({t['id']})" for t in terrains)
            raise ValueError(f"칸 ({x}, {y})의 지형 '{name}': 쓸 수 있는 지형은 {allowed}입니다.")
        resolved.append((x, y, terrain["id"]))
    return parsed, resolved


def structure_arguments(s, walls, exits):
    if walls and s["view"] == "side":
        raise ValueError("벽은 위에서 본 방과 쿼터뷰에서 세울 수 있습니다.")
    strokes = []
    for key, x1, y1, x2, y2 in walls or []:
        if s["view"] == "top-down" and key.endswith(":low"):
            raise ValueError("위에서 본 방은 벽 세트 이름만 씁니다. :low는 쿼터뷰에서만 씁니다.")
        if key != "none" and not asset_name(key.removesuffix(":low")):
            raise ValueError(f"벽 세트 이름을 확인하세요. {key}")
        start, end = point(s, x1, y1, key), point(s, x2, y2, key)
        strokes.extend((cell, None if key == "none" else key) for cell in wall_line(*start, *end))
    doors, manual_doors = {}, set()
    for args in exits or []:
        if not 3 <= len(args) <= 5 or not args[0]:
            raise ValueError("--exit ID X Y [닫힌 문틀] [열린 문틀] 형식으로 입력하세요.")
        name, x, y, *frames = args
        if frames:
            manual_doors.add(name)
        else:
            manual_doors.discard(name)
        entry = {"id": name, "cell": list(point(s, x, y, name))}
        for key, frame in zip(("frame", "openFrame"), frames):
            if frame == "none" and (s["view"] == "side" or key == "frame"):
                continue
            if frame != "none" and not asset_name(frame):
                raise ValueError(f"문틀 이름을 확인하세요. {frame}")
            entry[key] = None if frame == "none" else frame
        doors[name] = entry
    return strokes, doors, manual_doors


def wall_grid(layout):
    return layout["walls"] if "walls" in layout else [[None] * len(row) for row in layout["terrain"]]


def initial_exit_fields(view):
    return {"framePosition": "cell"} if view == "top-down" else {}


def rebase_structure(original, latest, strokes, doors, view):
    before, saved = wall_grid(original), wall_grid(latest)
    old_exits = {e["id"]: e for e in original.get("exits", [])}
    saved_exits = {e["id"]: e for e in latest.get("exits", [])}
    old_cells = {tuple(e["cell"]): e for e in old_exits.values()}
    saved_cells = {tuple(e["cell"]): e for e in saved_exits.values()}
    conflicts = set()
    accepted = {}
    for name, door in doors.items():
        x, y = cell = tuple(door["cell"])
        wanted = door if name in old_exits else initial_exit_fields(view) | door
        if ((old_exits.get(name) != saved_exits.get(name) and saved_exits.get(name) != wanted)
                or (old_cells.get(cell) != saved_cells.get(cell) and saved_cells.get(cell) != wanted)
                or (saved[y][x] is not None and before[y][x] != saved[y][x])):
            conflicts.add(cell)
        else:
            accepted[name] = door
    # Retaining a saved exit can also block another requested move into its cell.
    while True:
        blocked = {name: cell for name, door in accepted.items() if (cell := tuple(door["cell"])) in saved_cells
                   and (occupant := saved_cells[cell]["id"]) != name and occupant not in accepted}
        if not blocked:
            break
        for name, cell in blocked.items():
            del accepted[name]
            conflicts.add(cell)
    skipped = set(conflicts)
    for (x, y), wall in dict(strokes).items():
        cell = (x, y)
        if ((before[y][x] != saved[y][x] and saved[y][x] != wall)
                or (cell in saved_cells and old_cells.get(cell) != saved_cells[cell] and wall is not None)):
            conflicts.add(cell)
        if before[y][x] != saved[y][x]:
            skipped.add(cell)
    skipped.update(conflicts)
    return [(cell, wall) for cell, wall in strokes if cell not in skipped], accepted, sorted(conflicts)


class RetryPlacement(ValueError):
    pass


def check_wall_cover(s, added, props, walls, grid):
    # Use the preview's sort order and actual wall pixels. Allow a low rim across the feet.
    hidden = []
    for name, x, y in added:
        prop = props[name]
        left, top = prop_position(s, {"x": x, "y": y}, prop)
        rise = grid.level((x, y)) * grid.step if grid else 0
        depth = height_sort_y(top + prop["anchor"][1], rise)
        top -= rise
        alpha = prop["image"].getchannel("A")
        cover = Image.new("L", alpha.size)
        for (_, wall_depth, _), wx, wy, image in walls:
            if wall_depth <= depth or wx >= left + alpha.width or wx + image.width <= left:
                continue
            if wy >= top + alpha.height or wy + image.height <= top:
                continue
            cover.paste(255, (wx - left, wy - top), image.getchannel("A"))
        solid = np.asarray(alpha) >= 128
        area = np.count_nonzero(solid)
        if area and 2 * np.count_nonzero(solid & (np.asarray(cover) >= 128)) >= area:
            hidden.append(f"{name} ({x}, {y})")
    if hidden:
        raise RetryPlacement(f"{', '.join(sorted(hidden))}: 벽이 소품의 절반 이상을 가립니다. 벽에서 떨어진 칸에 다시 놓으세요.")


def room_structure(d, s, layout, strokes, doors, manual_doors, height, prior_low_front):
    previous = wall_grid(layout)
    walls = [row.copy() for row in previous]
    pieces = layout.get("wallPieces", [[-1] * len(row) for row in layout["terrain"]])
    declarations = {entry["name"]: entry for entry in layout.get("wallSets", [])}
    old_exits = layout.get("exits", [])
    exits = {entry["id"]: entry for entry in old_exits}
    top = s["view"] == "top-down"
    for name, door in doors.items():
        saved = exits.get(name, initial_exit_fields(s["view"]))
        # The exit keeps its opening condition and link when the command supplies pictures.
        if not top:
            replace = {"id", "cell", "frame", "openFrame"}
            if s["view"] == "quarter" and name in manual_doors and door.get("frame") != saved.get("frame"):
                replace.update(("lockedFrame", "frameFlip"))
            exits[name] = {key: value for key, value in door.items() if value is not None} | {
                key: value for key, value in saved.items() if key not in replace}
            continue
        exits[name] = saved | door
        if name in manual_doors and "frame" not in door:
            for key in ("frame", "openFrame", "lockedFrame", "frameFlip"):
                exits[name].pop(key, None)
    occupied = {tuple(e["cell"]) for e in exits.values()}
    if doors and len(occupied) != len(exits):
        raise ValueError("한 칸에는 출구 하나를 놓을 수 있습니다.")
    changed = set()
    if strokes or doors:
        for (x, y), wall in strokes:
            if (x, y) not in occupied and walls[y][x] != wall:
                walls[y][x] = wall
                changed.add((x, y))
        for x, y in occupied:
            if walls[y][x] is not None:
                walls[y][x] = None
                changed.add((x, y))
    names = {wall.split(":")[0] for row in walls for wall in row if wall is not None}
    sets = {}
    if names or height:
        root = registered_root(d)
        for name in sorted(names):
            try:
                sets[name] = read_wall(root, s, name)
            except (OSError, ValueError) as exc:
                if not top:
                    raise
                raise ValueError(f"{name} 벽 세트를 읽을 수 없습니다. 시점과 한 칸 크기가 맞는 벽 세트를 aixel에서 만들고 게임에 등록하세요.") from exc
        if height and height["heightFaces"] and height["heightFaces"] not in sets:
            name = height["heightFaces"]
            try:
                sets[name] = read_wall(root, s, name)
            except (OSError, ValueError) as exc:
                raise ValueError(f"{name}: 한 단이 {height['heightStep']}px인 벽 세트를 단의 옆면으로 고르세요.") from exc
    exits = list(exits.values())
    stats = {"substituted": 0, "unclosed": [], "unfit": []}
    boxes = {name: wall for name, wall in sets.items() if name in names and not top and wall.get("shape") == "box"}
    if boxes:
        for row in walls:
            for key in row:
                if key and key.endswith(":low") and key.removesuffix(":low") in boxes:
                    raise ValueError(f"{key}: 쿼터뷰 상자 벽은 세트 이름만 쓰고 방의 「앞벽 낮게」로 높이를 정합니다.")
    if s["view"] == "quarter" and exits and (boxes or manual_doors):
        low_front = layout.get("lowFrontWalls") is True
        frames, withdrawn = registered_door_frames(registered_root(d), s["tileSize"], quarter=True)
        exits, stats["doorNotes"] = reframe_quarter_exits(
            walls, exits, previous, old_exits, frames, manual_doors, doors, boxes, low_front,
            prior_low_front is not None and low_front != prior_low_front, withdrawn=withdrawn)

    if strokes or doors:
        for name in sorted(names):
            wall_set = sets[name]
            declarations[name] = {key: wall_set[key] for key in ("name", "height", "lowHeight")}
        if top and exits:
            frames, withdrawn = registered_door_frames(registered_root(d), s["tileSize"])
            exits = reframe_top_exits(walls, exits, previous, old_exits, frames, manual_doors & doors.keys(), sets,
                                     withdrawn=withdrawn)
            for exit in exits:
                door = doors.get(exit["id"], {})
                if "openFrame" not in door:
                    continue
                if door["openFrame"] is None:
                    exit.pop("openFrame", None)
                else:
                    exit["openFrame"] = door["openFrame"]
        if not top:
            frames = framed_cells(exits)
            changed.update(frames ^ framed_cells(old_exits))
            pieces, stats["substituted"] = resolve_pieces(walls, frames, sets, pieces, changed)
    if top and (strokes or doors or any("shape" in wall_set for wall_set in sets.values())):
        stats = top_wall_pieces(walls, top_room(walls, exits), sets)
        pieces = stats["pieces"]
    if boxes:
        box_stats = top_wall_pieces(walls, top_room(walls, exits), boxes, quarter=True)
        stats.update({key: box_stats[key] for key in ("unfit", "unclosed")})
        pieces = [[box_stats["pieces"][y][x] if wall in boxes else pieces[y][x] for x, wall in enumerate(row)]
                  for y, row in enumerate(walls)]
        for name, wall in boxes.items():
            declarations[name] = {key: wall[key] for key in ("name", "shape", "height", "lowHeight")}
        if len(names) > 1:
            stats["mixedWalls"] = True
    structure = {"walls": walls, "wallPieces": pieces, "wallSets": list(declarations.values()), "exits": exits}
    if s["view"] == "quarter" and "wallPieceOverrides" in layout:
        keep = [[x, y] for x, y in layout["wallPieceOverrides"]
                if walls[y][x] not in boxes and walls[y][x] is not None and walls[y][x] == previous[y][x]]
        for x, y in keep:
            pieces[y][x] = layout["wallPieces"][y][x]
        if keep:
            structure["wallPieceOverrides"] = keep
    return structure, sets, stats


def layout_problem(s, layout, terrains):
    ids = {t["id"] for t in terrains}
    if valid_layout(s, layout, ids):
        return None
    w, h = s["size"]
    if not isinstance(layout, dict) or not isinstance(layout.get("terrain"), list) or len(layout["terrain"]) != h:
        return f"배치의 칸 크기는 가로 {w}칸, 세로 {h}칸이어야 합니다."
    for y, row in enumerate(layout["terrain"]):
        if not isinstance(row, list) or len(row) != w:
            return f"{y}번째 줄은 가로 {w}칸이어야 합니다."
        for x, terrain in enumerate(row):
            if not isinstance(terrain, str) or terrain not in ids:
                return f"칸 ({x}, {y})의 지형 '{terrain}': 쓸 수 있는 지형은 {', '.join(sorted(ids))}입니다."
    try:
        arguments(s, layout.get("props"), False, None, terrains, True)
    except (KeyError, TypeError):
        return "프롭 목록에는 이름과 X·Y 칸 좌표가 필요합니다."
    except ValueError as e:
        return str(e)
    return f"프롭 위치는 X 0–{w - 1}, Y 0–{h - 1}의 정수 칸이어야 합니다."


ROOM_FIELDS = json.loads((Path(__file__).resolve().parents[2] / "app/src/shared/maker/roomFields.json").read_text(encoding="utf-8"))
# What only the room editor reads. It stays in 05-map/placement.json and out of map.json. run() decides the ones left out itself.
EDITOR_FIELDS = [key for key, kind in ROOM_FIELDS.items() if kind == "editor" and key not in (
    "passCheck", "terrainEdits", "terrainMigratedFrom", "terrainMigrationCount", "terrainReviewSettings", "designBackground",
    "unusedTilesets", "propPassageMigrated")]


def kept_terrain_details(layout, terrain_ids):
    """The hidden and pinned decorations, without those of a terrain the room no longer has: the app cannot read them."""
    edits = layout.get("terrainDetailEdits", {})
    kept = {key: [entry for entry in edits.get(key, []) if entry["terrain"] in terrain_ids] for key in ("hidden", "pinned")}
    return {key: entries for key, entries in kept.items() if entries}


class UnsafeMapWork(status.Stop):
    pass


def check_work_paths(d):
    step = d / STEP
    paths = [d, step, step / "placement.json", step / "pictures", step / "try.png", step / "prop-ideas.json",
             *(d / name for name in ("map.json", ".map-output.json", "map-ground.png", "map-ground-motion.png", "map-preview.png"))]
    if d.parent.name == "make" and d.parent.parent.name == "art":
        paths.extend((d.parent.parent, d.parent))
    link = next((path for path in paths if path.is_symlink()), None)
    if link is None:
        link = next((path for path in step.glob("_attempt-*") if path.is_symlink()), None)
    if link is not None:
        raise UnsafeMapWork(f"방 작업 경로에 심볼릭 링크가 있습니다. 링크를 제거하고 다시 실행하세요. {link}")
    require_supported_map(d)


def initial_terrain_order(grid, layers, links):
    # Match the editor's initialTerrainOrder, but leave ambiguous rooms to the user.
    counts = Counter(cell for row in grid for cell in row)
    ids = sorted((t["id"] for t in layers), key=lambda k: -counts[k])
    hidden = {t["id"] for t in layers if t.get("draw") is False}
    order = [k for k in ids if k in hidden]
    left = {k: set() for k in ids if k not in hidden}
    pairs = set()
    overlays = set()
    for link in links:
        upper, lower = link["upper"], link["lower"]
        if upper in left and lower in left:
            left[upper].add(lower)
        if lower is not None:
            pairs.add((upper, lower))
        if link.get("layout") == 16 and (lower is None or link.get("lowerEmpty")):
            overlays.add(upper)
    while left:
        ready = next((k for k, below in left.items() if below.isdisjoint(left)), None)
        if ready is None:
            return None, "지형의 위아래가 순환해 층으로 겹치지 않았습니다."
        order.append(ready)
        del left[ready]

    # Only pairs sharing a corner need a seam. A transparent overlay can cover any lower layer.
    rank = {k: i for i, k in enumerate(order)}
    for y, row in enumerate(grid):
        for x, cell in enumerate(row):
            for other in row[x+1:x+2] + (grid[y-1][max(0, x-1):x+2] if y else []):
                if cell == other:
                    continue
                upper, lower = (cell, other) if rank[cell] > rank[other] else (other, cell)
                if (upper, lower) not in pairs and upper not in overlays:
                    return None, "맞닿은 지형의 타일셋 짝이 없어 층으로 겹치지 않았습니다."
    return order, ""


def motion_notice(diagnostics):
    notes = [f"움직임 겹침 {diagnostics['motionOverlaps']}픽셀"]
    for entry in diagnostics.get("motionOverlapCells", []):
        x, y = entry["cell"]
        notes.append(f"칸 ({x}, {y}) · {' / '.join(entry['tilesets'])}")
    return " · ".join(notes)


def empty_viewport(s, boxes, project, passes=None):
    if not project.is_file():
        return None
    settings = dict(re.findall(r"^window/size/viewport_(width|height)\s*=\s*(\d+)", project.read_text(), re.M))
    w, h = (int(settings.get(key, 0)) for key in ("width", "height"))
    width, height = canvas(s)
    if not (0 < w <= width and 0 < h <= height):
        return None
    # Slide an empty screen upwards to a prop bottom or the room edge, then left.
    tops = {0, *(b for _, _, _, b in boxes if 0 < b <= height - h)}
    if s["view"] == "quarter":
        # Sample the sloping sides too. All four corners must lie on the floor.
        tops.update(range(0, height - h + 1, s["tileSize"] // 2))
    floors = None
    if s["view"] == "side" and passes:
        # Open sky and solid ground stay empty: the screen must show a floor to stand on.
        t = s["tileSize"]
        floors = [(x * t, y * t) for y in range(1, len(passes)) for x in range(len(passes[y]))
                  if passes[y][x] in "#=" and passes[y - 1][x] == "."]
        tops.update(min(max(0, y + t - h), height - h) for _, y in floors)
    ordered = sorted(boxes)
    for y in sorted(tops):
        x, end = 0, width
        if s["view"] == "quarter":
            cols, rows = s["size"]
            x = max(rows * s["tileSize"] // 2 - 2 * y, 2 * (y + h) - rows * s["tileSize"] // 2)
            end = min(rows * s["tileSize"] // 2 + 2 * y, (rows + 2 * cols) * s["tileSize"] // 2 - 2 * (y + h))
        gaps = []
        for left, top, right, bottom in ordered:
            if top < y + h and bottom > y:
                gaps.append((x, min(left, end)))
                x = max(x, right)
        for left, right in [*gaps, (x, end)]:
            if left + w > right:
                continue
            if floors is None:
                return left, y, w, h
            for fx, fy in floors:
                if y < fy + s["tileSize"] <= y + h and left <= fx < right:
                    return min(max(left, fx + s["tileSize"] - w), right - w), y, w, h
    return None


def prop_length(size, tile):
    length = max(size) / tile
    return "큰" if length >= 4 else "중간" if length >= 2 else "작은"


def prop_needs(s, placements, props, grid, project, passes=None):
    if not placements:
        return ["큰", "중간", "작은"], None
    sizes, boxes = set(), []
    for p in placements:
        prop = facing_prop(props[p["name"]], p)
        scale = p.get("scale", 1)
        w, h = (round(n * scale) for n in prop["image"].size)
        sizes.add(prop_length((w, h), s["tileSize"]))
        px, py = prop_position(s, p, prop)
        dx, dy = p.get("offset", (0, 0))
        ax, ay = prop["anchor"]
        rise = grid.level((p["x"], p["y"])) * grid.step if grid else 0
        x = math.floor(px + dx + ax * (1 - scale) + .5)
        y = math.floor(py + dy + ay * (1 - scale) - rise + .5)
        boxes.append((x, y, x + w, y + h))
    return [size for size in ("큰", "중간") if size not in sizes], empty_viewport(s, boxes, project, passes)


def prop_suggestions(s, suggestions):
    if len(suggestions) > 6:
        raise ValueError("소품 제안은 여섯 가지까지 적어 주세요.")
    view = {"side": "옆모습", "top-down": "탑다운", "quarter": "쿼터뷰"}[s["view"]]
    ideas = []
    sizes = {str(n) for n in range(1, MAX_FOOTPRINT + 1)}
    for size, name, cols, rows, up, request in suggestions:
        if cols not in sizes or rows not in sizes or up not in tuple("012345678"):
            raise ValueError(f"소품 바닥의 가로와 세로는 1~{MAX_FOOTPRINT}칸, 위쪽 여유는 0~8칸입니다.")
        name, request = name.strip(), request.strip()
        if size not in ("큰", "중간", "작은") or not (1 <= len(name) <= 40 and 1 <= len(request) <= 300) or not (name + request).isprintable():
            raise ValueError("--suggest-prop 크기(큰/중간/작은) 이름(1~40자) 가로 세로 위쪽여유 요청(1~300자)을 한 줄씩 적어 주세요.")
        drawn = prop_length(prop_canvas({"footprint": [int(cols), int(rows)], "heightAllowance": int(up), "tileSize": s["tileSize"], "view": s["view"]}), s["tileSize"])
        if drawn != size:
            raise ValueError(f"{name}: 바닥 {cols}×{rows}칸, 위로 {up}칸이면 그림의 긴 변이 {drawn} 크기입니다. {size} 소품에 맞게 칸을 고쳐 주세요.")
        if any(idea["name"] == name for idea in ideas):
            raise ValueError(f"소품 제안에 {name}이 두 번 있습니다. 서로 다른 소품을 골라 주세요.")
        ideas.append({"name": name, "size": size, "form": {
            "cols": int(cols), "rows": int(rows), "heightAllowance": int(up), "view": s["view"], "tileSize": s["tileSize"]},
            "request": f"{view}, 한 칸 {s['tileSize']}px. {size} 소품. 바닥 {cols}×{rows}칸, 위로 {up}칸. {request}"})
    return ideas


def design_background(source, s, box):
    source = source.convert("RGBA")
    width, height = canvas(s)
    x, y, w, h = box[:4] if box else (0, 0, *source.size)
    image = source.crop((x, y, x + w, y + h)).resize((width, height), Image.Resampling.NEAREST)
    if s["view"] != "quarter":
        return image, [0, 0]

    # Extend the sampling grid by up to one tile without changing the selected floor or its rounding.
    mx, my = (min(s["tileSize"], (4096 - length) // 2) for length in (width, height))

    def margin(space, size, span, limit):
        return max(0, min(limit, math.floor(space * size / span)))

    left, right = margin(x, width, w, mx), margin(source.width - x - w, width, w, mx)
    top, bottom = margin(y, height, h, my), margin(source.height - y - h, height, h, my)
    if left or right or top or bottom:
        size = (width + left + right, height + top + bottom)
        area = (x - left * w / width, y - top * h / height, x + w + right * w / width, y + h + bottom * h / height)
        extended = source.transform(size, Image.Transform.EXTENT, area, Image.Resampling.NEAREST)
        extended.paste(image, (left, top))
        image = extended
    image.putalpha(image.getchannel("A").point(lambda alpha: 0 if alpha < 64 else alpha))
    return image, [-left, -top]


def free_design_id(folder, image):
    """A picture file the person may have edited stays; only a missing or identical one is written."""
    picture_id, n = "design-background", 1
    while os.path.lexists(path := folder / f"{picture_id}.png"):
        try:
            with Image.open(path) as saved:
                if saved.size == image.size and saved.convert("RGBA").tobytes() == image.tobytes():
                    break
        except OSError:
            pass
        n += 1
        picture_id = f"design-background--{n}"
    return picture_id


def run(d, placements=None, no_props=False, cells=None, walls=None, exits=None, preview_only=False, suggestions=None, keep_empty=False):
    d = Path(os.path.abspath(d))
    try:
        check_work_paths(d)
    except (UnsafeMapWork, UnsupportedMapVersion) as e:
        print(e)
        return 1
    _, spec, _, state, _ = status.load(d)
    s = spec["map"]
    working = d / STEP / "placement.json"
    resource_error = None
    try:
        terrains, sets, props, inputs = resources(d, s, record_revisions=True)
    except (ValueError, OSError) as e:
        resource_error = str(e) if isinstance(e, ValueError) else "고른 에셋의 그림을 읽을 수 없습니다. 다시 완성한 뒤 다시 요청하세요."
        terrains, sets, props, inputs = [], [], {}, []
    terrains = terrains or palette_terrains(spec)
    try:
        paint_terrains = table(d, spec, terrains)["terrains"] if cells and (d / TERRAIN).is_file() else terrains
        placements, changes = arguments(s, placements, no_props, cells, paint_terrains, bool(placement_sources(d) or walls or exits))
        ideas = prop_suggestions(s, suggestions or [])
        strokes, doors, manual_doors = structure_arguments(s, walls, exits)
    except (ValueError, status.Stop) as e:
        print(e)
        return 1
    try:
        check_work_paths(d)
    except (UnsafeMapWork, UnsupportedMapVersion) as e:
        print(e)
        return 1
    prep = status.prepare(d)
    if prep["stop"]:
        print(prep["stop"])
        return 1
    if prep["next"] != STEP:
        print("배치 초안 차례가 아닙니다.")
        return 1
    record = status.read_status(d)["steps"][STEP]
    prior_note = record["message"] if (record["message"] or "").startswith("먼저 저장한 지형을 덮어쓴 ") else None
    try:
        check_work_paths(d)
        if not preview_only:
            status.start(d, STEP)
    except (UnsafeMapWork, status.Stop) as e:
        print(e)
        return 1
    try:
        result_path = d / "map.json"
        result_record = d / ".map-output.json"

        def result_bytes():
            try:
                return result_path.read_bytes()
            except FileNotFoundError:
                return None

        initial_result = result_bytes()
        try:
            prior_result = initial_result
            if prior_result is None:
                archived = recent_files(working.with_name("map.json"), archive_subfolder=map_decisions.MAP_ARCHIVE_OUTPUTS)
                if archived:
                    prior_result = archived[-1].read_bytes()
            previous_map = json.loads(prior_result) if prior_result is not None else None
        except (OSError, ValueError):
            previous_map = None
        prior_low_front = (previous_map.get("lowFrontWalls") is True
                           if s["view"] == "quarter" and isinstance(previous_map, dict) else None)
        initial_sha = hashlib.sha256(initial_result).hexdigest() if initial_result is not None else None
        previous_output = None
        if result_record.exists():
            saved_output = status.read_json(result_record)
            last_output = saved_output["sha256"]
            previous_output = saved_output.get("previousSha256")
        elif any(working.parent.glob("_attempt-*/output-changed-*/map.json")):
            last_output = None
        else:
            last_output = initial_sha

        def stop_for_result(current_result, message):
            if preview_only:
                raise status.Stop(message)
            check_work_paths(d)
            if not result_record.exists():
                status.write_json_atomic(result_record, {"version": 1, "sha256": last_output})
            if current_result is not None:
                try:
                    backup = backup_placement_file(d, record["attempt"], result_path, current_result, "output-changed")
                    message += f" 원본 보관 위치 {backup}"
                except OSError:
                    message += " 원본을 보관 위치에 복사할 수 없었습니다."
            raise status.Stop(message)

        if initial_result is not None and initial_sha not in (last_output, previous_output):
            stop_for_result(initial_result, "마지막으로 저장한 결과와 map.json이 달라 덮지 않았습니다. 현재 파일을 옮기거나 마지막 결과를 복원한 뒤 다시 요청하세요.")
        if resource_error:
            raise ValueError(resource_error)

        def check_result():
            current_result = result_bytes()
            if current_result != initial_result:
                stop_for_result(current_result, "만드는 동안 map.json이 바뀌어 덮지 않았습니다. 바꾼 칸은 05 화면에서 칠해 주세요.")

        def read():
            check_work_paths(d)
            check_result()
            base = table(d, spec, terrains)
            base = painted(base, base.get("edits", []))
            return base, placement(d, spec, record.get("inputs", {}), base)

        def save_work(path, data):
            check_work_paths(d)
            work_output, output, ground, preview, design_image, motion_image = data
            check_result()
            if preview_only:
                write_png_atomic(d / STEP / "try.png", preview)
                return
            if design_image is not None:
                folder = d / STEP / "pictures"
                folder.mkdir(exist_ok=True)
                write_png_atomic(d / STEP / design_image[0], design_image[1])
            work_bytes = path.read_bytes() if path.exists() else None
            try:
                previous_work = json.loads(work_bytes or b"")
            except ValueError:
                previous_work = None
            for target, previous in ((work_output, previous_work), (output, previous_map)):
                if isinstance(previous, dict):
                    for field in ("shadowPalette", "wallShades"):
                        if field in previous:
                            target[field] = previous[field]
            next_sha = hashlib.sha256(json_bytes(output)).hexdigest()
            status.write_json_atomic(result_record, {"version": 1, "sha256": next_sha, "previousSha256": initial_sha})
            status.write_json_atomic(result_path, output)
            write_png_atomic(d / "map-ground.png", ground)
            motion_path = d / "map-ground-motion.png"
            if motion_image is None:
                motion_path.unlink(missing_ok=True)
            else:
                replace_bytes(motion_path, ground_motion_png(motion_image))
            write_png_atomic(d / "map-preview.png", preview)
            # The app does not know this lock, and the pictures take a while.
            if (path.read_bytes() if path.exists() else None) != work_bytes:
                raise status.Stop("만드는 동안 방 편집기에서 배치가 바뀌어 덮지 않았습니다. 다시 요청하면 바뀐 배치로 만듭니다.")
            status.write_json_atomic(path, work_output)
            status.write_json_atomic(result_record, {"version": 1, "sha256": next_sha})

        original_layout = None
        lacking = False

        def build(snapshot):
            nonlocal original_layout, lacking
            base, (previous, conflicts) = snapshot
            first_layout = previous is None and prior_result is None
            effective_terrains = base["terrains"] if base.get("classifiedTileset") else terrains
            layout = previous if previous is not None else {"terrain": base["terrain"], "props": [], "terrainEdits": []}
            if first_layout:
                layout["footShadows"] = True
                layout["shadowLift"] = True
                if s["view"] == "side":
                    layout["touchPickup"] = True
                if s["view"] == "top-down":
                    layout["flatShadows"] = True
            if not valid_terrain_order(layout):
                raise ValueError("지형 순서에 방의 지형을 한 번씩 넣고 숨김 지형은 맨 아래로 옮겨 주세요.")
            if saved_terrains := saved_room_terrains(layout):
                combined = {t["id"]: t for t in effective_terrains}
                for terrain in saved_terrains:
                    combined.setdefault(terrain["id"], terrain)
                effective_terrains = list(combined.values())
            design_image = None
            requested = base.get("designBackground", s["view"] == "side")
            had_design = any(is_design_background(p) for p in layout.get("pictures", []))
            last_choice = layout.get("designBackground", had_design)
            if previous is None or ("designBackground" in base and last_choice != requested):
                pictures = [p for p in layout.get("pictures", []) if not is_design_background(p)]
                design = state["steps"]["01-design"]["outputs"]
                if requested and design and max(canvas(s)) <= 4096:
                    source_path = d / design[0]["file"]
                    with Image.open(source_path) as source:
                        image, at = design_background(source, s, base.get("designBox"))
                    picture_id = free_design_id(d / STEP / "pictures", image)
                    design_image = f"pictures/{picture_id}.png", image
                    pictures.append({"id": picture_id, "file": design_image[0],
                                     "at": at, "layer": "back", "order": 0, "lit": True})
                layout = {**layout, "pictures": pictures}
            design_back = any(is_design_background(p) and p.get("layer") == "back"
                              for p in layout.get("pictures", []))
            saved = layout["terrainEdits"]
            layout = {**layout, "terrain": painted(base, saved)["terrain"]}
            if not valid_brightness(layout.get("brightness", 100)):
                raise ValueError("방 밝기는 10~100%의 정수여야 합니다. 방 편집에서 밝기를 다시 저장하세요.")
            if not valid_front_walls(s, layout):
                raise ValueError("쿼터뷰 방의 앞벽 높이와 방 밖 밝기 설정을 확인하세요.")
            problem = layout_problem(s, layout, effective_terrains)
            if problem and placements is None and not no_props:
                raise ValueError(problem)
            if problem:
                layout["props"] = []
            old = Counter((p["name"], p["x"], p["y"]) for p in layout["props"])
            legacy = layout.get("version") == 1
            if placements is not None or no_props:
                layout["props"] = placements or []
            if legacy:
                layout["props"] = [{key: value for key, value in p.items() if key != "pass"} for p in layout["props"]]
            edits = merge_cells([], [{"x": x, "y": y, "terrain": terrain} for x, y, terrain in changes])
            merged, overwritten = merge_paint(saved, edits)
            count = sum(layout["terrain"][c["y"]][c["x"]] != c["terrain"] for c in edits)
            layout = painted(layout, edits)
            new = Counter((p["name"], p["x"], p["y"]) for p in layout["props"])
            summary = f"프롭 추가 {sum((new - old).values())}개 · 제거 {sum((old - new).values())}개 · 유지 {sum((new & old).values())}개 · 바꾼 칸 {count}개"
            old_terrains = {t["id"]: t for t in layout.get("terrains", [])} if not legacy else {}
            layers = [t.copy() for t in effective_terrains]
            review_settings = base.get("terrainReviewSettings", {})
            prior_review = layout.get("terrainReviewSettings", {})
            styles = {entry["id"]: entry for entry in review_settings.get("styles", [])}
            prior_styles = {entry["id"]: entry for entry in prior_review.get("styles", [])}
            for index, terrain in enumerate(layers):
                previous = old_terrains.get(terrain["id"], {})
                terrain["pass"] = previous.get("pass", "walk")
                for key in ("draw", "label", "material", "slip"):
                    if key in previous:
                        terrain[key] = previous[key]
                style = styles.get(terrain["id"])
                if style and style != prior_styles.get(terrain["id"]):
                    terrain.update({"label": style["label"], "pass": "hazard" if style.get("hazard") else style["pass"]})
                    if "material" in style:
                        terrain["material"] = style["material"]
                    else:
                        terrain.pop("material", None)
                if terrain == previous:
                    layers[index] = previous  # Preserve the saved key order when serializing unchanged terrain.
            links = {entry["name"]: entry for entry in review_settings.get("links", [])}
            prior_links = {entry["name"]: entry for entry in prior_review.get("links", [])}
            manual = {entry["name"]: entry for entry in layout.get("tilesets", [])}
            extra_names = [name for name in dict.fromkeys([*links, *manual])
                           if name not in s["tilesets"] and (name in links or name not in prior_links)]
            # The room editor's 「재료에서 빼기」: the settings still list the set, the room does not draw it.
            unused = [name for name in layout.get("unusedTilesets", []) if name not in manual]
            extra_sets = []
            if extra_names:
                _, extra_sets, _, extra_inputs = resources(d, {**s, "tilesets": extra_names, "props": []}, record_revisions=True)
                inputs.extend(file for file in extra_inputs if file not in inputs)
            scene_sets = []
            for tileset in [*sets, *extra_sets]:
                name = tileset["name"]
                link = links.get(name)
                if link == prior_links.get(name):
                    link = manual.get(name)
                if link is None:
                    if name not in unused and (name in s["tilesets"] or name not in prior_links):
                        scene_sets.append(tileset)
                    continue
                if link["lower"] is None and not tileset["lowerEmpty"]:
                    raise ValueError(f"{name}: 아래 타일이 빈 곳일 때만 아래 지형 없이 연결할 수 있습니다.")
                scene_sets.append({**tileset, **link})
            if s["view"] == "side" and design_back and not old_terrains:
                # A side room shown over its concept leaves its linked 하늘(빈 곳) undrawn, so the concept shows. Only
                # the room's first layout draft: an existing room's sky drew before and keeps drawing.
                fresh = {ts["lower"] for ts in scene_sets}
                for terrain in layers:
                    if terrain["id"] in fresh and "draw" not in old_terrains.get(terrain["id"], {}):
                        terrain["draw"] = False
            materials, material_inputs = registered_materials(d, s, layers)
            if materials:
                summary += f" · 반복 재질 {', '.join(materials)}"
            order = layout.get("terrainOrder")
            order_notice = ""
            # Old 02 palettes kept the transparent tile's named lower terrain visible.
            legacy_empty = any(ts["lowerEmpty"] and ts["lower"] not in (None, EMPTY_LOWER) for ts in sets)
            if first_layout and scene_sets and order is None and not legacy_empty:
                order, order_notice = initial_terrain_order(layout["terrain"], layers, scene_sets)
            render_settings = s
            if order is not None:
                hidden = {t["id"] for t in layers if t.get("draw") is False}
                added = [t["id"] for t in layers if t["id"] not in order]
                order = sorted([*order, *added], key=lambda id: id not in hidden)
                if s["view"] == "quarter":
                    try:
                        game_make = json.loads((d.parent / "_game.json").read_text(encoding="utf-8"))
                    except (OSError, ValueError):
                        game_make = {}
                    thickness = (game_make.get("floorThickness") if isinstance(game_make, dict)
                                 and game_make.get("version") == 1 and game_make.get("view") == "quarter" else None)
                    if type(thickness) is int and 1 <= thickness <= 64:
                        render_settings = {**s, "floorThickness": thickness}
                        inputs.append("../_game.json")
            height = read_height(s, layout) if layout.get("version") == HEIGHT_RULES["mapVersion"] else {}
            render_face_colors = height.get("heightFaceColors")
            if height and render_face_colors is None:
                legacy = previous_map.get("shadowPalette") if isinstance(previous_map, dict) else None
                render_face_colors = height_face_colors(legacy) or height_face_colors(game_palette(d.resolve().parents[2]))
            used, hidden_pixels, diagnostics = {}, {}, {}
            ground, missing, junctions = render_ground(
                render_settings, layout["terrain"], layers, scene_sets, layout.get("seed", 1),
                color_blocks=not design_back, materials=materials, used=used, hidden_pixels=hidden_pixels,
                terrain_order=order, diagnostics=diagnostics, defer_motion=True,
                heights=height.get("heights"), stairs=height.get("stairs", ()))
            if order is not None:
                labels = {t["id"]: t.get("label", t["name"]) for t in layers}
                notes = [f"{labels[entry['terrain']]} / 빈 곳 타일셋 필요 ({labels[entry['under']]} 위)"
                         for entry in diagnostics["missingOverlays"]]
                notes.extend(f"세 지형 이상이 만나는 {entry['corners']}곳에 {labels[entry['terrain']]} 덮개 타일셋 필요"
                             for entry in diagnostics["missingJunctionOverlays"])
                if "layout47" in diagnostics["blockedReasons"]:
                    notes.append("층으로 겹치지 않은 47장 타일셋이 있습니다.")
                if "directMaterial" in diagnostics["blockedReasons"]:
                    notes.append("반복 재질은 층으로 겹칠 수 없습니다.")
                notes.append(f"막힌 모서리 {diagnostics['blockedCorners']}곳 · 막힌 칸 {diagnostics['blockedCells']}칸")
                preview_detail = " · ".join(notes)
            elif scene_sets:
                preview_detail = f"이어 줄 타일셋 없음 {len(missing)}쌍 · 세 재질 이상 만나는 곳 {junctions}곳은 색 블록"
            elif materials:
                preview_detail = "연결한 재질 그림을 같은 색의 칸마다 반복합니다."
            else:
                preview_detail = "타일셋 없이 색 블록으로 그립니다."
            if order_notice:
                summary += f" · {order_notice}"
                preview_detail = f"{order_notice} {preview_detail}"
            active_strokes, active_doors, structure_conflicts = strokes, doors, []
            if original_layout is None:
                original_layout = layout
            elif strokes or doors:
                active_strokes, active_doors, structure_conflicts = rebase_structure(original_layout, layout, strokes, doors, s["view"])
            if first_layout and s["view"] == "quarter":
                layout["lowFrontWalls"] = True
                layout["brightOutside"] = True
            structure, wall_sets, wall_stats = room_structure(
                d, s, layout, active_strokes, active_doors, manual_doors & active_doors.keys(), height, prior_low_front)
            quarter_box = s["view"] == "quarter" and any(wall.get("shape") == "box" for wall in wall_sets.values())
            frames = {entry[key] for entry in structure["exits"] for key in ("frame", "openFrame", "lockedFrame") if entry.get(key)}
            supplied_frames = {door[key] for door in active_doors.values() for key in ("frame", "openFrame") if door.get(key)}
            placed_props = registered_props(d, s, layout["props"], props, frames | supplied_frames)
            if quarter_box or s["view"] == "top-down" and (wall_sets or frames):
                root = registered_root(d)
                files = [file for wall in wall_sets.values() for file in wall.get("files", ())]
                files.extend(registered_file(root, name, filename) for name in sorted(frames)
                             for filename in ("prop.json", f"{name}.png"))
                material_inputs.extend(os.path.relpath(file, d.resolve()) for file in files)
            for entry in active_doors.values():
                for key in ("frame", "openFrame"):
                    if (frame := entry.get(key)) and placed_props[frame]["footprint"] != [1, 1]:
                        raise ValueError(f"{frame}: 문틀은 1×1칸 프롭이어야 합니다.")
            actors, feet = layout.get("actors", []), layout.get("feet", {})
            actor_images = registered_actors(d, actors)
            items = layout.get("items", [])
            item_images = registered_items(d, items)
            if missing_actors := sorted({actor["asset"] for actor in actors} - actor_images.keys() - {name for name, _ in STANDINS}):
                summary += f" · 캐릭터 그림을 읽을 수 없습니다. {', '.join(missing_actors)}"
            if missing_items := sorted({item["asset"] for item in items} - item_images.keys() - {STANDIN_ITEM}):
                summary += f" · 아이템 그림을 읽을 수 없습니다. {', '.join(missing_items)}"
            if count := wall_stats["substituted"]:
                summary += f" · 대신 그린 벽 조각 {count}칸"
            if count := len(wall_stats["unfit"]):
                summary += f" · 그릴 수 없는 벽 칸 {count}칸"
                if quarter_box:
                    summary += " · 소품으로"
            if wall_stats.get("mixedWalls"):
                summary += " · 다른 벽 세트가 만나는 칸의 그림이 이어지지 않을 수 있습니다."
            for note in wall_stats.get("doorNotes", ()):
                summary += f" · {note}"
            if count := len(wall_stats["unclosed"]):
                summary += f" · 닫히지 않은 벽 {count}칸"
            if structure_conflicts:
                coordinates = ", ".join(f"({x}, {y})" for x, y in structure_conflicts)
                summary += f" · 먼저 저장한 벽·출구를 보존한 칸 {coordinates}"
            version = 4 if any("standLine" in p for p in layout["props"]) else 2
            output = {"version": version, "size": s["size"], "tileSize": s["tileSize"], "view": s["view"],
                      "terrain": layout["terrain"], "props": layout["props"], "terrains": layers,
                      "missingTilesets": missing, "junctions": junctions, "preview": None,
                      "tilesets": [{k: ts[k] for k in ("name", "upper", "lower")} for ts in scene_sets],
                      **structure, "actors": actors,
                      "feet": feet, "passEdits": layout.get("passEdits", []), "seed": layout.get("seed", 1),
                      "ground": {"file": "map-ground.png", "size": list(ground.size)}}
            if order is not None:
                output["terrainOrder"] = order
            if floor := ground.info.get("floor"):
                output["ground"]["floor"] = floor
            if "items" in layout:
                output["items"] = items
            if "effects" in layout:
                output["effects"] = layout["effects"]
            if "goal" in layout:
                output["goal"] = layout["goal"]
            if "waveWaitMs" in layout:
                output["waveWaitMs"] = layout["waveWaitMs"]
            if "task" in layout:
                output["task"] = layout["task"]
            picture_outputs, pictures = [], []
            for picture in layout.get("pictures", []):
                picture_id = picture.get("id") if isinstance(picture, dict) else None
                if not isinstance(picture_id, str) or not re.fullmatch(r"[a-z][a-z0-9-]{0,47}", picture_id):
                    raise ValueError("방 그림 이름을 읽을 수 없습니다.")
                file = f"pictures/{picture_id}.png"
                path = d / STEP / file
                generated = design_image[1] if design_image and file == design_image[0] else None
                if picture.get("file") != file or path.is_symlink() or (generated is None and not path.is_file()):
                    raise ValueError(f"방 그림을 찾을 수 없습니다. {file}")
                at, layer, depth = picture.get("at"), picture.get("layer"), picture.get("order")
                display, resolution = picture.get("display", "pixel"), picture.get("resolution", 1)
                if (not isinstance(at, list) or len(at) != 2 or any(type(n) is not int for n in at)
                        or layer not in ("back", "front") or type(depth) is not int or not 0 <= depth <= 3
                        or display not in ("pixel", "smooth") or type(resolution) not in (int, float)
                        or not 1 <= resolution <= (16 if display == "smooth" else 1)
                        or type(picture.get("lit", True)) is not bool
                        or type(picture.get("brightness", 100)) is not int or not 0 <= picture.get("brightness", 100) <= 100
                        or picture.get("repeat", "x") != "x"):
                    raise ValueError(f"방 그림의 배치를 읽을 수 없습니다. {file}")
                if generated is not None:
                    pictures.append((picture, generated))
                else:
                    with Image.open(path) as source:
                        if source.format != "PNG" or max(source.size) > 4096:
                            raise ValueError(f"방 그림은 한 변이 4096px 이하인 PNG여야 합니다. {file}")
                        crop = picture.get("crop", [0, 0, *source.size])
                        if (not isinstance(crop, list) or len(crop) != 4 or any(type(n) is not int or n < 0 for n in crop)
                                or min(crop[2:]) < 1 or crop[0] + crop[2] > source.width or crop[1] + crop[3] > source.height):
                            raise ValueError(f"방 그림에서 잘라 쓸 자리를 읽을 수 없습니다. {file}")
                        pictures.append((picture, source.convert("RGBA")))
                picture_outputs.append({"file": f"{STEP}/{file}", "label": f"방 그림 {picture_id}"})
            if picture_outputs:
                output["pictures"] = layout["pictures"]
            if "hazard" in layout:
                output["hazard"] = layout["hazard"]
            if "footShadows" in layout:
                output["footShadows"] = layout["footShadows"]
            if "touchPickup" in layout:
                output["touchPickup"] = layout["touchPickup"]
            if "shadowLift" in layout:
                output["shadowLift"] = layout["shadowLift"]
            if "flatShadows" in layout:
                output["flatShadows"] = layout["flatShadows"]
            if "brightOutside" in layout:
                output["brightOutside"] = layout["brightOutside"]
            if "lowFrontWalls" in layout:
                output["lowFrontWalls"] = layout["lowFrontWalls"]
            if "brightness" in layout:
                output["brightness"] = layout["brightness"]
            if "backdrop" in layout:
                output["backdrop"] = layout["backdrop"]
            if "rest" in layout:
                output["rest"] = layout["rest"]
            for key in ("music", "ambience", "pickupSound"):
                if key in layout:
                    output[key] = layout[key]
            if details := kept_terrain_details(layout, {terrain["id"] for terrain in layers}):
                output["terrainDetailEdits"] = details
            footprints = {name: prop["footprint"] for name, prop in placed_props.items()}
            if height:
                output.update(height, version=HEIGHT_RULES["mapVersion"])
                check_height(output, footprints, wall_sets)
            baked = render_ground_motion(render_settings, output, scene_sets, color_blocks=not design_back, materials=materials,
                                         base=ground, used=used, hidden_pixels=hidden_pixels,
                                         diagnostics=diagnostics)
            if order is not None:
                preview_detail += " · " + motion_notice(diagnostics)
            motion_image = None
            if baked:
                motion_image, output["ground"]["motion"] = baked
                picture_outputs.append({"file": "map-ground-motion.png", "label": "바닥 물결 그림"})
            animated_tiles = any("motion" in ts for ts in scene_sets)
            if height or animated_tiles:
                output["materialRevisions"] = {
                    "tilesets": {ts["name"]: ts["revision"] for ts in (scene_sets if animated_tiles else sets)},
                    "wallSets": {name: wall["revision"] for name, wall in wall_sets.items()},
                }
                light_names = {prop["name"] for prop in layout["props"]} | frames
                if light_names and s["view"] == "quarter":
                    output["materialRevisions"]["propLights"] = {
                        name: prop_light_hash(placed_props[name]) for name in sorted(light_names)
                    }
            output["pass"] = pass_rows(output, footprints)
            height_preview = {**output, "heightFaceColors": render_face_colors} if render_face_colors else output
            grid = HeightGrid(height_preview) if height else None
            corner = None
            if grid and output["heightFaces"]:
                wall_set = wall_sets[output["heightFaces"]]
                w, h = s["tileSize"], s["tileSize"] // 2 + grid.step
                if wall_set.get("shape") == "box":
                    # High inner-top-left (8). Extend the nearest pixel over each transparent gutter.
                    corner = wall_set["atlas"].crop((8 * w, w // 4, 9 * w, w // 4 + h))
                    corner.paste(corner.crop((1, 0, 2, h)), (0, 0))
                    corner.paste(corner.crop((w - 2, 0, w - 1, h)), (w - 1, 0))
                    # The bright left face includes the middle column. Start the right face one pixel later.
                    mid = w // 2
                    corner.paste(corner.crop((mid + 1, 0, mid + 2, h)), (mid, 0))
                else:
                    x, y = wall_set["regions"][wall_set["masks"][65]]
                    corner = wall_set["atlases"][1].crop((x * w, y * h, (x + 1) * w, (y + 1) * h))
            sprites = list(wall_sprites(s, structure["walls"], structure["wallPieces"], wall_sets,
                                        layout.get("lowFrontWalls") is True))
            if sprites and s["view"] == "quarter" and placements:
                check_wall_cover(s, new - old, placed_props, sprites, grid)
            if suggestions is not None and any((d / "01-design").glob("*.png")):
                missing, gap = prop_needs(s, layout["props"], placed_props, grid, d.parents[2] / "project.godot", output["pass"])
                needs = f"모자란 소품 크기: {', '.join(missing)}. " if missing else ""
                if gap:
                    needs += f"소품이 없는 한 화면(왼쪽 위 x, y, 폭, 높이 px): {gap}. "
                lacking = bool(needs)
                if preview_only:
                    print(needs or "소품 제안이 필요하지 않습니다.")
                    for color, points in base.get("decorations", {}).items():
                        if points:
                            print(f"장식 후보 {color} {len(points)}칸, 예: {points[0]}. 02-pixel/terrain.json의 decorations 참고.")
                elif needs and not ideas and first_layout and not keep_empty:
                    raise RetryPlacement(needs + "콘셉트에서 찾아 --suggest-prop 크기 이름 가로 세로 위쪽여유 요청을 덧붙여 주세요. 일부러 비운 방이면 --keep-empty를 붙입니다.")
                elif ideas and (not needs or (missing and any(i["size"] not in missing for i in ideas))):
                    raise RetryPlacement(needs + "모자란 소품만 제안해 주세요.")
            sprites.extend(exit_sprites(s, structure["exits"], placed_props, bool(height), quarter_box))
            placed_sprites = [*actor_sprites(s, actors, actor_images, feet, grid), *actor_sprites(s, items, item_images, {}, grid)]
            preview, output["preview"] = render_preview(
                s, ground, layout["props"], placed_props, sprites, placed_sprites,
                grid, corner, output.get("brightness", 100), pictures, output.get("backdrop"))
            work_output = {**output, "terrainEdits": merged,
                           **{key: layout[key] for key in EDITOR_FIELDS if key in layout}}
            if "unusedTilesets" in layout:
                linked = {ts["name"] for ts in scene_sets}
                work_output["unusedTilesets"] = [name for name in unused if name not in linked]
            if review_settings:
                work_output["terrainReviewSettings"] = review_settings
            if "designBackground" in base:
                work_output["designBackground"] = base["designBackground"]
            if "terrainMigratedFrom" in layout:
                work_output["terrainMigratedFrom"] = layout["terrainMigratedFrom"]
            if legacy or layout.get("propPassageMigrated") is True:
                work_output["propPassageMigrated"] = True
            if legacy or layout.get("passCheck") == "needed":
                work_output["passCheck"] = "needed"
            return (work_output, output, ground, preview, design_image, motion_image), (
                summary, layout, len(conflicts | overwritten), picture_outputs, material_inputs, preview_detail)

        check_work_paths(d)
        working.parent.mkdir(exist_ok=True)
        summary, layout, overwritten, picture_outputs, material_inputs, preview_detail = update_painted(
            d, working, read, build, save_work)
        if preview_only:
            print("05-map/try.png에서 배치를 확인한 뒤 --preview를 빼고 실행하세요. 배치는 아직 저장하지 않았습니다.")
            return 0
        if ideas:
            status.write_json_atomic(d / STEP / "prop-ideas.json", ideas)
        elif lacking and (kept := d / STEP / f"_attempt-{record['attempt'] - 1}" / "prop-ideas.json").is_file():
            # A redo moved the last run's files aside; its ideas still hold.
            ideas = json.loads(kept.read_text(encoding="utf-8"))
            status.write_json_atomic(d / STEP / "prop-ideas.json", ideas)
        if ideas:
            picture_outputs.append({"file": f"{STEP}/prop-ideas.json", "label": "소품 제안"})
        checks = [{"id": id, "ok": True, "detail": detail} for id, detail in (
            ("fits", f"{s['size'][0]}×{s['size'][1]}칸 · 한 칸 {s['tileSize']}px"),
            ("terrain", f"재질 {len(terrains)}종 · 모든 지형 칸 확인"), ("props", f"프롭 {len(layout['props'])}개 · 위치 확인"),
            ("resources", "고른 완성 에셋의 크기·시점·그림 확인"), ("preview", preview_detail))]
        status.finish(d, STEP, "needs_review", outputs=[{"file": "map.json", "label": "Godot용 배치 초안"},
                      {"file": "map-ground.png", "label": "바닥 그림"}, {"file": "map-preview.png", "label": "배치 미리보기"}, *picture_outputs],
                      checks=checks, message=" · ".join(filter(None, (summary, migration_note(layout), prior_note, overwrite_note(overwritten)))) + ". 컨셉과 배치 초안을 확인하세요. Godot에서 실제 배치는 직접 합니다.", extra_inputs=[*inputs, *material_inputs])
        print(" · ".join(filter(None, (summary, prior_note, overwrite_note(overwritten)))))
        return 0
    except (UnsafeMapWork, UnsupportedMapVersion) as e:
        print(e)
        return 1
    except RetryPlacement as e:
        # Nothing was written. Leave the step open so the same run can move the props and try again.
        print(e)
        if preview_only:
            return 1
        progress = status.read_status(d)
        progress["steps"][STEP].update(state="pending", startedAt=None)
        status.save(d, progress, status.now_iso())
        return 1
    except (ValueError, OSError, KeyError, TypeError, status.Stop) as e:
        message = str(e) if isinstance(e, (ValueError, status.Stop)) and not isinstance(e, json.JSONDecodeError) else "배치에 필요한 자료를 읽을 수 없습니다. 고른 에셋을 다시 완성한 뒤 다시 요청하세요."
        try:
            check_work_paths(d)
        except (UnsafeMapWork, UnsupportedMapVersion) as unsafe:
            print(unsafe)
            return 1
        if preview_only:
            print(message)
            return 1
        status.finish(d, STEP, "failed", checks=[{"id": "layout", "ok": False, "detail": message}], message=message)
        return 1


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("asset_dir", type=Path)
    ap.add_argument("--prop", nargs=3, action="append", metavar=("NAME", "X", "Y"))
    ap.add_argument("--scaled-prop", dest="prop", nargs=4, action="append", metavar=("NAME", "X", "Y", "SCALE"))
    ap.add_argument("--preview", action="store_true", help="배치 저장과 검토 요청 없이 05-map/try.png만 그립니다.")
    ap.add_argument("--no-props", action="store_true")
    ap.add_argument("--suggest-prop", nargs=6, action="append", default=[], metavar=("SIZE", "NAME", "COLS", "ROWS", "UP", "REQUEST"))
    ap.add_argument("--keep-empty", action="store_true", help="방 설명이나 사용자가 비워 두라고 한 방에서 소품 제안 없이 저장합니다.")
    ap.add_argument("--terrain", nargs=3, action="append", metavar=("X", "Y", "TERRAIN"))
    ap.add_argument("--wall", nargs=5, action="append", metavar=("SET[:low]", "X1", "Y1", "X2", "Y2"),
                    help="등록 벽 세트로 한 줄을 칠합니다. 지우려면 세트 이름 자리에 none을 씁니다.")
    ap.add_argument("--exit", nargs="+", action="append", metavar="VALUE",
                    help="ID X Y [닫힌 문틀] [열린 문틀]. 위에서 본 방은 생략하면 벽 방향에 맞춰 고릅니다.")
    a = ap.parse_args()
    if a.no_props and a.prop:
        ap.error("--prop이나 --scaled-prop은 --no-props와 함께 쓸 수 없습니다.")
    placements = [{"name": name, "x": x, "y": y, "scale": size[0] if size else 1}
                  for name, x, y, *size in a.prop] if a.prop else None
    cells = [(x, y, terrain) for x, y, terrain in a.terrain] if a.terrain else None
    return run(a.asset_dir, placements, a.no_props, cells, a.wall, a.exit, preview_only=a.preview, suggestions=a.suggest_prop, keep_empty=a.keep_empty)


if __name__ == "__main__":
    sys.exit(main())
