"""pixel.py on small synthetic images: grid, palette (grey guard), placement, thinning."""
import numpy as np
import pytest

import material
import pixel
import status
from conftest import MAKE, REPO, read

PAL = ["#101010", "#a03030", "#30a030", "#3030a0", "#e0e0e0"]
SQUAD = [c for c, _ in material.gpl(REPO / "examples" / "part-lab" / "palettes" / "squad.gpl")]
SQUAD_FIXTURES = MAKE / "tests" / "fixtures" / "squad"


def rgb(c):
    return [int(c[i:i + 2], 16) for i in (1, 3, 5)]


def figure(w=12, h=16, seed=0):
    """A transparent-ringed figure of random palette colours (strong block edges for the grid search)."""
    rng = np.random.default_rng(seed)
    img = np.zeros((h + 4, w + 4, 4), np.uint8)
    for y in range(2, h + 2):
        for x in range(2, w + 2):
            img[y, x] = (*rgb(PAL[rng.integers(len(PAL))]), 255)
    return img


@pytest.mark.parametrize("failure", ["missing", "background", "fit"])
def test_conversion_failures_leave_diagnostics(char_dir, monkeypatch, failure):
    status.prepare(char_dir)
    want = read(char_dir / "skeleton.json")["height"]
    if failure != "missing":
        design = char_dir / "01-design" / "design.png"
        design.parent.mkdir()
        design.write_bytes(b"design")
        status.finish(char_dir, "01-design", "done", [{"file": "01-design/design.png", "label": "디자인"}])
        logical = figure(6, want)
        if failure == "background":
            logical[..., 3] = 255
        grid = {"logicalSize": list(logical.shape[1::-1]), "blockSize": [8, 8], "fitScore": 1,
                "gridContrast": 1, "squareSearch": False}
        load = pixel.load_rgba
        monkeypatch.setattr(pixel, "load_rgba", lambda path: logical if path == design else load(path))
        monkeypatch.setattr(pixel, "detect_grid", lambda *args: (logical, grid))
        if failure == "fit":
            monkeypatch.setattr(pixel, "place", lambda *args: None)
    assert pixel.run(char_dir) == 1
    rec = status.read_status(char_dir)["steps"]["02-pixel"]
    assert rec["state"] == "failed"
    assert rec["message"]
    if failure != "missing":
        assert (char_dir / "02-pixel" / "grid.json").exists()
        assert (char_dir / "02-pixel" / "recovered.png").exists()
        assert "디자인의 '다시 요청'" in status.prepare(char_dir)["stop"]


@pytest.mark.parametrize("scale", [6, 9, 12, 22, 32, 48])
def test_detect_grid_gives_back_the_logical_pixels(scale):
    small = figure()
    big = small.repeat(scale, 0).repeat(scale, 1)
    logical, info = pixel.detect_grid(big)
    assert info["blockSize"] == pytest.approx([scale, scale], abs=0.01) and info["fitScore"] == 1.0
    ys, xs = np.nonzero(logical[..., 3])
    crop = logical[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    assert (crop == small[2:-2, 2:-2]).all()


def test_detect_grid_reads_the_magnification_the_app_asks_for_a_small_canvas():
    """requests.ts magnification(): round(sqrt(1572864 / cells)) kept to 4-16. A 60x52 canvas would be 22x without the
    cap and read as 11 px blocks (twice the rows); 20x already reads as 10. The smallest canvas (16x16) reads at 16x too."""
    for small in (figure(56, 48), figure(12, 12)):
        cols, rows = small.shape[1], small.shape[0]
        scale = min(16, max(4, round((1572864 / (cols * rows)) ** 0.5)))
        assert scale == 16
        _, info = pixel.detect_grid(small.repeat(scale, 0).repeat(scale, 1))
        assert info["blockSize"] == pytest.approx([scale, scale], abs=0.01)
        assert info["logicalSize"] == [cols, rows]


def test_to_palette_moves_every_colour_to_the_nearest_and_drops_half_alpha():
    img = np.array([[[200, 40, 40, 255], [20, 20, 25, 200], [240, 240, 230, 60], [0, 0, 0, 0]]], np.uint8)
    out = pixel.to_palette(img, PAL)
    assert out[0, 0].tolist() == [*rgb("#a03030"), 255]
    assert out[0, 1].tolist() == [*rgb("#101010"), 255]
    assert out[0, 2].tolist() == [0, 0, 0, 0] and out[0, 3].tolist() == [0, 0, 0, 0]
    assert pixel.off_palette(out, PAL) == 0
    assert pixel.off_palette(img, PAL) == 3            # any alpha above 0 counts


def test_place_puts_soles_on_the_ground_and_legs_under_the_root():
    fig = figure(6, 10)
    fig[0, 0] = (*rgb(PAL[1]), 255)                    # a 1 px speck far away is dropped
    out = pixel.place(fig, (30, 24), 22, 15)
    ys, xs = np.nonzero(out[..., 3])
    assert ys.max() == 22 and ys.min() == 13 and out[..., 3].sum() == 60 * 255
    assert xs.min() == 12 and xs.max() == 17          # lower half centred on x 15 (mean 14.5 + 0.5 rounding)


def test_place_refuses_what_does_not_fit_inside_the_ring():
    assert pixel.place(figure(30, 10), (30, 24), 22, 15) is None
    assert pixel.place(figure(6, 30), (30, 24), 22, 15) is None
    assert pixel.place(np.zeros((5, 5, 4), np.uint8), (30, 24), 22, 15) is None


def nearest(img, colors):
    """Plain nearest palette colour in OKLab, no guard."""
    pal = pixel.rgbs(colors)
    i = ((pixel.oklab(img[..., :3].astype(float))[..., None, :] - pixel.oklab(pal)) ** 2).sum(-1).argmin(-1)
    return pal[i].astype(np.uint8)


def test_the_grey_guard_keeps_a_near_grey_source_grey():
    """The real goblin's crossguard: a near-grey source whose nearest squad colour is leather.4 maps to steel instead;
    a source just colourful enough maps to its nearest colour as before."""
    img = np.array([[[160, 140, 120, 255], [185, 160, 135, 255]]], np.uint8)
    names = dict(material.gpl(REPO / "examples" / "part-lab" / "palettes" / "squad.gpl"))
    name = lambda p: names["#{:02x}{:02x}{:02x}".format(*p[:3])]  # noqa: E731
    out, plain = pixel.to_palette(img, SQUAD)[0], nearest(img, SQUAD)[0]
    assert (name(plain[0]), name(out[0])) == ("leather.4", "steel.2")
    assert (out[1, :3] == plain[1]).all()


@pytest.mark.parametrize("name", ["sword", "archer", "shield"])
def test_the_grey_guard_leaves_the_approved_squad_unchanged(name):
    """fixtures/squad: the approved squad goblins (<name>.png, mapped without the guard) and their raw logical pixels
    (<name>-raw.png), both copied from the 2026-11-03 squad run (simplify/lod2). The guard changes none of them."""
    raw = pixel.load_rgba(SQUAD_FIXTURES / f"{name}-raw.png")
    assert (pixel.to_palette(raw, SQUAD) == pixel.load_rgba(SQUAD_FIXTURES / f"{name}.png")).all()


def outlined(mask, line, fill):
    p = np.pad(mask, 1)
    inner = p[:-2, 1:-1] & p[2:, 1:-1] & p[1:-1, :-2] & p[1:-1, 2:]
    img = np.zeros((*mask.shape, 4), np.uint8)
    img[mask] = (*fill, 255)
    img[mask & ~inner] = (*line, 255)
    return img


def test_outline_gaps_count_edge_pixels_on_the_image_border_too():
    line, fill = (16, 16, 16), (160, 48, 48)
    img = outlined(np.ones((4, 5), bool), line, fill)
    assert pixel.outline_gaps(img, line) == []
    img[0, 2] = (*fill, 255)
    assert pixel.outline_gaps(img, line) == [(0, 2)]


def test_line_costs_count_the_outer_line_gaps_a_deletion_opens():
    """A staircase widening every 4 rows: deleting the first row of a step (its ledge is outline) leaves the fill under
    the ledge open to the background; a row inside a step only repeats its neighbours."""
    line = (16, 16, 16)
    mask = np.zeros((40, 30), bool)
    for y in range(40):
        mask[y, 1:7 + 2 * (y // 4)] = True
    img = outlined(mask, line, (160, 48, 48))
    cost = pixel.line_costs(img, line)
    assert cost[0] == cost[-1] == 1e9
    ledges, inside = cost[4:36:4], cost[5:36:4]
    assert ledges.min() > inside.max() and (pixel.line_costs(img, None)[4:36:4] < ledges).all()
    out = pixel.shrink(img, 30, line)
    assert pixel.figure_height(out) == 30 and pixel.outline_gaps(out, line) == []


def test_choose_lines_takes_the_cheapest_lines_spread_out_and_never_side_by_side():
    cost = np.full(20, 5.0)
    cost[[0, -1]] = 1e9
    cost[[3, 4, 9, 15]] = 0
    got = pixel.choose_lines(cost, 4)
    assert len(got) == 4 and cost[got].sum() == 5 and all(b - a > 1 for a, b in zip(got, got[1:]))
    for i in range(20):
        assert abs(sum(g <= i for g in got) - (i + 1) * 4 / 20) <= pixel.THIN_SLACK


def test_choose_lines_drops_the_repeated_row():
    a = figure(4, 6)[2:-2, 2:-2]                       # cropped, as shrink does
    a = np.insert(a, 4, a[3], 0)                       # row 4 repeats row 3
    out = np.delete(a, pixel.choose_lines(pixel.line_costs(a, None), 1), 0)
    assert (out == np.delete(a, 4, 0)).all()


def test_shrink_hits_the_height_and_adds_no_colour():
    fig = figure(20, 40, seed=3)
    out = pixel.shrink(fig, 34, (16, 16, 16))
    assert pixel.figure_height(out) == 34 and out.shape[1] == round(20 * 34 / 40)
    colours = lambda a: {tuple(p) for p in a[a[..., 3] > 0][:, :3].tolist()}  # noqa: E731
    assert colours(out) <= colours(fig)


@pytest.mark.parametrize("height", [125, 133, 18])
def test_character_density_is_postprocessed_instead_of_requesting_a_new_design(height):
    spec = {"criteria": {"palette": {"colors": PAL}}}
    sk = {"height": 60, "canvas": [80, 70], "ground_y": 68, "bones": [{"pivot": [40, 50]}]}
    placed, canvas, check, problem = pixel.character_pixels(figure(32, height), spec, sk, (16, 16, 16))
    if height == 18:  # Preserve the wide body and show the height conflict rather than stretching it.
        assert problem is None and placed is not None and not check["ok"]
        assert pixel.figure_height(placed) < 60 * (1 - pixel.SHORT_MAX)
        assert pixel.fits(placed) and "canvas-fit" in check["detail"]
        return
    assert problem is None and canvas == [80, 70] and check["ok"]
    assert pixel.figure_height(placed) == 60 and pixel.fits(placed)
    assert pixel.off_palette(placed, PAL) == 0


def test_small_design_is_enlarged_without_inventing_colours():
    spec = {"criteria": {"palette": {"colors": PAL}}}
    sk = {"height": 32, "canvas": [48, 40], "ground_y": 38, "bones": [{"pivot": [24, 24]}]}
    placed, _, check, problem = pixel.character_pixels(figure(12, 16), spec, sk, None)
    assert problem is None and check["ok"] and pixel.figure_height(placed) == 32
    assert pixel.off_palette(placed, PAL) == 0


def test_canvas_limited_design_saves_a_candidate_without_passing_height(char_dir, monkeypatch):
    status.prepare(char_dir)
    spec, sk = read(char_dir / "spec.json"), read(char_dir / "skeleton.json")
    logical = figure(sk["canvas"][0] * 2, sk["height"])
    design = char_dir / "01-design" / "design.png"
    design.parent.mkdir()
    from PIL import Image
    Image.fromarray(logical).save(design)
    status.finish(char_dir, "01-design", "done", [{"file": "01-design/design.png", "label": "디자인"}])
    grid = {"logicalSize": list(logical.shape[1::-1]), "blockSize": [8, 8], "fitScore": .9,
            "gridContrast": .1, "squareSearch": False}
    monkeypatch.setattr(pixel, "detect_grid", lambda *args: (logical, grid))
    assert pixel.run(char_dir) == 1
    rec = status.read_status(char_dir)["steps"]["02-pixel"]
    assert rec["state"] == "failed" and "크기 기준과 비율" in rec["message"]
    assert not next(c for c in rec["checks"] if c["id"] == "height")["ok"]
    assert (char_dir / "02-pixel" / "candidate-area.png").exists()
    assert read(char_dir / "spec.json") == spec and read(char_dir / "skeleton.json") == sk


def test_irregular_design_keeps_candidates_and_review_list(char_dir, monkeypatch):
    status.prepare(char_dir)
    want = read(char_dir / "skeleton.json")["height"]
    design = char_dir / "01-design" / "design.png"
    design.parent.mkdir()
    from PIL import Image
    logical = figure(18, want * 3)
    Image.fromarray(logical).save(design)
    status.finish(char_dir, "01-design", "done", [{"file": "01-design/design.png", "label": "디자인"}])
    grid = {"logicalSize": list(logical.shape[1::-1]), "blockSize": [8, 8], "fitScore": .7,
            "gridContrast": 0, "squareSearch": False}
    monkeypatch.setattr(pixel, "detect_grid", lambda *args: (logical, grid))
    assert pixel.run(char_dir) == 0
    assert read(char_dir / "02-pixel" / "resample.json")["mustReview"] == read(char_dir / "spec.json")["criteria"]["mustKeep"]
    assert (char_dir / "02-pixel" / "candidate-area-4x.png").exists()
    assert (char_dir / "02-pixel" / "candidate-nearest-4x.png").exists()
    assert status.read_status(char_dir)["steps"]["04-touch"]["state"] == "pending"
