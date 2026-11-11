"""Independently export Sonnet's saved ASE files before building the playback viewer."""
import hashlib
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
REPO = next(p for p in HERE.parents if (p / "tools/make/aseprite_io.py").is_file())
sys.path.insert(0, str(REPO / "tools/make"))
import aseprite_io


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def rgba(image):
    a = np.array(image.convert("RGBA"))
    a[a[..., 3] == 0] = 0
    return a


def main():
    request = json.loads((HERE / "request.json").read_text())
    old = json.loads((ROOT / "sonnet/process.json").read_text())
    palette = {tuple(bytes.fromhex(c[1:])) for c in old["palette"]["colours"]}
    w, h = request["canvas"]
    count = request["frameCount"]
    output = HERE / "manager-exports"
    output.mkdir(exist_ok=True)
    data, checks = {}, {}
    for motion, spec in request["motions"].items():
        folder = HERE / "sonnet" / motion
        ase = folder / "draft.aseprite"
        before = digest(ase)
        sheet, exported = aseprite_io.export_animation(ase)
        assert digest(ase) == before, f"{motion}: ASE changed during export"
        assert sheet.size == (w * count, h), f"{motion}: canvas"
        assert len(exported["frames"]) == count, f"{motion}: count"
        durations = [f["duration"] for f in exported["frames"]]
        assert durations == spec["durations"], f"{motion}: timing {durations}"
        assert np.array_equal(rgba(sheet), rgba(Image.open(folder / "sheet.png"))), f"{motion}: sheet mismatch"
        hashes, bounds = [], []
        for i, f in enumerate(exported["frames"]):
            assert f["frame"] == {"x": i * w, "y": 0, "w": w, "h": h}, f"{motion}: frame rectangle"
            assert not f.get("trimmed") and not f.get("rotated"), f"{motion}: trimmed/rotated"
            image = sheet.crop((i * w, 0, (i + 1) * w, h))
            a = rgba(image)
            alpha = a[..., 3]
            assert np.isin(alpha, [0, 255]).all() and alpha.any(), f"{motion}: alpha"
            assert not any(edge.any() for edge in [alpha[0], alpha[-1], alpha[:, 0], alpha[:, -1]]), f"{motion}: perimeter"
            assert {tuple(p) for p in a[..., :3][alpha == 255]}.issubset(palette), f"{motion}: palette"
            assert np.array_equal(a, rgba(Image.open(folder / "frames" / f"{i:02d}.png"))), f"{motion}: frame {i} mismatch"
            hashes.append(hashlib.sha256(a.tobytes()).hexdigest())
            bounds.append(image.getbbox())
            image.save(output / f"{motion}-{i}.png")
        assert len(set(hashes)) == count, f"{motion}: repeated drawings in this eight-pose request"
        sheet.save(output / f"{motion}-sheet.png")
        (output / f"{motion}-export.json").write_text(json.dumps(exported, indent=2) + "\n")
        prefix = "animation-8frame/manager-exports"
        data[motion] = {"label": {"idle": "대기", "walk": "걷기", "attack": "공격"}[motion],
                        "frames": [f"{prefix}/{motion}-{i}.png" for i in range(count)],
                        "reference": [f"sonnet/{motion}/frames/{i:02d}.png" for i in range(4)],
                        "source": f"references/{motion}-v1.png",
                        "durations": durations, "loop": spec["loop"],
                        "aseprite": f"animation-8frame/sonnet/{motion}/draft.aseprite"}
        checks[motion] = {"asepriteSha256": before, "count": count, "durations": durations,
                          "distinctFrames": len(set(hashes)), "frameHashes": hashes, "bounds": bounds,
                          "savedFilesMatchActualExport": True, "alphaPalettePerimeter": True,
                          "visualReview": "separate manager review required"}
    preserved = json.loads((HERE / "preserved-inputs.json").read_text())
    entries = preserved.get("files", preserved) if isinstance(preserved, dict) else preserved
    if isinstance(entries, dict):
        for name, expected in entries.items():
            path = Path(name) if Path(name).is_absolute() else ROOT / name
            sha = expected.get("sha256") if isinstance(expected, dict) else expected
            assert digest(path) == sha, f"Preserved input changed: {name}"
    else:
        raise ValueError("Read preserved-inputs.json format before validating")
    (HERE / "manager-verification.json").write_text(json.dumps(checks, indent=2) + "\n")
    template = (HERE / "viewer.html").read_text()
    page = template.replace("__ANIMATION_DATA__", json.dumps(data, ensure_ascii=False))
    (ROOT / "comparison.html").write_text(page)
    (ROOT / "comparison-data.json").write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps({"verified": list(checks), "framesPerMotion": count, "preservedFiles": len(entries),
                      "viewer": str(ROOT / "comparison.html")}, ensure_ascii=False))


if __name__ == "__main__":
    main()
