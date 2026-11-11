"""Read-only checks of the two actual Aseprite exports; no artwork mutations."""
import hashlib
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parents[4]
sys.path.insert(0, str(REPO / "tools/make"))
import aseprite_io


def sha(file):
    return hashlib.sha256(file.read_bytes()).hexdigest()


def check():
    manifest = json.loads((ROOT / "experiment.json").read_text())
    source = Path(manifest["source"])
    assert sha(source) == manifest["sourceSha256"], "Registered original changed"
    base_record = json.loads((ROOT / "shared/base-ready.json").read_text())
    assert sha(ROOT / "shared/base.png") == base_record["sha256"], "Common Base changed"
    source_pixels = np.array(Image.open(source).convert("RGBA"))
    face = source_pixels[19:33, 48:72]
    face_mask = face[:, :, 3] == 255
    report = {"originalUnchanged": True, "commonBaseUnchanged": True, "routes": {}}
    for route in ("rig", "keyposes"):
        folder = ROOT / route / "walk"
        request = json.loads((folder / "request.json").read_text())
        result = json.loads((folder / "result.json").read_text())
        draft = folder / "draft.aseprite"
        before = sha(draft)
        exported, metadata = aseprite_io.export_animation(draft)
        saved = Image.open(folder / "sheet.png").convert("RGBA")
        assert before == sha(draft) == result["asepriteSha256"]
        assert sha(folder / "request.json") == result["requestSha256"]
        assert sha(folder / "sheet.png") == result["pngSha256"]
        assert exported.size == saved.size == (768, 84)
        assert exported.tobytes() == saved.tobytes(), "PNG differs from actual Aseprite export"
        assert len(metadata["frames"]) == 8
        assert [f["duration"] for f in metadata["frames"]] == [100] * 8
        palette = {tuple(bytes.fromhex(h.lstrip("#"))) for h in request["source"]["palette"]}
        frames = [np.array(saved.crop((i * 96, 0, (i + 1) * 96, 84))) for i in range(8)]
        assert len({a.tobytes() for a in frames}) == 8, "Duplicate output drawings"
        checks = []
        for pixels in frames:
            alpha = pixels[:, :, 3]
            assert set(np.unique(alpha)) == {0, 255}
            assert {tuple(c) for c in pixels[:, :, :3][alpha == 255]}.issubset(palette)
            yy, xx = np.where(alpha == 255)
            best = max((float(np.all(pixels[19 + dy:33 + dy, 48 + dx:72 + dx][face_mask] == face[face_mask], axis=1).mean()), dx, dy)
                       for dx in range(-5, 6) for dy in range(-5, 6))
            checks.append({"opaqueBoundsInclusive": [int(xx.min()), int(yy.min()), int(xx.max()), int(yy.max())],
                           "sourceHeadPixelMatch": round(best[0], 4), "headOffset": list(best[1:])})
        report["routes"][route] = {"actualAsepriteExportMatches": True, "uniqueFrames": 8,
                                    "durationMs": [100] * 8, "paletteAndAlphaPass": True,
                                    "asepriteSha256": before, "frames": checks}
    return report


if __name__ == "__main__":
    print(json.dumps(check(), ensure_ascii=False, indent=2))
