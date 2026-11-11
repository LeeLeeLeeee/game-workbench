"""15: self-test of the Aseprite patch mechanism (apply_patches.lua) on a TEMP copy; nothing in the deliverables is touched.
Applies one recorded patch (before/after verified inside Aseprite), checks the pixel changed and only that pixel,
and checks that a wrong `before` aborts without saving.  Output: analysis/patch-selftest.json"""
import shutil
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import numpy as np
from PIL import Image

from common import OUT, log_command, run_aseprite, write_json


def main():
    log_command(["python", "scripts/15_patch_selftest.py"], "patch mechanism self-test on a temp copy")
    result = {}
    with tempfile.TemporaryDirectory(prefix="sonnet-patchtest-") as tmp:
        tmp = Path(tmp)
        ase = tmp / "copy.aseprite"
        shutil.copyfile(OUT / "idle" / "draft.aseprite", ase)
        before = np.array(Image.open(OUT / "idle" / "frames" / "00.png"))
        ys, xs = np.nonzero(before[..., 3] > 0)
        x, y = int(xs[100]), int(ys[100])
        old = before[y, x].tolist()
        new = [10, 200, 30, 255]
        job = {"out": str(tmp / "patched.aseprite"), "patches": [{"frame": 1, "x": x, "y": y, "before": old, "after": new, "region": "selftest", "reason": "selftest"}]}
        import json
        (tmp / "job.json").write_text(json.dumps(job))
        rc, so, se = run_aseprite(["-b", ase, "--script-param", f"in={tmp / 'job.json'}", "--script", OUT / "scripts" / "apply_patches.lua"], "patch self-test (temp copy)")
        rc2, _, _ = run_aseprite(["-b", tmp / "patched.aseprite", "--save-as", tmp / "p-{frame00}.png"], "patch self-test export (temp copy)")
        after = np.array(Image.open(tmp / "p-00.png"))
        changed = np.argwhere((after != before).any(axis=2))
        result["appliedRc"] = rc
        result["exportRc"] = rc2
        result["onlyTargetPixelChanged"] = bool(len(changed) == 1 and tuple(changed[0]) == (y, x) and after[y, x].tolist() == new)
        # wrong 'before' must abort and must not create the output
        bad = {"out": str(tmp / "bad.aseprite"), "patches": [{"frame": 1, "x": x, "y": y, "before": [1, 2, 3, 4], "after": new, "region": "selftest", "reason": "selftest"}]}
        (tmp / "bad.json").write_text(json.dumps(bad))
        rc3, _, se3 = run_aseprite(["-b", ase, "--script-param", f"in={tmp / 'bad.json'}", "--script", OUT / "scripts" / "apply_patches.lua"], "patch self-test with wrong before (must fail)")
        result["wrongBeforeAbortsRc"] = rc3
        result["wrongBeforeNoOutput"] = not (tmp / "bad.aseprite").exists()
    result["ok"] = result["appliedRc"] == 0 and result["onlyTargetPixelChanged"] and result["wrongBeforeAbortsRc"] != 0 and result["wrongBeforeNoOutput"]
    write_json(OUT / "analysis" / "patch-selftest.json", result)
    print(result)


if __name__ == "__main__":
    main()
