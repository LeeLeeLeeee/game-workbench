"""pixel.py on small synthetic images: grid, palette (grey guard), placement, thinning, failure causes, preview, quality
warnings."""
import json

import numpy as np
import pytest

import material
import pixel
import quality
import status
from conftest import MAKE, REPO, read, write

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
    else:
        status.finish(char_dir, "01-design", "done")
    assert pixel.run(char_dir) == 1
    rec = status.read_status(char_dir)["steps"]["02-pixel"]
    assert rec["state"] == "failed"
    assert rec["message"]
    # blank or opaque design -> request the design again; a figure the canvas cannot hold -> 02 again, same design
    assert rec["cause"] == ("size" if failure == "fit" else "design")
    if failure != "missing":
        assert (char_dir / "02-pixel" / "grid.json").exists()
        assert (char_dir / "02-pixel" / "recovered.png").exists()
        target = "픽셀 그림" if failure == "fit" else "디자인"
        assert f"{target}의 '다시 요청'" in status.prepare(char_dir)["stop"]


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


def test_detect_grid_finds_blocks_under_4_px_without_losing_larger_ones():
    """2026-11-22 spider: a 208-cell-wide character comes as ~3.3 px blocks; the search began at 4 px and took 11.1."""
    from PIL import Image
    small = figure(60, 40)
    for scale in (3.4, 3.6):
        big = np.array(Image.fromarray(small).resize((round(small.shape[1] * scale), round(small.shape[0] * scale)), Image.NEAREST))
        _, info = pixel.detect_grid(big)
        assert info["blockSize"] == pytest.approx([scale, scale], abs=0.1), scale
    _, info = pixel.detect_grid(small.repeat(5, 0).repeat(5, 1))
    assert info["blockSize"] == pytest.approx([5, 5], abs=0.01)


def test_a_grid_found_far_too_coarse_fails_02_and_shows_in_the_preview(char_dir):
    """A figure under half the asked height means the grid was read too coarse; blowing it up loses eyes and crowns."""
    spec, sk = read(char_dir / "spec.json"), read(char_dir / "skeleton.json")
    tiny = figure(14, sk["height"] // 2 - 6)
    r = pixel.convert(spec, sk, tiny.repeat(8, 0).repeat(8, 1))
    grid = next(c for c in r["checks"] if c["id"] == "grid")
    assert not grid["ok"] and "격자를 너무 크게" in grid["detail"] and not r["ok"]
    candidate = picked_design(char_dir, tiny)
    assert pixel.preview(char_dir, candidate) == 0
    assert any("격자를 너무 크게" in p for p in read(char_dir / "01-design" / "design-v1.preview.json")["problems"])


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


def quadruped():
    """The mouse's shape (examples/sprite-lab mouse): root on the rear hip at x 24 of a 112 px canvas, joints 16..90."""
    bones = [{"name": "root", "parent": None, "pivot": [24, 34]}, {"name": "chest", "parent": "root", "pivot": [80, 34]},
             {"name": "head", "parent": "chest", "pivot": [90, 15]}, {"name": "tail", "parent": "root", "pivot": [16, 38]},
             {"name": "hind_foot", "parent": "root", "pivot": [30, 56]}, {"name": "front_foot", "parent": "chest", "pivot": [86, 56]}]
    return {"height": 44, "canvas": [112, 60], "ground_y": 58, "bones": bones, "ik": {}}


def test_a_quadruped_is_centred_on_its_joints_instead_of_shrunk_to_fit():
    """Lower half on the rear hip leaves the canvas on the left: the legs go under the middle of the joints (53) at the
    asked height, where the old rule shrank the mouse to 30 px."""
    sk, spec = quadruped(), {"criteria": {"palette": {"colors": PAL}}}
    fig = figure(84, 44)
    assert pixel.skeleton_centre(sk) == 53
    assert pixel.place(pixel.to_palette(fig, PAL), sk["canvas"], sk["ground_y"], 24) is None, "the root rule alone"
    placed, canvas, check, problem = pixel.character_pixels(pixel.PlacementContext(fig, spec, sk, (16, 16, 16)))
    assert problem is None and check["ok"] and "canvas-fit" not in check["detail"]
    assert pixel.figure_height(placed) == 44 and pixel.fits(placed)
    ys, xs = np.nonzero(placed[..., 3])
    assert ys.max() == 58 and (xs.min(), xs.max()) == (12, 95)       # lower half's mean (41.5) on 53, 11.5 rounds to 12


def test_place_falls_back_to_the_figure_middle_and_refuses_what_never_fits():
    fig = figure(20, 10)
    fig[-3:, 2:6] = 0                                  # lower half heavier on the right: its mean is right of the middle
    out = pixel.place(fig, (30, 24), 22, 0, 15)
    ys, xs = np.nonzero(out[..., 3])
    assert pixel.place(fig, (30, 24), 22, 0) is None and (xs.min(), xs.max()) == (5, 24)
    assert pixel.place(figure(30, 10), (30, 24), 22, 15, 15) is None


def test_a_biped_is_placed_exactly_as_before(char_dir):
    """The goblin's root is its middle: the root rule fits, so the joint centre never changes where the figure goes."""
    from test_pipeline import design
    spec, sk = read(char_dir / "spec.json"), read(char_dir / "skeleton.json")
    colors, line = spec["criteria"]["palette"]["colors"], (16, 16, 16)
    assert pixel.skeleton_centre(sk) != sk["bones"][0]["pivot"][0]
    for fig in (design(spec, sk), design(spec, sk, blade=True), figure(30, sk["height"] + 9)):
        for method in ("area", "nearest"):
            resized, _ = pixel.resize_character(fig, sk["height"], line, method)
            before = pixel.place(pixel.to_palette(resized, colors), sk["canvas"], sk["ground_y"], sk["bones"][0]["pivot"][0])
            assert before is not None
            assert (pixel.character_candidate(fig, spec, sk, line, method)[0] == before).all()


def picked_design(d, logical, scale=8):
    status.prepare(d)
    (d / "01-design").mkdir()
    from PIL import Image
    Image.fromarray(logical).resize((logical.shape[1] * scale, logical.shape[0] * scale), Image.NEAREST) \
        .save(d / "01-design" / "design-v1.png")
    return "01-design/design-v1.png"


def test_preview_reports_one_candidate_and_writes_nothing_else(char_dir):
    from test_pipeline import design
    spec, sk = read(char_dir / "spec.json"), read(char_dir / "skeleton.json")
    logical = design(spec, sk)
    candidate = picked_design(char_dir, logical)
    before = (char_dir / "status.json").read_bytes()
    assert pixel.preview(char_dir, candidate) == 0
    report = read(char_dir / "01-design" / "design-v1.preview.json")
    assert report == {"version": 1, "ok": True, "height": pixel.figure_height(logical), "targetHeight": sk["height"],
                      "block": [8.0, 8.0], "fits": True, "problems": [],
                      "density": quality.density(sk["height"], pixel.figure_height(logical)),
                      "clusters": quality.clusters(pixel.drop_specks(logical)),
                      "feet": {"expected": 2, "seen": 1, "warning": False}}     # one short: a far foot may hide behind
    assert (char_dir / "status.json").read_bytes() == before
    assert not (char_dir / "02-pixel").exists()
    assert sorted(p.name for p in (char_dir / "01-design").iterdir()) == ["design-v1.png", "design-v1.preview.json"]


def test_02_adds_quality_warnings_and_reads_coloured_keep_items(char_dir):
    from PIL import Image
    from test_pipeline import design
    spec, sk = read(char_dir / "spec.json"), read(char_dir / "skeleton.json")
    colors = spec["criteria"]["palette"]["colors"]
    spec["criteria"]["mustKeep"] = ["tusk", {"text": "눈", "color": colors[2]}]
    logical = design(spec, sk)
    source = np.array(Image.fromarray(logical).resize((logical.shape[1] * 8, logical.shape[0] * 8), Image.NEAREST))
    r = pixel.convert(spec, sk, source)
    got = {c["id"]: c for c in r["checks"]}
    assert all(got[cid]["ok"] and got[cid]["severity"] in ("pass", "warning") for cid in ("density", "clusters", "mustKeepColors"))
    assert (got["density"]["target"], got["density"]["recovered"]) == (sk["height"], pixel.figure_height(logical))
    assert "변환 전 격자" in got["clusters"]["detail"]
    assert got["mustKeepColors"]["detail"].startswith(f"눈 {colors[2].lower()} ")
    assert r["resample"]["mustReview"] == ["tusk", "눈"]


@pytest.mark.parametrize("case", ["opaque", "wide"])
def test_preview_lists_the_problems_02_would_have(char_dir, case):
    sk = read(char_dir / "skeleton.json")
    logical = figure(sk["canvas"][0] * 2, sk["height"]) if case == "wide" else figure(20, sk["height"])
    if case == "opaque":
        logical[..., 3] = 255
    candidate = picked_design(char_dir, logical)
    assert pixel.preview(char_dir, candidate) == 0
    report = read(char_dir / "01-design" / "design-v1.preview.json")
    assert not report["ok"] and not report["fits"] and report["targetHeight"] == sk["height"]
    if case == "opaque":
        assert report["height"] is None and report["problems"] == ["디자인 배경이 투명하지 않습니다. 디자인을 다시 요청하세요."]
    else:
        assert report["height"] < sk["height"] * (1 - pixel.SHORT_MAX) and report["problems"][0].startswith(f"키 {report['height']}px")
    assert not (char_dir / "02-pixel").exists()


def test_preview_refuses_a_path_outside_the_asset(char_dir, tmp_path):
    status.prepare(char_dir)
    for bad in ("../outside.png", str(tmp_path / "x.png"), "01-design/missing.png", "spec.json"):
        assert pixel.preview(char_dir, bad) == 1
    assert not list(char_dir.rglob("*.preview.json"))


def test_preview_from_the_command_line(char_dir):
    import subprocess
    from test_pipeline import design
    candidate = picked_design(char_dir, design(read(char_dir / "spec.json"), read(char_dir / "skeleton.json")))
    out = subprocess.run(["python3", "-B", str(MAKE / "pixel.py"), str(char_dir), "--preview", candidate],
                         capture_output=True, text=True)
    assert out.returncode == 0, out.stderr
    assert json.loads(out.stdout)["ok"] and (char_dir / "01-design" / "design-v1.preview.json").exists()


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
    placed, canvas, check, problem = pixel.character_pixels(pixel.PlacementContext(figure(32, height), spec, sk, (16, 16, 16)))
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
    placed, _, check, problem = pixel.character_pixels(pixel.PlacementContext(figure(12, 16), spec, sk, None))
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
    assert rec["state"] == "failed" and "크기 기준과 비율" in rec["message"] and rec["cause"] == "size"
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


def test_quarter_conversion_uses_projected_size_and_position(char_dir):
    spec, sk = read(char_dir / "spec.json"), read(char_dir / "skeleton.json")
    sk["height"] = 60
    sk["quarter"] = {"canvas": [297, 153], "bounds": [66, 14, 161, 112], "feet": []}
    logical = figure(161, 112)
    result = pixel.convert(spec, sk, logical.repeat(4, 0).repeat(4, 1))
    assert result["resample"]["targetHeight"] == result["resample"]["actualHeight"] == 112
    assert result["quality"]["density"]["target"] == 112
    placed = result["placed"]
    assert placed.shape == (153, 297, 4)
    ys, xs = np.nonzero(placed[..., 3])
    assert (xs.min(), ys.min(), xs.max(), ys.max()) == (66, 14, 226, 125)


@pytest.mark.parametrize(('left', 'start'), [(66, 1), (70, 4)])
def test_quarter_conversion_moves_a_wide_design_inside_the_canvas(char_dir, left, start):
    spec, sk = read(char_dir / 'spec.json'), read(char_dir / 'skeleton.json')
    sk['quarter'] = {'canvas': [297, 153], 'bounds': [left, 14, 161, 112], 'feet': []}
    logical = figure(292, 112)
    result = pixel.convert(spec, sk, logical.repeat(4, 0).repeat(4, 1))
    assert result['failure'] is None, result['failure']
    assert result['resample']['targetHeight'] == result['resample']['actualHeight'] == 112
    ys, xs = np.nonzero(result['placed'][..., 3])
    assert (xs.min(), ys.min(), xs.max(), ys.max()) == (start, 14, start + 291, 125)
    assert pixel.fits(result['placed'])


def test_quarter_overwidth_saves_scaled_candidates_and_reports_the_actual_height(char_dir, monkeypatch):
    sk = read(char_dir / 'skeleton.json')
    sk['quarter'] = {'canvas': [34, 77], 'bounds': [5, 9, 17, 60], 'feet': []}
    write(char_dir / 'skeleton.json', sk)
    logical = figure(48, 60)
    design = picked_design(char_dir, logical)
    status.finish(char_dir, '01-design', 'done', [{'file': design, 'label': '디자인'}])
    grid = {'logicalSize': list(logical.shape[1::-1]), 'blockSize': [8, 8], 'fitScore': 1,
            'gridContrast': 1, 'squareSearch': False}
    monkeypatch.setattr(pixel, 'detect_grid', lambda *args: (logical, grid))
    assert pixel.run(char_dir) == 1
    rec = status.read_status(char_dir)['steps']['02-pixel']
    assert rec['state'] == 'failed' and rec['cause'] == 'size'
    assert '키 40px (기준 60px)' in next(c for c in rec['checks'] if c['id'] == 'height')['detail']
    report = read(char_dir / '02-pixel' / 'resample.json')
    assert (report['targetHeight'], report['actualHeight']) == (60, 40)
    for kind in ('area', 'nearest'):
        candidate = pixel.load_rgba(char_dir / '02-pixel' / f'candidate-{kind}.png')
        ys, xs = np.nonzero(candidate[..., 3])
        assert (xs.min(), ys.min(), xs.max(), ys.max()) == (1, 29, 32, 68)
        assert pixel.fits(candidate)
