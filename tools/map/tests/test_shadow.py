import json

from PIL import Image

import map_geometry as geom
from shadow import game_palette


def test_game_palette_uses_configured_gpl_and_skips_transparent_or_invalid_rows(tmp_path):
    config = tmp_path / ".workbench"
    config.mkdir()
    settings = config / "settings.json"
    settings.write_text(json.dumps({"palette": "colors.gpl"}))
    (tmp_path / "colors.gpl").write_text(
        "GIMP Palette\n0 0 0 transparent\n13\t15   26 ink\n999 255 255 invalid\n90 100 110\n"
    )
    assert game_palette(tmp_path) == ["#0d0f1a", "#5a646e"]
    settings.write_text(json.dumps({"palette": "../elsewhere.gpl"}))
    assert game_palette(tmp_path) == []


def test_game_palette_reads_hex_color_files(tmp_path):
    config = tmp_path / ".workbench"
    config.mkdir()
    (config / "settings.json").write_text(json.dumps({"palette": "colors.txt"}))
    (tmp_path / "colors.txt").write_text("Ink #0d0F1a\nPaper #fff4d6\nInvalid #ab123456\n")
    assert game_palette(tmp_path) == ["#0d0f1a", "#fff4d6"]


def test_quarter_preview_shades_only_opaque_ground_with_palette_colors_below_props():
    settings = {"view": "quarter", "tileSize": 32, "size": [8, 8]}
    # A real room's ground is its diamond; the preview fills the corners outside it with the darker outside floor.
    width, height = geom.canvas(settings)
    ground = Image.new("RGBA", (width, height))
    for y in range(height):
        for x in range(width):
            if abs(x + 0.5 - width / 2) / (width / 2) + abs(y + 0.5 - height / 2) / (height / 2) <= 1:
                ground.putpixel((x, y), (100, 100, 100, 255))
    sprite = Image.new("RGBA", (8, 8), (200, 70, 60, 255))
    props = {"book": {"image": sprite, "anchor": [4, 8], "footprint": [1, 1]}}
    placements = [{"name": "book", "x": 3, "y": 3}]
    foot_x, foot_y = geom.prop_position(settings, placements[0], props["book"])
    foot_x += 4
    foot_y += 8

    ground.putpixel((foot_x + 1, foot_y + 2), (0, 0, 0, 0))
    ground.putpixel((foot_x + 2, foot_y + 2), (100, 100, 100, 128))
    palette = ["#0d0f1a", "#323232", "#464646", "#646464", "#c8463c"]
    preview, geometry = geom.render_preview(settings, ground, placements * 2, props, palette=palette)
    unshaded, baseline = geom.render_preview(settings, ground, placements, props)
    assert preview.getpixel((foot_x, foot_y + 2)) == (70, 70, 70, 255)
    assert preview.getpixel((foot_x + 1, foot_y + 2)) == (0, 0, 0, 0)
    assert preview.getpixel((foot_x + 2, foot_y + 2)) == (100, 100, 100, 128)
    data = preview.tobytes()
    outside = round(100 * 0.42)
    for i in range(0, len(data), 4):
        pixel = data[i:i + 4]
        if pixel[3] == 255 and pixel[:3] != bytes([outside] * 3):
            assert "#" + pixel[:3].hex() in palette
    assert unshaded.getpixel((foot_x, foot_y + 2)) == (100, 100, 100, 255)
    assert preview.getpixel((foot_x, foot_y - 1)) == sprite.getpixel((4, 7))
    assert preview.getpixel((foot_x + 12, foot_y)) == ground.getpixel((foot_x + 12, foot_y))
    assert geometry == baseline


def test_side_preview_is_identical_with_or_without_palette():
    settings = {"view": "side", "tileSize": 32, "size": [8, 8]}
    ground = Image.new("RGBA", geom.canvas(settings), (100, 100, 100, 255))
    props = {"book": {"image": Image.new("RGBA", (8, 8), "#ffaaaa"), "anchor": [4, 8]}}
    placements = [{"name": "book", "x": 3, "y": 3}]
    shaded, _ = geom.render_preview(settings, ground, placements, props, palette=["#0d0f1a"])
    original, _ = geom.render_preview(settings, ground, placements, props)
    assert shaded.tobytes() == original.tobytes()


def test_preview_mirrors_a_prop_facing_left_about_its_foot():
    """W60e review 6: the preview draws a left-facing prop and its light as the editor and Godot do."""
    settings = {"view": "side", "tileSize": 32, "size": [8, 8]}
    ground = Image.new("RGBA", geom.canvas(settings), (100, 100, 100, 255))
    sprite = Image.new("RGBA", (8, 8), "#ff0000")
    sprite.paste(Image.new("RGBA", (4, 8), "#0000ff"), (4, 0))
    props = {"door": {"image": sprite, "anchor": [2, 8], "footprint": [1, 1],
                      "light": {"at": [1, 3], "color": "#ffcc66", "radius": 40}}}
    right = [{"name": "door", "x": 3, "y": 3}]
    left = [{**right[0], "facing": "left"}]
    px, py = geom.prop_position(settings, right[0], props["door"])
    foot_x, y = px + 2, py + 4
    facing_right, _ = geom.render_preview(settings, ground, right, props)
    facing_left, _ = geom.render_preview(settings, ground, left, props)
    assert facing_right.getpixel((foot_x - 2, y))[:3] == (255, 0, 0)
    assert facing_right.getpixel((foot_x + 5, y))[:3] == (0, 0, 255)
    # The foot stays put: the picture now reaches 6 pixels left of it, blue side first.
    assert facing_left.getpixel((foot_x - 6, y))[:3] == (0, 0, 255)
    assert facing_left.getpixel((foot_x + 1, y))[:3] == (255, 0, 0)
    assert facing_left.getpixel((foot_x + 2, y))[:3] == (100, 100, 100)
    assert geom.facing_prop(props["door"], left[0])["light"]["at"] == [7, 3]


def test_quarter_preview_mirrors_a_left_facing_prop_and_its_light_about_its_foot(monkeypatch):
    """R1e: the same lamp as room-versions.test.ts and tests/godot/room-hazards.test.ts, its anchor and light off centre,
    placed at 「배치 배율」 2 facing left in a quarter room: foot (128, 64), picture from x 100 to 140 and y 40, light at (108, 48)."""
    settings = {"view": "quarter", "tileSize": 32, "size": [8, 8]}
    ground = Image.new("RGBA", geom.canvas(settings), (100, 100, 100, 255))
    sprite = Image.new("RGBA", (20, 12), "#ff0000")
    sprite.paste(Image.new("RGBA", (10, 12), "#0000ff"), (10, 0))
    props = {"lamp": {"image": sprite, "anchor": [6, 12], "footprint": [1, 1],
                      "light": {"at": [16, 4], "color": "#ffcc66", "radius": 40}}}
    placement = {"name": "lamp", "x": 3, "y": 3, "scale": 2}
    lights = []
    light_image = geom.light_image
    monkeypatch.setattr(geom, "light_image", lambda image, left, top, room_lights, brightness: (
        lights.append([at for at, _, _ in room_lights]), light_image(image, left, top, room_lights, brightness))[1])

    px, py = geom.prop_position(settings, placement, props["lamp"])
    assert (px + 6, py + 12) == (128, 64)
    preview, _ = geom.render_preview(settings, ground, [{**placement, "facing": "left"}], props)
    assert lights[-1] == [(108, 48)]
    # Blue side first from x 100, red up to x 139, from y 40 down to the foot.
    assert preview.getpixel((100, 40))[:3] == (0, 0, 255)
    assert preview.getpixel((139, 63))[:3] == (255, 0, 0)
    assert preview.getpixel((100, 39))[:3] != (0, 0, 255)
    assert preview.getpixel((140, 50))[:3] != (255, 0, 0)
    geom.render_preview(settings, ground, [placement], props)
    assert lights[-1] == [(148, 48)]
