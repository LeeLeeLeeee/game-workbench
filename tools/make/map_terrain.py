"""Map colour-table review and the sparse edits layered over it by the layout step."""
import argparse
import hashlib
import json
import sys
from pathlib import Path

from PIL import Image

import status
from map_geometry import apply_fix, classify, valid_layout

PIXEL = "02-pixel/pixel.png"
TERRAIN = "02-pixel/terrain.json"


def classified(d, spec, terrains=None, image=None):
    if terrains is None:
        from map import palette_terrains, resources
        terrains = resources(d, {**spec["map"], "props": []})[0] or palette_terrains(spec)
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
    data = status.read_json(path)
    palette = data.get("terrains")
    if not isinstance(palette, list) or not palette or any(
            not isinstance(t, dict) or not all(isinstance(t.get(k), str) for k in ("id", "name", "color")) for t in palette):
        raise ValueError("칸 색상표의 지형 목록을 읽을 수 없습니다.")
    ids = {t["id"] for t in (terrains if terrains is not None else palette)}
    if not valid_layout(spec["map"], {"terrain": data.get("terrain"), "props": []}, ids):
        raise ValueError("칸 색상표의 지형 칸을 읽을 수 없습니다.")
    return data


def painted(data, cells):
    return apply_fix(data, {"terrain": cells, "props": []})


def merge_cells(previous, cells):
    return list({(c["x"], c["y"]): c for c in [*previous, *cells]}.values())


def differences(terrain, base):
    return [{"x": x, "y": y, "terrain": cell}
            for y, row in enumerate(terrain) for x, cell in enumerate(row) if cell != base[y][x]]


def migrate(d, spec, layout, inputs, base=None):
    if "terrainEdits" in layout:
        return layout
    if base is None:
        base = table(d, spec)
    from map import resources
    terrains, _, _, tile_inputs = resources(d, {**spec["map"], "props": []})
    required = [PIXEL, *tile_inputs]
    same = all(f in inputs and (d / f).is_file() and status.sha256(d / f) == inputs[f] for f in required)
    old = classified(d, spec, terrains or base["terrains"])["terrain"] if same else base["terrain"]
    edits = differences(layout["terrain"], old)
    result = {**layout, "terrainEdits": edits}
    if not same:
        result["terrainMigrationCount"] = len(edits)
    return result


def migration_note(layout):
    count = layout.get("terrainMigrationCount")
    return f"옛 배치에서 지킨 지형 {count}칸" if type(count) is int else None


def revision(d, rec, data):
    content = json.dumps([rec["attempt"], status.sha256(d / PIXEL), data], sort_keys=True)
    return hashlib.sha256(content.encode()).hexdigest()


def review(d):
    _, spec, _, st, _ = status.load(d)
    rec = review_step(spec, st)
    data = table(d, spec)
    return {"terrain": data["terrain"], "terrains": data["terrains"], "revision": revision(d, rec, data)}


def review_step(spec, st):
    if spec.get("kind") != "map":
        raise status.Stop("맵의 칸 색상표만 확인할 수 있습니다.")
    rec = st["steps"]["02-pixel"]
    if st["steps"]["01-design"]["state"] != "done" or rec["state"] not in ("needs_review", "done"):
        raise status.Stop("칸 색상표를 만든 뒤 확인하세요.")
    return rec


def apply_confirmation(d, spec, st, dec):
    rec = review_step(spec, st)
    if status.changed_inputs(d, rec):
        raise status.Stop("디자인이 바뀌었습니다. 칸 색상표를 다시 요청하세요.")
    data = table(d, spec)
    if data.get("decision") != dec["id"]:
        change = dec.get("terrainReview", {})
        cells = change.get("cells")
        if revision(d, rec, data) != change.get("revision") or not cells_valid(spec["map"], cells, {t["id"] for t in data["terrains"]}):
            raise status.Stop("칸 색상표가 바뀌었습니다. 다시 열어 확인하세요.")
        data = painted(data, cells)
        data.update(decision=dec["id"], edits=merge_cells(data.get("edits", []), cells))
        status.write_json_atomic(d / TERRAIN, data)
    if not any(o["file"] == TERRAIN for o in rec["outputs"]):
        rec["outputs"].append({"file": TERRAIN, "label": "지형 칸"})
    rec["endedAt"] = dec["at"]
    rec["message"] = "칸 색상표 확정됨"


def confirm(d, expected, cells):
    """Called by the app. Journal both decisions before applying either of them."""
    _, spec, _, st, decisions = status.load(d)
    rec = review_step(spec, st)
    if st["steps"]["05-map"]["state"] == "running":
        raise status.Stop("배치 작업이 끝난 뒤 칸 색상표를 다시 열어 확인하세요.")
    if status.changed_inputs(d, rec) or any(not c["ok"] and c["id"] in ("fits", "palette", "alpha") for c in rec["checks"]):
        raise status.Stop("칸 색상표의 입력과 검사를 확인하고 다시 요청하세요.")
    handled = {i for step in st["steps"].values() for i in step["handled"]}
    pending = [dec for dec in decisions if dec["id"] not in handled]
    if pending:
        saved = pending[0].get("terrainReview")
        if saved is None:
            raise status.Stop("먼저 저장한 결정을 처리하세요.")
        if cells and cells != saved["cells"]:
            raise status.Stop("앞서 저장한 확정이 남아 있습니다. 수정 되돌리기를 누른 뒤 확정해 복구하세요.")
    else:
        data = table(d, spec)
        if revision(d, rec, data) != expected or not cells_valid(spec["map"], cells, {t["id"] for t in data["terrains"]}):
            raise status.Stop("칸 색상표가 바뀌었습니다. 다시 열어 확인하세요.")
        first = max(map(status.decision_number, decisions), default=0) + 1
        at = status.now_iso()
        decisions.append({"id": f"d{first}", "step": "02-pixel", "kind": "confirm", "reason": None, "choice": None,
                          "at": at, "terrainReview": {"revision": expected, "cells": cells}})
        if st["steps"]["05-map"]["state"] in ("needs_review", "done", "failed"):
            count = sum(data["terrain"][c["y"]][c["x"]] != c["terrain"] for c in cells)
            decisions.append({"id": f"d{first + 1}", "step": "05-map", "kind": "redo", "choice": None,
                              "reason": f"칸 색상표에서 {count}칸 고침", "at": at})
        status.write_json_atomic(d / "decisions.json", {"version": 1, "char": spec["char"], "decisions": decisions})
    result = status.prepare(d)
    if not result["handled"]:
        raise status.Stop(result["stop"] or "칸 색상표 확정을 저장하지 못했습니다.")
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("review", "confirm"))
    parser.add_argument("asset", type=Path)
    args = parser.parse_args()
    try:
        if args.action == "review":
            result = review(args.asset)
        else:
            draft = json.load(sys.stdin)
            result = confirm(args.asset, draft["revision"], draft["cells"])
        print(json.dumps(result, ensure_ascii=False))
        return 0
    except (status.Stop, ValueError, OSError, KeyError, TypeError) as e:
        print(str(e), file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
