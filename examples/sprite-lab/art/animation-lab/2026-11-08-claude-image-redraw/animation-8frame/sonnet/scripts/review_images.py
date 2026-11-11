"""review/<motion>-4x-light|dark.png (all 8), -limbs.png (both hands + both legs, all 8), -onion.png (adjacent + last->first), optional GIFs.  Source = exported frames."""
import sys
from PIL import Image, ImageDraw
from lib import *

REQ = read_json(OUT.parent / "request.json")
LIGHT, DARK = (232, 228, 220), (24, 26, 32)
CROPS = {   # (arm crop, leg crop)
    "idle": ((18, 26, 80, 58), (16, 46, 80, 79)),
    "walk": ((18, 26, 80, 58), (14, 46, 80, 79)),
    "attack": ((16, 24, 92, 62), (14, 46, 80, 79)),
}


def frames(m):
    return [load(OUT / m / "frames" / f"{i:02d}.png") for i in range(8)]


def tile(imgs, cols, bg, pad=4, labels=True):
    w, h = imgs[0].size
    rows = (len(imgs) + cols - 1) // cols
    c = Image.new("RGB", (cols * (w + pad) + pad, rows * (h + pad) + pad), bg)
    d = ImageDraw.Draw(c)
    for i, im in enumerate(imgs):
        x, y = pad + (i % cols) * (w + pad), pad + (i // cols) * (h + pad)
        base = Image.new("RGBA", im.size, bg + (255,)); base.alpha_composite(im.convert("RGBA")); c.paste(base.convert("RGB"), (x, y))
        if labels:
            d.text((x + 3, y + 2), str(i + 1), fill=(255, 60, 60) if bg == DARK else (200, 0, 0))
    return c


def up(f, scale, box=None):
    im = Image.fromarray(f, "RGBA")
    if box:
        im = im.crop(box)
    return im.resize((im.width * scale, im.height * scale), Image.NEAREST)


def onion(a, b, scale=3):
    A, B = Image.fromarray(a, "RGBA"), Image.fromarray(b, "RGBA")
    def tint(im, col):
        arr = np.array(im); m = arr[..., 3] > 0
        out = np.zeros_like(arr); out[m] = (*col, 150)
        return Image.fromarray(out, "RGBA")
    c = Image.new("RGBA", A.size, LIGHT + (255,))
    c.alpha_composite(tint(A, (30, 90, 255))); c.alpha_composite(tint(B, (255, 60, 40)))
    return c.crop((6, 8, 92, 80)).resize((86 * scale, 72 * scale), Image.NEAREST).convert("RGB")


def make(m):
    fr = frames(m)
    cfg = REQ["motions"][m]
    (OUT / "review").mkdir(exist_ok=True)
    for name, bg in (("light", LIGHT), ("dark", DARK)):
        tile([up(f, 4, (4, 8, 92, 80)) for f in fr], 4, bg).save(OUT / "review" / f"{m}-4x-{name}.png")
    arm, leg = CROPS[m]
    a = tile([up(f, 5, arm) for f in fr], 4, LIGHT); l = tile([up(f, 5, leg) for f in fr], 4, LIGHT)
    c = Image.new("RGB", (max(a.width, l.width), a.height + l.height + 6), (250, 250, 250))
    c.paste(a, (0, 0)); c.paste(l, (0, a.height + 6)); c.save(OUT / "review" / f"{m}-limbs.png")
    on = [onion(fr[i], fr[(i + 1) % 8]) for i in range(8)]
    tile(on, 4, (250, 250, 250), labels=False).save(OUT / "review" / f"{m}-onion.png")
    # playback GIFs built from the exported frames with the exact per-frame times (blue = onion not used here)
    for name, bg in (("light", LIGHT),):
        imgs = []
        for f in fr:
            base = Image.new("RGBA", (96 * 4, 84 * 4), bg + (255,)); base.alpha_composite(up(f, 4)); imgs.append(base.convert("P", palette=Image.ADAPTIVE))
        kw = {"loop": 0} if cfg["loop"] else {}
        imgs[0].save(OUT / "review" / f"{m}-4x-{name}.gif", save_all=True, append_images=imgs[1:], duration=cfg["durations"], disposal=2, **kw)


if __name__ == "__main__":
    for m in ("idle", "walk", "attack"):
        make(m)
    print(sorted(p.name for p in (OUT / "review").iterdir()))
