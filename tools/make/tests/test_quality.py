"""quality.py on tiny synthetic grids: the measurements and the warning-only check entries."""
import json

import numpy as np
from PIL import Image

import quality
from conftest import REPO

LINE, A, B = (16, 16, 16), (160, 48, 48), (48, 160, 48)
SPEC = {"criteria": {"mustKeep": []}}


def grid(rows, colours):
    """A picture from strings, one character per cell: "." is transparent, other characters key colours."""
    img = np.zeros((len(rows), len(rows[0]), 4), np.uint8)
    for y, row in enumerate(rows):
        for x, ch in enumerate(row):
            if ch != ".":
                img[y, x] = (*colours[ch], 255)
    return img


def blocks(n, size):
    """n x n cells of size x size same-colour blocks in a checker of A and B."""
    yy, xx = np.mgrid[0:n, 0:n]
    img = np.full((n, n, 4), 255, np.uint8)
    img[..., :3] = np.where((((yy // size) + (xx // size)) % 2 == 0)[..., None], A, B)
    return img


def test_clusters_count_lonely_cells_and_cells_per_piece():
    assert quality.clusters(blocks(4, 1)) == {"isolated": 1.0, "mean": 1.0, "warning": True}
    assert quality.clusters(grid([".....", ".aaa.", ".aaa.", ".aaa.", "....."], {"a": A})) == \
        {"isolated": 0.0, "mean": 9.0, "warning": False}
    # No lonely cell, but 4 cells per piece: only a picture of at least MEAN_MIN_CELLS cells warns on the mean.
    assert quality.clusters(blocks(20, 2)) == {"isolated": 0.0, "mean": 4.0, "warning": True}
    assert quality.clusters(blocks(8, 2)) == {"isolated": 0.0, "mean": 4.0, "warning": False}
    assert quality.clusters(np.zeros((3, 3, 4), np.uint8))["warning"] is False


def test_density_rounds_and_warns_outside_the_band():
    assert quality.density(44, 73) == {"target": 44, "recovered": 73, "ratio": 1.66, "warning": True}
    assert quality.density(48, 39)["warning"] and not quality.density(56, 68)["warning"]
    assert not quality.density(100, 85)["warning"] and not quality.density(100, 125)["warning"]


def test_outline_mix_counts_outline_cells_with_four_opaque_neighbours():
    img = grid(["lllll", "laaal", "laLal", "laaal", "lllll"], {"l": LINE, "a": A, "L": LINE})
    assert quality.outline_mix(img, LINE) == (1, 17)
    assert quality.outline_mix(img, None) == (0, 0)


def test_value_range_skips_the_outline():
    img = grid(["kkkkwwwwl"] * 3, {"k": (0, 0, 0), "w": (255, 255, 255), "l": LINE})
    assert quality.value_range(img, LINE) == (0.0, 1.0)
    assert quality.value_range(grid(["aa"], {"a": (128, 128, 128)}), None) == (0.5, 0.5)
    assert quality.value_range(grid(["l"], {"l": LINE}), LINE) is None


def test_thin_parts_are_cells_no_opaque_2x2_block_covers():
    img = grid(["aaa...", "aaaaaa", "aaa..."], {"a": A})
    assert quality.thin_parts(img) == 0.25


def test_outline_clumps_and_stray_pixels_follow_partrig_b6_b7():
    assert quality.outline_clumps(grid(["lll", "lll"], {"l": LINE}), LINE) == 2
    assert quality.outline_clumps(grid(["lll", "lll"], {"l": LINE}), None) == 0
    img = grid(["aaaaaaa", "abaaaba", "aaaaaaa", "aalaaaa", "aaaaaaa"], {"a": A, "b": B, "l": LINE})
    assert quality.stray_pixels(img, LINE) == 2          # the outline-colour cell is not a stray
    assert quality.stray_pixels(img, None) == 3


def test_near_colours_are_used_pairs_under_a2():
    assert quality.near_colours(grid(["ab"], {"a": (46, 29, 20), "b": (50, 31, 21)})) == [("#2e1d14", "#321f15", 1.2)]
    assert quality.near_colours(grid(["ab"], {"a": A, "b": B})) == []


def test_must_keep_reads_plain_strings_and_coloured_items():
    keep = ["tusk", {"text": "노란 눈", "color": "#E8C45A"}, {"text": "망토", "color": None}]
    assert quality.keep_texts(keep) == ["tusk", "노란 눈", "망토"]
    assert quality.keep_colours(keep) == [("노란 눈", "#e8c45a")]
    spec = {"criteria": {"mustKeep": keep}}
    eye = (0xe8, 0xc4, 0x5a)
    one = quality.must_keep_check(grid(["ae"], {"a": A, "e": eye}), spec)
    assert one == {"id": "mustKeepColors", "ok": True, "severity": "warning", "detail": "노란 눈 #e8c45a 1칸"}
    assert quality.must_keep_check(grid(["ee"], {"e": eye}), spec)["severity"] == "pass"
    assert quality.must_keep_check(grid(["a"], {"a": A}), {"criteria": {"mustKeep": ["tusk"]}}) == \
        {"id": "mustKeepColors", "ok": True, "severity": "pass", "detail": "색을 정한 꼭 남길 디테일 없음"}


def test_density_and_clusters_checks_carry_their_numbers():
    assert quality.density_check(quality.density(44, 73)) == {
        "id": "density", "ok": True, "severity": "warning", "detail": "기준 키 44칸, 그린 키 73칸 (1.66배 촘촘)",
        "target": 44, "recovered": 73, "ratio": 1.66}
    assert quality.density_check(quality.density(48, 39))["detail"].endswith("(0.81배 성김)")
    c = quality.clusters_check(blocks(4, 1), {"isolated": 0.073, "mean": 6.4})
    assert c == {"id": "clusters", "ok": True, "severity": "warning", "isolated": 1.0, "mean": 1.0,
                 "detail": "외톨이 칸 100.0%, 덩어리당 1.0칸 (변환 전 격자 7.3%, 6.4칸)"}


def test_pixel_checks_skip_density_without_a_target():
    img = grid(["aa", "aa"], {"a": A})
    rec = {"density": None, "clusters": quality.clusters(img)}
    assert [c["id"] for c in quality.pixel_checks(img, SPEC, rec)] == ["clusters", "mustKeepColors"]
    rec["density"] = quality.density(2, 2)
    assert [c["id"] for c in quality.pixel_checks(img, SPEC, rec)] == ["density", "clusters", "mustKeepColors"]


def test_touch_checks_point_at_the_cells_of_clumps_strays_and_near_colours():
    near = (164, 50, 50)                                # next to A in dE00: a red that could be A
    img = grid(["lllll.", "llaaal", "laablL", "laaanl", "lllll."], {"l": LINE, "a": A, "b": B, "L": LINE, "n": near})
    by = {c["id"]: c for c in quality.touch_checks(img, LINE, SPEC)}
    assert by["outlineClumps"]["cells"] == [[0, 0]]     # the 2x2 at the top left
    assert by["strayPixels"]["cells"] == [[3, 2], [4, 3]]
    assert by["nearColours"]["cells"] == [[4, 3]]       # the less used of the two
    assert by["outlineClumps"]["detail"] == "2×2 외곽선 뭉침 1곳"
    assert by["nearColours"]["detail"].startswith("비슷한 색 ") and "cells" not in by["nearColours"]["detail"]
    assert [by[c]["cellCount"] for c in ("outlineClumps", "strayPixels", "nearColours")] == [1, 2, 1]


def test_touch_checks_keep_the_total_when_coordinates_are_capped():
    img = grid(["a." * 59], {"a": A})
    strays = next(c for c in quality.touch_checks(img, None, SPEC) if c["id"] == "strayPixels")
    assert strays["cellCount"] == 59
    assert len(strays["cells"]) == quality.CELLS_MAX == 40


def skeleton(ends, ground=40, height=36, bones=()):
    """skeleton.json with one two-bone chain per end (end pixel), and bones [(name, parent, pivot)] under them."""
    sk = {"ground_y": ground, "height": height, "bones": [{"name": "root", "parent": None, "pivot": [10, 10]}], "ik": {}}
    for i, end in enumerate(ends):
        sk["bones"] += [{"name": f"l{i}_up", "parent": "root", "pivot": [10, 20]}, {"name": f"l{i}_lo", "parent": f"l{i}_up", "pivot": [10, 30]}]
        sk["ik"][f"l{i}"] = {"bones": [f"l{i}_up", f"l{i}_lo"], "end": end, "bend": 1}
    for name, parent, pivot in bones:
        sk["bones"].append({"name": name, "parent": parent, "pivot": pivot})
    return sk


def test_feet_count_the_skeletons_ground_ends_against_the_pictures_ground_pieces():
    # an arm (end high up) is no foot; a leg whose foot bone reaches the ground is one
    sk = skeleton([[5, 40], [20, 12], [30, 30]], bones=[("foot", "l2_lo", [32, 39])])
    assert quality.ground_ends(sk) == 2
    legs = lambda n: grid(["a" * (3 * n)] * 4 + ["a.." * n] * 5, {"a": A})   # a body over n feet 1 cell wide
    assert quality.ground_pieces(legs(8)) == 8
    # a piece in the lowest rows that does not reach the ground (a belly, a tail tip) is no foot
    assert quality.ground_pieces(grid(["aaaaaaaa", "a.a.....", "a.a.....", "a.a...a.", "a.a.....", "a.a....."], {"a": A})) == 2
    eight = skeleton([[x, 40] for x in range(8)])
    assert quality.feet_check(legs(8), eight)["severity"] == "pass"
    # a spider's template keeps every foot apart: one missing or one extra is a design to look at
    for n in (6, 7, 9):
        got = quality.feet_check(legs(n), eight)
        assert (got["severity"], got["expected"], got["seen"]) == ("warning", 8, n), n
    assert "뼈대 8개, 그림 7덩어리. 다리가 빠졌거나" in quality.feet_check(legs(7), eight)["detail"]
    assert "더 그렸거나" in quality.feet_check(legs(9), eight)["detail"]
    # two or four feet: a far foot behind a near one, or a toe apart, may be one off
    four = skeleton([[x, 40] for x in range(4)])
    assert [quality.feet_check(legs(n), four)["severity"] for n in (2, 3, 4, 5, 6)] == ["warning", "pass", "pass", "pass", "warning"]
    assert quality.feet_check(legs(1), skeleton([[5, 10]])) is None           # nothing stands on the ground
    rec = {"density": None, "clusters": quality.clusters(legs(6))}
    assert [c["id"] for c in quality.pixel_checks(legs(6), SPEC, rec, eight)] == ["clusters", "mustKeepColors", "feet"]


def test_feet_stay_quiet_on_the_registered_two_and_four_legged_examples():
    examples = REPO / "examples/sprite-lab/art/make"
    for name in ("rock_golem", "mouse", "mouse_2", "mouse_3"):
        sk = json.loads((examples / name / "skeleton.json").read_text())
        for picture in ("02-pixel/pixel.png", "03-clean/clean.png", "04-touch/base.png"):
            img = np.array(Image.open(examples / name / picture).convert("RGBA"))
            assert quality.feet_check(img, sk)["severity"] == "pass", (name, picture)


def test_touch_checks_are_warnings_never_failures():
    img = grid(["lllll", "laaal", "lablL", "laaal", "lllll"], {"l": LINE, "a": A, "b": B, "L": LINE})
    got = quality.touch_checks(img, LINE, SPEC)
    assert [c["id"] for c in got] == ["clusters", "outlineMix", "valueRange", "thinParts", "outlineClumps",
                                      "strayPixels", "nearColours", "mustKeepColors"]
    assert all(c["ok"] and c["severity"] in ("pass", "warning") for c in got)
    by = {c["id"]: c for c in got}
    assert by["outlineMix"]["detail"] == "외곽선 색 17칸 중 안쪽 6%" and by["outlineMix"]["severity"] == "pass"
    assert by["valueRange"]["severity"] == "warning"    # two mid tones only
    plain = {c["id"]: c for c in quality.touch_checks(img, None, SPEC)}
    assert plain["outlineMix"]["detail"] == "외곽선 색 규칙 없음" and plain["outlineMix"]["severity"] == "pass"


def test_quarter_feet_check_reaches_all_projected_contacts():
    for feet in ([(10, 12), (21, 16), (40, 25), (12, 35)],
                 [(8, 12), (20, 15), (32, 19), (43, 24), (52, 33), (39, 37), (27, 42), (11, 39)]):
        sk = skeleton([[x, 65] for x, _ in feet], ground=65, height=54)
        sk["quarter"] = {"canvas": [64, 52], "bounds": [4, 4, 55, 39], "feet": feet}
        placed = np.zeros((52, 64, 4), np.uint8)
        for x, y in feet:
            placed[y - 3:y + 1, x, 3] = 255
        assert quality.feet_check(placed, sk)["seen"] == len(feet)
        assert quality.feet_check(placed, sk)["severity"] == "pass"
        x, y = feet[-1]
        placed[y - 3:y + 1, x, 3] = 0
        warning = quality.feet_check(placed, sk)
        assert (warning["seen"], warning["severity"]) == (len(feet) - 1, "warning")


def test_quarter_spider_warns_for_missing_and_extra_independent_feet():
    from PIL import Image
    from conftest import REPO

    reference = np.array(Image.open(REPO / 'docs/design/app-update/notes/T8-quarter-spider.png'))[::8, ::8]
    red, green = reference[..., 0], reference[..., 1]
    # Remove white and the green floor and keep the grey body and red joints.
    placed = np.zeros_like(reference)
    placed[..., 3] = np.where((red >= green) & (red < 255), 255, 0)
    sk = {'quarter': {'feet': [(224, 76), (197, 55), (160, 45), (112, 28),
                               (187, 123), (136, 117), (112, 98), (68, 75)]}}

    def result(picture):
        check = quality.feet_check(picture, sk)
        return check['seen'], check['severity']

    # The furthest contact falls within the body's silhouette at 45 degrees.
    assert result(placed) == (8, 'pass')
    missing = placed.copy()
    missing[72:79, 64:73, 3] = 0
    assert result(missing) == (7, 'warning')
    placed[55:101, 161:164, 3] = 255
    assert result(placed) == (9, 'warning')
    missing[55:101, 161:164, 3] = 255
    assert result(missing) == (8, 'warning')


def test_clusters_warn_only_past_the_isolation_and_mean_boundaries():
    colours = {"a": A}
    assert not quality.clusters(grid(["a" * 92 + ".a" * 8], colours))["warning"]
    assert quality.clusters(grid(["a" * 91 + ".a" * 8], colours))["warning"]
    assert not quality.clusters(grid(["aaaaa." * 79 + "aaaa"], colours))["warning"]
    assert quality.clusters(grid(["aaaaa." * 80], colours))["warning"]
    assert not quality.clusters(grid(["aaaaaa." * 70], colours))["warning"]
