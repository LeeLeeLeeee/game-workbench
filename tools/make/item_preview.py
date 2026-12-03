"""A coordinate guide for choosing and checking an item's grip on its actual pixels."""
import numpy as np
from PIL import Image, ImageDraw


def icon_length(icon, grip):
    ys, xs = np.where(icon[..., 3] == 255)
    if not len(xs):
        raise ValueError("확정한 아이콘이 비어 있습니다.")
    return float(np.hypot(xs - grip[0], ys - grip[1]).max())


def grip_sheet(img, grip=None):
    scale, pad = 12, 24
    h, w = img.shape[:2]
    out = Image.new("RGBA", (w * scale + pad, h * scale + pad), (36, 40, 48, 255))
    out.alpha_composite(Image.fromarray(img).resize((w * scale, h * scale), Image.Resampling.NEAREST), (pad, pad))
    draw = ImageDraw.Draw(out)
    for x in range(w + 1):
        xx = pad + x * scale
        draw.line((xx, pad, xx, pad + h * scale), fill=(110, 115, 125, 110))
        if x < w and x % 2 == 0:
            draw.text((xx + 1, 8), str(x), fill="white")
    for y in range(h + 1):
        yy = pad + y * scale
        draw.line((pad, yy, pad + w * scale, yy), fill=(110, 115, 125, 110))
        if y < h and y % 2 == 0:
            draw.text((1, yy), str(y), fill="white")
    if grip is not None:
        x, y = (pad + (v + 0.5) * scale for v in grip)
        draw.ellipse((x - 7, y - 7, x + 7, y + 7), outline="#ff3b70", width=2)
        draw.line((x - 10, y, x + 10, y), fill="#ff3b70", width=2)
        draw.line((x, y - 10, x, y + 10), fill="#ff3b70", width=2)
    return out
