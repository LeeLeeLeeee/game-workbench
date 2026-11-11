"""Representative first: walk role 5 (far-leg-forward contact), the opposite-leg pose the old source never drew."""
import json, shutil
from lib import *
from rig import *
from build_walk import *
from ase_tools import *

PAT5 = [(34, 35, '#181317'), (62, 40, '#181317')]   # explicit patches: two fur pixels left exposed on the silhouette at the near/far shoulder


def make_f5():
    P = pose(0)
    f = compose(0, True, P.lit.ball, -8, P.dark.ball, 12, na_angle=-12, fa_angle=14)
    apply_patch(f, PAT5)
    return f


if __name__ == "__main__":
    rep = OUT / "walk" / "representative"
    rep.mkdir(parents=True, exist_ok=True)
    f5 = make_f5()
    comps = components(alpha(f5), diag=True)
    assert len(comps) == 1, f"isolated parts: {[int(c.sum()) for c in comps]}"
    info = apply(OUT / "walk" / "source-4pose.aseprite", rep / "draft-representative.aseprite",
                 [{"index": 5, "copyOf": 1, "final": f5}], durations={5: 100},
                 tag={"name": "representative-role5", "from": 5, "to": 5}, drop_tags=False)
    print(info)
    run(["-b", rep / "draft-representative.aseprite", "--frame-range", "4,4", "--save-as", rep / "export-role5.png"], "export representative frame 5")
    run(["-b", rep / "draft-representative.aseprite", "--sheet", rep / "export-sheet.png", "--sheet-type", "horizontal", "--data", rep / "export.json",
         "--format", "json-array", "--list-tags", "--list-layers"], "export representative sheet+json")
    got = sorted(rep.glob("export-role5*.png"))
    print(got)
    shutil.copyfile(got[0], OUT / "representative-result.png")
    exp = load(OUT / "representative-result.png")
    print("export == numpy prototype:", bool((exp == f5).all()), " edited pixels vs key W0:", info["frames"][0]["editedPixels"])
