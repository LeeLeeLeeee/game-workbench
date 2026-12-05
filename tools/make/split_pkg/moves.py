"""Move visible cells on a copy of the current part maps."""
import shutil

import numpy as np

import rig2d
import status
from _common.image_ops import N8

from .flex_review import crumbs
from .geometry import on_canvas, read


def set_cell(part, x, y, symbol):
    """Extend the existing rows if necessary, leaving all other cells alone."""
    left, top = part["at"]
    rows = part["rows"]
    if y < top:
        rows[:0] = ["."] * (top - y)
        top = y
    if x < left:
        rows[:] = ["." * (left - x) + row for row in rows]
        left = x
    part["at"] = [left, top]
    dx, dy = x - left, y - top
    rows.extend(["."] * max(0, dy + 1 - len(rows)))
    row = rows[dy].ljust(dx + 1, ".")
    rows[dy] = row[:dx] + symbol + row[dx + 1:]


def cell(part, x, y):
    left, top = part["at"]
    rows = part["rows"]
    dx, dy = x - left, y - top
    if 0 <= dy < len(rows) and 0 <= dx < len(rows[dy]):
        return rows[dy][dx]
    return "."


def crumb_changes(maps, painted, x, y, target, erase_hidden):
    source = painted[-1]
    if erase_hidden:
        return {painted[-2]: "."} if source == target and len(painted) >= 2 else {}
    if source == target:
        return {}
    # Keep the visible colour on the target so hiding it also hides the crumb.
    return {**dict.fromkeys(painted, "."), target: cell(maps[source], x, y)}


def remember_hidden(move, changes, painted, x, y):
    for name in painted[:-1]:
        if changes.get(name) != ".":
            continue
        records = move.setdefault("clearHidden", [])
        record = next((entry for entry in records if entry["part"] == name), None)
        if record is None:
            record = {"part": name, "cells": []}
            records.append(record)
        record["cells"].append([x, y])


def extend_moves(rig, names, maps, original, lost_before, seen, touched, moves, near, line, cleared, extra=None):
    remaining = min(24, 4 * len(seen))
    current = rig2d.decode_parts(rig, maps)
    images = [on_canvas(current[name], rig["canvas"]) for name in names]
    lost = dict(zip(names, crumbs(images, line)))
    for _ in range(8):
        accepted = False
        for move, neighbors in zip(moves, near):
            target = move["part"]
            erase_hidden = move.get("eraseHidden")
            for y, x in np.argwhere(lost[target] & ~lost_before[target]).tolist():
                if (x, y) in seen or not lost[target][y, x]:
                    continue
                painted = [name for name, img in zip(names, images) if img[y, x, 3] > 0]
                if erase_hidden:
                    if len(painted) < 2 or painted[-1] != target:
                        continue
                    source = painted[-2]
                else:
                    if not painted or painted[-1] == target:
                        continue
                    source = painted[-1]
                if extra is not None:
                    if not any((x, y) in cells for cells in neighbors.values()):
                        continue
                    changes = crumb_changes(maps, painted, x, y, target, erase_hidden)
                else:
                    if (x, y) not in neighbors.get(source, ()):
                        continue
                    changes = {source: "."}
                before = rig["symbols"][cell(maps[target], x, y)]
                after = rig["symbols"][cell(maps[source], x, y)]
                overwrite = not erase_hidden and before not in (None, after)
                if not erase_hidden and extra is None:
                    if overwrite:
                        continue
                    changes[target] = cell(maps[source], x, y)
                trial = {name: {**maps[name], "rows": maps[name]["rows"].copy()} for name in changes}
                for name, symbol in changes.items():
                    set_cell(trial[name], x, y, symbol)
                decoded = rig2d.decode_parts(rig, {**maps, **trial})
                if any(not (decoded[name]["img"][..., 3] > 0).any() for name in trial):
                    continue
                if not np.array_equal(original, rig2d.compose(rig, decoded, rig2d.SETUP)[0]):
                    continue
                trial_images = [on_canvas(decoded[name], rig["canvas"]) for name in names]
                trial_lost = dict(zip(names, crumbs(trial_images, line)))
                if trial_lost[target][y, x] or any(trial_lost[part][cy, cx] for part, cx, cy in cleared):
                    continue
                remember_hidden(move, changes, painted, x, y)
                if extra is not None:
                    extra.append({
                        "cell": [x, y], "from": None if erase_hidden else source, "to": target,
                        "cleared": [name for name in painted[:-1] if changes.get(name) == "."],
                        "overwritten": {"before": before, "after": after} if overwrite else None,
                    })
                maps.update(trial)
                images, lost = trial_images, trial_lost
                touched.update(trial)
                seen.add((x, y))
                cleared.append((target, x, y))
                move["cells"].append([x, y])
                accepted = True
                remaining -= 1
                if not remaining:
                    return
        if not accepted:
            return


def stage_moves(out, staging, rig, parts, edits, moves, line, mode="selected"):
    names = [slot["part"] for slot in rig["slots"] if slot["part"]]
    w, h = rig["canvas"]
    images = [on_canvas(parts[name], rig["canvas"]) for name in names]
    lost = dict(zip(names, crumbs(images, line)))
    maps = {name: read(out / "parts" / f"{name}.json", None) for name in names}
    touched, seen, near = set(), set(), []
    if not isinstance(moves, list) or not moves:
        raise ValueError("옮길 칸을 골라 주세요.")
    applied = []
    for move in moves:
        if (not isinstance(move, dict) or not isinstance(move.get("part"), str) or move["part"] not in maps
                or not isinstance(move.get("cells"), list) or not move["cells"]
                or not (set(move) == {"part", "cells"} or
                        set(move) == {"part", "cells", "eraseHidden"} and move["eraseHidden"] is True)):
            raise ValueError("보낼 부위와 옮길 칸을 확인하세요.")
        move = {**move, "cells": move["cells"].copy()}
        applied.append(move)
        target = move["part"]
        neighbors = {}
        near.append(neighbors)
        for p in move["cells"]:
            if not isinstance(p, list) or len(p) != 2 or any(type(v) is not int for v in p):
                raise ValueError("옮길 칸의 위치를 확인하세요.")
            x, y = p
            if not (0 <= x < w and 0 <= y < h) or (x, y) in seen:
                raise ValueError("그림에서 보이는 칸을 한 번씩만 고르세요.")
            painted = [name for name, img in zip(names, images) if img[y, x, 3] > 0]
            if not painted:
                raise ValueError("그림에서 보이는 칸을 한 번씩만 고르세요.")
            seen.add((x, y))
            source = painted[-1]
            erase_hidden = move.get("eraseHidden")
            if erase_hidden and (source != target or len(painted) < 2 or not lost[target][y, x]):
                raise ValueError("선택한 칸은 가려진 부스러기가 아닙니다.")
            if not erase_hidden and source == target:
                raise ValueError("고른 칸이 이미 들어 있는 부위에는 보낼 수 없습니다.")
            # Only direct neighbours of a user edit in the same source part can follow it.
            edited_part = painted[-2] if erase_hidden else source
            neighbors.setdefault(edited_part, set()).update((x + dx, y + dy) for dy, dx in N8)
            if lost[target][y, x]:
                changes = crumb_changes(maps, painted, x, y, target, erase_hidden)
                remember_hidden(move, changes, painted, x, y)
                for name, value in changes.items():
                    set_cell(maps[name], x, y, value)
                touched.update(changes)
                continue
            symbol = cell(maps[source], x, y)
            previous = cell(maps[target], x, y)
            if rig["symbols"][previous] not in (None, rig["symbols"][symbol]):
                raise ValueError("보낼 부위에 다른 색의 가려진 칸이 있습니다. 그 칸을 빼고 다시 고르세요.")
            set_cell(maps[target], x, y, symbol)
            set_cell(maps[source], x, y, ".")
            touched.update((source, target))

    original = rig2d.compose(rig, parts, rig2d.SETUP)[0]
    cleared = []
    extend_moves(rig, names, maps, original, lost, seen, touched, applied, near, line, cleared)
    extra = []
    if mode in ("preview", "together"):
        extend_moves(rig, names, maps, original, lost, seen, touched, applied, near, line, cleared, extra)
    if mode == "preview":
        if not np.array_equal(original, rig2d.compose(rig, rig2d.decode_parts(rig, maps), rig2d.SETUP)[0]):
            raise ValueError("고친 뒤 합친 그림이 달라졌습니다. 원래 부위는 바꾸지 않았습니다.")
        return extra

    staging = staging.resolve()
    if staging == out.resolve() or out.resolve() in staging.parents:
        raise ValueError("검사용 폴더는 원래 부위 폴더 밖에 만들어야 합니다.")
    staging.mkdir()
    shutil.copytree(out / "parts", staging / "parts")
    for name in touched:
        status.write_json_atomic(staging / "parts" / f"{name}.json", maps[name])
    saved_edits = [*edits, *applied]
    status.write_json_atomic(staging / "edits.json", saved_edits)
    status.write_json_atomic(staging / "rig.json", {**rig, "edits": saved_edits})
    cut = rig2d.load(staging)
    if not np.array_equal(original, rig2d.compose(*cut, rig2d.SETUP)[0]):
        raise ValueError("고친 뒤 합친 그림이 달라졌습니다. 원래 부위는 바꾸지 않았습니다.")
    return cut
