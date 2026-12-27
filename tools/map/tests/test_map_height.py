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
                                           heights=grid, corner=corner, brightness=70)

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
    box = {"root_wall": {"height": 48, "lowHeight": 4, "shape": "box"}}
    check_height({**room, "heightStep": 16}, {}, box)
    temporary = {**room, "heightFaces": ""}
    assert read_height(settings, temporary)["heightFaces"] == ""
    check_height(temporary, {}, {})
    with pytest.raises(ValueError, match="한 단이 8px"):
        check_height(room, {}, box)
    with pytest.raises(ValueError, match="한 단이 8px"):
        check_height(room, {}, {"root_wall": {"height": 48, "lowHeight": 16}})


def test_stair_face_uses_each_tread_edge_only_with_floor_style():
    from PIL import Image
    from map_height import height_images

    layout = dict(size=[8, 8], tileSize=32, heightStep=8, heights=["00000000"] * 8,
                  terrain=[["sand"] * 8 for _ in range(8)],
                  stairs=[dict(cell=[3, 4], up="N"), dict(cell=[5, 2], up="W")])
    ground = Image.new("RGBA", (256, 136), (213, 173, 111, 255))
    wall = Image.new("RGBA", (32, 24), (255, 0, 255, 255))

    def render():
        base, sprites = height_images(ground, HeightGrid(layout), wall)
        for _, x, y, picture in sprites:
            base.alpha_composite(picture, (x, y))
        return base

    assert render().getpixel((111, 53)) == (255, 0, 255, 255)
    layout["ground"] = dict(floor=dict(thickness=8, styles=dict(sand=dict(left=70, right=45, drop=1))))
    result = render()
    for y in (52, 58, 64, 70):
        assert result.getpixel((111, y)) == (213, 173, 111, 255)
        assert result.getpixel((111, y + 1)) == (149, 121, 78, 255)
        assert result.getpixel((176, y + 1)) == (96, 78, 50, 255)
    layout["terrains"] = [dict(id="sand", draw=False)]
    assert render().getpixel((111, 53)) == (255, 0, 255, 255)


def test_raised_sand_landing_matches_the_style_and_thickness_of_its_floor():
    from PIL import Image
    from map_height import height_images, tile_surfaces

    layout = dict(size=[8, 8], tileSize=32, heightStep=8, heights=["00000000"] * 8,
                  terrain=[["sand"] * 8 for _ in range(8)], stairs=[dict(cell=[3, 4], up="N")],
                  ground=dict(floor=dict(thickness=5, styles=dict(sand=dict(left=70, right=45, drop=1)))))
    layout["heights"][3] = "00010000"
    ground = Image.new("RGBA", (256, 133), (213, 173, 111, 255))
    wall = Image.new("RGBA", (32, 24), (255, 0, 255, 255))
    base, sprites = height_images(ground, HeightGrid(layout), wall)
    for _, x, y, picture in sprites:
        base.alpha_composite(picture, (x, y))
    assert base.getpixel((136, 52)) == (213, 173, 111, 255)
    assert base.getpixel((136, 53)) == (96, 78, 50, 255)
    assert base.getpixel((111, 53)) == (149, 121, 78, 255)
    # The stair reaches the south edge. Only the five-pixel east face is visible.
    faces = [s for tile in tile_surfaces(layout) if tile["cell"] == (3, 3)
             for s in tile["surfaces"] if s["kind"] != "top"]
    assert [(s["kind"], s["low"], s["high"]) for s in faces] == [("east", 3, 8)]
