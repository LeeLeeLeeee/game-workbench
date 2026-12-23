"""Material settings shared by the pipeline and decision validator. No skeleton or transparent ring."""
SWATCH = "02-pixel/recovered.png"
CONFIRMED = "04-touch/base.png"
AXES = {"horizontal": ("left", "right"), "vertical": ("top", "bottom")}
EDGES = ("left", "right", "top", "bottom")


def valid_settings(value):
    return (isinstance(value, dict) and type(value.get("tileSize")) is int and 8 <= value["tileSize"] <= 64
            and value.get("repeat") in ("horizontal", "vertical", "both")
            and type(value.get("variants")) is int and 1 <= value["variants"] <= 5
            and value.get("view", "side") in ("side", "top-down", "quarter")
            and value.get("variantSource", "swatch") == "swatch")


def uses_swatch(settings):
    return settings.get("variantSource") == "swatch" and settings["variants"] > 1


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


def contrast(tile):
    import numpy as np
    rgb = tile[..., :3].astype(float)
    return float((np.abs(np.diff(rgb, axis=0)).mean() + np.abs(np.diff(rgb, axis=1)).mean()) / 2)


def seam_profiles(tile, repeat):
    import numpy as np

    rgb = tile[..., :3].astype(np.int16)
    profiles = {}
    for axis in AXES:
        if repeat not in ("both", axis):
            continue
        picture = rgb.transpose(1, 0, 2) if axis == "vertical" else rgb
        bonds = np.abs(np.diff(picture, axis=1)).mean(axis=(0, 2))
        inside = float(np.percentile(bonds, 75))
        profiles[axis] = (picture[:, 0], picture[:, -1], inside,
                          max(8.0, inside * 1.5 + 4.0), float(bonds.mean()))
    return profiles


def seam_difference(first, second):
    import numpy as np
    return float(np.abs(first[1] - second[0]).mean())


def seam_bond(first, second):
    return seam_difference(first, second) / min(first[3], second[3])


def bond_details(first, second):
    threshold = min(first[3], second[3])
    difference = seam_difference(first, second)
    score = difference / threshold
    copied = difference <= 1.0 and min(first[4], second[4]) >= 4.0
    severity = "fail" if difference > threshold else "warning" if copied or difference > threshold * 0.8 else "pass"
    detail = ("가장자리 줄이 겹쳐 보일 수 있습니다" if copied else
              "이음새가 끊겨 보일 수 있습니다" if severity == "fail" else
              "반복 무늬를 눈으로 확인하세요" if severity == "warning" else
              "이음새 차이가 무늬 안의 차이와 비슷합니다")
    return {"difference": difference, "inside": min(first[2], second[2]), "threshold": threshold,
            "score": score, "ok": severity != "fail", "severity": severity, "detail": detail}


def seam_scores(tile, repeat="both"):
    """Self-wrap compared to the 75th percentile of interior bond means."""
    profiles = seam_profiles(tile, repeat)
    return [{"edge": edge, **bond_details(profile, profile)}
            for axis, profile in profiles.items() for edge in AXES[axis]]


def mixed_label(axis, first, second):
    return f"{first} 오른쪽 ↔ {second} 왼쪽" if axis == "horizontal" else f"{first} 아래 ↔ {second} 위"


def mixed_seams(profiles):
    return [{"axis": axis, "from": i, "to": j, **bond_details(p, b[axis])}
            for i, a in enumerate(profiles, 1) for j, b in enumerate(profiles, 1) if i != j
            for axis, p in a.items()]
