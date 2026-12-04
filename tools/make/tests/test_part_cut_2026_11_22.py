"""05 joint checks and 06 cut changes of 2026-11-22 (research list 3, 4, 5, 11, 12)."""
import numpy as np

import split

GREY, LINE, RED = (100, 100, 100), (0, 0, 0), (200, 0, 0)


def bones(*rows):
    return [{"name": n, "parent": up, "pivot": list(at), "radius": r, **extra} for n, up, at, r, *more in rows
            for extra in [more[0] if more else {}]]


def test_side_and_group_come_from_the_skeleton_file_before_the_name():
    sk = {"bones": bones(("root", None, (10, 10), 0), ("bone_1", "root", (10, 12), 2, {"side": "far", "group": "leg"}),
                         ("bone_2", "bone_1", (10, 18), 2), ("arm_near", "root", (12, 10), 2),
                         ("arm_near_x", "arm_near", (12, 14), 2, {"side": "center"}))}
    assert split.sides(sk) == {"root": "centre", "bone_1": "far", "bone_2": "far", "arm_near": "near", "arm_near_x": "centre"}
    b = {x["name"]: x for x in sk["bones"]}
    assert split.is_group(b["bone_1"], "leg") and not split.is_group(b["bone_1"], "foot")
    assert split.is_group({"name": "foot_far"}, "foot") and split.is_group({"name": "head"}, "head")
    assert not split.is_group({"name": "foot_far", "group": "leg"}, "foot")


def figure():
    """A torso with two legs drawn apart, near leg in front."""
    img = np.zeros((40, 40, 4), np.uint8)
    img[6:22, 12:26] = (*GREY, 255)
    img[22:36, 13:17] = (*RED, 255)
    img[22:36, 21:25] = (*GREY, 255)
    sk = {"body": "biped", "bones": bones(("root", None, (19, 20), 6), ("leg_far", "root", (15, 21), 2),
                                          ("leg_near", "root", (23, 21), 2)),
          "ik": {}, "tips": {"leg_far": [15, 35], "leg_near": [23, 35]},
          "slots": [{"part": "leg_far", "bone": "leg_far"}, {"part": "torso", "bone": "root"},
                    {"part": "leg_near", "bone": "leg_near"}]}
    return img, sk


def test_joint_checks_flag_two_legs_on_one_drawn_leg_and_a_joint_off_the_drawing():
    img, sk = figure()
    sent = {**sk, "tips": {}}
    fine = {c["id"]: c for c in split.joint_checks(img, sk, sent, LINE, {})}
    assert all(c["ok"] for c in fine.values()) and fine["sharedLine"]["severity"] == "pass"
    one_leg = {**sk, "bones": bones(("root", None, (19, 20), 6), ("leg_far", "root", (23, 21), 2),
                                    ("leg_near", "root", (23, 21), 2)), "tips": {"leg_far": [23, 35], "leg_near": [23, 34]}}
    got = {c["id"]: c for c in split.joint_checks(img, one_leg, sent, LINE, {})}
    assert all(c["ok"] for c in got.values()), "joint checks only inform"
    assert got["sharedLine"]["severity"] == "warning" and "leg_far" in got["sharedLine"]["detail"]
    off = {c["id"]: c for c in split.joint_checks(img, {**sk, "tips": {**sk["tips"], "leg_near": [38, 38]}}, sent, LINE, {})}
    assert off["offPicture"]["severity"] == "warning" and "leg_near.tip" in off["offPicture"]["detail"]


def test_the_joint_review_draws_one_limb_alone_and_says_when_no_bone_matches():
    img, sk = figure()
    whole = split.joints_image(img, sk, 8, grid=True)
    one = split.joints_image(img, sk, 16, grid=True, only="leg_near")
    assert one is not None and one.size[1] < 40 * 16 and whole.size[0] > 40 * 8   # cut out; the legend beside
    assert split.joints_image(img, sk, 16, grid=True, only="tail") is None
    assert split.limb_names(sk) == {"root": "body", "leg_far": "leg_far", "leg_near": "leg_near"}


def test_a_limb_in_front_takes_the_torso_round_its_hip_and_one_behind_does_not():
    img, sk = figure()
    slots = [s for s in sk["slots"]]
    owner = split.nearest_bone(img, sk, slots)
    split.front_wins(img, owner, sk, slots)
    assert owner[20, 23] == 2 and owner[19, 23] == 2   # above the near hip, within the leg's half thickness
    assert owner[19, 15] == 1                          # the far leg behind the torso takes nothing


def test_a_wide_piece_on_the_near_leg_does_not_give_it_the_middle_of_the_torso():
    img, sk = figure()
    sk["bones"].insert(1, {"name": "neck", "parent": "root", "pivot": [19, 6]})
    img[29:34, 24:39] = (*GREY, 255)  # Attached sideways, far from the line used to measure the leg.
    owner = split.nearest_bone(img, sk, sk["slots"])
    assert owner[16, 22] == owner[19, 23] == 1
    split.front_wins(img, owner, sk, sk["slots"])
    assert owner[16, 22] == 1
    assert owner[19, 23] == 2 and owner[31, 37] == 2


def test_a_limb_cut_short_of_its_joint_is_a_stub():
    img, sk = figure()
    rig = {**sk, "ik": {}}
    slots = sk["slots"]
    images = []
    for i, part in enumerate(("leg_far", "torso", "leg_near")):
        owner = np.zeros((40, 40), bool)
        owner[{0: np.s_[22:36, 13:17], 1: np.s_[6:22, 12:26], 2: np.s_[26:36, 21:25]}[i]] = True   # near thigh cut low
        images.append(np.where(owner[..., None], img, 0).astype(np.uint8))
    assert split.stub(rig, slots, images) == [("leg_near", [23, 21])]


def test_two_looks_keep_what_both_name_and_the_accepted_ones_are_let_go():
    a = {"parts": [{"part": "arm", "kind": "잘린 면", "severity": "minor", "what": "a", "fix": "", "pose": "앞으로"},
                   {"part": "leg", "kind": "빠진 곳", "severity": "visible", "what": "b", "fix": "", "pose": "정지"}]}
    b = {"parts": [{"part": "arm", "kind": "잘린 면", "severity": "visible", "what": "c", "fix": "", "pose": "위로"},
                   {"part": "head", "kind": "굵기·모양", "severity": "minor", "what": "d", "fix": "", "pose": "정지"},
                   {"part": "leg", "kind": "빠진 곳", "severity": "visible", "what": "e", "fix": "", "pose": "정지"}]}
    got = {(q["part"], q["kind"]): q for q in split.merge_looks([a, b], [{"part": "leg", "kind": "빠진 곳", "reason": "발등 없음"}])}
    assert got[("arm", "잘린 면")]["both"] and got[("arm", "잘린 면")]["severity"] == "visible"
    assert not got[("head", "굵기·모양")]["both"]
    assert got[("leg", "빠진 곳")]["accepted"] and got[("leg", "빠진 곳")]["reason"] == "발등 없음"


def test_a_visible_problem_named_once_is_to_fix_and_a_minor_one_is_a_note():
    assert split.to_fix({"both": True, "severity": "minor"})
    assert split.to_fix({"both": False, "severity": "visible"})
    assert not split.to_fix({"both": False, "severity": "minor"})
    assert not split.to_fix({"both": True, "severity": "visible", "accepted": True})
