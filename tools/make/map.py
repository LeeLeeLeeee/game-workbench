"""05-map: a picture and a draft tile/prop layout for the user to place in Godot.

  python3 tools/make/map.py <asset_dir> [--prop NAME X Y]... [--no-props] [--terrain X Y TERRAIN]...

The agent reads the concept and supplies prop positions. No semantic image recognition or engine import.
Without flags the working layout is kept. Prop flags replace its prop list; terrain flags change cells.
"""
import argparse
import hashlib
import io
import json
import sys
from collections import Counter
from pathlib import Path

from PIL import Image

import status
from map_geometry import pass_rows, representative, render_ground, render_preview, valid_layout
from map_terrain import backup_placement_file, merge_cells, merge_paint, migration_note, overwrite_note, painted, placement, placement_sources, table, update_painted
from prop_geometry import valid_fix as valid_prop_fix, valid_settings as valid_prop_settings
from shadow import game_palette
from tileset_geometry import RULES, entries as tile_entries, material_id, tile_size, valid_settings as valid_tileset_settings

STEP = "05-map"


def read_layout(path, label="배치 파일"):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        raise ValueError(f"{label}을 읽을 수 없습니다. 앱에서 배치 초안을 다시 요청하세요.") from None


def resources(d, s, *, tile_hashes=None):
    terrains, sets, props, inputs = {}, [], {}, []
    def read(name, file):
        path = d.parent / name / file
        inputs.append(str(Path("..") / name / file))
        if not path.is_file():
            raise ValueError(f"{name}이 없어 이 맵을 이어 만들 수 없습니다. 같은 이름으로 다시 만들어 완성하거나 새 맵을 만드세요.")
        return path
    def tile_image(name, file):
        path = read(name, file)
        if tile_hashes is None:
            return Image.open(path).convert("RGBA")
        data = path.read_bytes()
        tile_hashes[inputs[-1]] = hashlib.sha256(data).hexdigest()
        return Image.open(io.BytesIO(data)).convert("RGBA")

    def approved(name, kind):
        spec = read_layout(read(name, "spec.json"), name)
        state = read_layout(read(name, "status.json"), name)
        step = state.get("steps", {}).get(f"05-{kind}") if isinstance(state, dict) and isinstance(state.get("steps"), dict) else None
        if not isinstance(spec, dict) or spec.get("kind") != kind or not isinstance(step, dict) or step.get("state") != "done":
            raise ValueError(f"{name}을 다시 완성한 뒤 다시 요청하세요.")
        return spec
    for name in s["tilesets"]:
        spec = approved(name, "tileset")
        ts = spec.get("tileset")
        if not valid_tileset_settings(ts) or ts["tileSize"] != s["tileSize"] or ts["view"] != s["view"]:
            raise ValueError(f"{name}: 맵과 타일 크기·시점이 다릅니다.")
        meta = read_layout(read(name, "tileset.json"), name)
        if not isinstance(meta, dict):
            raise ValueError(f"{name}: 타일 구성을 읽을 수 없습니다.")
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
        tiles = {mask: atlas.crop((i % 8 * w, i // 8 * h, (i % 8 + 1) * w, (i // 8 + 1) * h)) for i, mask in enumerate(masks)}
        lower = tile_image(name, "lower.png") if ts["layout"] == 47 else tiles[0]
        if lower.size != (w, h):
            raise ValueError(f"{name}: 바탕 타일 크기가 다릅니다.")
        ids = {}
        for part, image in (("upper", tiles[masks[-1]]), ("lower", lower)):
            choice = ts[part]
            id = material_id(choice)
            label = choice["name"] if choice["source"] == "asset" else choice["description"].strip()
            if not label:
                raise ValueError(f"{name}: 재질 설명이 비어 있습니다.")
            # Use the finished tileset's pure material tile: later material edits cannot silently change its colours.
            terrains.setdefault(id, {"id": id, "name": label, "color": representative(image)})
            ids[part] = id
        if ids["upper"] == ids["lower"]:
            raise ValueError(f"{name}: 서로 다른 두 재질이 필요합니다.")
        if "materials" in meta and meta["materials"] != ids:
            raise ValueError(f"{name}: 타일셋의 재질 연결을 다시 확인하세요.")
        sets.append({"name": name, **ids, "layout": ts["layout"], "tiles": tiles, "lowerImage": lower})
    for name in s["props"]:
        spec = approved(name, "prop")
        prop = spec.get("prop")
        meta = read_layout(read(name, "prop.json"), name)
        if (not isinstance(meta, dict) or not valid_prop_settings(prop) or prop["tileSize"] != s["tileSize"] or prop.get("view", "side") != s["view"]
                or meta.get("tileSize") != prop["tileSize"] or meta.get("footprint") != prop["footprint"]
                or not valid_prop_fix(prop, {"anchor": meta.get("anchor"), "collision": meta.get("collision")})):
            raise ValueError(f"{name}: 프롭의 크기·시점·기준점을 다시 확인하세요.")
        image = Image.open(read(name, f"{name}.png")).convert("RGBA")
        from prop_geometry import canvas
        if image.size != tuple(canvas(prop)):
            raise ValueError(f"{name}: 프롭 그림 크기가 다릅니다.")
        props[name] = {"image": image, "anchor": meta["anchor"], "footprint": meta["footprint"]}
    return list(terrains.values()), sets, props, inputs


def palette_terrains(spec):
    return [{"id": f"color:{c.lower()}", "name": f"색 {i + 1}", "color": c.lower()}
            for i, c in enumerate(dict.fromkeys(spec["criteria"]["palette"]["colors"]))]


def registered_props(d, s, paths, maker_props):
    extra = {p["name"] for p in paths} - maker_props.keys()
    if not extra:
        return maker_props
    game = d.resolve().parents[2]
    settings_path = game / ".workbench/settings.json"
    settings = status.read_json(settings_path) if settings_path.exists() else {}
    registered = (game / settings.get("characterDir", "assets/characters")).resolve()
    registered.relative_to(game)
    result = maker_props.copy()
    for name in sorted(extra):
        folder = (registered / name).resolve()
        folder.relative_to(registered)
        meta_file = (folder / "prop.json").resolve()
        image_file = (folder / f"{name}.png").resolve()
        for path in (meta_file, image_file):
            path.relative_to(folder)
        meta = read_layout(meta_file, name)
        if not isinstance(meta, dict):
            raise ValueError(f"{name}: 등록한 프롭 정보를 읽을 수 없습니다.")
        footprint, anchor = meta.get("footprint"), meta.get("anchor")
        if (not isinstance(footprint, list) or len(footprint) != 2 or any(type(n) is not int or not 1 <= n <= 8 for n in footprint)
                or not isinstance(anchor, list) or len(anchor) != 2 or any(type(n) is not int for n in anchor)
                or meta.get("tileSize") != s["tileSize"]):
            raise ValueError(f"{name}: 등록한 프롭의 타일 크기·기준점을 다시 확인하세요.")
        result[name] = {"image": Image.open(image_file).convert("RGBA"), "anchor": anchor, "footprint": footprint}
    return result


def arguments(s, placements, no_props, cells, terrains, has_layout):
    if placements is not None and no_props:
        raise ValueError("--prop과 --no-props 중 하나만 쓰세요.")
    if not has_layout and placements is None and not no_props:
        raise ValueError("첫 배치에는 --prop 이름 X Y 또는 --no-props가 필요합니다.")
    if placements is not None and len(placements) > 1024:
        raise ValueError("프롭은 0–1024개까지 놓을 수 있습니다.")
    def point(x, y, label):
        w, h = s["size"]
        try:
            x = int(x) if isinstance(x, str) else x
            y = int(y) if isinstance(y, str) else y
        except ValueError:
            pass
        if type(x) is not int or type(y) is not int or not (0 <= x < w and 0 <= y < h):
            raise ValueError(f"{label} ({x}, {y}): X는 0–{w - 1}, Y는 0–{h - 1}의 정수 칸이어야 합니다.")
        return x, y
    parsed = [] if placements is not None else None
    for p in placements or []:
        if p["name"] not in s["props"]:
            raise ValueError(f"프롭 '{p['name']}': 쓸 수 있는 이름은 {', '.join(s['props']) or '없음'}입니다.")
        x, y = point(p["x"], p["y"], p["name"])
        parsed.append({"name": p["name"], "x": x, "y": y})
    resolved = []
    for x, y, name in cells or []:
        x, y = point(x, y, f"지형 {name}")
        terrain = next((t for t in terrains if t["id"] == name), None) or next((t for t in terrains if t["name"] == name), None)
        if terrain is None:
            allowed = ', '.join(f"{t['name']} ({t['id']})" for t in terrains)
            raise ValueError(f"칸 ({x}, {y})의 지형 '{name}': 쓸 수 있는 지형은 {allowed}입니다.")
        resolved.append((x, y, terrain["id"]))
    return parsed, resolved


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


def run(d, placements=None, no_props=False, cells=None):
    d = Path(d)
    _, spec, _, _, _ = status.load(d)
    s = spec["map"]
    working = d / STEP / "placement.json"
    resource_error = None
    try:
        terrains, sets, props, inputs = resources(d, s)
    except (ValueError, OSError) as e:
        resource_error = str(e) if isinstance(e, ValueError) else "고른 에셋의 그림을 읽을 수 없습니다. 다시 완성한 뒤 다시 요청하세요."
        terrains, sets, props, inputs = [], [], {}, []
    terrains = terrains or palette_terrains(spec)
    try:
        placements, changes = arguments(s, placements, no_props, cells, terrains, bool(placement_sources(d)))
    except ValueError as e:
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
    status.start(d, STEP)
    try:
        result_path = d / "map.json"
        result_record = d / ".map-output.json"

        def result_bytes():
            try:
                return result_path.read_bytes()
            except FileNotFoundError:
                return None

        initial_result = result_bytes()
        if result_record.exists():
            last_output = status.read_json(result_record)["sha256"]
        elif any(working.parent.glob("_attempt-*/output-changed-*/map.json")):
            last_output = None
        else:
            last_output = hashlib.sha256(initial_result).hexdigest() if initial_result is not None else None

        def stop_for_result(current_result, message):
            if not result_record.exists():
                status.write_json_atomic(result_record, {"version": 1, "sha256": last_output})
            if current_result is not None:
                try:
                    backup = backup_placement_file(d, record["attempt"], result_path, current_result, "output-changed")
                    message += f" 원본 보관 위치 {backup}"
                except OSError:
                    message += " 원본을 보관 위치에 복사할 수 없었습니다."
            raise status.Stop(message)

        if initial_result is not None and hashlib.sha256(initial_result).hexdigest() != last_output:
            stop_for_result(initial_result, "마지막으로 저장한 결과와 map.json이 달라 덮지 않았습니다. 현재 파일을 옮기거나 마지막 결과를 복원한 뒤 다시 요청하세요.")
        if resource_error:
            raise ValueError(resource_error)

        def check_result():
            current_result = result_bytes()
            if current_result != initial_result:
                stop_for_result(current_result, "만드는 동안 map.json이 바뀌어 덮지 않았습니다. 바꾼 칸은 05 화면에서 칠해 주세요.")

        def read():
            check_result()
            base = table(d, spec, terrains)
            base = painted(base, base.get("edits", []))
            return base, placement(d, spec, record.get("inputs", {}), base)

        def save_work(path, data):
            work_output, output = data
            check_result()
            result = status.write_json_atomic(result_path, output)
            status.write_json_atomic(result_record, {"version": 1, "sha256": hashlib.sha256(result).hexdigest()})
            status.write_json_atomic(path, work_output)

        def build(snapshot):
            base, (previous, conflicts) = snapshot
            layout = previous if previous is not None else {"terrain": base["terrain"], "props": [], "terrainEdits": []}
            saved = layout["terrainEdits"]
            layout = {**layout, "terrain": painted(base, saved)["terrain"]}
            problem = layout_problem(s, layout, terrains)
            if problem and placements is None and not no_props:
                raise ValueError(problem)
            if problem:
                layout["props"] = []
            old = Counter((p["name"], p["x"], p["y"]) for p in layout["props"])
            legacy = layout.get("version") == 1
            if placements is not None or no_props:
                layout["props"] = placements or []
            if legacy:
                layout["props"] = [{**p, "pass": "walk"} for p in layout["props"]]
            edits = merge_cells([], [{"x": x, "y": y, "terrain": terrain} for x, y, terrain in changes])
            merged, overwritten = merge_paint(saved, edits)
            count = sum(layout["terrain"][c["y"]][c["x"]] != c["terrain"] for c in edits)
            layout = painted(layout, edits)
            new = Counter((p["name"], p["x"], p["y"]) for p in layout["props"])
            summary = f"프롭 추가 {sum((new - old).values())}개 · 제거 {sum((old - new).values())}개 · 유지 {sum((new & old).values())}개 · 바꾼 칸 {count}개"
            old_terrains = {t["id"]: t for t in layout.get("terrains", [])} if layout.get("version") == 2 else {}
            layers = [t.copy() for t in terrains]
            for terrain in layers:
                previous = old_terrains.get(terrain["id"], {})
                terrain["pass"] = previous.get("pass", "walk")
                if "draw" in previous:
                    terrain["draw"] = previous["draw"]
            ground, missing, junctions = render_ground(s, layout["terrain"], layers, sets)
            placed_props = registered_props(d, s, layout["props"], props)
            palette = ()
            if s["view"] == "quarter":
                palette = [color.lower() for color in spec["criteria"]["palette"]["colors"]] or game_palette(d.resolve().parents[2])
            preview, geometry = render_preview(s, ground, layout["props"], placed_props, palette)
            output = {"version": 2, "size": s["size"], "tileSize": s["tileSize"], "view": s["view"],
                      "terrain": layout["terrain"], "props": layout["props"], "terrains": layers,
                      "missingTilesets": missing, "junctions": junctions, "preview": geometry,
                      "tilesets": [{k: ts[k] for k in ("name", "upper", "lower")} for ts in sets],
                      "wallSets": layout.get("wallSets", []), "exits": layout.get("exits", []), "actors": layout.get("actors", []),
                      "feet": layout.get("feet", {}), "passEdits": layout.get("passEdits", []), "seed": layout.get("seed", 1),
                      "walls": layout.get("walls", [[None for _ in row] for row in layout["terrain"]]),
                      "wallPieces": layout.get("wallPieces", [[-1 for _ in row] for row in layout["terrain"]]),
                      "ground": {"file": "map-ground.png", "size": list(ground.size)}}
            if palette:
                output["shadowPalette"] = palette
            output["pass"] = pass_rows(output, {name: prop["footprint"] for name, prop in placed_props.items()})
            work_output = {**output, "terrainEdits": merged}
            if "terrainMigratedFrom" in layout:
                work_output["terrainMigratedFrom"] = layout["terrainMigratedFrom"]
            if legacy or layout.get("passCheck") == "needed":
                work_output["passCheck"] = "needed"
            return (work_output, output), (ground, preview, missing, junctions, summary, layout, len(conflicts | overwritten))

        working.parent.mkdir(exist_ok=True)
        ground, preview, missing, junctions, summary, layout, overwritten = update_painted(
            d, working, read, build, save_work)
        ground.save(d / "map-ground.png")
        preview.save(d / "map-preview.png")
        checks = [{"id": id, "ok": True, "detail": detail} for id, detail in (
            ("fits", f"{s['size'][0]}×{s['size'][1]}칸 · 한 칸 {s['tileSize']}px"),
            ("terrain", f"재질 {len(terrains)}종 · 모든 지형 칸 확인"), ("props", f"프롭 {len(layout['props'])}개 · 위치 확인"),
            ("resources", "고른 완성 에셋의 크기·시점·그림 확인"), ("preview", f"이어 줄 타일셋 없음 {len(missing)}쌍 · 세 재질 이상 만나는 곳 {junctions}곳은 색 블록" if sets else "타일셋 없이 색 블록으로 그립니다."))]
        status.finish(d, STEP, "needs_review", outputs=[{"file": "map.json", "label": "Godot용 배치 초안"},
                      {"file": "map-ground.png", "label": "바닥 그림"}, {"file": "map-preview.png", "label": "배치 미리보기"}],
                      checks=checks, message=" · ".join(filter(None, (summary, migration_note(layout), prior_note, overwrite_note(overwritten)))) + ". 컨셉과 배치 초안을 확인하세요. Godot에서 실제 배치는 직접 합니다.", extra_inputs=inputs)
        print(" · ".join(filter(None, (summary, prior_note, overwrite_note(overwritten)))))
        return 0
    except (ValueError, OSError, KeyError, TypeError, status.Stop) as e:
        message = str(e) if isinstance(e, (ValueError, status.Stop)) and not isinstance(e, json.JSONDecodeError) else "배치에 필요한 자료를 읽을 수 없습니다. 고른 에셋을 다시 완성한 뒤 다시 요청하세요."
        status.finish(d, STEP, "failed", checks=[{"id": "layout", "ok": False, "detail": message}], message=message)
        return 1


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("asset_dir", type=Path)
    ap.add_argument("--prop", nargs=3, action="append", metavar=("NAME", "X", "Y"))
    ap.add_argument("--no-props", action="store_true")
    ap.add_argument("--terrain", nargs=3, action="append", metavar=("X", "Y", "TERRAIN"))
    a = ap.parse_args()
    if a.no_props and a.prop:
        ap.error("--prop과 --no-props 중 하나만 쓰세요.")
    placements = [{"name": name, "x": x, "y": y} for name, x, y in a.prop] if a.prop else None
    cells = [(x, y, terrain) for x, y, terrain in a.terrain] if a.terrain else None
    return run(a.asset_dir, placements, a.no_props, cells)


if __name__ == "__main__":
    sys.exit(main())
