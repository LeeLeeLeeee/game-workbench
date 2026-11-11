import shutil, sys
from lib import *
from ase_tools import run
rep = OUT / "walk" / "representative"
for p in rep.glob("final-role5*.png"):
    p.unlink()
run(["-b", OUT / "walk" / "draft.aseprite", "--frame-range", "4,4", "--save-as", rep / "final-role5.png"], "export role 5 (frame 5) of the final walk/draft.aseprite as the representative")
got = sorted(rep.glob("final-role5*.png"))[0]
shutil.copyfile(got, OUT / "representative-result.png")
assert (load(OUT / "representative-result.png") == load(OUT / "walk" / "frames" / "04.png")).all()
print("representative-result.png == walk/frames/04.png (Aseprite export of the final walk draft, frame 5)")
