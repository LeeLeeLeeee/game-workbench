"""Shared mask table, ascending atlas order and sample-island geometry (no file mutations)."""
import json
import math
import re
from pathlib import Path

RULES = json.loads((Path(__file__).resolve().parents[2] / "app/src/shared/maker/tilesetRules.json").read_text())
ISLAND = RULES["island"]


def valid_settings(s):
    if not isinstance(s, dict) or type(s.get("tileSize")) is not int or not 8 <= s["tileSize"] <= 64:
        return False
    if s.get("view") == "quarter" and s["tileSize"] % 2:
        return False
    def material(m):
        if not isinstance(m, dict):
            return False
        if m.get("source") == "words":
            # Count Unicode code points, as in tileset.ts and the app input.
            return isinstance(m.get("description"), str) and len(m["description"]) <= 200
        return m.get("source") == "asset" and isinstance(m.get("name"), str) and re.fullmatch(r"[a-z][a-z0-9_]{1,31}", m["name"]) is not None
    return (type(s.get("layout")) is int and s["layout"] in (16, 47) and s.get("view") in ("side", "top-down", "quarter")
            and ("variantPatch" not in s or s["layout"] == 47 and s["variantPatch"] is True)
            and material(s.get("upper")) and material(s.get("lower")))


def valid_fix(s, edits):
    tiles = edits.get("tiles") if isinstance(edits, dict) else None
    lowest = -1 if s["layout"] == 47 else 0
    if not (isinstance(tiles, list) and 0 < len(tiles) <= s["layout"] - lowest
            and all(type(i) is int and lowest <= i < s["layout"] for i in tiles) and len(set(tiles)) == len(tiles)):
        return False
    if set(edits) == {"tiles"}:
        return True
    hashes = {"atlasSha256", "lowerSha256"} if s["layout"] == 47 else {"atlasSha256"}
    if set(edits) != {"tiles", "transforms"} | hashes or not all(
            isinstance(edits[key], str) and re.fullmatch("[a-f0-9]{64}", edits[key]) for key in hashes):
        return False
    transforms = edits["transforms"]
    if not isinstance(transforms, list) or len(transforms) != 1 or len(tiles) != 1:
        return False
    t = transforms[0]
    return (isinstance(t, dict) and set(t) == {"tile", "rotate", "flipX", "flipY"}
            and type(t["tile"]) is int and t["tile"] == tiles[0] and type(t["rotate"]) is int
            and t["rotate"] in ((0,) if s["view"] == "quarter" else (0, 90, 180, 270))
            and type(t["flipX"]) is bool and type(t["flipY"]) is bool
            and bool(t["rotate"] or t["flipX"] or t["flipY"]))


def valid_variant_weights(weights, count):
    return (isinstance(weights, list) and len(weights) == count + 1
            and all(type(weight) is int and weight >= 0 for weight in weights)
            and 0 < sum(weights) <= RULES["variants"]["maxWeightSum"])


def valid_variants(value):
    if not isinstance(value, dict) or value.get("file") != "variants.png" or not isinstance(value.get("weights"), dict):
        return False
    counts = [value.get(side) for side in ("upper", "lower")]
    return (all(type(count) is int and 0 <= count <= RULES["variants"]["limit"] for count in counts)
            and sum(counts) > 0
            and all(valid_variant_weights(value["weights"].get(side), count) for side, count in zip(("upper", "lower"), counts)))


def choose_variant(seed, x, y, weights):
    rule = RULES["variants"]["hash"]
    a, b = rule["multipliers"]
    first, second, third = rule["shifts"]
    mask = 2**32 - 1
    value = (seed ^ (x * rule["x"]) ^ (y * rule["y"])) & mask
    value = ((value ^ (value >> first)) * a) & mask
    value = ((value ^ (value >> second)) * b) & mask
    value ^= value >> third
    roll = math.floor(value / 2**32 * sum(weights))
    for index, weight in enumerate(weights):
        roll -= weight
        if roll < 0:
            return index
    return 0


def normalize_blob(mask):
    result = mask & 255
    for corner in RULES["diagonals"]:
        if any(not result & side for side in corner["sides"]):
            result &= ~corner["bit"]
    return result


def mask_at(layout, x, y, rows=ISLAND):
    def filled(xx, yy):
        return 0 <= yy < len(rows) and 0 <= xx < len(rows[yy]) and rows[yy][xx] == "1"
    if layout == 47 and not filled(x, y):
        return None
    bits = RULES["corners" if layout == 16 else "neighbors"]
    mask = sum(bit["bit"] for bit in bits if filled(x + bit["dx"], y + bit["dy"]))
    return normalize_blob(mask) if layout == 47 else mask


def island_size(s):
    subtract = int(s["layout"] == 16)
    return len(ISLAND[0]) - subtract, len(ISLAND) - subtract


def material_id(choice):
    return f"asset:{choice['name']}" if choice["source"] == "asset" else f"words:{choice['description'].strip()}"


def tile_size(s):
    return s["tileSize"], math.ceil(s["tileSize"] / 2) if s["view"] == "quarter" else s["tileSize"]


def canvas(s):
    cols, rows = island_size(s)
    w, h = tile_size(s)
    return (math.ceil((cols + rows) * w / 2), math.ceil((cols + rows) * h / 2)) if s["view"] == "quarter" else (cols * w, rows * h)


def position(s, x, y):
    _, rows = island_size(s)
    w, h = tile_size(s)
    return (math.floor((x - y + rows - 1) * w / 2 + .5), math.floor((x + y) * h / 2 + .5)) if s["view"] == "quarter" else (x * w, y * h)


def sample_canvas(s):
    width, height = canvas(s)
    if not s.get("variantPatch"):
        return width, height
    w, h = tile_size(s)
    size = RULES["variants"]["patchSize"]
    return width + (size + 1) * w, max(height, size * h)


def tile_mask(s):
    import numpy as np
    w, h = tile_size(s)
    if s["view"] != "quarter":
        return np.ones((h, w), dtype=bool)
    y, x = np.mgrid[:h, :w]
    return np.abs((x + .5) * 2 / w - 1) + np.abs((y + .5) * 2 / h - 1) <= 1


def entries(s):
    cols, rows = island_size(s)
    sources = {}
    for y in range(rows):
        for x in range(cols):
            sources.setdefault(mask_at(s["layout"], x, y), [x, y])
    return [{"index": i, "bitmask": mask, "atlas": [i % 8, i // 8], "source": sources[mask]}
            for i, mask in enumerate(RULES["layouts"][str(s["layout"])])]


def fits_check(img, s):
    w, h = sample_canvas(s)
    return {"id": "fits", "ok": img.shape[:2] == (h, w), "detail": f"견본 {w}×{h}px"}
