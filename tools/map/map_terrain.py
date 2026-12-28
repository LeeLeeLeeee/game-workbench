"""Map colour-table review and the sparse edits layered over it by the layout step."""
import argparse
import fcntl
import hashlib
import json
import re
from collections import Counter
import sys
from contextlib import contextmanager
from pathlib import Path
from tempfile import mkdtemp

from PIL import Image

import decisions as make_decisions
import status
from map_height import RULES as HEIGHT_RULES, read_height
from map_geometry import apply_fix, asset_name, classify, classify_materials, rgb, terrain_label, valid_layout

PIXEL = "02-pixel/pixel.png"
TERRAIN = "02-pixel/terrain.json"


def saved_room_terrains(layout):
    links = layout.get("tilesets")
    links = [link for link in links if isinstance(link, dict)] if isinstance(links, list) else []
    referenced = {link[part] for link in links for part in ("upper", "lower") if isinstance(link.get(part), str)}
    keep_all = "terrainOrder" in layout or any("lower" in link and link["lower"] is None for link in links)
    terrains = layout.get("terrains")
    if not isinstance(terrains, list):
        return []
    return [t for t in terrains if isinstance(t, dict) and isinstance(t.get("id"), str)
            and (keep_all or t["id"] in referenced)]


class PlacementReadError(status.Stop):
    def __init__(self, path, message):
        super().__init__(message)
        self.path = path


def backup_placement_file(d, attempt, source, content, reason):
    archive = d / "05-map" / f"_attempt-{attempt}"
    archive.mkdir(parents=True, exist_ok=True)
    backup = Path(mkdtemp(prefix=f"{reason}-", dir=archive)) / source.name
    backup.write_bytes(content)
    return str(backup.relative_to(d))


def side_hints(d, design):
    meta = (d / design).with_suffix(".json")
    try:
        record = json.loads(meta.read_text(encoding="utf-8"))
    except (FileNotFoundError, ValueError):
        record = {}
    layout = record.get("sideLayout") if isinstance(record, dict) else None
    ref = status.verified_room_doodle(d, status.read_json(d / "requests/manifest.json"))
    drawing = status.read_json(ref.with_name("doodle.json"))["cells"] if ref else []
    return layout if isinstance(layout, dict) else {}, drawing


def classified(d, spec, terrains=None, image=None, tile_hashes=None, *, source=None, box=None, sets=(), design=None):
    if terrains is None:
        from map import palette_terrains, resources
        terrains, sets, _, _ = resources(d, {**spec["map"], "props": []}, tile_hashes=tile_hashes)
        terrains = terrains or palette_terrains(spec)
    if image is None:
        image = Image.open(d / PIXEL).convert("RGBA")
    if image.size != tuple(spec["map"]["size"]) or image.getextrema()[3] != (255, 255):
        raise ValueError("색상표는 타일 한 칸당 픽셀 하나이며 빈 칸 없이 채워야 합니다.")
    grid = classify(image, terrains)
    extra = {}
    if spec["map"]["view"] == "side" and source is not None and len(terrains) >= 2:
        from map_geometry import side_ground
        layout, drawing = side_hints(d, design) if design else ({}, [])
        original = Image.fromarray(source).resize(image.size, Image.Resampling.BOX)
        # With a palette alone, reserve the most common sky colour for open space.
        sky = Counter(grid[0]).most_common(1)[0][0]
        air = next((t["id"] for t in terrains if not t.get("draw", True)),
                   sets[0]["lower"] if sets and sets[0]["lower"] else sky)
        solids = [t for t in terrains if t["id"] != air and t.get("draw", True)]
        if solids:
            warnings = []
            mask, ambiguous = side_ground(original, solids[0]["id"], air, layout, drawing, warnings)
            if ambiguous and sets and all(t.get("draw", True) for t in terrains) and not drawing:
                # Painted two-material backgrounds have an explicit sky swatch.
                mask = grid
            materials = classify(image, solids)
            grid = [[air if cell == air else materials[y][x] for x, cell in enumerate(row)]
                    for y, row in enumerate(mask)]
            terrains = [{**t, "pass": "walk" if t["id"] == air else "block"} for t in terrains]
            if warnings:
                extra["sideWarning"] = warnings[0]
            if ambiguous:
                extra["sideAmbiguous"] = True
                extra["sideAlternative"] = [[materials[y][x] if cell == air else air for x, cell in enumerate(row)]
                                            for y, row in enumerate(mask)]
    if spec["map"]["view"] in ("top-down", "quarter") and source is not None and sets:
        tiles = {}
        for entry in sets:
            tiles.setdefault(entry["upper"], entry["tiles"][max(entry["tiles"])])
            if entry["lower"] is not None and not entry["lowerEmpty"]:
                tiles.setdefault(entry["lower"], entry["lowerImage"])
        restored = []
        grid, cells = classify_materials(source, spec["map"], box, tiles, grid, restored)
        if restored:
            extra["restored"] = restored
        if cells:
            groups = {}
            for x, y in cells:
                color = "#%02x%02x%02x" % image.getpixel((x, y))[:3]
                groups.setdefault(color, []).append([x, y])
            def contrast(color):
                return min(sum((a - b) ** 2 for a, b in zip(rgb(color), rgb(t["color"]))) for t in terrains)
            extra["decorations"] = {key: groups[key] for key in sorted(groups, key=contrast, reverse=True)}
    return {"version": 1, "terrains": terrains, "terrain": grid, **extra}


def cells_valid(s, cells, ids):
    if not isinstance(cells, list) or len(cells) > s["size"][0] * s["size"][1]:
        return False
    if any(not isinstance(c, dict) or not isinstance(c.get("terrain"), str) or c["terrain"] not in ids
           or any(type(c.get(k)) is not int or not 0 <= c[k] < s["size"][i] for i, k in enumerate(("x", "y")))
           for c in cells):
        return False
    return len({(c["x"], c["y"]) for c in cells}) == len(cells)


def table(d, spec, terrains=None):
    path = d / TERRAIN
    if not path.exists():
        return classified(d, spec, terrains)
    data = read_paint(d, path, "칸 색상표", (1,))
    palette = data.get("terrains")
    if not isinstance(palette, list) or not palette or any(
            not isinstance(t, dict) or not all(isinstance(t.get(k), str) for k in ("id", "name", "color")) for t in palette):
        raise ValueError("칸 색상표의 지형 목록을 읽을 수 없습니다.")
    ids = {t["id"] for t in (terrains if terrains is not None and not data.get("classifiedTileset") else palette)}
    if not valid_layout(spec["map"], {"terrain": data.get("terrain"), "props": []}, ids):
        raise ValueError("칸 색상표의 지형 칸을 읽을 수 없습니다.")
    if not cells_valid(spec["map"], data.get("edits", []), ids):
        raise status.Stop(f"{TERRAIN}에서 저장한 지형 수정 칸을 읽을 수 없습니다.")
    return data


def painted(data, cells):
    return apply_fix(data, {"terrain": cells, "props": []})


def merge_cells(previous, cells):
    return list({(c["x"], c["y"]): c for c in [*previous, *cells]}.values())


def merge_paint(previous, cells):
    newer = {(c["x"], c["y"]): c["terrain"] for c in cells}
    older = {(c["x"], c["y"]): c["terrain"] for c in previous}
    overwritten = {coord for coord in older.keys() & newer.keys() if older[coord] != newer[coord]}
    return merge_cells(previous, cells), overwritten


def overwrite_note(count):
    return f"먼저 저장한 지형을 덮어쓴 {count}칸" if count else None


@contextmanager
def locked(d, name):
    with (Path(d) / f".{name}.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        yield


def update_painted(d, path, read, build, write=status.write_json_atomic):
    """Build from the latest paint. If drawing took time and the inputs changed, build again."""
    previous = read()
    for _ in range(8):
        data, result = build(previous)
        with locked(d, path.name):
            current = read()
            if current == previous:
                if data is not None:
                    write(path, data)
                return result
        previous = current
    raise status.Stop(f"{path.name}이 계속 바뀌고 있습니다. 다른 작업이 끝난 뒤 다시 시도하세요.")


def recent_files(path, after=-1, *, archive_subfolder=None):
    """Read the working copy after the newest archived copy, so newer paint takes precedence."""
    archives = []
    for folder in path.parent.glob("_attempt-*"):
        number = folder.name.removeprefix("_attempt-")
        if not number.isdigit() or int(number) <= after:
            continue
        private = folder / archive_subfolder / path.name if archive_subfolder else None
        candidate = private if private and private.exists() else folder / path.name
        if candidate.exists():
            archives.append((int(number), candidate))
    previous = max(archives, default=None)
    return ([previous[1]] if previous else []) + ([path] if path.exists() else [])


def read_paint(d, path, step, version, *, default_version=None):
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(data, dict) and data.get("version", default_version) in version:
            return {"version": default_version, **data}
    except (ValueError, OSError):
        pass
    raise status.Stop(f"{path.relative_to(d)}에서 칠한 칸을 읽을 수 없습니다. 파일을 복구한 뒤 {step}을 다시 요청하세요.")


def saved_classification(d, request):
    sources = recent_files(d / TERRAIN)
    if sources:
        data = read_paint(d, sources[-1], "칸 색상표", (1,))
        if data.get("classifiedTileset") and data.get("classifiedRequest") == request:
            return data
    return None


def retain_terrains(terrains, previous):
    palette = {tile["id"]: tile for tile in terrains}
    for tile in previous:
        palette.setdefault(tile["id"], tile)
    return list(palette.values())


def colour_edits(d, spec, terrains):
    edits = []
    conflicts = set()
    ids = {t["id"] for t in terrains}
    for path in recent_files(d / TERRAIN):
        cells = read_paint(d, path, "칸 색상표", (1,)).get("edits", [])
        if not cells_valid(spec["map"], cells, ids):
            raise status.Stop(f"{path.relative_to(d)}에서 저장한 지형 수정 칸을 읽을 수 없습니다.")
        edits, overwritten = merge_paint(edits, cells)
        conflicts.update(overwritten)
    return edits, conflicts


def placement_sources(d):
    path = d / "05-map/placement.json"
    discarded = max((int(p.name.removeprefix("_attempt-"))
                     for p in path.parent.glob("_attempt-*")
                     if p.name.removeprefix("_attempt-").isdigit() and (
                         (p / "_attempt-placement-discarded").is_file() or
                         ((p / "placement-discarded").is_file() and not (p / make_decisions.MAP_ARCHIVE_RECORD).exists())
                     )), default=-1)
    sources = recent_files(path, discarded)
    if sources or discarded >= 0:
        return sources
    sources = recent_files(path.with_name("map.json"), archive_subfolder=make_decisions.MAP_ARCHIVE_OUTPUTS)
    # Old rooms can lack placement.json. A result that interrupted drawing is never a legacy placement.
    if any(path.parent.glob("_attempt-*/output-changed-*/map.json")):
        return sources
    return sources + ([d / "map.json"] if (d / "map.json").exists() else [])


def placement(d, spec, inputs, base=None, *, without_colour=False):
    sources = placement_sources(d)
    if not sources:
        return None, set()
    if without_colour:
        from map import palette_terrains, resources
        terrains = resources(d, {**spec["map"], "props": []})[0] or palette_terrains(spec)
    else:
        base = base if base is not None else table(d, spec)
        terrains = base["terrains"]
    ids = {t["id"] for t in terrains}
    saved = []
    conflicts = set()
    layouts = []
    for source in sources:
        try:
            layout = read_paint(d, source, "배치 초안", (1, 2, HEIGHT_RULES["mapVersion"]), default_version=1)
            if layout["version"] == HEIGHT_RULES["mapVersion"]:
                read_height(spec["map"], layout)
            layouts.append((source, layout))
        except (status.Stop, ValueError) as e:
            raise PlacementReadError(source, str(e)) from e
    inherited = layouts[-1][1].get("terrainMigratedFrom")
    for source, layout in layouts:
        room_ids = ids | {t["id"] for t in saved_room_terrains(layout)}
        if "terrainEdits" not in layout:
            if inherited and inherited == layout_fingerprint(layout):
                continue
            if not valid_layout(spec["map"], {"terrain": layout.get("terrain"), "props": []}, room_ids):
                raise PlacementReadError(source, f"{source.relative_to(d)}에서 옛 지형 칸을 읽을 수 없습니다.")
            if without_colour:
                cells = [{"x": x, "y": y, "terrain": cell}
                         for y, row in enumerate(layout["terrain"]) for x, cell in enumerate(row)]
                layout = {**layout, "terrainEdits": cells, "terrainMigratedFrom": layout_fingerprint(layout),
                          "terrainMigrationCount": len(cells)}
            else:
                try:
                    layout = migrate(d, spec, layout, inputs, base)
                except (ValueError, OSError) as e:
                    raise PlacementReadError(source, f"{source.relative_to(d)}에서 옛 지형 칸을 복구할 수 없습니다. {e}") from e
        cells = layout["terrainEdits"]
        if not cells_valid(spec["map"], cells, room_ids):
            raise PlacementReadError(source, f"{source.relative_to(d)}에서 저장한 지형 수정 칸을 읽을 수 없습니다.")
        saved, overwritten = merge_paint(saved, cells)
        conflicts.update(overwritten)
    return {**layout, "terrainEdits": saved}, conflicts


def archive_paint(d, path, target, spec, inputs, *, without_colour=False):
    def read():
        if path.name == "placement.json":
            return path.exists(), placement(d, spec, inputs, without_colour=without_colour)
        sources = recent_files(path)
        if not sources:
            return False, (None, set())
        data = read_paint(d, sources[-1], "칸 색상표", (1,))
        terrains = data.get("terrains")
        if not isinstance(terrains, list) or not terrains or any(
                not isinstance(t, dict) or not isinstance(t.get("id"), str) for t in terrains):
            raise status.Stop(f"{sources[-1].relative_to(d)}에서 지형 목록을 읽을 수 없습니다.")
        if not valid_layout(spec["map"], {"terrain": data.get("terrain"), "props": []}, {t["id"] for t in terrains}):
            raise status.Stop(f"{sources[-1].relative_to(d)}에서 지형 칸을 읽을 수 없습니다.")
        edits, overwritten = colour_edits(d, spec, terrains)
        return path.exists(), ({**painted(data, edits), "edits": edits}, overwritten)

    def build(snapshot):
        has_current, (data, conflicts) = snapshot
        return data if has_current else None, overwrite_note(len(conflicts))

    def move(source, data):
        # An interrupted retry can leave both copies. Let the next writer merge both.
        if target.exists():
            return
        target.parent.mkdir(parents=True, exist_ok=True)
        status.write_json_atomic(target, data)
        source.unlink()

    return update_painted(d, path, read, build, move)


def layout_fingerprint(layout):
    return hashlib.sha256(json.dumps(layout, sort_keys=True).encode()).hexdigest()


def differences(terrain, base):
    return [{"x": x, "y": y, "terrain": cell}
            for y, row in enumerate(terrain) for x, cell in enumerate(row) if cell != base[y][x]]


def migrate(d, spec, layout, inputs, base):
    from map import resources
    terrains, _, _, tile_inputs = resources(d, {**spec["map"], "props": []})
    required = [PIXEL, *tile_inputs]
    same = all(f in inputs and (d / f).is_file() and status.sha256(d / f) == inputs[f] for f in required)
    old = classified(d, spec, terrains or base["terrains"])["terrain"] if same else base["terrain"]
    edits = differences(layout["terrain"], old)
    result = {**layout, "terrainEdits": edits, "terrainMigratedFrom": layout_fingerprint(layout)}
    if not same:
        result["terrainMigrationCount"] = len(edits)
    return result


def migration_note(layout):
    count = layout.get("terrainMigrationCount")
    return f"옛 배치에서 지킨 지형 {count}칸" if type(count) is int else None


def revision(d, rec, data):
    pixel = status.sha256(d / PIXEL)
    basis = json.dumps([rec["attempt"], pixel, data["terrains"]], sort_keys=True)
    content = json.dumps([rec["attempt"], pixel, data], sort_keys=True)
    return f"{hashlib.sha256(basis.encode()).hexdigest()}.{hashlib.sha256(content.encode()).hexdigest()}"


def suggested_styles(s, data):
    grid = data["terrain"]
    side = s["view"] == "side"
    top, bottom = set(grid[0]), set(grid[-1])
    labels = {}
    if side:
        interior = Counter(cell for row in grid[1:-1] for cell in row[1:-1])
        sides = {cell for row in grid for cell in (row[0], row[-1])}
        full_columns = Counter(column[0] for column in zip(*grid) if column.count(column[0]) == len(grid))
        # A terrain made entirely of straight interior columns can be a background strip.
        background_columns = {cell for cell, count in full_columns.items()
                              if cell not in sides and interior[cell] == count * (len(grid) - 2)}
        # Enclosed mist can reach the bottom through a gap without touching either side.
        ground = (bottom - top) & sides
        open_exclusions = ground | background_columns
        open_candidates = (tile["id"] for tile in data["terrains"] if tile["id"] not in open_exclusions)
        open_terrain = max(open_candidates, key=interior.__getitem__, default=None)
    else:
        totals = Counter(cell for row in grid for cell in row)
        floor = max(data["terrains"], key=lambda tile: totals[tile["id"]])["id"]
        edges = Counter(cell for y, row in enumerate(grid) for x, cell in enumerate(row)
                        if y in (0, len(grid) - 1) or x in (0, len(row) - 1))
        colors = {tile["id"]: rgb(tile["color"]) for tile in data["terrains"]
                  if tile["id"].startswith("color:") and totals[tile["id"]] and tile["id"] != floor
                  and re.fullmatch(r"#[0-9a-fA-F]{6}", tile["color"])}
        water = {color_id for color_id, (red, green, blue) in colors.items()
                 if blue >= 128 and blue >= max(red, green) + 32 and green >= red}
        wall = min((color_id for color_id, channels in colors.items()
                    if color_id not in water and max(channels) <= 100
                    and edges[color_id] >= 2 and edges[color_id] * 2 >= totals[color_id]),
                   key=lambda color_id: sum(colors[color_id]), default=None)
        labels = dict.fromkeys(water, "물")
        labels[floor] = "바닥"
        if wall is not None:
            labels[wall] = "벽"
    styles = []
    suggested_counts = Counter()
    for i, terrain in enumerate(data["terrains"]):
        terrain_id, name = terrain["id"], terrain["name"]
        label = terrain.get("label", name)
        needs_label = terrain_id.startswith("color:") and "label" not in terrain
        if needs_label and side and (terrain_id in top) != (terrain_id in bottom):
            label = "땅" if terrain_id in bottom else "하늘"
        elif needs_label:
            label = labels.get(terrain_id, f"색 {i + 1}")
        if not terrain_label(label):
            label = f"색 {i + 1}"
        if needs_label:
            suggested_counts[label] += 1
            if suggested_counts[label] > 1:
                label = f"{label} {suggested_counts[label]}"
        if side:
            blocking = terrain_id in bottom and terrain_id != open_terrain and terrain_id not in background_columns
        else:
            blocking = any(word in label for word in ("벽", "물", "wall", "water"))
        styles.append({"id": terrain_id, "label": label, "pass": terrain.get("pass", "block" if blocking else "walk")})
    return styles


def review_settings(s, data, settings):
    if not isinstance(settings, dict):
        raise ValueError("지형 설정을 읽을 수 없습니다.")
    ids = {terrain["id"] for terrain in data["terrains"]}
    passes = ("walk", "block", "platform") if s["view"] == "side" else ("walk", "block")
    styles, links = settings.get("styles"), settings.get("links")
    if (not isinstance(styles, list) or len(styles) > len(ids) or any(
            not isinstance(entry, dict) or not isinstance(entry.get("id"), str) or entry["id"] not in ids
            or not terrain_label(entry.get("label")) or entry.get("pass") not in passes
            or ("hazard" in entry and (entry["hazard"] is not True or entry["pass"] != "walk"))
            or ("material" in entry and not asset_name(entry["material"])) for entry in styles)
            or len({entry["id"] for entry in styles}) != len(styles)):
        raise ValueError("지형 이름이나 통행을 읽을 수 없습니다.")
    if (not isinstance(links, list) or any(
            not isinstance(entry, dict) or not isinstance(entry.get("name"), str)
            or not re.fullmatch(r"[a-z][a-z0-9_]{1,31}", entry["name"])
            or not isinstance(entry.get("upper"), str) or entry["upper"] not in ids
            or "lower" not in entry or (entry["lower"] is not None
                                       and (not isinstance(entry["lower"], str) or entry["lower"] not in ids))
            or entry["upper"] == entry["lower"] for entry in links)
            or len({entry["name"] for entry in links}) != len(links)):
        raise ValueError("지형의 타일셋 연결을 읽을 수 없습니다.")
    return {"styles": sorted(styles, key=lambda entry: entry["id"]), "links": sorted(links, key=lambda entry: entry["name"])}


def choose_side(data, choice):
    if not data.get("sideAmbiguous"):
        return data
    result = {**data, "sideAmbiguous": False}
    alternative = result.pop("sideAlternative", None)
    if choice != "reverse":
        return result
    if alternative is None:  # 02 saved before multi-material choices
        a, b = (t["id"] for t in data["terrains"][:2])
        alternative = [[b if cell == a else a for cell in row] for row in data["terrain"]]
    return {**result, "terrain": alternative}


def reclassified(d, spec, state, data, cells, name, side_choice=None):
    from map import resources
    from map_geometry import valid_quarter_box
    from pixel import load_design

    if not asset_name(name):
        raise ValueError("등록 타일셋을 고르세요.")
    s = spec["map"]
    terrains, sets, _, _ = resources(
        d, {**s, "tilesets": [name], "props": []}, record_revisions=True, preserve_legacy_empty=False)
    design = state["steps"]["01-design"]["outputs"]
    if not design:
        raise status.Stop("고른 디자인이 없습니다.")
    source, source_hash = load_design(d / design[0]["file"])
    box = None
    if s["view"] == "quarter":
        box = data.get("designBox", [])[:4]
        if not valid_quarter_box(box, source.shape[1], source.shape[0]):
            raise status.Stop("디자인의 마름모 영역을 다시 지정한 뒤 칸 색상표를 만드세요.")
    new = classified(d, spec, terrains, source=source, box=box, sets=sets, design=design[0]["file"])
    new = choose_side(new, side_choice)
    if data.get("sideAmbiguous") and side_choice in ("first", "reverse"):
        # A different sky swatch must not move the boundary the user chose.
        original = choose_side(data, side_choice)
        sky = next((t["id"] for t in data["terrains"] if t.get("pass") == "walk" or not t.get("draw", True)),
                   data["terrains"][1]["id"])
        pair = sets[0]
        new["terrain"] = [[pair["lower"] if cell == sky else pair["upper"] for cell in row]
                          for row in original["terrain"]]
    saved, conflicts = colour_edits(d, spec, data["terrains"])
    edits, overwritten = merge_paint(saved, cells)
    entry = sets[0]
    link = {k: entry[k] for k in ("name", "upper", "lower")}
    # Keep the old IDs available to archived and current 05-map paint.
    result = {**new, "terrains": retain_terrains(terrains, data["terrains"]), "edits": edits,
              "classifiedTileset": name, "classifiedRequest": state["manifestSha256"]}
    result = painted(result, edits)
    token = layout_fingerprint([result, source_hash, entry["revision"]])
    return result, link, token, len(conflicts | overwritten)


def used_terrains(data, extra=()):
    ids = {*extra, *(cell for row in data["terrain"] for cell in row)}
    return [tile for tile in data["terrains"] if tile["id"] in ids]


def classification_settings(s, data, link, previous):
    existing = {style["id"]: style for style in previous["styles"]}
    styles = {style["id"]: style for style in suggested_styles(s, data)}
    styles.update(existing)
    if s["view"] == "side":
        for part, passage in (("upper", "block"), ("lower", "walk")):
            if link[part] is not None and link[part] not in existing:
                styles[link[part]]["pass"] = passage
    return review_settings(s, data, {
        "styles": list(styles.values()),
        "links": [*filter(lambda item: item["name"] != link["name"], previous["links"]), link],
    })


def preview_classification(d, expected, cells, name, applied_token=None, settings=None, side_choice=None):
    with locked(d, "map-decisions"):
        _, spec, _, state, _ = status.load(d)
        rec = review_step(spec, state)
        data = table(d, spec)
        if (expected != revision(d, rec, data) or status.changed_inputs(d, rec)
                or not cells_valid(spec["map"], cells, {t["id"] for t in data["terrains"]})):
            raise status.Stop("칸 색상표나 입력이 바뀌었습니다. 다시 열어 확인하세요.")
        result, link, token, _ = reclassified(d, spec, state, data, cells, name, side_choice)
        comparison = {"terrain": result["terrain"], "token": token, "kept": len(result["edits"])}
        if applied_token is None:
            return {**comparison, "terrains": used_terrains(result, (link["upper"], link["lower"]))}
        check_classification_token(applied_token, token)
        previous = (review_settings(spec["map"], data, settings) if settings is not None
                    else data.get("terrainReviewSettings", {"styles": [], "links": []}))
        return {**comparison, "terrains": result["terrains"],
                "settings": classification_settings(spec["map"], result, link, previous)}


def check_classification_token(expected, current):
    if expected != current:
        raise status.Stop("디자인이나 타일셋이 바뀌었습니다. 결과를 다시 비교하세요.")


def chosen_links(d, spec, data):
    """The tilesets chosen for the room start linked to their own two terrains, so they are not chosen twice."""
    s = spec["map"]
    if not s.get("tilesets"):
        return []
    from map import resources
    try:
        _, sets, _, _ = resources(d, {**s, "props": []})
    except (OSError, ValueError):
        return []
    ids = {terrain["id"] for terrain in data["terrains"]}
    return [{k: entry[k] for k in ("name", "upper", "lower")} for entry in sets
            if entry["upper"] in ids and (entry["lower"] is None or entry["lower"] in ids) and re.fullmatch(r"[a-z][a-z0-9_]{1,31}", entry["name"])]


def saved_passes(d):
    """The pass of each terrain the room already saved (room editor placement, else the drawn map.json)."""
    for path in (d / "05-map/placement.json", d / "map.json"):
        try:
            terrains = json.loads(path.read_text(encoding="utf-8")).get("terrains")
        except (OSError, ValueError, AttributeError):
            continue
        if isinstance(terrains, list):
            return {t["id"]: t["pass"] for t in terrains
                    if isinstance(t, dict) and isinstance(t.get("id"), str) and t.get("pass") in ("walk", "block", "platform", "hazard")}
    return {}


def default_review_settings(d, spec, data):
    s = spec["map"]
    styles = suggested_styles(s, data)
    links = chosen_links(d, spec, data)
    if s["view"] == "side":
        # Side rooms stand on the linked 땅 and see through its 하늘(빈 곳), as a confirmed relink does. A pass the room
        # already saved stays: the defaults are for a room's first layout draft.
        passes = {link[part]: passage for link in links for part, passage in (("upper", "block"), ("lower", "walk"))}
        given = {terrain["id"] for terrain in data["terrains"] if "pass" in terrain}
        saved = saved_passes(d)
        styles = [{**style, **({"pass": "walk", "hazard": True} if saved[style["id"]] == "hazard" else {"pass": saved[style["id"]]})} if style["id"] in saved
                  else {**style, "pass": passes[style["id"]]} if style["id"] in passes and style["id"] not in given
                  else style for style in styles]
    return {"styles": styles, "links": links}


def review(d):
    with locked(d, "map-decisions"):
        _, spec, _, st, decisions = status.load(d)
        rec = review_step(spec, st)
        retired = retire_confirmation(d, spec, st, decisions)
        if retired:
            status.save(d, st)
        data = table(d, spec)
        result = {"terrain": data["terrain"], "terrains": data["terrains"], "revision": revision(d, rec, data)}
        settings = data.get("terrainReviewSettings") or default_review_settings(d, spec, data)
        if data.get("classifiedTileset"):
            linked = (link[part] for link in settings["links"] for part in ("upper", "lower"))
            result["terrains"] = used_terrains(data, linked)
            ids = {tile["id"] for tile in result["terrains"]}
            settings = {**settings, "styles": [style for style in settings["styles"] if style["id"] in ids]}
        result["settings"] = settings
        if rec["state"] != "done" and not data.get("decision"):
            edits = {(c["x"], c["y"]) for c in data.get("edits", [])}
            if data.get("sideAmbiguous"):
                result["sideAmbiguous"] = True
                result["sideAlternative"] = painted(choose_side(data, "reverse"), data.get("edits", []))["terrain"]
                result["edits"] = data.get("edits", [])
            if data.get("sideWarning"):
                result["sideWarning"] = data["sideWarning"]
            if data.get("restored"):
                result["restored"] = [c for c in data["restored"] if (c["x"], c["y"]) not in edits]
            if data.get("decorations"):
                result["decorations"] = {color: [p for p in cells if tuple(p) not in edits]
                                         for color, cells in data["decorations"].items()}
        for key in ("designBackground", "designBox"):
            if key in data:
                result[key] = data[key]
        if "terrainRecovery" in rec:
            result["recovery"] = rec["terrainRecovery"]
        if retired:
            result["retired"] = True
        return result


def review_step(spec, st):
    if spec.get("kind") != "map":
        raise status.Stop("맵의 칸 색상표만 확인할 수 있습니다.")
    rec = st["steps"]["02-pixel"]
    if st["steps"]["01-design"]["state"] != "done" or rec["state"] not in ("needs_review", "done"):
        raise status.Stop("칸 색상표를 만든 뒤 확인하세요.")
    return rec


def pending_decisions(st, decisions):
    handled = {i for step in st["steps"].values() for i in step["handled"]}
    return sorted((dec for dec in decisions if dec["id"] not in handled), key=make_decisions.decision_number)


def linked_redo(confirm, redo):
    return redo["step"] == "05-map" and redo["kind"] == "redo" and (
        redo.get("afterTerrainConfirm") == confirm["id"] or (
            make_decisions.decision_number(redo) == make_decisions.decision_number(confirm) + 1
            and redo["at"] == confirm["at"] and (redo.get("reason") or "").startswith("칸 색상표에서 ")))


def confirmation_matches(d, spec, rec, dec, data, allow_new_paint=False):
    change = dec.get("terrainReview", {})
    expected = change.get("revision", "")
    palette = change.get("classification", data)["terrains"]
    if status.changed_inputs(d, rec) or not cells_valid(spec["map"], change.get("cells"), {t["id"] for t in palette}):
        return False
    current = revision(d, rec, data)
    if data.get("decision") == dec["id"]:
        return "classification" in change or "." not in expected or expected.split(".")[0] == current.split(".")[0]
    if "classification" in change:
        return expected == current
    if allow_new_paint and "." in expected:
        return expected.split(".")[0] == current.split(".")[0]
    return expected == (current if "." in expected else current.split(".")[1])


def retire_confirmation(d, spec, st, decisions, live_confirmation=None):
    rec = st["steps"].get("02-pixel")
    if rec is None:
        return []
    pending = pending_decisions(st, decisions)
    retired = []
    for dec in pending:
        if dec["step"] != "02-pixel" or dec["kind"] != "confirm":
            continue
        changed = status.changed_inputs(d, rec)
        if (not changed and rec["state"] in ("needs_review", "done") and (d / PIXEL).is_file()
                and confirmation_matches(d, spec, rec, dec, table(d, spec), dec["id"] == live_confirmation)):
            continue
        message = "칸 색상표나 입력이 바뀌어 저장한 확정을 처리할 수 없습니다. 복구한 칸을 확인하세요."
        change = dec.get("terrainReview", {})
        rec.update(message=message, terrainRecovery={"id": dec["id"], "cells": change.get("originalCells", change.get("cells", [])), "message": message})
        if changed:
            rec["checks"] = [c for c in rec["checks"] if c["id"] != "inputs"] + [
                {"id": "inputs", "ok": False, "detail": f"끝난 뒤 바뀐 입력: {', '.join(changed)}"}]
        rec["handled"].append(dec["id"])
        retired.append(dec["id"])
        for redo in pending:
            if linked_redo(dec, redo):
                st["steps"]["05-map"]["handled"].append(redo["id"])
                retired.append(redo["id"])
    return retired


def apply_confirmation(d, spec, st, dec):
    rec = review_step(spec, st)
    path = d / TERRAIN
    change = dec["terrainReview"]
    cells = change["cells"]
    choices = {key: change[key] for key in ("designBackground", "terrainReviewSettings") if key in change}
    classification = change.get("classification")
    initial = table(d, spec)
    if not confirmation_matches(d, spec, rec, dec, initial, allow_new_paint=True):
        raise status.Stop("칸 색상표나 입력이 바뀌었습니다. 다시 열어 확인하세요.")
    basis = revision(d, rec, initial).split(".")[0]

    def build(snapshot):
        data, (saved, conflicts) = snapshot
        if status.changed_inputs(d, rec) or revision(d, rec, data).split(".")[0] != basis:
            raise status.Stop("칸 색상표나 입력이 바뀌었습니다. 다시 열어 확인하세요.")
        if data.get("decision") == dec["id"]:
            return None, data.get("overwritten", 0)
        if classification is not None:
            if not confirmation_matches(d, spec, rec, dec, data):
                raise status.Stop("칸 색상표나 입력이 바뀌었습니다. 다시 열어 확인하세요.")
            count = classification["overwritten"]
            return {**data, **classification, **choices, "decision": dec["id"]}, count
        if "sideChoice" in change:
            data = choose_side(data, change["sideChoice"])
        edits, overwritten = merge_paint(saved, cells)
        if ("sideChoice" not in change and path.exists() and edits == data.get("edits", [])
                and all(data.get(k) == v for k, v in choices.items())
                and not any(data["terrain"][c["y"]][c["x"]] != c["terrain"] for c in cells)):
            return None, 0
        count = len(conflicts | overwritten)
        return {**painted(data, edits), **choices, "decision": dec["id"], "edits": edits, "overwritten": count}, count

    def read():
        data = table(d, spec)
        return data, colour_edits(d, spec, data["terrains"])

    overwritten = update_painted(d, path, read, build)
    if not any(o["file"] == TERRAIN for o in rec["outputs"]):
        rec["outputs"].append({"file": TERRAIN, "label": "지형 칸"})
    rec["endedAt"] = dec["at"]
    rec["terrainConfirmedAttempt"] = rec["attempt"]
    rec.pop("terrainRecovery", None)
    message = "두 재질로 다시 나눈 칸 색상표 확정됨" if classification is not None else "칸 색상표 확정됨"
    rec["message"] = " · ".join(filter(None, (message, overwrite_note(overwritten))))


def confirm(d, expected, cells, design_background=None, settings=None, reclassification=None, side_choice=None):
    """Called by the app. Journal both decisions before applying either of them."""
    if design_background is not None and type(design_background) is not bool:
        raise ValueError("디자인 배경 설정을 읽을 수 없습니다.")
    path = d / "decisions.json"
    with locked(d, "map-decisions"):
        _, spec, _, st, _ = status.load(d)
        rec = review_step(spec, st)
        if st["steps"]["05-map"]["state"] == "running":
            raise status.Stop("배치 작업이 끝난 뒤 칸 색상표를 다시 열어 확인하세요.")

        def read():
            return status.read_json(path) if path.exists() else {"version": 1, "char": spec["char"], "decisions": []}

        def journal(file):
            decisions = file["decisions"]
            retired = retire_confirmation(d, spec, st, decisions)
            if retired:
                status.save(d, st)
                raise status.Stop(rec["message"])
            if status.changed_inputs(d, rec) or any(not c["ok"] and c["id"] in ("fits", "palette", "alpha") for c in rec["checks"]):
                raise status.Stop("칸 색상표의 입력과 검사를 확인하고 다시 요청하세요.")
            pending = pending_decisions(st, decisions)
            if pending:
                saved = pending[0].get("terrainReview")
                if saved is None:
                    raise status.Stop("먼저 저장한 결정을 처리하세요.")
                if (cells and cells != saved["cells"]) or (reclassification is not None
                                                          and reclassification.get("token") != saved.get("classificationToken")):
                    raise status.Stop("앞서 저장한 확정이 남아 있습니다. 수정 되돌리기를 누른 뒤 확정해 복구하세요.")
                return None, pending[0]["id"]
            data = table(d, spec)
            current = revision(d, rec, data)
            s = spec["map"]
            if not isinstance(expected, str) or expected.split(".")[0] != current.split(".")[0]:
                raise status.Stop("칸 색상표가 바뀌었습니다. 다시 열어 확인하세요.")
            classification = None
            if reclassification is not None:
                original_cells = reclassification["cells"]
                if expected != current or not cells_valid(s, original_cells, {t["id"] for t in data["terrains"]}):
                    raise status.Stop("칸 색상표가 바뀌었습니다. 결과를 다시 비교하세요.")
                classification, link, token, overwritten = reclassified(d, spec, st, data, original_cells, reclassification["tileset"], side_choice)
                check_classification_token(reclassification["token"], token)
            edited = classification if classification is not None else data
            if not cells_valid(s, cells, {t["id"] for t in edited["terrains"]}):
                raise status.Stop("칸 색상표가 바뀌었습니다. 다시 열어 확인하세요.")
            if settings is not None:
                settings_change = review_settings(s, edited, settings)
                if expected != current and settings_change != data.get("terrainReviewSettings"):
                    raise status.Stop("지형 설정이 바뀌었습니다. 다시 열어 확인하세요.")
                from map import registered_materials, resources
                registered_materials(d, spec["map"], settings_change["styles"])
                names = [link["name"] for link in settings_change["links"]
                         if link["lower"] is None or link["name"] not in s["tilesets"]]
                if names:
                    _, sets, _, _ = resources(d, {**s, "tilesets": names, "props": []})
                    empty = {entry["name"] for entry in sets if entry["lowerEmpty"]}
                    for entry in settings_change["links"]:
                        if entry["lower"] is None and entry["name"] not in empty:
                            raise ValueError(f'{entry["name"]}: 아래 타일이 빈 곳일 때만 아래 지형 없이 연결할 수 있습니다.')
            else:
                settings_change = None
            if reclassification is not None:
                edits, _ = merge_paint(classification["edits"], cells)
                classification = {**painted(classification, cells), "edits": edits, "overwritten": overwritten}
                if settings_change is None:
                    previous = data.get("terrainReviewSettings", {"styles": [], "links": []})
                    settings_change = classification_settings(s, classification, link, previous)
            first = max(map(make_decisions.decision_number, decisions), default=0) + 1
            id = f"d{first}"
            at = status.now_iso()
            change = {"revision": current, "cells": cells}
            if data.get("sideAmbiguous") and not data.get("decision") and rec["state"] != "done":
                if side_choice not in ("first", "reverse"):
                    raise status.Stop("그림에서 땅으로 쓸 쪽을 고르세요.")
                change["sideChoice"] = side_choice
            if design_background is not None:
                change["designBackground"] = design_background
            if settings_change is not None:
                change["terrainReviewSettings"] = settings_change
            if classification is not None:
                change.update(classification=classification, classificationToken=token, originalCells=original_cells)
            new = [{"id": id, "step": "02-pixel", "kind": "confirm", "reason": None, "choice": None,
                    "at": at, "terrainReview": change}]
            count = sum(data["terrain"][c["y"]][c["x"]] != c["terrain"] for c in cells)
            background_changed = design_background is not None and data.get("designBackground") != design_background
            settings_changed = settings_change is not None and data.get("terrainReviewSettings") != settings_change
            if (count or background_changed or settings_changed or classification is not None) and st["steps"]["05-map"]["state"] in ("needs_review", "done", "failed"):
                new.append({"id": f"d{first + 1}", "step": "05-map", "kind": "redo", "choice": None,
                            "reason": "칸 색상표에서 두 재질로 다시 나눔" if classification is not None else f"칸 색상표에서 {count}칸 고침",
                            "at": at, "afterTerrainConfirm": id})
            return {**file, "decisions": [*decisions, *new]}, id

        decision = update_painted(d, path, read, journal)
    result = status.prepare(d, None, decision)
    saved = status.read_status(d)["steps"]["02-pixel"]
    if saved.get("terrainRecovery", {}).get("id") == decision:
        raise status.Stop(saved["terrainRecovery"]["message"])
    if decision not in saved["handled"]:
        raise status.Stop(result["stop"] or "칸 색상표 확정을 저장하지 못했습니다.")
    notices = [saved["message"]] if saved["message"] and "덮어쓴 " in saved["message"] else []
    notices.extend(note for note in result.get("notes", []) if "덮어쓴 " in note)
    if notices:
        result["notice"] = " · ".join(notices)
    return result

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("review", "confirm", "placement-edits", "reclassify"))
    parser.add_argument("asset", type=Path)
    args = parser.parse_args()
    try:
        if args.action == "review":
            result = review(args.asset)
        elif args.action == "placement-edits":
            _, spec, _, state, _ = status.load(args.asset)
            without_colour = not any((args.asset / file).exists() for file in (PIXEL, TERRAIN))
            layout, _ = placement(args.asset, spec, state["steps"].get("05-map", {}).get("inputs", {}),
                                  without_colour=without_colour)
            result = {key: layout[key] for key in ("terrainEdits", "terrainMigratedFrom", "terrainMigrationCount") if layout and key in layout}
        else:
            draft = json.load(sys.stdin)
            if args.action == "reclassify":
                result = preview_classification(args.asset, draft["revision"], draft["cells"], draft["tileset"],
                                                draft.get("token"), draft.get("settings"), draft.get("sideChoice"))
            else:
                result = confirm(args.asset, draft["revision"], draft["cells"], draft.get("designBackground"),
                                 draft.get("settings"), draft.get("reclassification"), draft.get("sideChoice"))
        print(json.dumps(result, ensure_ascii=False))
        return 0
    except (status.Stop, ValueError, OSError, KeyError, TypeError) as e:
        print(str(e), file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
