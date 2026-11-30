import json
from pathlib import Path

from map_geometry import shadow_stamp
from map_height import HeightGrid, height_sort_y, project, tile_surfaces

FIXTURES = Path(__file__).resolve().parents[3] / "app/tests/fixtures/height-room"
MAP = json.loads((FIXTURES / "map.json").read_text())
EXPECTED = json.loads((FIXTURES / "expected.json").read_text())


def test_fractional_treads():
    room = json.loads((FIXTURES / "map-18.json").read_text())
    stair = next(tile for tile in tile_surfaces(room) if tile["cell"] == (7, 7))
    tops = [{"height": s["height"], "points": [list(p) for p in s["points"]]}
            for s in stair["surfaces"] if s["kind"] == "top"]
    assert tops == EXPECTED["treads18"]


def test_room_walk_edges_and_height():
    grid = HeightGrid(MAP)
    assert [[list(a), list(b)] for a, b in grid.closed_edges()] == EXPECTED["closedEdges"]
    for sample in EXPECTED["heightSamples"]:
        assert grid.at(project(MAP, sample["at"])) == sample["height"]
    for sample in EXPECTED["movements"]:
        a, b = (project(MAP, sample[key]) for key in ("from", "to"))
        assert grid.can_move(a, b) == sample["open"]
        assert grid.can_move(b, a) == sample["open"]


def test_actors_feet_shadows_and_order():
    grid = HeightGrid(MAP)
    _, (sx, sy), _ = shadow_stamp(MAP["tileSize"], (1, 1))
    order = [(project(MAP, (3.5, 8.5))[1], -1, "wall_3_8")]
    selected = {(7, 5): "plateau_7_5", (7, 7): "stairs_7_7"}
    order.extend((tile["sortY"], -1, selected[tile["cell"]]) for tile in tile_surfaces(MAP) if tile["cell"] in selected)
    order.extend((tile["sortY"], -1, f'cliff_{tile["sortY"]:g}') for tile in tile_surfaces(MAP) if tile["cell"] == (3, 3))
    for actor in MAP["actors"]:
        x, y = actor["at"]
        height = grid.at((x, y))
        sort_y = height_sort_y(y, height)
        assert {"foot": [x, y - height], "height": height, "shadowOrigin": [x + sx, y - height + sy], "sortY": sort_y} == EXPECTED["actors32"][actor["asset"]]
        order.append((sort_y, actor["order"], actor["asset"]))
    assert [name for _, _, name in sorted(order)] == EXPECTED["drawingOrder32"]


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
