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
    assert not ambiguous
    assert np.array_equal(np.array(grid) == 'rock', mask)


def test_ambiguous_side_uses_standing_places_and_design():
    image = Image.new("RGB", (8, 8), "#333333")
    image.paste("white", (4, 0, 8, 8))
    assert side_ground(image, 'rock', 'air', {}, [])[1]
    drawing = [{"x": 5, "y": 6, "key": "structure:entrance"}]
    grid, ambiguous = side_ground(image, 'rock', 'air', {}, drawing)
    assert not ambiguous and grid[6][5] == 'air' and grid[7][5] == 'rock'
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
