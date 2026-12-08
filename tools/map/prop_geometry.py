"""Prop settings and canvas-edge coordinates, shared by status validation and final export."""
import json
import re
from math import ceil
from pathlib import Path

LIGHT_RULES = json.loads((Path(__file__).resolve().parents[2] / "app/src/shared/maker/roomLightRules.json").read_text(encoding="utf-8"))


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
            and ("view" not in prop or prop["view"] in ("side", "top-down", "quarter"))
            and ("light" not in prop or valid_light_settings(prop["light"])))


def valid_light_settings(light, *, allow_custom_range=False):
    if not isinstance(light, dict) or set(light) != {"color", "range"}:
        return False
    color, radius = light["color"], light["range"]
    return (isinstance(color, str) and color in LIGHT_RULES["lightColors"]
            and (isinstance(radius, str) and radius in LIGHT_RULES["lightRanges"]
                 or allow_custom_range and valid_light_radius(radius)))


def valid_light_radius(radius):
    return type(radius) in (int, float) and 0 < radius <= 9_007_199_254_740_991  # JavaScript's Number.MAX_SAFE_INTEGER


def valid_light(light):
    """Match isPropLight in prop.ts when reading a finished prop.json."""
    if not isinstance(light, dict):
        return False
    color, radius, point = (light.get(key) for key in ("color", "radius", "at"))
    return (isinstance(color, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", color) is not None
            and valid_light_radius(radius)
            and isinstance(point, list) and len(point) == 2
            and all(type(v) is int or type(v) is float and v.is_integer() for v in point))


def prop_light(light, at):
    """What prop.json stores for a prop that gives off light (roomLightRules.json, same as prop.ts propLight)."""
    radius = light["range"]
    if isinstance(radius, str):
        radius = LIGHT_RULES["lightRanges"][radius]
    return {"color": LIGHT_RULES["lightColors"][light["color"]], "radius": radius, "at": list(at)}


def default_light_at(img):
    """Where a light prop shines from (an RGBA array): the middle of its flame-coloured pixels (bright yellow or orange),
    or of its brightest opaque pixels when it has none (a white lamp glass). Pale wax or a white shade is as bright as a
    flame but not warm. Only the brightest warm colours count so a brass stand does not pull the point down."""
    height, width = img.shape[:2]
    ys, xs = (img[:, :, 3] == 255).nonzero()
    if not len(xs):
        return [width // 2, height // 2]
    rgb = img[ys, xs, :3].astype(int)
    level = rgb @ [2126, 7152, 722]
    warm = (rgb[:, 0] >= 180) & (rgb[:, 0] - rgb[:, 2] >= 60) & (level >= level.max() * 0.6)
    chosen = warm & (level >= level[warm].max() * 0.95) if warm.any() else level >= level.max() * 0.9
    # Canvas-edge coordinates: the centre of pixel x is x + 0.5, kept as the nearest edge at or above it.
    return [int(xs[chosen].mean() + 0.5), int(ys[chosen].mean() + 0.5)]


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


def finished_settings(d, prop):
    """The prop settings as the last finishing run made it: the finishing screen may have turned the light on or off
    (`glow`), so the light in the root prop.json counts over the request's setting."""
    try:
        output = json.loads((Path(d) / "prop.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return prop
    if not isinstance(output, dict):
        return prop
    rest = {k: v for k, v in prop.items() if k != "light"}
    light = output.get("light")
    if not valid_light(light):
        return rest
    requested = prop.get("light", {})
    color = next((key for key, value in LIGHT_RULES["lightColors"].items() if value == light["color"].lower()),
                 requested.get("color", "warm"))
    radius = next((key for key, value in LIGHT_RULES["lightRanges"].items() if value == light["radius"]), light["radius"])
    return {**rest, "light": {"color": color, "range": radius}}


def valid_fix(prop, edits):
    """`glow` turns the light on with new settings or off (None) in the finishing step; `light` moves its point."""
    if not isinstance(edits, dict):
        return False
    glow = edits.get("glow", prop.get("light"))
    return (bool(edits) and set(edits) <= {"anchor", "collision", "light", "glow"}
            and ("glow" not in edits or edits["glow"] is None or valid_light_settings(edits["glow"], allow_custom_range=True))
            and ("light" not in edits or (glow is not None and valid_anchor(prop, edits["light"])))
            and ("anchor" not in edits or valid_anchor(prop, edits["anchor"]))
            and ("collision" not in edits or valid_collision(prop, edits["collision"])))


def retry_light(settings, carry, current, state, edits):
    """Keep app-owned fields and the confirmed light before archiving the result."""
    if carry:
        source = carry.get("source", {})
        carry = {key: carry[key] for key in ("anchor", "collision", "light", "glow", "savedLight") if key in carry
                 and (source == "app" or isinstance(source, dict) and source.get(key) == "app")}
        carry = {**carry, "source": {key: "app" for key in carry}} if carry else None
    if edits is None:
        return carry
    carry = carry or {"source": {}}
    if isinstance(current, dict):
        light = current.get("light")
        if valid_light(light) or "light" in settings or carry.get("glow") or "savedLight" in carry:
            carry["savedLight"] = light if valid_light(light) else None
            carry["source"]["savedLight"] = "app"
    saved_light = carry.get("savedLight")
    if "glow" in edits:
        carry.pop("savedLight", None)
        carry["source"].pop("savedLight", None)
        if edits["glow"] and valid_light(saved_light) and "light" not in edits:
            carry["light"] = [int(v) for v in saved_light["at"]]
            carry["source"]["light"] = "app"
        if state == "done" and set(edits) == {"glow"}:
            kept = {key: current.get(key) for key in ("anchor", "collision")} if isinstance(current, dict) else {}
            if len(kept) != 2 or not valid_fix(settings, {**kept, **edits}):
                raise ValueError("확정한 프롭의 위치를 읽을 수 없습니다. 마무리 결과를 확인하세요.")
            carry.update(kept)
            carry["source"].update({key: "app" for key in kept})
    elif "light" in edits and valid_light(saved_light):
        carry["savedLight"] = {**saved_light, "at": edits["light"]}
    return carry if carry["source"] else None
