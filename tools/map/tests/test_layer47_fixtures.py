"""Pixel expectations shared with the TypeScript ground renderer."""
import pytest

from layer47.cases import baseline_cases, draw, expected_cases, expected_picture, inputs, read_baseline
from map_geometry import render_ground_motion


def assert_pixels(image, expected):
    assert image.size == expected.size
    assert image.tobytes() == expected.tobytes()


@pytest.mark.parametrize("name,scene", baseline_cases().items(), ids=baseline_cases())
def test_pre_layer47_baseline(name, scene):
    settings, room, sets, materials = inputs(scene)
    expected, expected_diagnostics, expected_motion = read_baseline(name)
    image, diagnostics = draw(settings, room, sets, materials)
    assert_pixels(image, expected)
    assert {key: value for key, value in diagnostics.items() if key not in ("layer47", "stops47")} == expected_diagnostics
    motion = render_ground_motion(settings, room, sets, materials=materials)
    if expected_motion is None:
        assert motion is None
        return
    assert motion is not None
    assert_pixels(motion[0], expected_motion[0])
    assert motion[1] == expected_motion[1]


@pytest.mark.parametrize("scene", expected_cases().values(), ids=expected_cases())
def test_layer47_expected_scene(scene):
    settings, room, sets, materials = inputs(scene)
    image, diagnostics = draw(settings, room, sets, materials)
    assert_pixels(image, expected_picture(scene, sets, materials))
    assert diagnostics == {**scene["expect"]["diagnostics"], "layer47": scene["expect"]["layer47"],
                           "stops47": [], "motionOverlaps": 0}


def test_32px_markers_distinguish_every_coordinate():
    _, _, (way, water), _ = inputs(expected_cases()["j-32px-cell-alignment"])
    for tile in (way["tiles"][255], way["lowerImage"], water["tiles"][15]):
        assert len({tile.getpixel((x, y)) for y in range(32) for x in range(32)}) == 32 * 32
