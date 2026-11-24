"""Pin down diagonal connectivity for the shared pixel operations."""
import numpy as np

import pixel_components
from _common.image_ops import dilate, fill_holes, label_components


def test_diagonal_components_dilation_and_labels():
    mask = np.eye(3, dtype=bool)
    cardinal, count = label_components(mask, 4)
    assert count == 3
    assert cardinal.tolist() == [[0, -1, -1], [-1, 1, -1], [-1, -1, 2]]
    diagonal, count = label_components(mask, 8)
    assert count == 1
    assert diagonal.tolist() == [[0, -1, -1], [-1, 0, -1], [-1, -1, 0]]
    assert not dilate(mask, connectivity=4)[0, 2]
    assert dilate(mask)[0, 2]


def test_hole_with_only_a_diagonal_exit_is_enclosed():
    mask = np.ones((3, 3), dtype=bool)
    mask[0, 0] = mask[1, 1] = False
    filled = fill_holes(mask)
    assert not filled[0, 0] and filled[1, 1]
    mask[0, 1] = False
    assert np.array_equal(fill_holes(mask), mask)


def test_components_do_not_merge_touching_pixels_of_different_colours():
    image = np.array([[[10, 20, 30, 255], [10, 20, 31, 255], [10, 20, 31, 0]]], dtype=np.uint8)
    assert pixel_components.colour_pieces(image, pixel_components.N4) == [[(0, 0)], [(0, 1)]]
