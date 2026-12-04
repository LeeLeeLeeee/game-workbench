"""Recover just the review metadata from a verified copy of an older 06 cut."""
import shutil
from pathlib import Path

import numpy as np

import aseprite_io
import status
from pixel import load_rgba

from .flex_review import crumb_clusters, crumbs
from .geometry import on_canvas, read


def same_layer(a, b):
    if a.shape != b.shape:
        return False
    for image in (a, b):
        image[image[..., 3] == 0] = 0
    return np.array_equal(a, b)


def prepare_review(out, staging, rig, parts, line):
    staging.mkdir()
    with_export = staging / "export"
    with_export.mkdir()
    source = out / f"{rig['char']}.aseprite"
    copy = with_export / source.name
    shutil.copyfile(source, copy)
    saved_hash = status.sha256(copy)
    receipt = out / "aseprite-sha256.json"
    script = Path(__file__).resolve().parents[1] / "export_part_layers.lua"
    job = with_export / "job.json"
    status.write_json_atomic(job, {"source": str(copy), "folder": str(with_export)})
    aseprite_io.run(["-b", "--script-param", f"in={job}", "--script", str(script)])
    exported = read(with_export / "layers.json", [])
    names = [s["part"] for s in rig["slots"] if s["part"]]
    images = []
    for i, name in enumerate(names):
        info = exported[i] if i < len(exported) else {}
        image = on_canvas(parts[name], rig["canvas"])
        layer_png = out / "layers" / f"{name}.png"
        if info.get("name") != f"{name}.base" or not info.get("plain") or not layer_png.is_file():
            raise ValueError(f"Aseprite에서 고친 레이어가 있어 준비할 수 없습니다: {name}")
        layer = load_rgba(with_export / f"{i+1}.png")
        if not same_layer(layer, load_rgba(layer_png)) or not same_layer(layer, image):
            raise ValueError(f"Aseprite에서 고친 레이어가 있어 준비할 수 없습니다: {name}")
        images.append(image)
    if len(exported) > len(names):
        raise ValueError(f"Aseprite에서 고친 레이어가 있어 준비할 수 없습니다: {exported[len(names)]['name']}")
    checks = read(out / "checks.json", None)
    if not isinstance(checks, list):
        raise ValueError("이 시도의 부스러기 검사 기록을 읽을 수 없습니다.")
    entry = next((item for item in checks if isinstance(item, dict) and item.get("id") == "crumbs"), None)
    if entry is None:
        entry = {"id": "crumbs"}
        checks.append(entry)
    entry["clusters"] = crumb_clusters(names, crumbs(images, line))
    status.write_json_atomic(staging / "checks.json", checks)
    status.write_json_atomic(staging / receipt.name, {"sha256": saved_hash})
