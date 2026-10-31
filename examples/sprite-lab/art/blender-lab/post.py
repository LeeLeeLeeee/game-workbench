"""Turn the raw Blender passes into palette strips, a normal map and previews.

Run from examples/sprite-lab (system Python 3 + Pillow + NumPy):
    python3 art/blender-lab/post.py

Reads  art/blender-lab/build/render-*.npy, render-meta.json (from render.py),
       palettes/sprite-lab.gpl, assets/characters/knight/{idle,walk}.png (read only)
Writes art/blender-lab/out/
         walk-3d-toon.png        toon pass -> 24-color palette + ink lines + 1 px outline
         walk-3d-albedo.png      flat colors, same lines/outline
         walk-3d-normal.png      Godot/OpenGL normal map (+y up, flat = 128,128,255),
                                 alpha identical to the color strips
         walk-3d-toon-face.png   variant: idle key-frame face stamped at the head bone
         walk-3d-lit-preview.gif albedo x stepped N.L with an orbiting point light, 4x
         walk-3d-meta.json       checks and numbers quoted in README.md
       art/blender-lab/review/   4x / 1x review sheets
"""
import json
import os
import time

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
LAB = os.path.abspath(os.path.join(HERE, "..", ".."))       # examples/sprite-lab
BUILD = os.path.join(HERE, "build")
OUT = os.path.join(HERE, "out")
REVIEW = os.path.join(HERE, "review")
GPL = os.path.join(LAB, "palettes", "sprite-lab.gpl")
IDLE = os.path.join(LAB, "assets", "characters", "knight", "idle.png")
WALK = os.path.join(LAB, "assets", "characters", "knight", "walk.png")

W, H, N = 80, 64, 8
INK = 0                      # palette index of #14121a
LINE_DEPTH = 2.0             # px of depth jump between two line groups -> internal ink line
FACE_GROUP = 2               # aux line group of face + eye cards (build_knight.py)
NEAR_LEG, FAR_LEG = 11, 12
# idle key frame face: eye (iris) top-left pixel and the stamp box (inclusive)
IDLE_EYE = (35, 24)
FACE_BOX = (33, 21, 38, 27)  # x0, y0, x1, y1 in the idle frame
FACE_COLORS = {0, 4, 10, 17, 18, 19, 23}


def load_palette():
    cols = []
    for line in open(GPL):
        parts = line.split()
        if len(parts) >= 3 and all(p.isdigit() for p in parts[:3]):
            cols.append(tuple(int(p) for p in parts[:3]))
    assert len(cols) == 24, len(cols)
    return np.array(cols, dtype=np.int32)


def to_srgb8(lin):
    x = np.clip(lin, 0.0, 1.0)
    s = np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1 / 2.4) - 0.055)
    return np.floor(s * 255 + 0.5).astype(np.int32)


def quantize(rgb8, pal):
    d = ((rgb8[..., None, :] - pal[None, None, None, :, :]) ** 2).sum(-1)
    idx = d.argmin(-1)
    return idx, np.sqrt(d.min(-1))


def shift(a, dy, dx, fill=False):
    out = np.full_like(a, fill)
    ys = slice(max(dy, 0), a.shape[-2] + min(dy, 0))
    yd = slice(max(-dy, 0), a.shape[-2] + min(-dy, 0))
    xs = slice(max(dx, 0), a.shape[-1] + min(dx, 0))
    xd = slice(max(-dx, 0), a.shape[-1] + min(-dx, 0))
    out[..., ys, xs] = a[..., yd, xd]
    return out


NB4 = ((-1, 0), (1, 0), (0, -1), (0, 1))


def internal_lines(mask, group, depth):
    """Ink on the farther pixel where two different line groups meet with a depth jump."""
    line = np.zeros_like(mask)
    for dy, dx in NB4:
        qm = shift(mask, dy, dx)
        qg = shift(group, dy, dx, fill=-1)
        qd = shift(depth, dy, dx, fill=0.0)
        line |= mask & qm & (qg != group) & (depth - qd > LINE_DEPTH)
    return line


def outline(mask):
    grown = mask.copy()
    for dy, dx in NB4:
        grown |= shift(mask, dy, dx)
    return grown & ~mask


def rim_normals(mask, ring):
    """Outline pixels get a normal pointing away from the silhouette."""
    vx = np.zeros(mask.shape, np.float64)
    vy = np.zeros(mask.shape, np.float64)
    for dy, dx in NB4:
        q = shift(mask, dy, dx)          # q[y, x] = mask[y - dy, x - dx]
        vx += q * dx
        vy += q * dy
    # direction from the filled neighbor to this pixel; image y down -> normal y up
    n = np.stack([vx, -vy, np.full(mask.shape, 0.8)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return np.where(ring[..., None], n, 0.0)


def encode_normal(n):
    n = n / np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-9)
    return np.floor((n * 0.5 + 0.5) * 255 + 0.5).astype(np.int32)


def strip(frames):
    return np.concatenate(list(frames), axis=1)


def rgba_from_idx(idx, alpha, pal):
    rgb = pal[idx]
    return np.concatenate([rgb, np.where(alpha, 255, 0)[..., None]], -1).astype(np.uint8)


def save(arr, path, scale=1):
    im = Image.fromarray(arr.astype(np.uint8), "RGBA")
    if scale != 1:
        im = im.resize((im.width * scale, im.height * scale), Image.NEAREST)
    im.save(path, optimize=False)


def on_bg(rgba, bg):
    a = rgba[..., 3:4] / 255.0
    out = rgba[..., :3] * a + np.array(bg) * (1 - a)
    return np.concatenate([out, np.full(rgba.shape[:-1] + (1,), 255)], -1).astype(np.uint8)


def bbox(m):
    ys, xs = np.nonzero(m)
    return int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())


def main():
    t0 = time.time()
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(REVIEW, exist_ok=True)
    pal = load_palette()
    meta_in = json.load(open(os.path.join(BUILD, "render-meta.json")))
    raw = {m: np.load(os.path.join(BUILD, f"render-{m}.npy")).astype(np.float64)
           for m in ("toon", "albedo", "normal", "aux")}
    report = {"input": {"renderTimingsSec": meta_in["timingsSec"], "camera": meta_in["camera"]}}

    # ---- 1. hard edges: alpha must be exactly 0 or 1, same in every pass
    alphas = {m: raw[m][..., 3] for m in raw}
    vals = np.unique(np.concatenate([a.ravel() for a in alphas.values()]))
    assert set(vals.tolist()) <= {0.0, 1.0}, f"partial alpha (AA) found: {vals}"
    mask = alphas["albedo"] > 0.5
    for m, a in alphas.items():
        assert np.array_equal(a > 0.5, mask), f"silhouette of {m} differs"
    report["aa"] = {"alphaValues": vals.tolist(), "silhouetteSameAllPasses": True}

    # ---- 2. palette quantization (should be exact: shaders emit palette colors)
    idx, err = {}, {}
    for m in ("toon", "albedo"):
        rgb8 = to_srgb8(raw[m][..., :3])
        i, d = quantize(rgb8, pal)
        idx[m] = i
        err[m] = float(d[mask].max())
        distinct = np.unique(rgb8[mask].reshape(-1, 3), axis=0)
        report.setdefault("quantize", {})[m] = {
            "maxDistanceToPalette": round(err[m], 3), "distinctRawColors": int(len(distinct))}
    assert max(err.values()) <= 2.0, f"intermediate colors in render: {err}"

    # ---- 3. ink: internal lines + 1 px silhouette outline
    group = np.rint(raw["aux"][..., 0] * 100).astype(np.int32)
    depth = raw["aux"][..., 1] * 1000.0
    lines = np.stack([internal_lines(mask[f], group[f], depth[f]) for f in range(N)])
    ring = np.stack([outline(mask[f]) for f in range(N)])
    alpha = mask | ring
    assert not alpha[:, 0, :].any() and not alpha[:, -1, :].any() and \
        not alpha[:, :, 0].any() and not alpha[:, :, -1].any(), "sprite touches the frame edge"
    final = {}
    for m in ("toon", "albedo"):
        i = idx[m].copy()
        i[lines | ring] = INK
        i[~alpha] = 0
        final[m] = i

    # ---- 4. normal map: geometry normal inside, outward rim normal on the outline
    n_geo = raw["normal"][..., :3] * 2.0 - 1.0
    n_all = np.where(mask[..., None], n_geo, 0.0)
    n_all += np.stack([rim_normals(mask[f], ring[f]) for f in range(N)])
    nrgb = encode_normal(np.where(alpha[..., None], n_all, np.array([0, 0, 1.0])))
    normal_rgba = np.concatenate([nrgb, np.where(alpha, 255, 0)[..., None]], -1).astype(np.uint8)
    normal_rgba[~alpha] = 0

    toon_rgba = rgba_from_idx(final["toon"], alpha, pal)
    albedo_rgba = rgba_from_idx(final["albedo"], alpha, pal)
    toon_rgba[~alpha] = 0
    albedo_rgba[~alpha] = 0
    save(strip(toon_rgba), os.path.join(OUT, "walk-3d-toon.png"))
    save(strip(albedo_rgba), os.path.join(OUT, "walk-3d-albedo.png"))
    save(strip(normal_rgba), os.path.join(OUT, "walk-3d-normal.png"))
    for name, arr in (("toon", toon_rgba), ("albedo", albedo_rgba), ("normal", normal_rgba)):
        assert np.array_equal(arr[..., 3] > 0, alpha), name

    # ---- 5. per-frame numbers
    head_px = [fr["headPx"] for fr in meta_in["frames"]]
    frames = []
    eye_boxes = []
    for f in range(N):
        x0, y0, x1, y1 = bbox(alpha[f])
        eye = final["toon"][f] == 23
        eb = bbox(eye) if eye.any() else None
        eye_boxes.append(eb)
        near = group[f] == NEAR_LEG
        far = group[f] == FAR_LEG
        fr = {"frame": f + 1, "bbox": [x0, y0, x1, y1], "topY": y0, "bottomY": y1,
              "height": y1 - y0 + 1, "headBonePx": head_px[f],
              "eyePixels": int(eye.sum()), "eyeBox": eb,
              "nearLegMeanX": round(float(np.nonzero(near & mask[f])[1].mean()), 1) if near.any() else None,
              "farLegMeanX": round(float(np.nonzero(far & mask[f])[1].mean()), 1) if far.any() else None,
              "nearFootLowestRowX": None, "farFootLowestRowX": None,
              "toonColors": sorted(set(np.unique(final["toon"][f][alpha[f]]).tolist())),
              "internalLinePixels": int(lines[f].sum())}
        frames.append(fr)
    report["frames"] = frames

    # head region identity: crop the head (rows above the neck) shifted by the bone's whole-px offset
    hy0 = [int(round(h[1] - head_px[0][1])) for h in head_px]
    hx0 = [int(round(h[0] - head_px[0][0])) for h in head_px]
    assert all(abs(h[1] - head_px[0][1] - d) < 1e-3 for h, d in zip(head_px, hy0)), "head moved by a non-integer px"
    head_rows = (frames[0]["topY"], int(head_px[0][1]) + 1)   # top of helmet .. head joint row
    ref = None
    diffs = []
    for f in range(N):
        y0, y1 = head_rows[0] + hy0[f], head_rows[1] + hy0[f]
        crop = (final["toon"][f][y0:y1, 12:52], alpha[f][y0:y1, 12:52], group[f][y0:y1, 12:52])
        head_m = np.isin(crop[2], [1, 2, 3]) & crop[1]
        if ref is None:
            ref = (crop[0], head_m)
        both = head_m & ref[1]
        diffs.append({"frame": f + 1, "headPixels": int(head_m.sum()),
                      "colorDiffVsFrame1": int((crop[0][both] != ref[0][both]).sum()),
                      "maskDiffVsFrame1": int((head_m ^ ref[1]).sum())})
    report["headIdentity"] = {"rows": list(head_rows), "boneOffsetY": hy0, "boneOffsetX": hx0, "perFrame": diffs}

    # ---- 6. face overlay variant (idle key frame face stamped at the head bone)
    idle = np.array(Image.open(IDLE).convert("RGBA"))[:, :W].astype(np.int32)
    lut = {tuple(c): i for i, c in enumerate(pal.tolist())}
    face_rgba = toon_rgba.copy()
    stamps = []
    eb1 = eye_boxes[0]
    base_dx, base_dy = eb1[0] - IDLE_EYE[0], eb1[1] - IDLE_EYE[1]
    for f in range(N):
        dx, dy = base_dx + hx0[f], base_dy + hy0[f]
        n_px = 0
        x0, y0, x1, y1 = FACE_BOX
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                p = idle[y, x]
                if p[3] == 0:
                    continue
                ci = lut.get(tuple(p[:3].tolist()))
                if ci not in FACE_COLORS:
                    continue
                tx, ty = x + dx, y + dy
                if group[f][ty, tx] != FACE_GROUP or not mask[f][ty, tx] or lines[f][ty, tx]:
                    continue
                face_rgba[f, ty, tx] = [*pal[ci], 255]
                n_px += 1
        stamps.append({"frame": f + 1, "offset": [dx, dy], "pixelsStamped": n_px})
    save(strip(face_rgba), os.path.join(OUT, "walk-3d-toon-face.png"))
    report["faceOverlay"] = {"idleEye": list(IDLE_EYE), "idleBox": list(FACE_BOX),
                             "renderEyeFrame1": list(eb1[:2]), "stamps": stamps,
                             "rule": "offset = render eye top-left in frame 1 - idle eye + head bone whole-px offset; "
                                     "only idle pixels of face colors, only onto rendered face pixels (aux group 2) "
                                     "that are not ink"}

    # ---- 7. lit preview: albedo x stepped N.L, light orbiting the sprite
    n_dec = normal_rgba[..., :3].astype(np.float64) / 255.0 * 2.0 - 1.0
    alb = albedo_rgba[..., :3].astype(np.float64)
    gif = []
    steps, ambient, k_light = 4, 0.30, 0.95
    n_gif = 32
    cx, cy, rad, lz = 36.0, 34.0, 30.0, 18.0
    lit_sheet = []
    for k in range(n_gif):
        f = k % N
        ang = 2 * np.pi * k / n_gif + np.pi * 0.75       # start upper left
        lx, ly = cx + rad * np.cos(ang), cy - rad * np.sin(ang)
        ys, xs = np.mgrid[0:H, 0:W]
        L = np.stack([lx - xs, -(ly - ys), np.full(xs.shape, lz)], -1)
        L /= np.linalg.norm(L, axis=-1, keepdims=True)
        ndl = np.clip((n_dec[f] * L).sum(-1), 0, 1)
        q = np.minimum(np.floor(ndl * steps), steps - 1) / (steps - 1)
        col = np.clip(alb[f] * (ambient + k_light * q)[..., None], 0, 255)
        img = np.zeros((H, W, 3))
        img[:] = (26, 24, 34)
        img[alpha[f]] = col[alpha[f]]
        lxi, lyi = int(round(lx)), int(round(ly))
        img[max(lyi - 1, 0):lyi + 1, max(lxi - 1, 0):lxi + 1] = (255, 220, 120)
        im = Image.fromarray(img.astype(np.uint8), "RGB").resize((W * 4, H * 4), Image.NEAREST)
        gif.append(im)
        if k % 8 == 0 or k in (4, 12, 20, 28):
            lit_sheet.append(np.array(im))
    gif[0].save(os.path.join(OUT, "walk-3d-lit-preview.gif"), save_all=True, append_images=gif[1:],
                duration=110, loop=0, optimize=False, disposal=1)
    Image.fromarray(np.concatenate(lit_sheet[:8], axis=1)).save(os.path.join(REVIEW, "lit-steps-4x.png"))
    report["litPreview"] = {"gifFrames": n_gif, "lightSteps": steps, "ambient": ambient,
                            "lightHeightPx": lz, "orbitRadiusPx": rad, "scale": 4}

    # ---- 8. review sheets
    shipped = np.array(Image.open(WALK).convert("RGBA"))
    shipped_f = np.stack([shipped[:, i * W:(i + 1) * W] for i in range(N)])
    leg_dbg = np.zeros((N, H, W, 4), np.uint8)
    leg_dbg[mask] = (90, 90, 90, 255)
    leg_dbg[mask & (group == NEAR_LEG)] = (230, 120, 40, 255)
    leg_dbg[mask & (group == FAR_LEG)] = (60, 140, 230, 255)
    rows_ = [shipped_f, toon_rgba, face_rgba, albedo_rgba, normal_rgba, leg_dbg]
    for bg, tag in (((232, 232, 232), "light"), ((16, 16, 16), "dark")):
        sheet = np.concatenate([on_bg(strip(r), bg) for r in rows_], axis=0)
        save(sheet, os.path.join(REVIEW, f"compare-4x-{tag}.png"), 4)
        sheet1 = np.concatenate([on_bg(strip(r), bg) for r in rows_[:4]], axis=0)
        save(sheet1, os.path.join(REVIEW, f"compare-1x-{tag}.png"), 1)
    # onion skin of the toon frames (alpha 1/3), red line = row 61
    onion = np.zeros((H, W, 3))
    onion[:] = 232
    for f in range(N):
        a = alpha[f][..., None] * 0.28
        onion = onion * (1 - a) + toon_rgba[f][..., :3] * a
    onion[61, :] = onion[61, :] * 0.5 + np.array([220, 40, 40]) * 0.5
    Image.fromarray(onion.astype(np.uint8)).resize((W * 4, H * 4), Image.NEAREST).save(
        os.path.join(REVIEW, "onion-4x.png"))

    report["postSec"] = round(time.time() - t0, 2)
    with open(os.path.join(OUT, "walk-3d-meta.json"), "w") as fh:
        json.dump(report, fh, indent=1)
    for fr in frames:
        print(fr["frame"], "bbox", fr["bbox"], "h", fr["height"], "eye", fr["eyePixels"], fr["eyeBox"],
              "legs near/far x", fr["nearLegMeanX"], fr["farLegMeanX"], "lines", fr["internalLinePixels"])
    print("quantize", report["quantize"])
    print("head", [(d["colorDiffVsFrame1"], d["maskDiffVsFrame1"]) for d in diffs])
    print("face stamps", [s["pixelsStamped"] for s in stamps])
    print("post", report["postSec"], "s")


if __name__ == "__main__":
    main()
