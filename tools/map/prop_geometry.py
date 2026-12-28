"""The settings and canvas-edge coordinates of a finished prop a room uses."""
import json
from math import ceil
from pathlib import Path

LIGHT_RULES = json.loads((Path(__file__).resolve().parents[2] / "app/src/shared/maker/roomLightRules.json").read_text(encoding="utf-8"))


MAX_FOOTPRINT = 32


def placed_footprint(placement, size):
    return size[::-1] if placement.get("swapFootprint") is True else size


def valid_footprint(footprint):
    return (isinstance(footprint, list) and len(footprint) == 2
            and all(type(v) is int and 1 <= v <= MAX_FOOTPRINT for v in footprint))


def valid_settings(prop):
    if not isinstance(prop, dict):
        return False
    footprint = prop.get("footprint")
    return (valid_footprint(footprint)
            and type(prop.get("tileSize")) is int and 8 <= prop["tileSize"] <= 64
            and type(prop.get("heightAllowance")) is int and 0 <= prop["heightAllowance"] <= 8
            and type(prop.get("shadow")) is bool
            and ("exitFrame" not in prop or (prop["exitFrame"] is True and footprint == [1, 1]))
            and ("view" not in prop or prop["view"] in ("side", "top-down", "quarter"))
            and ("light" not in prop or valid_light_settings(prop["light"])))


def valid_light_settings(light):
    return (isinstance(light, dict) and set(light) == {"color", "range"}
            and isinstance(light["color"], str) and light["color"] in LIGHT_RULES["lightColors"]
            and isinstance(light["range"], str) and light["range"] in LIGHT_RULES["lightRanges"])


def canvas(prop):
    w, h = prop["footprint"]
    tile = prop["tileSize"]
    if prop.get("view") == "quarter":
        return ceil((w + h) * tile / 2), ceil((w + h) * tile / 4 + prop["heightAllowance"] * tile)
    return w * tile, (h + prop["heightAllowance"]) * tile


def valid_anchor(prop, point):
    w, h = canvas(prop)
    return (isinstance(point, (list, tuple)) and len(point) == 2 and all(type(v) is int for v in point)
            and 0 <= point[0] <= w and 0 <= point[1] <= h)


def valid_collision(prop, box):
    w, h = canvas(prop)
    return (isinstance(box, dict) and set(box) == {"x", "y", "width", "height"}
            and all(type(v) is int for v in box.values()) and box["width"] >= 1 and box["height"] >= 1
            and box["x"] >= 0 and box["y"] >= prop["heightAllowance"] * prop["tileSize"]
            and box["x"] + box["width"] <= w and box["y"] + box["height"] <= h)


def valid_placement(prop, anchor, collision):
    return valid_anchor(prop, anchor) and valid_collision(prop, collision)
