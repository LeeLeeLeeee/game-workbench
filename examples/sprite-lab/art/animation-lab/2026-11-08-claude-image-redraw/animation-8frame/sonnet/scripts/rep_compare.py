"""representative-source.png / representative-comparison.png from actual Aseprite exports (old source-4pose ASE, new representative ASE)."""
import sys
from PIL import Image, ImageDraw
from lib import *
from ase_tools import run

def export_src(motion):
    d = OUT / "work" / f"src-{motion}"
    d.mkdir(parents=True, exist_ok=True)
    if not (d / "00.png").exists():
        run(["-b", OUT / motion / "source-4pose.aseprite", "--save-as", d / "{frame00}.png"], f"export frames of {motion}/source-4pose.aseprite for comparison")
    return [load(d / f"{i:02d}.png") for i in range(4)]

def panel(im_arr, box, scale, bg=(232, 228, 220)):
    im = Image.fromarray(im_arr, "RGBA").crop(box)
    big = im.resize((im.width * scale, im.height * scale), Image.NEAREST)
    c = Image.new("RGBA", big.size, bg + (255,))
    c.alpha_composite(big)
    return c

def labelled(img, text):
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, 8 * len(text) + 6, 14], fill=(255, 255, 255, 255))
    d.text((3, 1), text, fill=(180, 0, 0, 255))
    return img

def row(imgs, gap=6, bg=(250, 250, 250)):
    w = sum(i.width for i in imgs) + gap * (len(imgs) + 1)
    h = max(i.height for i in imgs) + 2 * gap
    c = Image.new("RGBA", (w, h), bg + (255,))
    x = gap
    for i in imgs:
        c.alpha_composite(i, (x, gap)); x += i.width + gap
    return c

def stack(rows, gap=6):
    w = max(r.width for r in rows)
    h = sum(r.height for r in rows) + gap * (len(rows) + 1)
    c = Image.new("RGBA", (w, h), (250, 250, 250, 255))
    y = gap
    for r in rows:
        c.alpha_composite(r, (0, y)); y += r.height + gap
    return c

if __name__ == "__main__":
    src = export_src("walk")
    new = load(OUT / "representative-result.png")
    crop0 = Image.open(OLD / "crops" / "walk-0.png").convert("RGBA")          # hi-res source cut, pose 1 (read-only)
    crop2 = Image.open(OLD / "crops" / "walk-2.png").convert("RGBA")
    full = (6, 8, 82, 80)
    hs = 84 * 8
    def hires(im):
        s = hs / im.height
        im = im.resize((round(im.width * s), hs), Image.LANCZOS)
        bgc = Image.new("RGBA", im.size, (232, 228, 220, 255)); bgc.alpha_composite(im); return bgc
    # representative-source.png : what the new pose is built from / compared against
    r1 = row([labelled(hires(crop0), "source sheet pose 1 (hi-res crop)"), labelled(panel(src[0], (0, 0, 96, 84), 8), "old recovered pose 1 (ASE export)"),
              labelled(panel(src[2], (0, 0, 96, 84), 8), "old recovered pose 3 (ASE export)")])
    r1.convert("RGB").save(OUT / "representative-source.png")
    # representative-comparison.png : whole body + enlarged near arm / rear thigh+calf / far leg / face
    rows = [row([labelled(hires(crop0), "source pose 1 (hi-res)"), labelled(panel(src[0], full, 8), "old recovered pose 1"),
                 labelled(panel(src[2], full, 8), "old recovered pose 3"), labelled(panel(new, full, 8), "NEW role 5 (ASE export)")])]
    crops = [("near hand/wrist/elbow", (22, 29, 46, 52), 11), ("rear thigh+calf+foot (near leg in role 5)", (20, 52, 50, 79), 10),
             ("forward leg (far leg in role 5)", (44, 46, 76, 79), 9), ("face", (42, 11, 70, 31), 11)]
    for name, box, s in crops:
        rows.append(row([labelled(panel(src[0], box, s), f"old 1 {name}"), labelled(panel(src[2], box, s), "old 3"), labelled(panel(new, box, s), "NEW role 5")]))
    stack(rows).convert("RGB").save(OUT / "representative-comparison.png")
    Image.fromarray(new, "RGBA").resize((96 * 8, 84 * 8), Image.NEAREST).save(OUT / "representative-result-8x.png")
    print("ok")
