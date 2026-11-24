"""06 부위: every part whole under the parts in front of it, the picture unchanged (2026-11-21 rock golem)."""
import json

import numpy as np
from PIL import Image

import split

GREY, LINE, RED, BLUE = (100, 100, 100), (0, 0, 0), (200, 0, 0), (0, 0, 200)
SYMBOLS = {".": None, "a": "#646464", "b": "#000000", "c": "#c80000", "d": "#0000c8"}


def layer(box, colour, cut=None):
    img = np.zeros((40, 40, 4), np.uint8)
    x0, y0, x1, y1 = box
    img[y0:y1, x0:x1] = (*colour, 255)
    if cut:
        cx0, cy0, cx1, cy1 = cut
        img[cy0:cy1, cx0:cx1] = 0
    return img


def rig(bones, tips=None):
    return {"bones": [{"name": n, "parent": up, "pivot": list(at), "radius": r} for n, up, at, r in bones],
            "ik": {}, "tips": tips or {}, "symbols": SYMBOLS}


def save(parts_dir, slots, images):
    for s, img in zip(slots, images):
        ys, xs = np.nonzero(img[..., 3])
        inv = {v: k for k, v in SYMBOLS.items() if v}
        rows = ["".join(inv["#%02x%02x%02x" % tuple(px[:3])] if px[3] else "." for px in row)
                for row in img[ys.min():ys.max() + 1, xs.min():xs.max() + 1]]
        (parts_dir / f"{s['part']}.json").write_text(json.dumps({"at": [int(xs.min()), int(ys.min())], "rows": rows}))


def load(parts_dir, slots):
    out = []
    for s in slots:
        part = json.loads((parts_dir / f"{s['part']}.json").read_text())
        img = np.zeros((40, 40, 4), np.uint8)
        for dy, row in enumerate(part["rows"]):
            for dx, ch in enumerate(row):
                if ch != ".":
                    h = SYMBOLS[ch]
                    img[part["at"][1] + dy, part["at"][0] + dx] = (int(h[1:3], 16), int(h[3:5], 16), int(h[5:], 16), 255)
        out.append(img)
    return out


def test_a_limb_seen_as_a_sliver_beside_the_torso_is_made_whole_under_it(tmp_path):
    """Far arm behind the torso: only the upper arm's end shows beside the torso, the forearm beyond it."""
    r = rig([("root", None, (17, 20), 6), ("far_up", "root", (20, 12), 2), ("far_lo", "far_up", (32, 12), 2)],
            {"far_lo": (38, 12)})
    slots = [{"part": "far_lo", "bone": "far_lo"}, {"part": "far_up", "bone": "far_up"}, {"part": "torso", "bone": "root"}]
    images = [layer((32, 10, 38, 15), BLUE), layer((26, 10, 32, 15), RED), layer((10, 8, 26, 32), GREY)]
    save(tmp_path, slots, images)

    made = split.complete(r, slots, images, LINE, tmp_path)
    after = load(tmp_path, slots)
    assert split.differ(split.stack(after), split.stack(images)) == 0
    up = after[1][..., 3] > 0
    assert made["far_up"] > 0 and up[12, 20] and up[12, 22]   # reaches the shoulder under the torso
    assert (up & ~(images[1][..., 3] > 0) & ~(images[2][..., 3] > 0) & ~(images[0][..., 3] > 0)).sum() == 0
    assert up[12, 32] and after[0][12, 32, 3] > 0   # the elbow: the upper arm's round end, the forearm kept under it

    split.complete(r, slots, after, LINE, tmp_path)   # filling again changes nothing
    assert all((a == b).all() for a, b in zip(load(tmp_path, slots), after))


def test_the_back_under_a_front_arm_is_filled_to_the_torso_outline(tmp_path):
    r = rig([("spine", None, (20, 20), 6), ("arm_up", "spine", (12, 12), 2), ("arm_lo", "arm_up", (12, 24), 2)],
            {"arm_lo": (8, 31)})
    slots = [{"part": "torso", "bone": "spine"}, {"part": "arm_up", "bone": "arm_up"}, {"part": "arm_lo", "bone": "arm_lo"}]
    images = [layer((10, 10, 30, 30), GREY, (10, 14, 16, 26)), layer((6, 12, 18, 26), RED), layer((6, 26, 10, 32), RED)]
    save(tmp_path, slots, images)
    notch = np.zeros((40, 40), bool)
    notch[14:26, 10:16] = True

    split.complete(r, slots, images, LINE, tmp_path)
    after = load(tmp_path, slots)
    assert split.differ(split.stack(after), split.stack(images)) == 0
    filled = (after[0][..., 3] > 0) & ~(images[0][..., 3] > 0)
    assert filled.sum() > split.HIDDEN_PX and (filled & ~notch).sum() == 0
    edge = after[0][14:26, 10]
    assert (edge[edge[:, 3] > 0, :3] == LINE).all()   # the new back edge carries the outline


def test_a_few_hidden_cells_of_the_torso_are_left_alone(tmp_path):
    r = rig([("spine", None, (20, 20), 6), ("arm_up", "spine", (12, 12), 2), ("arm_lo", "arm_up", (12, 24), 2)],
            {"arm_lo": (8, 31)})
    slots = [{"part": "torso", "bone": "spine"}, {"part": "arm_up", "bone": "arm_up"}, {"part": "arm_lo", "bone": "arm_lo"}]
    images = [layer((10, 10, 30, 30), GREY, (10, 18, 12, 21)), layer((6, 12, 18, 26), RED), layer((6, 26, 10, 32), RED)]
    assert split.whole(r, slots, images)[0].sum() == 0


def test_the_under_fill_at_a_joint_is_the_part_surface_not_the_nearest_crack():
    """The thigh's nearest cell to the hip was a crack, so the cells under the torso turned dark (2026-11-22)."""
    base = layer((10, 20, 16, 34), GREY)
    base[20:22, 10:16] = (*RED, 255)        # a crack along the thigh's top, nearest to the hip
    base[10:20, 8:18] = (*BLUE, 255)        # the torso drawn in front over the hip
    r = {"bones": [{"name": "root", "parent": None, "pivot": [13, 14], "radius": 4},
                   {"name": "thigh", "parent": "root", "pivot": [13, 20], "radius": 3}],
         "ik": {}, "tips": {"thigh": [13, 33]}}
    slots = [{"part": "thigh", "bone": "thigh"}, {"part": "torso", "bone": "root"}]
    owner = np.where(base[..., 3] > 0, 1, -1)
    owner[20:34, 10:16] = 0
    extra = split.underfill(base, owner, r, slots, LINE)[0]
    assert extra and {tuple(int(v) for v in c) for _, _, c in extra} == {GREY}


def far_arm():
    """The first test's far arm behind the torso, its upper arm with a blue stripe along its middle row."""
    r = rig([("root", None, (17, 20), 6), ("far_up", "root", (20, 12), 2), ("far_lo", "far_up", (32, 12), 2)],
            {"far_lo": (38, 12)})
    slots = [{"part": "far_lo", "bone": "far_lo"}, {"part": "far_up", "bone": "far_up"}, {"part": "torso", "bone": "root"}]
    up = layer((26, 10, 32, 15), RED)
    up[12, 26:32] = (*BLUE, 255)
    return r, slots, [layer((32, 10, 38, 15), BLUE), up, layer((10, 8, 26, 32), GREY)]


def test_the_hidden_fill_carries_on_the_part_s_own_colours_not_one_flat_colour(tmp_path):
    """One plain colour made every hidden area a flat slab (2026-11-23 spider); the stripe goes on under the torso."""
    r, slots, images = far_arm()
    save(tmp_path, slots, images)
    split.complete(r, slots, images, LINE, tmp_path)
    after = load(tmp_path, slots)
    assert split.differ(split.stack(after), split.stack(images)) == 0
    filled = (after[1][..., 3] > 0) & ~(images[1][..., 3] > 0)
    assert filled[12, 21:26].all() and (after[1][12, 21:26, :3] == BLUE).all()
    assert filled[11, 22] and tuple(after[1][11, 22, :3]) == RED


def test_a_drawing_of_the_hidden_cells_is_taken_only_where_it_hides_and_only_when_it_lines_up(tmp_path):
    r, slots, images = far_arm()
    (tmp_path / "parts").mkdir()
    save(tmp_path / "parts", slots, images)
    split.complete(r, slots, images, LINE, tmp_path / "parts")
    images = load(tmp_path / "parts", slots)
    made = split.draw_inputs(tmp_path, r, slots, images, split.stack(images), "a test", 1)
    assert [m["part"] for m in made] == ["far_lo", "far_up"]   # the torso hides nothing; far_lo hides under far_up
    meta = json.loads((tmp_path / "draw" / "far_up-v1.in.json").read_text())
    key = split.DRAW_KEYS[meta["key"]]
    pic = np.array(Image.open(tmp_path / "draw" / "far_up-v1.in.png").convert("RGBA"))
    assert ((pic[..., :3] == key).all(-1)).sum() == split.hidden_of(images)[1].sum() * split.DRAW_SCALE ** 2

    pic[(pic[..., :3] == key).all(-1)] = (*LINE, 255)   # the "image model" paints the hidden cells dark
    Image.fromarray(pic).resize((pic.shape[1] * 3 // 2, pic.shape[0] * 3 // 2), Image.NEAREST).save(tmp_path / "draw" / "far_up-v1.png")
    got = split.take_drawn(tmp_path, r, slots, images, "far_up-v1", LINE)
    after = load(tmp_path / "parts", slots)
    assert got["ok"] and got["match"] == 1 and got["cells"] > 0
    assert split.differ(split.stack(after), split.stack(images)) == 0   # only hidden cells changed
    assert tuple(after[1][12, 22, :3]) == LINE

    # a drawing that changes what shows (mirrored: the dark hidden end over the shown red): refused, nothing written
    Image.fromarray(np.ascontiguousarray(pic[:, ::-1])).save(tmp_path / "draw" / "far_up-v1.png")
    before = (tmp_path / "parts" / "far_up.json").read_text()
    assert not split.take_drawn(tmp_path, r, slots, after, "far_up-v1", LINE)["ok"]
    assert (tmp_path / "parts" / "far_up.json").read_text() == before


def test_hidden_fill_cut_off_from_its_part_by_a_part_shown_behind_is_left_out(tmp_path):
    """The head's neck ball under the near legs, past a row of torso shown under the chin, hung loose below the head;
    with the leg right under the chin, the chin is closed but nothing past the neck joint hangs under the leg, which
    is not the part on the joint's other side (2026-11-23 spider). Filling again adds nothing."""
    r = rig([("root", None, (20, 30), 6), ("head", "root", (20, 14), 4), ("leg", "root", (20, 22), 2)],
            {"head": (20, 4), "leg": (20, 34)})
    slots = [{"part": "torso", "bone": "root"}, {"part": "head", "bone": "head"}, {"part": "leg", "bone": "leg"}]
    head = layer((16, 5, 25, 12), RED)
    gap = [layer((10, 12, 30, 32), GREY), head, layer((14, 14, 26, 20), BLUE)]   # torso rows 12-13 shown under the chin
    assert split.whole(r, slots, gap)[1].sum() == 0
    close = [layer((10, 12, 30, 32), GREY), head, layer((14, 12, 26, 20), BLUE)]   # the leg right under the chin
    kept = split.whole(r, slots, close)[1]
    assert kept.sum() > 0 and kept[12, 20] and not kept[15:].any()   # the neck pivot is on row 14
    save(tmp_path, slots, close)
    split.complete(r, slots, close, LINE, tmp_path)
    assert all(m is None or not m.any() for m in split.whole(r, slots, load(tmp_path, slots)))
