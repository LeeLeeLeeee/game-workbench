"""Read-only part quality checks. Pixel centres and positive angles follow rig2d (CCW on screen)."""
import math

import numpy as np
from PIL import Image, ImageDraw

from pixel import N8

# All quality thresholds live here; RUNBOOK.md explains their units and interpretation.
QUALITY_LIMITS = {"angle": 15, "min_radius": 3, "max_radius": 12, "min_gap": 4, "gap_width": 0.65,
                  "min_interior_gap": 2, "interior_width": 0.2, "loose_width": 0.5,
                  "cluster_cells": 8, "foreign_share": 0.2, "dominant_share": 0.5, "neighbour_radius": 2}


def pieces(mask):
    unseen = set(zip(*np.nonzero(mask)))
    while unseen:
        seed = unseen.pop()
        group, todo = [seed], [seed]
        while todo:
            y, x = todo.pop()
            for dy, dx in N8:
                p = (y + dy, x + dx)
                if p in unseen:
                    unseen.remove(p)
                    group.append(p)
                    todo.append(p)
        yield group


def grow(mask, radius=1):
    h, w = mask.shape
    padded = np.pad(mask, radius)
    return np.logical_or.reduce([padded[y:y + h, x:x + w]
                                 for y in range(radius * 2 + 1) for x in range(radius * 2 + 1)])


def rotate(img, pivot, degrees):
    """Inverse-map destination pixel centres, nearest neighbour, without smoothing or scaling."""
    y, x = np.indices(img.shape[:2])
    c, s = math.cos(math.radians(degrees)), math.sin(math.radians(degrees))
    dx, dy = x - pivot[0], y - pivot[1]
    sx = np.floor(pivot[0] + dx * c - dy * s + 0.5).astype(int)
    sy = np.floor(pivot[1] + dx * s + dy * c + 0.5).astype(int)
    inside = (sx >= 0) & (sx < img.shape[1]) & (sy >= 0) & (sy < img.shape[0])
    out = np.zeros_like(img)
    out[inside] = img[sy[inside], sx[inside]]
    return out


def compose(images):
    out = np.zeros_like(images[0])
    for img in images:
        mask = img[..., 3] > 0
        out[mask] = img[mask]
    return out


def moving_joints(rig):
    """One moving attachment per slot; skip root and bones grouped into the same rigid part."""
    slots = [s for s in rig["slots"] if s["part"] is not None]
    owners = {b: s["part"] for s in slots for b in s.get("bones", [s["bone"]])}
    bones = {b["name"]: b for b in rig["bones"]}
    for slot in slots:
        bone = bones[slot["bone"]]
        parent = bone["parent"]
        while parent is not None and owners.get(parent) in (None, slot["part"]):
            parent = bones[parent]["parent"]
        if parent is not None:
            yield {"joint": bone["name"], "part": slot["part"], "parent": owners[parent], "pivot": bone["pivot"]}


def joint_size(rig, joint, mask):
    """Measure the child's cross-section at the pivot, perpendicular to its bone."""
    bone = next(b for b in rig["bones"] if b["name"] == joint["joint"])
    ends = [c["pivot"] for c in rig["bones"] if c["parent"] == bone["name"]]
    ends += [c["end"] for c in rig.get("ik", {}).values() if c["bones"][-1] == bone["name"]]
    end = ends[0] if ends else rig.get("tips", {}).get(bone["name"])
    parent = next(b for b in rig["bones"] if b["name"] == bone["parent"])
    direction = np.array(end, float) - joint["pivot"] if end is not None else np.array(joint["pivot"]) - parent["pivot"]
    length = float(np.hypot(*direction))
    direction = direction / length if length else np.array([1., 0.])
    yy, xx = np.nonzero(mask)
    delta = np.column_stack((xx, yy)) - joint["pivot"]
    along = delta @ direction
    across = delta @ np.array([-direction[1], direction[0]])
    cross = across[np.abs(along) <= 1.5]
    width = max(1, int(math.ceil(float(np.ptp(cross)) + 1))) if len(cross) else max(1, 2 * bone.get("radius", 0) + 1)
    wrong_side = end is not None and len(along) > 0 and np.mean(along < -max(2, width / 2)) >= 0.9 and not np.any(along > 1)
    return width, bool(wrong_side)


def detached_cells(mask, parent):
    # Join one-cell sampling cracks in thin blades before finding components; count original cells only.
    touches = grow(parent)
    cells = []
    for group in pieces(grow(mask)):
        original = [(y, x) for y, x in group if mask[y, x]]
        if not any(touches[y, x] for y, x in original):
            cells.extend(original)
    return cells


def cell_list(mask):
    return [[int(x), int(y)] for y, x in zip(*np.nonzero(mask))]


def connection_check(rig, names, images, review):
    rest = compose(images)
    masks = {name: img[..., 3] > 0 for name, img in zip(names, images)}
    y, x = np.indices(rest.shape[:2])
    filled = rest[..., 3] > 0
    padded = np.pad(filled, 1)
    interior = filled & padded[:-2, 1:-1] & padded[2:, 1:-1] & padded[1:-1, :-2] & padded[1:-1, 2:]
    results = []
    for joint in moving_joints(rig):
        index = names.index(joint["part"])
        px, py = joint["pivot"]
        mask, parent = masks[joint["part"]], masks[joint["parent"]]
        width, wrong_side = joint_size(rig, joint, mask)
        radius = max(QUALITY_LIMITS["min_radius"], min(QUALITY_LIMITS["max_radius"], math.ceil(width / 2) + 1))
        near = ((x - px) ** 2 + (y - py) ** 2 <= radius ** 2) & grow(parent, 2)
        limits = {"gap": max(QUALITY_LIMITS["min_gap"], math.ceil(width * QUALITY_LIMITS["gap_width"])),
                  "interiorGap": max(QUALITY_LIMITS["min_interior_gap"], math.ceil(width * QUALITY_LIMITS["interior_width"])),
                  "detached": max(2, math.ceil(width * QUALITY_LIMITS["loose_width"]))}
        rest_loose = detached_cells(mask, parent)
        separated = len(rest_loose) > limits["detached"] or (mask.any() and len(rest_loose) == int(mask.sum()))
        frames, poses = [rest], []
        for angle in (-QUALITY_LIMITS["angle"], QUALITY_LIMITS["angle"]):
            moved = rotate(images[index], joint["pivot"], angle)
            moved_mask = moved[..., 3] > 0
            frame = compose([moved if i == index else img for i, img in enumerate(images)])
            gap = near & filled & (frame[..., 3] == 0)
            loose = detached_cells(moved_mask, parent)
            separated |= len(loose) > limits["detached"] or (moved_mask.any() and len(loose) == int(moved_mask.sum()))
            poses.append({"angle": angle, "gap": int(gap.sum()), "interiorGap": int((gap & interior).sum()),
                          "detached": len(loose), "present": bool(moved_mask.any()), "gapCells": cell_list(gap),
                          "detachedCells": [[int(xx), int(yy)] for yy, xx in loose]})
            frame[gap] = (255, 0, 200, 255)
            for yy, xx in loose:
                frame[yy, xx] = (240, 50, 70, 255)
            frames.append(frame)
        gap, detached = (max(p[k] for p in poses) for k in ("gap", "detached"))
        present = all(p["present"] for p in poses)
        severe_gap = any(p["gap"] >= limits["gap"] and p["interiorGap"] >= limits["interiorGap"] for p in poses)
        fail = severe_gap or separated or wrong_side or (mask.any() and not present)
        severity = "fail" if fail else "warning" if gap or detached or rest_loose or not mask.any() else "pass"
        filename = f"motion-{joint['joint']}.png"
        cx, cy = np.clip([px, py], [0, 0], [rest.shape[1] - 1, rest.shape[0] - 1])
        crops = [frame[max(0, cy - 12):cy + 13, max(0, cx - 12):cx + 13] for frame in frames]
        angle = QUALITY_LIMITS["angle"]
        sheet(crops, ["0", f"-{angle}", f"+{angle}"], review / filename, scale=8)
        results.append({**joint, "ok": severity != "fail", "severity": severity, "width": width, "radius": radius,
                        "limits": limits, "wrongSide": wrong_side, "present": present, "restDetached": len(rest_loose),
                        "gap": gap, "detached": detached, "poses": poses, "image": f"review/{filename}"})
    return results


def misassigned_check(names, images, materials, outline=None):
    """Visible ownership only: hidden fill is intentional and must never become a paint suggestion."""
    top = np.full(images[0].shape[:2], -1)
    for i, img in enumerate(images):
        top[img[..., 3] > 0] = i
    labels, counts = [], []
    for i, img in enumerate(images):
        grid = np.full(top.shape, "", object)
        for y, x in zip(*np.nonzero(top == i)):
            rgb = tuple(int(v) for v in img[y, x, :3])
            if rgb != outline:
                grid[y, x] = materials.get(rgb, "")
        labels.append(grid)
        counts.append({m: int((grid == m).sum()) for m in set(grid.flat) if m})
    results = []
    for i, grid in enumerate(labels):
        total = sum(counts[i].values())
        for mat, count in counts[i].items():
            if count > total * QUALITY_LIMITS["foreign_share"]:
                continue
            for group in pieces(grid == mat):
                if len(group) > QUALITY_LIMITS["cluster_cells"]:
                    continue
                mask = np.zeros(top.shape, bool)
                for y, x in group:
                    mask[y, x] = True
                near = grow(mask, QUALITY_LIMITS["neighbour_radius"])
                candidates = [j for j in range(len(names)) if j != i and counts[j].get(mat, 0)
                              and counts[j][mat] >= sum(counts[j].values()) * QUALITY_LIMITS["dominant_share"]
                              and np.any(near & (labels[j] == mat))]
                if not candidates:
                    continue
                # Most touching cells, then front-most part: a stable, reviewable suggestion.
                target = max(candidates, key=lambda j: (int((near & (labels[j] == mat)).sum()), j))
                results.append({"part": names[i], "suggestedPart": names[target], "material": mat,
                                "cells": [[int(x), int(y)] for y, x in sorted(group)]})
    return results


def sheet(images, labels, path, scale=4, columns=3):
    h, w = (max(img.shape[i] for img in images) for i in (0, 1))
    columns = min(columns, len(images))
    out = Image.new("RGBA", (w * scale * columns, (h * scale + 20) * math.ceil(len(images) / columns)), (232, 232, 232, 255))
    draw = ImageDraw.Draw(out)
    for i, (img, label) in enumerate(zip(images, labels)):
        tile = Image.fromarray(img).resize((img.shape[1] * scale, img.shape[0] * scale), Image.Resampling.NEAREST)
        left, top = (i % columns) * w * scale, (i // columns) * (h * scale + 20)
        out.alpha_composite(tile, (left, top + 20))
        draw.text((left + 2, top + 3), label, fill=(20, 20, 20, 255))
    out.save(path)


def check(rig, names, images, materials, review, outline=None):
    review.mkdir(parents=True, exist_ok=True)
    joints = connection_check(rig, names, images, review)
    suspects = misassigned_check(names, images, materials, outline)
    overlay = compose(images)
    for suspect in suspects:
        for x, y in suspect["cells"]:
            overlay[y, x] = (255, 0, 200, 255)
    Image.fromarray(overlay).resize((overlay.shape[1] * 4, overlay.shape[0] * 4),
                                    Image.Resampling.NEAREST).save(review / "misassigned-4x.png")
    crops = []
    for img in images:
        yy, xx = np.nonzero(img[..., 3])
        crops.append(img[yy.min():yy.max() + 1, xx.min():xx.max() + 1] if len(xx) else img[:1, :1])
    sheet(crops, [str(i + 1) for i in range(len(names))], review / "order.png")
    return joints, suspects
