"""The cut and joint draft against fixed copies of confirmed characters (bench_parts.py).

The numbers are a ratchet: when a change lowers one, lower it here too. Measured 2026-11-22 (research list 1); before
that day's changes they were rock_golem 99, mouse_2 47, mouse_3 128, bat_cave 326 (a front limb now takes the torso
round its hip or shoulder, list 12).
"""
from pathlib import Path

import pytest

import bench_parts
import split

# char: (hand-moved cells, propose median distance in cells)
BASELINE = {
    "rock_golem": (66, 3.6),
    "mouse": (49, 15.9),
    "mouse_2": (38, 13.2),
    "mouse_3": (116, 10.9),
    "bat_cave": (313, 0.0),
    "slime_lava": (0, 0.0),
}
FIXTURES = Path(__file__).parent / "fixtures/bench_parts/art/make"


@pytest.mark.parametrize("char", sorted(BASELINE))
def test_the_cut_and_the_joint_draft_do_not_get_worse(char):
    got = bench_parts.bench(FIXTURES / char)
    moved, median = BASELINE[char]
    assert got["handMoved"] <= moved, got["movedInto"]
    assert got["propose"]["median"] <= median, got["propose"]["far"]


# Alerts the confirmed joints may keep (05-joints/checks.json): the mouse's hind foot has no instep in the drawing,
# the bat's wing fingers end past the membrane.
CONFIRMED_ALERTS = {"mouse": {"boneOnFill", "offPicture", "sharedLine"}, "bat_cave": {"boneOnFill", "offPicture"}}


@pytest.mark.parametrize("char", sorted(BASELINE))
def test_the_joint_alerts_are_quiet_on_confirmed_joints_and_speak_on_the_mouse_drafts(char):
    got = bench_parts.bench(FIXTURES / char)["jointAlerts"]
    assert set(got["confirmed"]) <= CONFIRMED_ALERTS.get(char, set()), got["confirmed"]
    if char.startswith("mouse"):
        assert got["propose"], "the mouse drafts are 11-16 cells off"


def test_the_sides_alert_finds_the_golem_arms_put_the_wrong_way_round():
    """The golem's first joints put the near arm on the arm reaching forward from behind (2026-11-21): its arm pairs
    are brighter on the far side while its leg pairs are brighter on the near side."""
    d = FIXTURES / "rock_golem"
    sent, base, line, mats = bench_parts.inputs(d)
    for fit, odd in ((split.read(d / "05-joints" / "_attempt-1" / "fit.json", {}), {"arm_near_up", "arm_near_lo"}),
                     (None, set())):
        sk = split.fitted(d, sent, fit=fit)
        pairs = split.sides_check(base, sk, [s for s in sk["slots"] if s["part"]], line, mats)
        assert {p["near"] for p in pairs if p["odd"]} == odd
