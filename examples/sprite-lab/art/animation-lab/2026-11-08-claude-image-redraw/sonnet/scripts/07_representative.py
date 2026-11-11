"""07: representative frame evidence (attack pose 2 = IMPACT).

Reads the *actual Aseprite export* (representative/export-00.png) and the lossless source crop.
Writes (top level of the output folder):
  representative-source.png       exact lossless crop of the source cell (1x, RGBA)
  representative-result.png       exact copy of the Aseprite export (1x, 96x84 RGBA)
  representative-result-8x.png    the same export, nearest-neighbour x8 (viewing aid only)
  representative-comparison.png   source / result overview + scale-matched detail crops
  representative-overlay.png      source x2 with the result's silhouette (outline of opaque logical px) drawn on top
"""
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import numpy as np
from PIL import Image, ImageDraw

import compare as C
from common import OUT, log_command, read_json, sha256_file, write_json

KEY = "attack-1"
S = 4                      # source detail scale; result detail scale = round(S * 7.45) = 30
BOXES = {                  # canvas logical boxes (x0, y0, x1, y1)
    "muzzle / eye": (46, 14, 68, 30),
    "near hand / wrist (extended arm)": (66, 24, 88, 46),
    "rear thigh / calf (far leg)": (22, 52, 46, 78),
}


def main():
    log_command(["python", "scripts/07_representative.py"], "representative comparison images")
    rep = OUT / "representative"
    src = Image.open(OUT / "crops" / f"{KEY}.png").convert("RGBA")
    res = Image.open(rep / "export-00.png").convert("RGBA")
    pl = read_json(OUT / "analysis" / "placement.json")["cells"][KEY]

    shutil.copyfile(OUT / "crops" / f"{KEY}.png", OUT / "representative-source.png")
    shutil.copyfile(rep / "export-00.png", OUT / "representative-result.png")
    res.resize((res.width * 8, res.height * 8), Image.NEAREST).save(OUT / "representative-result-8x.png")

    # overview: source 1x | result x7 (nearest)
    a = C.comp(src)
    b = C.comp(res.resize((res.width * 7, res.height * 7), Image.NEAREST))
    panels = []
    for name, box in BOXES.items():
        sp, rp, sb = C.detail_pair(src, res, box, pl, S)
        panels.append((name, box, sb, sp, rp))
    col_w = max(max(p[3].width for p in panels), a.width, b.width)
    gap, head = 16, 26
    total_h = head + max(a.height, b.height) + sum(head + p[3].height + gap for p in panels) + 40
    sheet = Image.new("RGB", (col_w * 2 + gap, total_h), (18, 18, 22))
    d = ImageDraw.Draw(sheet)
    y = 4
    C.label(d, (4, y), "SOURCE  attack-v1.png cell 2 (top-right), 1x lossless crop 670x586, no resampling")
    C.label(d, (col_w + gap + 4, y), "RESULT  Aseprite export 96x84, nearest x7 (6% smaller than the source panel; detail panels below are scale-matched)", size=12)
    y += head
    sheet.paste(a, (0, y))
    sheet.paste(b, (col_w + gap, y))
    y += max(a.height, b.height) + 10
    for name, box, sb, sp, rp in panels:
        C.label(d, (4, y), f"SOURCE detail: {name}  src box {sb}  nearest x{S}  (1 src px = {S} px)", size=12)
        C.label(d, (col_w + gap + 4, y), f"RESULT detail: {name}  canvas box {box}  nearest x{int(round(7.45 * S))}  (1 logical px = {int(round(7.45 * S))} px)", size=12)
        y += head
        sheet.paste(sp, (0, y))
        sheet.paste(rp, (col_w + gap, y))
        y += sp.height + gap
    C.label(d, (4, y), "Detail panels: source x4 vs result x30 (1 logical px = 7.45 src px; 7.45 x 4 = 29.8 ~ 30, panels differ by 0.7%). Grey is only a viewing background.", size=12)
    sheet = sheet.crop((0, 0, sheet.width, y + 30))
    sheet.save(OUT / "representative-comparison.png")

    # overlay: source x2 with the result silhouette drawn on the recovered lattice
    xs0, ys0 = pl["sourceLatticeOriginSrcPx"]
    u, v = pl["translationLogicalPx"]
    k = 2
    ov = C.comp(src.resize((src.width * k, src.height * k), Image.NEAREST))
    od = ImageDraw.Draw(ov)
    arr = np.array(res)
    opaque = arr[..., 3] > 0
    H, W = opaque.shape
    # outline: draw logical-pixel edges that border transparency. logical px (cx, cy) <-> source x = x0 + (cx-u)*7.45
    def sx(cx):
        return (xs0 + (cx - u) * 7.45) * k
    def sy(cy):
        return (ys0 + (cy - v) * 7.45) * k
    for cy in range(H):
        for cx in range(W):
            if not opaque[cy, cx]:
                continue
            if cy == 0 or not opaque[cy - 1, cx]:
                od.line([(sx(cx), sy(cy)), (sx(cx + 1), sy(cy))], fill=(255, 60, 60), width=1)
            if cy == H - 1 or not opaque[cy + 1, cx]:
                od.line([(sx(cx), sy(cy + 1)), (sx(cx + 1), sy(cy + 1))], fill=(255, 60, 60), width=1)
            if cx == 0 or not opaque[cy, cx - 1]:
                od.line([(sx(cx), sy(cy)), (sx(cx), sy(cy + 1))], fill=(255, 60, 60), width=1)
            if cx == W - 1 or not opaque[cy, cx + 1]:
                od.line([(sx(cx + 1), sy(cy)), (sx(cx + 1), sy(cy + 1))], fill=(255, 60, 60), width=1)
    C.label(od, (6, 6), "source x2 (nearest) + red = silhouette of the exported 96x84 result drawn on the recovered lattice", size=14)
    ov.save(OUT / "representative-overlay.png")

    write_json(rep / "evidence.json", {
        "frame": {"motion": "attack", "pose": 2, "poseIndex0": 1, "readOrder": "top-right"},
        "sourceCrop": "crops/attack-1.png", "sourceCropSha256": sha256_file(OUT / "crops" / f"{KEY}.png"),
        "resultExport": "representative/export-00.png", "resultExportSha256": sha256_file(rep / "export-00.png"),
        "detailScale": {"source": S, "result": 30, "note": "1 logical px = 7.45 source px; 7.45*4 = 29.8, drawn as 30"},
        "detailBoxes": {n: {"canvas": list(b), "sourceBox": list(sb)} for n, b, sb, _, _ in panels},
        "files": {n: sha256_file(OUT / n) for n in ("representative-source.png", "representative-result.png",
                                                    "representative-result-8x.png", "representative-comparison.png",
                                                    "representative-overlay.png")},
    })
    print("wrote representative images", sheet.size)


if __name__ == "__main__":
    main()
