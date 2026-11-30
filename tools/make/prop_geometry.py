"""Prop settings and canvas-edge coordinates, shared by status validation and final export."""
from math import ceil


def valid_settings(prop):
    if not isinstance(prop, dict):
        return False
    footprint = prop.get("footprint")
    return (isinstance(footprint, list) and len(footprint) == 2
            and all(type(v) is int and 1 <= v <= 8 for v in footprint)
            and type(prop.get("tileSize")) is int and 8 <= prop["tileSize"] <= 64
            and type(prop.get("heightAllowance")) is int and 0 <= prop["heightAllowance"] <= 8
            and type(prop.get("shadow")) is bool
            and ("exitFrame" not in prop or (prop["exitFrame"] is True and footprint == [1, 1]))
            and ("view" not in prop or prop["view"] in ("side", "top-down", "quarter")))


def canvas(prop):
    w, h = prop["footprint"]
    tile = prop["tileSize"]
    if prop.get("view") == "quarter":
        return ceil((w + h) * tile / 2), ceil((w + h) * tile / 4 + prop["heightAllowance"] * tile)
    return w * tile, (h + prop["heightAllowance"]) * tile


def diamond(prop):
    """Canvas-edge vertices; new quarter props use tile/2, old props retain their fitted guide."""
    width, height = canvas(prop)
    cols, rows = prop["footprint"]
    unit = prop["tileSize"] / 2 if prop.get("view") == "quarter" else min(
        (width - 2) / (cols + rows), (rows * prop["tileSize"] - 2) * 2 / (cols + rows))
    bottom = height if prop.get("view") == "quarter" else height - 1
    x = (width - (cols + rows) * unit) / 2 + rows * unit
    y = bottom - (cols + rows) * unit / 2
    return [[x, y], [x + cols * unit, y + cols * unit / 2],
            [x + (cols - rows) * unit, bottom], [x - rows * unit, y + rows * unit / 2]]


def default_placement(prop):
    w, h = canvas(prop)
    top = prop["heightAllowance"] * prop["tileSize"]
    return {"footprint": prop["footprint"], "tileSize": prop["tileSize"], "anchor": [w // 2, h],
            "collision": {"x": 0, "y": top, "width": w, "height": h - top}}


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


def valid_fix(prop, edits):
    return (isinstance(edits, dict) and bool(edits) and set(edits) <= {"anchor", "collision"}
            and ("anchor" not in edits or valid_anchor(prop, edits["anchor"]))
            and ("collision" not in edits or valid_collision(prop, edits["collision"])))
