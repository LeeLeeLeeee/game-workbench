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
from map_geometry import apply_fix, asset_name, classify, rgb, terrain_label, valid_layout

PIXEL = "02-pixel/pixel.png"
TERRAIN = "02-pixel/terrain.json"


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


def classified(d, spec, terrains=None, image=None, tile_hashes=None):
    if terrains is None:
        from map import palette_terrains, resources
        terrains = resources(d, {**spec["map"], "props": []}, tile_hashes=tile_hashes)[0] or palette_terrains(spec)
    if image is None:
        image = Image.open(d / PIXEL).convert("RGBA")
    if image.size != tuple(spec["map"]["size"]) or image.getextrema()[3] != (255, 255):
        raise ValueError("색상표는 타일 한 칸당 픽셀 하나이며 빈 칸 없이 채워야 합니다.")
    return {"version": 1, "terrains": terrains, "terrain": classify(image, terrains)}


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
    ids = {t["id"] for t in (terrains if terrains is not None else palette)}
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
        if "terrainEdits" not in layout:
            if inherited and inherited == layout_fingerprint(layout):
                continue
            if not valid_layout(spec["map"], {"terrain": layout.get("terrain"), "props": []}, ids):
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
        if not cells_valid(spec["map"], cells, ids):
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
            or ("material" in entry and not asset_name(entry["material"])) for entry in styles)
            or len({entry["id"] for entry in styles}) != len(styles)):
        raise ValueError("지형 이름이나 통행을 읽을 수 없습니다.")
    if (not isinstance(links, list) or any(
            not isinstance(entry, dict) or not isinstance(entry.get("name"), str)
            or not re.fullmatch(r"[a-z][a-z0-9_]{1,31}", entry["name"])
            or any(not isinstance(entry.get(part), str) or entry[part] not in ids for part in ("upper", "lower"))
            or entry["upper"] == entry["lower"] for entry in links)
            or len({entry["name"] for entry in links}) != len(links)):
        raise ValueError("지형의 타일셋 연결을 읽을 수 없습니다.")
    return {"styles": sorted(styles, key=lambda entry: entry["id"]), "links": sorted(links, key=lambda entry: entry["name"])}


def review(d):
    with locked(d, "map-decisions"):
        _, spec, _, st, decisions = status.load(d)
        rec = review_step(spec, st)
        retired = retire_confirmation(d, spec, st, decisions)
        if retired:
            status.save(d, st)
        data = table(d, spec)
        result = {"terrain": data["terrain"], "terrains": data["terrains"], "revision": revision(d, rec, data)}
        result["settings"] = data.get("terrainReviewSettings", {"styles": suggested_styles(spec["map"], data), "links": []})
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
    if status.changed_inputs(d, rec) or not cells_valid(spec["map"], change.get("cells"), {t["id"] for t in data["terrains"]}):
        return False
    current = revision(d, rec, data)
    if data.get("decision") == dec["id"]:
        return "." not in expected or expected.split(".")[0] == current.split(".")[0]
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
        rec.update(message=message, terrainRecovery={"id": dec["id"], "cells": dec.get("terrainReview", {}).get("cells", []), "message": message})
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
        edits, overwritten = merge_paint(saved, cells)
        if (path.exists() and edits == data.get("edits", [])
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
    rec["message"] = " · ".join(filter(None, ("칸 색상표 확정됨", overwrite_note(overwritten))))


def confirm(d, expected, cells, design_background=None, settings=None):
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
                if cells and cells != saved["cells"]:
                    raise status.Stop("앞서 저장한 확정이 남아 있습니다. 수정 되돌리기를 누른 뒤 확정해 복구하세요.")
                return None, pending[0]["id"]
            data = table(d, spec)
            current = revision(d, rec, data)
            if not isinstance(expected, str) or expected.split(".")[0] != current.split(".")[0] or not cells_valid(spec["map"], cells, {t["id"] for t in data["terrains"]}):
                raise status.Stop("칸 색상표가 바뀌었습니다. 다시 열어 확인하세요.")
            if settings is not None:
                settings_change = review_settings(spec["map"], data, settings)
                if expected != current and settings_change != data.get("terrainReviewSettings"):
                    raise status.Stop("지형 설정이 바뀌었습니다. 다시 열어 확인하세요.")
                from map import registered_materials, resources
                registered_materials(d, spec["map"], settings_change["styles"])
                names = [link["name"] for link in settings_change["links"] if link["name"] not in spec["map"]["tilesets"]]
                if names:
                    resources(d, {**spec["map"], "tilesets": names, "props": []})
            else:
                settings_change = None
            first = max(map(make_decisions.decision_number, decisions), default=0) + 1
            id = f"d{first}"
            at = status.now_iso()
            change = {"revision": current, "cells": cells}
            if design_background is not None:
                change["designBackground"] = design_background
            if settings_change is not None:
                change["terrainReviewSettings"] = settings_change
            new = [{"id": id, "step": "02-pixel", "kind": "confirm", "reason": None, "choice": None,
                    "at": at, "terrainReview": change}]
            count = sum(data["terrain"][c["y"]][c["x"]] != c["terrain"] for c in cells)
            background_changed = design_background is not None and data.get("designBackground") != design_background
            settings_changed = settings_change is not None and data.get("terrainReviewSettings") != settings_change
            if (count or background_changed or settings_changed) and st["steps"]["05-map"]["state"] in ("needs_review", "done", "failed"):
                new.append({"id": f"d{first + 1}", "step": "05-map", "kind": "redo", "choice": None,
                            "reason": f"칸 색상표에서 {count}칸 고침", "at": at, "afterTerrainConfirm": id})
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
    parser.add_argument("action", choices=("review", "confirm", "placement-edits"))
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
            result = confirm(args.asset, draft["revision"], draft["cells"], draft.get("designBackground"), draft.get("settings"))
        print(json.dumps(result, ensure_ascii=False))
        return 0
    except (status.Stop, ValueError, OSError, KeyError, TypeError) as e:
        print(str(e), file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
