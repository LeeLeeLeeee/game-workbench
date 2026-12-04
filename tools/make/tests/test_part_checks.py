"""Synthetic parts: setup equality alone says nothing about moving connections or ownership."""
import numpy as np
from PIL import Image

import part_checks as quality
from split_pkg.flex_review import bone_line_warnings


def image(box, colour=(120, 80, 40)):
    out = np.zeros((20, 20, 4), np.uint8)
    x0, y0, x1, y1 = box
    out[y0:y1, x0:x1] = (*colour, 255)
    return out


def rig(pivot=(10, 10)):
    return {"bones": [{"name": "root", "parent": None, "pivot": [8, 10]},
                      {"name": "elbow", "parent": "root", "pivot": list(pivot)}],
            "slots": [{"part": "body", "bone": "root"}, {"part": "arm", "bone": "elbow"}]}


def test_nearest_rotation_uses_pixel_centre_and_never_adds_colours():
    img = image((11, 10, 12, 11))
    moved = quality.rotate(img, [10, 10], 90)
    assert moved[9, 10, 3] == 255 and moved[..., 3].sum() == 255
    assert np.array_equal(quality.rotate(img, [10, 10], 0), img)
    assert {tuple(c) for c in moved.reshape(-1, 4)} <= {tuple(c) for c in img.reshape(-1, 4)}


def test_hidden_fill_keeps_connection_for_both_directions(tmp_path):
    body, arm = image((5, 5, 13, 16)), image((9, 8, 17, 13))
    got = quality.connection_check(rig(), ["body", "arm"], [body, arm], tmp_path)
    assert len(got) == 1 and got[0]["joint"] == "elbow"
    assert got[0]["ok"] and got[0]["detached"] == 0
    assert max(p["interiorGap"] for p in got[0]["poses"]) == 0
    assert [p["angle"] for p in got[0]["poses"]] == [-15, 15]
    assert Image.open(tmp_path / "motion-elbow.png").size == (20 * 8 * 3, 20 * 8 + 20)


def test_small_silhouette_flicker_is_a_nonblocking_warning(tmp_path):
    images = [image((5, 8, 10, 13)), image((10, 8, 17, 13))]
    rest = quality.compose(images)
    assert rest[10, 10, 3] == 255
    got = quality.connection_check(rig(), ["body", "arm"], images, tmp_path)[0]
    assert got["ok"] and got["severity"] == "warning" and got["gap"] > 0


def test_detached_counts_whole_components_not_only_contact_cells(tmp_path):
    images = [image((2, 8, 6, 13)), image((10, 8, 17, 13))]
    got = quality.connection_check(rig(), ["body", "arm"], images, tmp_path)[0]
    assert not got["ok"] and got["detached"] >= 30


def test_grouped_bones_and_draw_order_do_not_create_extra_joints():
    sk = rig()
    sk["bones"].insert(1, {"name": "band", "parent": "root", "pivot": [10, 10]})
    sk["bones"][2]["parent"] = "band"
    sk["slots"][0]["bones"] = ["root", "band"]
    sk["slots"].reverse()
    assert list(quality.moving_joints(sk)) == [{"joint": "elbow", "part": "arm", "parent": "body", "pivot": [10, 10]}]


def test_small_foreign_material_suggests_neighbour_and_writes_reviews(tmp_path):
    skin, steel = (120, 80, 40), (80, 90, 110)
    arm, weapon = image((3, 7, 11, 14), skin), image((11, 7, 15, 14), steel)
    arm[9:11, 10] = (*steel, 255)
    sk = rig()
    sk["slots"][0]["part"], sk["slots"][1]["part"] = "arm", "weapon"
    joints, suspects = quality.check(sk, ["arm", "weapon"], [arm, weapon], {skin: "skin", steel: "steel"}, tmp_path)
    assert suspects == [{"part": "arm", "suggestedPart": "weapon", "material": "steel", "cells": [[10, 9], [10, 10]]}]
    assert (tmp_path / "order.png").exists()
    overlay = np.array(Image.open(tmp_path / "misassigned-4x.png"))
    assert tuple(overlay[9 * 4, 10 * 4]) == (255, 0, 200, 255)


def test_shared_dominant_material_large_clusters_and_far_parts_are_not_suspects():
    skin, steel = (120, 80, 40), (80, 90, 110)
    mats = {skin: "skin", steel: "steel"}
    assert not quality.misassigned_check(["arm", "body"], [image((3, 7, 11, 14)), image((11, 7, 15, 14))], mats)
    arm = image((3, 7, 11, 14))
    arm[7:10, 8:11] = (*steel, 255)  # nine cells, above the cluster threshold
    assert not quality.misassigned_check(["arm", "weapon"], [arm, image((11, 7, 15, 14), steel)], mats)
    arm[7:10, 8:11] = (*skin, 255)
    arm[9, 10] = (*steel, 255)
    assert not quality.misassigned_check(["arm", "weapon"], [arm, image((17, 7, 20, 14), steel)], mats)


def test_hidden_foreign_fill_is_not_a_paint_suggestion():
    skin, steel = (120, 80, 40), (80, 90, 110)
    arm, weapon = image((3, 7, 12, 14)), image((11, 7, 15, 14), steel)
    arm[9, 11] = (*steel, 255)
    assert not quality.misassigned_check(["arm", "weapon"], [arm, weapon], {skin: "skin", steel: "steel"})


def test_wide_joint_opens_a_severe_gap(tmp_path):
    body = np.zeros((64, 64, 4), np.uint8)
    arm = body.copy()
    body[22:43, 10:32] = (120, 80, 40, 255)
    arm[22:43, 32:55] = (120, 80, 40, 255)
    sk = rig((32, 32))
    sk["bones"][0]["pivot"] = [20, 32]
    sk["tips"] = {"elbow": [55, 32]}
    got = quality.connection_check(sk, ["body", "arm"], [body, arm], tmp_path)[0]
    assert not got["ok"] and got["severity"] == "fail"
    assert got["gap"] >= 10 and got["poses"][0]["interiorGap"] >= 5
    assert got["limits"]["gap"] == 14 and got["width"] == 21
    assert len(got["poses"][0]["gapCells"]) == got["poses"][0]["gap"]


def test_cells_on_wrong_side_of_pivot_fail_even_when_parent_hides_the_gap(tmp_path):
    sk = rig()
    sk["tips"] = {"elbow": [18, 10]}
    got = quality.connection_check(sk, ["body", "arm"], [image((2, 2, 18, 18)), image((2, 9, 7, 12))], tmp_path)[0]
    assert got["wrongSide"] and not got["ok"] and got["gap"] == 0


def test_diagonal_one_cell_blade_attached_by_one_cell_is_not_detached(tmp_path):
    for angle in (0, 30, 45, 60):
        body = np.zeros((64, 64, 4), np.uint8)
        blade = body.copy()
        body[30:33, 29:32] = (100, 80, 30, 255)
        for t in range(28):
            x = 32 + round(t * np.cos(np.radians(angle)))
            y = 32 - round(t * np.sin(np.radians(angle)))
            blade[y, x] = (180, 190, 200, 255)
        got = quality.connection_check(rig((32, 32)), ["body", "arm"], [body, blade], tmp_path)[0]
        assert got["ok"] and got["detached"] == got["restDetached"] == 0, (angle, got)


def test_completely_clipped_nonempty_part_fails(tmp_path):
    got = quality.connection_check(rig((-100, -100)), ["body", "arm"], [image((1, 1, 19, 19)), image((10, 10, 12, 12))], tmp_path)[0]
    assert not got["ok"] and not got["present"]


def test_empty_optional_part_is_a_warning_not_a_detached_limb(tmp_path):
    got = quality.connection_check(rig(), ["body", "arm"], [image((1, 1, 19, 19)), image((0, 0, 0, 0))], tmp_path)[0]
    assert got["ok"] and got["severity"] == "warning"


def test_angle_setting_controls_both_poses(monkeypatch, tmp_path):
    monkeypatch.setitem(quality.QUALITY_LIMITS, "angle", 12)
    got = quality.connection_check(rig(), ["body", "arm"], [image((5, 5, 13, 16)), image((9, 8, 17, 13))], tmp_path)[0]
    assert [p["angle"] for p in got["poses"]] == [-12, 12]


def test_group_slot_can_name_the_lower_bone():
    sk = rig()
    sk["bones"].append({"name": "hand", "parent": "elbow", "pivot": [16, 10]})
    sk["slots"][1] = {"part": "arm", "bone": "hand", "bones": ["elbow", "hand"]}
    assert list(quality.moving_joints(sk)) == [{"joint": "hand", "part": "arm", "parent": "body", "pivot": [16, 10]}]


def test_torso_bone_warning_names_the_other_part_covering_the_most_samples():
    skeleton = {"bones": [{"name": "torso", "parent": None, "pivot": [10, 4]},
                          {"name": "thigh", "parent": "torso", "pivot": [10, 14]},
                          {"name": "arm", "parent": "torso", "pivot": [10, 12]}],
                "ik": {}, "tips": {"thigh": [10, 18], "arm": [14, 12]}}
    slots = [{"part": name, "bone": name} for name in ("torso", "thigh", "arm")]
    torso, thigh, arm = image((10, 4, 11, 7)), image((10, 7, 11, 19)), image((10, 12, 15, 13))
    images = [torso, thigh, arm]
    top = np.full(torso.shape[:2], -1)
    for i, layer in enumerate(images):
        top[layer[..., 3] > 0] = i

    assert bone_line_warnings(skeleton, slots, images, top) == ["torso 27% (몸통 뼈 선을 가장 많이 차지한 부위: thigh)"]
    assert bone_line_warnings(skeleton, slots, images, np.full_like(top, -1)) == ["torso 27%"]
    arm[4:7, 10] = arm[12, 10]
    arm[11:14, 10] = arm[12, 10]
    top[arm[..., 3] > 0] = 2
    assert bone_line_warnings(skeleton, slots, images, top) == ["torso 27% (몸통 뼈 선을 가장 많이 차지한 부위: arm)"]
    images[0] = image((10, 4, 11, 15))
    assert bone_line_warnings(skeleton, slots, images, top) == []
