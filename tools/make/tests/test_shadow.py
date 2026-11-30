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
    assert game_palette(tmp_path) == ["#0d0F1a", "#fff4d6"]


def test_quarter_preview_composites_shadows_above_ground_and_below_props():
    settings = {"view": "quarter", "tileSize": 32, "size": [8, 8]}
    ground = Image.new("RGBA", geom.canvas(settings), (100, 100, 100, 255))
    sprite = Image.new("RGBA", (8, 8), (200, 70, 60, 255))
    props = {"book": {"image": sprite, "anchor": [4, 8], "footprint": [1, 1]}}
    placements = [{"name": "book", "x": 3, "y": 3}]
    foot_x, foot_y = geom.prop_position(settings, placements[0], props["book"])
    foot_x += 4
    foot_y += 8

    preview, geometry = geom.render_preview(settings, ground, placements, props, ["#0d0f1a"])
    unshaded, baseline = geom.render_preview(settings, ground, placements, props)
    assert preview.getpixel((foot_x, foot_y + 2)) == (67, 68, 72, 255)
    assert unshaded.getpixel((foot_x, foot_y + 2)) == (100, 100, 100, 255)
    assert preview.getpixel((foot_x, foot_y - 1)) == sprite.getpixel((4, 7))
    assert preview.getpixel((foot_x + 12, foot_y)) == ground.getpixel((foot_x + 12, foot_y))
    assert geometry == baseline


def test_side_preview_is_identical_with_or_without_palette():
    settings = {"view": "side", "tileSize": 32, "size": [8, 8]}
    ground = Image.new("RGBA", geom.canvas(settings), (100, 100, 100, 255))
    props = {"book": {"image": Image.new("RGBA", (8, 8), "#ffaaaa"), "anchor": [4, 8]}}
    placements = [{"name": "book", "x": 3, "y": 3}]
    shaded, _ = geom.render_preview(settings, ground, placements, props, ["#0d0f1a"])
    original, _ = geom.render_preview(settings, ground, placements, props)
    assert shaded.tobytes() == original.tobytes()
