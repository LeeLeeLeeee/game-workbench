"""clean.py on small synthetic images: dots, 2 px outline, stairs, specks, accents, the outer line."""
import numpy as np

import clean
import material

LINE, FILL, NEAR, FAR, DARK = "#202020", "#608040", "#6a8a48", "#e04040", "#282828"
PAL = [LINE, FILL, NEAR, FAR, DARK]
COL = {"#": LINE, "f": FILL, "n": NEAR, "r": FAR, "d": DARK}


def rgb(c):
    return tuple(int(c[i:i + 2], 16) for i in (1, 3, 5))


def paint(rows):
    """'#' outline, 'f' fill, 'n' one ramp step off the fill, 'r' a far colour, 'd' one step off the outline."""
    img = np.zeros((len(rows), len(rows[0]), 4), np.uint8)
    for y, r in enumerate(rows):
        for x, c in enumerate(r):
            if c != ".":
                img[y, x] = (*rgb(COL[c]), 255)
    return img


def at(img, x, y):
    return clean.key(img[y, x])


BOX = [
    "............",
    ".##########.",
    ".#ffffffff#.",
    ".#ffffffff#.",
    ".#ffffffff#.",
    ".#ffffffff#.",
    ".#ffffffff#.",
    ".##########.",
    "............",
]


def box(**rows):
    out = list(BOX)
    for k, v in rows.items():
        out[int(k[1:])] = v
    return out


def test_a_floating_dot_goes():
    img, n = clean.clean(paint(BOX + ["............", "....f......."]), PAL, "darkest")
    assert n["dots"] == 1 and at(img, 4, 10) is None and at(img, 1, 1) == rgb(LINE)


def test_a_2px_outline_becomes_1px():
    img, n = clean.clean(paint(box(y3=".##fffffff#.", y4=".##fffffff#.")), PAL, "darkest")
    assert n["outline"] == 2 and at(img, 2, 3) == rgb(FILL) and at(img, 2, 4) == rgb(FILL)
    assert at(img, 1, 3) == rgb(LINE)
    assert clean.inner_doubles(img, rgb(LINE)) == []


def test_a_line_running_in_from_the_outer_line_stays():
    """The gap between two feet meets the sole line: outline above and below it, fill only at its sides."""
    rows = box(y4=".#ffff#fff#.", y5=".#ffff#fff#.", y6=".#ffff#fff#.")
    img, n = clean.clean(paint(rows), PAL, "darkest")
    assert n["outline"] == 0 and at(img, 6, 6) == rgb(LINE) and at(img, 6, 4) == rgb(LINE)


def test_the_outer_corner_of_a_stair_step_is_a_double():
    img = paint([
        ".....",
        "...#.",
        "..##.",
        ".##..",
        ".....",
    ])
    line = rgb(LINE)
    assert clean.stair_double(img, 2, 3, line) and clean.stair_double(img, 3, 2, line)
    assert not clean.stair_double(img, 1, 3, line) and not clean.stair_double(img, 3, 1, line)   # line ends


def test_a_one_step_speck_of_a_common_colour_takes_the_fill():
    img, n = clean.clean(paint(box(y2=".#nnnnnfff#.", y5=".#fffnffff#.")), PAL, "darkest")
    assert at(img, 5, 5) == rgb(FILL) and n["specks"] == 1
    assert at(img, 2, 2) == rgb(NEAR)                  # a 5 px patch is a shape, not a speck


def test_a_rare_colour_is_an_accent_and_keeps_its_pixel():
    img, n = clean.clean(paint(box(y4=".#ffnfffrf#.")), PAL, "darkest")
    assert at(img, 4, 4) == rgb(NEAR) and n["accents"] == 1
    assert at(img, 8, 4) == rgb(FAR)                   # far from the fill: never a speck


def test_a_speck_next_to_the_outline_never_takes_the_outline_colour():
    img = paint(box(y2=".#dfffffff#."))
    assert all(sur != rgb(LINE) for _, sur in clean.specks(img, rgb(LINE), material.by_colour(PAL)))


def test_a_diagonal_touch_makes_one_patch():
    """Five 'n' cells touching only at their corners are one 5 px patch (a shape), not five specks."""
    img, n = clean.clean(paint(box(y2=".#nfffffff#.", y3=".#fnffffff#.", y4=".#ffnfffff#.", y5=".#fffnffff#.",
                                   y6=".#ffffnfff#.")), PAL, "darkest")
    assert n["specks"] == 0 and all(at(img, 2 + i, 2 + i) == rgb(NEAR) for i in range(5))


def test_a_speck_takes_only_a_colour_of_its_own_material():
    rows = box(y2=".#nnnnnfff#.", y5=".#fffnffff#.")
    mats = material.by_colour(PAL)
    assert at(clean.clean(paint(rows), PAL, "darkest", mats)[0], 5, 5) == rgb(FILL)
    assert at(clean.clean(paint(rows), PAL, "darkest", {**mats, rgb(NEAR): "moss"})[0], 5, 5) == rgb(NEAR)


def test_without_the_darkest_outline_rule_lines_are_left_alone():
    img, n = clean.clean(paint(box(y3=".##fffffff#.")), PAL, "none")
    assert n["outline"] == 0 and at(img, 2, 3) == rgb(LINE)


def test_an_open_edge_is_closed_outside():
    img, n = clean.clean(paint([
        ".......",
        "..###..",
        "..#f#..",
        "..#ff..",
        "..###..",
        ".......",
    ]), PAL, "darkest")
    assert (n["closed"], n["closedInside"]) == (1, 0)
    assert at(img, 5, 3) == rgb(LINE) and at(img, 4, 3) == rgb(FILL)


def test_an_open_top_and_the_gap_between_the_legs_are_closed_inside():
    """Painting above the top would make the figure taller; painting into the 1 px gap would join the legs."""
    img = paint([
        ".........",
        "..#f###..",
        "..#fff#..",
        "..#f.f#..",
        "..#f.f#..",
        "..##.##..",
        ".........",
    ])
    out, outside, inside = clean.close_outline(img, rgb(LINE))
    assert (outside, inside) == (0, 6)
    assert [at(out, x, y) for x, y in ((3, 1), (4, 2), (3, 3), (5, 3), (3, 4), (5, 4))] == [rgb(LINE)] * 6
    assert at(out, 4, 3) is None and at(out, 4, 4) is None and at(out, 4, 0) is None
    assert clean.outline_gaps(out, rgb(LINE)) == []
