"""Turn generated reference images into target-size seed frames for the artists.

  python3 seed_ref.py <out_dir> --ref <standing.png> [--walk <3x3 sheet.png>] [--height 48]
                      [--canvas 64] [--ground 61] [--colors 28]

The seeds are box-downscaled to the target height and put on the canvas with the soles on the
ground row, so every artist starts from the same size and position. They stay blurry on purpose:
artists redraw them as clean palette rows (spec 8-1); nothing here goes into the rig.
Writes <name>.png (1x), sheet-8x.png (all seeds side by side) and colors.json (a k-means
suggestion of the reference colours, darkest first) to <out_dir>.
"""
import argparse
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.dont_write_bytecode = True


def figure(im: Image.Image) -> Image.Image:
    a = np.array(im.convert("RGBA"))
    ys, xs = np.nonzero(a[..., 3] > 128)
    return im.convert("RGBA").crop((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1))


def seed(fig: Image.Image, scale: float, canvas: int, ground: int, cx: float) -> Image.Image:
    w, h = max(1, round(fig.width * scale)), max(1, round(fig.height * scale))
    small = np.array(fig.resize((w, h), Image.BOX))
    small[..., 3] = np.where(small[..., 3] > 110, 255, 0)
    out = Image.new("RGBA", (canvas, canvas))
    out.paste(Image.fromarray(small), (round(cx - w / 2), ground + 1 - h))
    return out


def head_centre(fig: Image.Image) -> float:
    """x centre of the top third (the head), so walk frames line up by the head, not the stride."""
    a = np.array(fig)[: fig.height // 3, :, 3] > 128
    xs = np.nonzero(a.any(0))[0]
    return (xs.min() + xs.max() + 1) / 2


def suggest_colors(frames: list[Image.Image], k: int) -> list[str]:
    px = np.concatenate([np.array(f)[np.array(f)[..., 3] == 255][:, :3] for f in frames]).astype(float)
    rng = np.random.default_rng(0)
    c = px[rng.choice(len(px), k, replace=False)]
    for _ in range(20):
        lab = ((px[:, None] - c[None]) ** 2).sum(-1).argmin(1)
        c = np.array([px[lab == i].mean(0) if (lab == i).any() else c[i] for i in range(k)])
    c = c[np.argsort(c @ [0.299, 0.587, 0.114])]
    return ["#%02x%02x%02x" % tuple(int(round(v)) for v in row) for row in c]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("out")
    ap.add_argument("--ref", required=True)
    ap.add_argument("--walk")
    ap.add_argument("--height", type=int, default=48)
    ap.add_argument("--canvas", type=int, default=64)
    ap.add_argument("--ground", type=int, default=61)
    ap.add_argument("--colors", type=int, default=28)
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)

    ref = figure(Image.open(a.ref))
    scale = a.height / ref.height
    mid = a.canvas / 2
    seeds = {"idle": seed(ref, scale, a.canvas, a.ground, mid)}
    if a.walk:
        sheet = Image.open(a.walk).convert("RGBA")
        cw, ch = sheet.width // 3, sheet.height // 3
        cells = [figure(sheet.crop((c * cw, r * ch, (c + 1) * cw, (r + 1) * ch))) for r, c in list(np.ndindex(3, 3))[:8]]
        s = a.height / max(f.height for f in cells)  # the tallest walk pose matches the standing height
        for i, f in enumerate(cells, 1):
            seeds[f"walk-{i}"] = seed(f, s, a.canvas, a.ground, mid + (f.width / 2 - head_centre(f)) * s)
    for name, im in seeds.items():
        im.save(out / f"{name}.png")
    n = len(seeds)
    sheet8 = Image.new("RGBA", (a.canvas * 8 * n, a.canvas * 8), (232, 232, 232, 255))
    for i, im in enumerate(seeds.values()):
        sheet8.alpha_composite(im.resize((a.canvas * 8, a.canvas * 8), Image.NEAREST), (i * a.canvas * 8, 0))
    sheet8.save(out / "sheet-8x.png")
    (out / "colors.json").write_text(json.dumps({"suggested": suggest_colors(list(seeds.values()), a.colors)}, indent=1) + "\n")
    print(json.dumps({"out": str(out), "seeds": list(seeds), "scale": round(scale, 4)}))


if __name__ == "__main__":
    main()
