"""Read-only audit of production code; exercise actual Aseprite in temporary files."""
import hashlib
import json
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
REPO = next(p for p in HERE.parents if (p / "tools/animate/clip.py").is_file())
sys.path.insert(0, str(REPO / "tools/animate"))
import clip


def main():
    with tempfile.TemporaryDirectory(prefix="animation-review-audit-") as temp:
        folder = Path(temp)
        spec = {"frameCount": 8, "frameWidth": 8, "frameHeight": 8,
                "durationMs": 100, "source": {"palette": ["#304050"]}}
        (folder / "request.json").write_text(json.dumps(spec))
        (folder / "review.txt").write_text("Synthetic fixture: review notes without visual evidence.")
        images, paths = [], []
        for i in range(8):
            image = Image.new("RGBA", (8, 8))
            image.putpixel((0, 2 + i // 2), (48, 64, 80, 255))
            path = folder / f"frame-{i}.png"
            image.save(path)
            images.append(image)
            paths.append(path)
        clip.aseprite_io.build_animation(folder / "draft.aseprite", paths,
                                         spec["source"]["palette"], [100] * 8)
        clip.review(folder, spec, Path("review.txt"))
        sheet, data = clip.aseprite_io.export_animation(folder / "draft.aseprite")
        actual = [np.array(sheet.crop((i * 8, 0, (i + 1) * 8, 8)).convert("RGBA"))
                  for i in range(8)]
        evidence = {
            "execution": "Actual Aseprite build, clip.review, independent re-export; temporary synthetic pixels only",
            "requestedFrameCount": 8, "actualFrameCount": len(data["frames"]),
            "uniqueFrameCount": len({a.tobytes() for a in actual}),
            "duplicatedPairs": all(np.array_equal(actual[i], actual[i + 1]) for i in range(0, 8, 2)),
            "opaquePixelsOnPerimeter": sum(int(np.count_nonzero(a[:, 0, 3])) for a in actual),
            "representativeComparisonExists": False, "playbackEvidenceExists": False,
            "resultCreated": (folder / "result.json").is_file(),
            "reviewState": json.loads((folder / "status.json").read_text())["state"],
        }
    files = ["tools/animate/clip.py", "tools/make/aseprite_io.py",
             "tools/animate/RUNBOOK.md", "tools/animate/VISUAL_REVIEW.md",
             "app/src/main/assets/animation.ts", "tools/make/pixel.py",
             "tools/make/clean.py", "tools/make/touch.py"]
    report = {
        "scope": "Current implementation and prior Sonnet experiment; no production code or registered assets changed",
        "sourceHashes": {p: hashlib.sha256((REPO / p).read_bytes()).hexdigest() for p in files},
        "fixture": evidence,
        "animationPreprocessing": [
            "Explicit sheet crop and equal cells; common nearest-neighbour scaling",
            "Nearest RGB palette mapping; binary alpha threshold; reject empty or fully opaque frames",
            "Record input hash/options/change counts; build actual Aseprite without overwriting an existing draft",
        ],
        "animationPostprocessing": [
            "Actual Aseprite horizontal export; count/canvas/rectangles/timing/alpha/palette checks",
            "Reject only an entirely identical sequence, not repeated subsets",
            "Seal request/PNG/Aseprite hashes; app rechecks hashes and source before offering publication",
            "Publish copies verified files and per-frame timing, without automatic art repair",
        ],
        "visualReview": {
            "documented": "Source crop inspection -> one finished representative -> remaining frames -> full playback",
            "enforcedByCode": False,
            "missingChecks": ["Representative comparison evidence", "Actual playback evidence",
                              "Character identity, anatomy and limb volume", "Alternating support legs",
                              "Transparent perimeter", "Eight purposeful poses for this particular request"],
        },
        "separateCharacterCreationPath": "pixel.py grid recovery/height fit -> clean.py heuristics -> touch.py Aseprite patches and comparison sheets. These are not called by animation import.",
        "priorSonnet": "Source grid/palette recovery and actual Aseprite export of four poses; process.json declares zero hand-edited pixels and no actual playback review. Dedicated experiment scripts, not common importer.",
        "currentSonnet": "Existing Aseprite copies; author missing opposite-leg poses, inspect a representative first, then 8 idle/walk/attack frames. Manager visual review and user approval remain pending.",
        "interpretation": "A review state certifies file integrity, not completed visual quality review. Legitimate held frames can repeat; this user's request additionally requires eight purposeful poses.",
    }
    (HERE / "pipeline-audit.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps(evidence, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
