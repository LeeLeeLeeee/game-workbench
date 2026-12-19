import json
from pathlib import Path

from map_height import HeightGrid, project, tile_surfaces

FIXTURES = Path(__file__).resolve().parents[3] / "app/tests/fixtures/height-room"
MAP = json.loads((FIXTURES / "map.json").read_text())
EXPECTED = json.loads((FIXTURES / "expected.json").read_text())


def test_fractional_treads():
    room = json.loads((FIXTURES / "map-18.json").read_text())
    stair = next(tile for tile in tile_surfaces(room) if tile["cell"] == (7, 7))
    tops = [{"height": s["height"], "points": [list(p) for p in s["points"]]}
            for s in stair["surfaces"] if s["kind"] == "top"]
    assert tops == EXPECTED["treads18"]


def test_room_height():
    grid = HeightGrid(MAP)
    for sample in EXPECTED["heightSamples"]:
        assert grid.at(project(MAP, sample["at"])) == sample["height"]


def test_rendered_height_pixels():
    from hashlib import sha256
    from PIL import Image
    from map_geometry import actor_sprites, render_preview
    from map_height import unproject

    for file in ("map.json", "map-18.json"):
        layout = json.loads((FIXTURES / file).read_text())
        grid = HeightGrid(layout)
        ground = Image.new("RGBA", tuple(layout["ground"]["size"]))
        pixels = ground.load()
        cols, rows = layout["size"]
        for y in range(ground.height):
            for x in range(ground.width):
                a, b = unproject(layout, (x + .5, y + .5))
                if 0 <= a < cols and 0 <= b < rows:
                    pixels[x, y] = (96, 80, 64, 255) if x % 2 else (80, 64, 48, 255)
        t = layout["tileSize"]
        corner = Image.new("RGBA", (t, t), (71, 60, 49, 255))
        sprite = Image.new("RGBA", (16, 4))
        for y in range(sprite.height):
            for x in range(sprite.width):
                sprite.putpixel((x, y), (255, x * 16, 0, 255))
        actor = {"image": sprite, "anchor": [1, 3]}
        for entry in layout["actors"]:
            entry["scale"] = 1.5
        actors = {entry["asset"]: actor for entry in layout["actors"]}
        preview, geometry = render_preview(layout, ground, (), {}, (),
                                           actor_sprites(layout, layout["actors"], actors, {}, grid),
                                           ["#302820", "#605040", "#dfcbaa"],
                                           (entry["at"] for entry in layout["actors"]), grid, corner, brightness=70)

        assert [geometry, sha256(preview.tobytes()).hexdigest()] == EXPECTED["heightPreview"][file]


def test_w99_g3_level_is_the_side_face_low_piece():
    """W99 g3 B14: one level is the heightFaces set's lowHeight (1px to one cell), not half the cell."""
    import pytest
    from map_height import check_height, read_height

    settings = {"view": "quarter", "tileSize": 32, "size": [2, 1]}
    layout = {"heights": ["10"], "stairs": [], "heightFaces": "root_wall"}
    assert read_height(settings, {**layout, "heightStep": 8})["heightStep"] == 8
    assert read_height(settings, {**layout, "heightStep": 4})["heightStep"] == 4
    # W99 g3 review 2: below one px per tread a stair tread sits flat on the ground.
    for step in (0, 1, 2, 3, 33):
        with pytest.raises(ValueError):
            read_height(settings, {**layout, "heightStep": step})
    room = {**settings, **layout, "heightStep": 8, "walls": [[None, None]], "props": [], "exits": []}
    check_height(room, {}, {"root_wall": {"height": 48, "lowHeight": 8}})
    with pytest.raises(ValueError, match="상자 안 벽 · 옆면으로 못 씀"):
        check_height(room, {}, {"root_wall": {"height": 48, "lowHeight": 8, "shape": "box"}})
    with pytest.raises(ValueError, match="낮은 조각 높이가 8px"):
        check_height(room, {}, {"root_wall": {"height": 48, "lowHeight": 16}})
