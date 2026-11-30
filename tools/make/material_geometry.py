"""Material settings shared by the pipeline and decision validator. No skeleton or transparent ring."""
EDGES = ("left", "right", "top", "bottom")


def valid_settings(value):
    return (isinstance(value, dict) and type(value.get("tileSize")) is int and 8 <= value["tileSize"] <= 64
            and value.get("repeat") in ("horizontal", "vertical", "both")
            and type(value.get("variants")) is int and 1 <= value["variants"] <= 4
            and value.get("view", "side") in ("side", "top-down", "quarter"))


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


def variant_minimum(interior_pixels):
    import math
    return max(4, math.ceil(interior_pixels * .015))


def variant_difference(first, second):
    import numpy as np
    return int((np.abs(first.astype(np.int16) - second).max(-1) >= 8).sum())


def seam_scores(tile, repeat="both"):
    """Wrap bond vs the 75th percentile of interior bond means, in RGB units (0–255).

    Sharp, sparse motifs need visual review too. A copied wrap bond is a warning, never evidence of a perfect seam.
    """
    import numpy as np

    rgb = tile[..., :3].astype(np.float64)
    result = []
    for edge in edges(repeat):
        horizontal = edge in ("left", "right")
        bonds = np.abs(np.diff(rgb, axis=1 if horizontal else 0)).mean(axis=(0, 2) if horizontal else (1, 2))
        inside = float(np.percentile(bonds, 75))
        difference = float(np.abs(rgb[:, 0] - rgb[:, -1]).mean() if horizontal else np.abs(rgb[0] - rgb[-1]).mean())
        threshold = max(8.0, inside * 1.5 + 4.0)
        copied = difference <= 1.0 and float(bonds.mean()) >= 4.0
        severity = "fail" if difference > threshold else "warning" if copied or difference > threshold * 0.8 else "pass"
        detail = "가장자리 줄이 겹쳐 보일 수 있습니다" if copied else "이음새가 끊겨 보일 수 있습니다" if severity == "fail" else "반복 무늬를 눈으로 확인하세요" if severity == "warning" else "이음새 차이가 무늬 안의 차이와 비슷합니다"
        result.append({"edge": edge, "difference": difference, "inside": inside, "threshold": threshold,
                       "score": difference / threshold, "ok": severity != "fail", "severity": severity, "detail": detail})
    return result
