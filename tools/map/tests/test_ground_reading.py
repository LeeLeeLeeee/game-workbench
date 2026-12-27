import numpy as np
import pytest
from PIL import Image

from map_geometry import classify_materials, side_ground


@pytest.mark.parametrize("ground,sky,ceiling", [(5, 180, False), (230, 30, False), (15, 230, True)])
def test_side_geometry_ignores_light(ground, sky, ceiling):
    mask = np.zeros((10, 12), dtype=bool)
    mask[7:, :] = True
    mask[4, 2:5] = True
    if ceiling:
        mask[:2, :] = True
    image = Image.fromarray(np.where(mask, ground, sky).astype('uint8')).convert('RGB')
    grid, ambiguous = side_ground(image, 'rock', 'air', {}, [])
    assert ambiguous
    assert np.array_equal(np.array(grid) == 'rock', mask)


def test_ambiguous_side_uses_standing_places_and_design():
    image = Image.new("RGB", (8, 8), "#333333")
    image.paste("white", (4, 0, 8, 8))
    assert side_ground(image, 'rock', 'air', {}, [])[1]
    drawing = [{"x": 5, "y": 6, "key": "structure:entrance"}]
    grid, ambiguous = side_ground(image, 'rock', 'air', {}, drawing)
    assert ambiguous and grid[6][5] == 'air' and grid[7][5] == 'rock'
    layout = {"solid": [[0, 6, 7, 7], [2, 2, 4, 2]], "standing": [[4, 1]]}
    grid, ambiguous = side_ground(image, 'rock', 'air', layout, [])
    assert not ambiguous and grid[6] == ['rock'] * 8
    assert grid[2] == ['air'] * 2 + ['rock'] * 3 + ['air'] * 3


def test_unmatched_wall_and_leaves_follow_surrounding_floor():
    tiles = {k: Image.new('RGBA', (16, 16), color) for k, color in [('grass', '#588b81'), ('dirt', '#e6b380')]}
    image = Image.new('RGBA', (96, 96), '#588b81')
    image.paste('#e6b380', (60, 0, 96, 96))
    image.paste('#6abe30', (24, 24, 36, 36))
    image.paste('#703878', (0, 60, 96, 72))
    grid, candidates = classify_materials(np.array(image), {'size': [8, 8]}, None, tiles, [['']*8 for _ in range(8)])
    assert len(candidates) == 9
    assert grid == [['grass']*5 + ['dirt']*3] * 8


@pytest.mark.parametrize('name', ['path', 'creek', 'cliff'])
def test_restore_only_continuous_narrow_terrain(name):
    from map_geometry import reconnect
    labels = np.zeros((80, 80), dtype=int)
    labels[:30, 30:40] = labels[50:, 40:50] = 1
    labels[30:50, 38:44] = 1
    old = [['grass']*8 for _ in range(8)]
    for y in (0, 1, 2, 5, 6, 7):
        old[y][3 if y < 3 else 4] = name
    copies = lambda: [row[:] for row in old]
    grid = copies()
    fixed = reconnect(grid, labels, ['grass', name], None)
    assert {(c['x'], c['y'], c['terrain']) for c in fixed} == {
        (3, 3, 'grass'), (4, 3, 'grass'), (4, 4, 'grass')}
    assert grid[3][3:5] == [name]*2 and grid[4][4] == name
    assert not reconnect(grid, labels, ['grass', name], None)
    labels[43, :] = 0
    assert not reconnect(copies(), labels, ['grass', name], None)
    labels[43, :] = 2
    assert not reconnect(copies(), labels, ['grass', name, 'water'], None)


@pytest.mark.parametrize("width", [1, 2, 10])
@pytest.mark.parametrize("rotation,saturation", [(25, 1), (-30, 1), (0, 1.4), (0, .6)])
def test_shifted_water_keeps_pond_and_stream(width, rotation, saturation):
    from colorsys import hsv_to_rgb, rgb_to_hsv
    tiles = {k: Image.new("RGBA", (16, 16), color) for k, color in
             [("grass", "#588b81"), ("path", "#e6b380"), ("water", "#1d4077")]}
    h, s, v = rgb_to_hsv(32, 68, 121)
    rgb = tuple(round(c) for c in hsv_to_rgb(h + rotation / 360, min(1, s * saturation), v))
    image = Image.new("RGBA", (360, 240), "#588b81")
    image.paste(rgb, (120, 72, 120 + width * 12, 168))
    grid, candidates = classify_materials(np.array(image), {"size": [30, 20]}, None, tiles, [[""]*30 for _ in range(20)])
    assert sum(row.count("water") for row in grid) == width * 8
    assert len(candidates) == width * 8


def test_mixed_edge_retains_majority_over_seventeen_cells():
    tiles = {k: Image.new("RGBA", (16, 16), color) for k, color in [("grass", "#588b81"), ("path", "#e6b380")]}
    image = Image.new("RGBA", (204, 36), "#588b81")
    image.paste("#e6b380", (0, 17, 204, 36))
    grid, candidates = classify_materials(np.array(image), {"size": [17, 3]}, None, tiles, [[""]*17 for _ in range(3)])
    assert grid == [["grass"]*17, ["path"]*17, ["path"]*17] and not candidates


def test_clip_old_layout_and_warn_if_no_edge():
    image = Image.new("RGB", (40, 22), "#121212")
    warnings = []
    layout = {"solid": [[0, 17, 40, 21], [5, 9, 17, 9], [-5, -5, -1, -1]]}
    grid, ambiguous = side_ground(image, "rock", "air", layout, [], warnings)
    assert not ambiguous and sum(row.count("rock") for row in grid) == 213
    assert warnings


def test_wall_shade_is_not_water():
    tiles = {k: Image.new("RGBA", (16, 16), color) for k, color in
             [("grass", "#588b81"), ("path", "#e6b380"), ("water", "#204479")]}
    image = Image.new("RGBA", (240, 120), "#588b81")
    image.paste("#8b93af", (24, 84, 216, 96))
    image.paste("#455577", (24, 96, 216, 108))
    grid, candidates = classify_materials(np.array(image), {"size": [20, 10]}, None, tiles, [[""]*20 for _ in range(10)])
    assert grid == [["grass"]*20] * 10 and len(candidates) == 32


def test_restoring_a_creek_does_not_cut_a_path_at_its_corner():
    from map_geometry import reconnect
    labels = np.zeros((80, 80), dtype=int)
    labels[:40, 20:30] = labels[30:40, 20:] = 1
    labels[30:40, :20] = labels[40:, 20:30] = labels[37:40, 20:23] = 2
    grid = [["grass"]*8 for _ in range(8)]
    for y in range(4):
        grid[y][2] = "path"
    grid[3] = ["creek"]*2 + ["path"]*6
    for y in range(4, 8):
        grid[y][2] = "creek"
    before = [row[:] for row in grid]
    assert not reconnect(grid, labels, ["grass", "path", "creek"], None)
    assert grid == before
