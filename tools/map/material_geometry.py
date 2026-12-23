"""Material settings shared by the pipeline and decision validator. No skeleton or transparent ring."""
SWATCH = "02-pixel/recovered.png"
CONFIRMED = "04-touch/base.png"
EDGES = ("left", "right", "top", "bottom")


def valid_settings(value):
    return (isinstance(value, dict) and type(value.get("tileSize")) is int and 8 <= value["tileSize"] <= 64
            and value.get("repeat") in ("horizontal", "vertical", "both")
            and type(value.get("variants")) is int and 1 <= value["variants"] <= 5
            and value.get("view", "side") in ("side", "top-down", "quarter")
            and value.get("variantSource", "swatch") == "swatch")


def edges(repeat):
    return [edge for edge in EDGES if repeat == "both" or edge in
            (("left", "right") if repeat == "horizontal" else ("top", "bottom"))]


def valid_fix(settings, value):
    return (isinstance(value, dict) and set(value) == {"edges"} and isinstance(value["edges"], list)
            and 0 < len(value["edges"]) <= 4 and all(edge in edges(settings["repeat"]) for edge in value["edges"])
            and len(set(value["edges"])) == len(value["edges"]))


def fits_check(img, settings):
    size = settings["tileSize"]
    ok = img.shape[0] == size and img.shape[1] in (size, size * settings["variants"])
    expected = f"{size}×{size}px 또는 {size * settings['variants']}×{size}px"
    return {"id": "fits", "ok": ok, "detail": f"그림 {img.shape[1]}×{img.shape[0]}px, 기준 {expected}"}


def contrast(tile):
    import numpy as np
    rgb = tile[..., :3].astype(float)
    return float((np.abs(np.diff(rgb, axis=0)).mean() + np.abs(np.diff(rgb, axis=1)).mean()) / 2)
