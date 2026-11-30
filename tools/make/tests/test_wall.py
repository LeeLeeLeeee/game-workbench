"""Wall sheet geometry and the 05-wall review gate."""
import shutil

import numpy as np
import pytest
from PIL import Image

import pixel
import status
import wall as finish_wall
from conftest import PROP_FIXTURE, read
from kinds import finalize, wall
from wall_geometry import block, faces, low_piece, slots

COLORS = ["#a0a0a0", "#808080", "#606060"]
SETTINGS = {"view": "quarter", "tileSize": 32, "height": 2, "layout": 6}


def sample(settings):
    (width, height), boxes = slots(settings)
    sheet = Image.new("RGBA", (width, height))
    tile = block(settings["tileSize"], settings["tileSize"] * settings["height"])
    for xy in boxes:
        sheet.paste(tile, xy)
    return sheet


@pytest.mark.parametrize("layout,size", [(6, 32), (10, 18)])
def test_slots_preserve_every_block_in_a_large_opaque_sheet(layout, size):
    settings = {**SETTINGS, "layout": layout, "tileSize": size}
    sheet = sample(settings)
    raw = Image.new("RGBA", sheet.size, "#ff00ff")
    raw.alpha_composite(sheet)
    fit = wall.normalize(np.array(raw.resize((raw.width * 2, raw.height * 2), Image.Resampling.NEAREST)), settings, COLORS)
    assert fit["ok"], fit["message"]
    assert len(fit["grid"]["pieces"]) == layout
    assert np.array_equal(fit["placed"], np.array(sheet))
    assert len(wall.extract(fit["placed"], settings)) == layout
    assert {piece for piece, _ in wall.room_layout(layout).values()} == set(range(layout))


@pytest.mark.parametrize("stray_transparency", [False, True])
def test_rejects_painted_checker_before_cropping(stray_transparency):
    sheet = np.array(sample(SETTINGS))
    y, x = np.indices(sheet.shape[:2])
    shade = np.where((x // 8 + y // 8) % 2, 220, 230)
    background = sheet[..., 3] == 0
    sheet[background, :3] = shade[background, None]
    sheet[background, 3] = 255
    if stray_transparency:
        sheet[0, 0] = 0  # A transparent pixel does not make the painted checker transparent.

    spec = {"kind": "wall", "wall": SETTINGS, "criteria": {"palette": {"colors": COLORS}}}
    result = pixel.convert(spec, None, sheet)
    assert result["failure"]["cause"] == "design"
    assert {"id": "background", "ok": False,
            "detail": "배경에 그려진 회색 체커 무늬가 있습니다. 단색 자홍 배경으로 다시 그려 주세요."} in result["failure"]["checks"]
    assert "placed" not in result


def test_rejects_missing_piece_and_interior_holes():
    source = np.array(sample(SETTINGS))
    _, boxes = slots(SETTINGS)
    x, y = boxes[0]
    source[y + 20:y + 24, x + 10:x + 14] = 0
    x, y = boxes[1]
    source[y:y + 80, x:x + 32] = 0
    result = wall.normalize(source, SETTINGS, COLORS)
    assert not result["ok"]
    assert "윤곽 안팎" in result["message"]
    assert "2번 Y 직선 조각이 비었습니다" in result["message"]
    assert not result["repairable"]


def test_only_outline_defects_can_be_sent_to_touch():
    source = np.array(sample(SETTINGS))
    x, y = slots(SETTINGS)[1][2]
    source[y + 20:y + 24, x + 10:x + 14] = 0
    result = wall.normalize(source, SETTINGS, COLORS)
    assert not result["ok"]
    assert result["repairable"]
    assert "3번 뒤 모서리" in result["message"]
    assert tuple(result["outline"][y + 20, x + 10]) == (255, 76, 148, 255)


@pytest.mark.parametrize("scale", [1, 2])
def test_crops_an_oversized_piece_at_the_reference_width_without_compressing_it(scale):
    sheet = sample(SETTINGS)
    source = np.array(sheet)
    x, y = slots(SETTINGS)[1][2]
    colors = [[96, 96, 96, 255], [128, 128, 128, 255], [160, 160, 160, 255]]
    stripes = np.repeat(colors, [9, 11, 12], axis=0)
    source[y + 20:y + 60, x:x + 32] = stripes
    source[y + 20:y + 60, x - 8:x] = colors[2]
    source[y + 20:y + 60, x + 32:x + 40] = colors[0]
    source = np.repeat(np.repeat(source, scale, axis=0), scale, axis=1)

    result = wall.normalize(source, SETTINGS, COLORS)
    assert not result["ok"]
    assert result["repairable"]
    np.testing.assert_array_equal(result["placed"][y + 40, x:x + 32], stripes)
    assert "3번 뒤 모서리" in result["message"]
    assert "1.50배 넓게" in result["message"]
    assert "다시 칠하세요" in result["message"]
    assert result["outline"] is None


@pytest.mark.parametrize("shift", [0, 2, 4])
def test_seams_find_misaligned_mortar_only_at_the_shifted_piece(shift):
    high = wall.extract(np.array(sample(SETTINGS)), SETTINGS)
    _, solid = faces(32, 64)
    top, _ = faces(32, 0)
    last = len(top) - 1 - top[::-1].argmax(axis=0)
    for index, tile in enumerate(high):
        for x, cap_end in enumerate(last):
            for y in range(cap_end + 1, len(tile)):
                if solid[y, x]:
                    tile[y, x, :3] = (60, 45, 40) if (y - cap_end - (shift if index == 2 else 0)) % 8 < 2 else (150, 110, 80)
    low = [low_piece(piece, 32, 16) for piece in high]
    issues, pairs = wall.seam_issues(high, low, wall.room_layout(6), 32)
    assert pairs == 19
    assert {tuple(issue["pieces"]) for issue in issues} == ({(2, 0), (2, 1)} if shift else set())


def test_low_piece_reuses_cap_and_foot_and_matches_wall_contract():
    high = np.array(block(32, 64))
    low = low_piece(high, 32, 16)
    assert low.shape == (32, 32, 4)
    assert np.array_equal(low[:16], high[:16])
    assert np.array_equal(low[-8:], high[-8:])
    assert np.array_equal(low[..., 3] != 0, faces(32, 16)[1])
    manifest = wall.manifest(SETTINGS, 16)
    assert manifest == {
        "version": 1, "view": "quarter", "tileSize": 32, "tileWidth": 32, "tileHeight": 16, "columns": 6,
        "high": {"file": "walls.png", "height": 64}, "low": {"file": "walls-low.png", "height": 16},
        "pieces": [
            {"index": i, "role": role, "mask": mask, "atlas": [i, 0]}
            for i, (role, mask) in enumerate(zip(
                ["straight-x", "straight-y", "back-corner", "front-corner", "end-x", "end-y"],
                [68, 17, 20, 65, 64, 1],
            ))
        ], "fallback": 3,
    }


def test_low_piece_rejects_height_that_would_cut_into_the_foot():
    with pytest.raises(ValueError, match="밑단"):
        low_piece(np.array(block(32, 64)), 32, 8)


def test_equal_depth_actor_draws_over_the_wall_in_the_next_cell():
    size = 32
    tiles = [np.array(block(size, 64))]
    actor = Image.new("RGBA", (64, 48), "#ff0000")
    # The actor at (2, 3) and wall at (1, 4) have the same feet Y.
    walls = {(1, 4): (0, False)}
    actor_only = np.array(wall.render_room(tiles, [], {}, size, actor))
    wall_only = np.array(wall.render_room(tiles, [], walls, size, Image.new("RGBA", (1, 1))))
    floor_only = np.array(wall.render_room(tiles, [], {}, size, Image.new("RGBA", (1, 1))))
    overlap = np.all(actor_only[..., :3] == (255, 0, 0), axis=-1) & np.any(wall_only != floor_only, axis=-1)
    assert overlap.any()
    combined = np.array(wall.render_room(tiles, [], walls, size, actor))
    assert np.array_equal(combined[overlap], actor_only[overlap])


def test_seams_find_edge_and_corner_cap_defects():
    high = wall.extract(np.array(sample(SETTINGS)), SETTINGS)
    low = [low_piece(piece, 32, 16) for piece in high]
    room = wall.room_layout(6)
    assert wall.seam_issues(high, low, room, 32) == ([], 19)
    high[2][5:8, 14:18, :3] = 20
    high[0][:, :, :3][high[0][..., 3] != 0] = 30
    problems, pairs = wall.seam_issues(high, low, room, 32)
    assert pairs == 19
    assert {problem["type"] for problem in problems} == {"cap", "face", "dark-cap-rectangle"}
    assert [error["pieces"] for error in problems if error["type"] == "dark-cap-rectangle"] == [[2]]


@pytest.mark.parametrize("layout", [6, 10])
def test_front_low_wall_leaves_short_wall_foot_visible(layout):
    size = 32
    high = np.array(block(size, 64))
    walls = wall.room_layout(layout)
    tall_only = {cell: piece for cell, piece in walls.items() if not piece[1]}
    tiles = [high] * layout
    lows = [low_piece(high, size, 16)] * layout
    room = np.array(wall.render_room(tiles, lows, walls, size))
    uncovered = np.array(wall.render_room(tiles, lows, tall_only, size))
    foot = high[-8:, :, 3] == 255
    interior = [(x, y) for x, y in tall_only if 1 < x < 6 and 1 < y < 6]
    assert len(interior) == 2
    for x, y in interior:
        left = room.shape[1] // 2 - size // 2 + (x - y) * (size // 2)
        bottom = 64 + size + (x + y) * (size // 4)
        area = np.s_[bottom - 8:bottom, left:left + size]
        # The low wall can cover the far edge, but the foot should still be readable.
        hidden = np.count_nonzero(np.any(room[area] != uncovered[area], axis=-1) & foot)
        assert hidden <= size // 2


@pytest.mark.parametrize("shift", [(48, 48, 48), (48, -24, 0)])
def test_seams_distinguish_color_shifts_from_stone_texture(shift):
    high = wall.extract(np.array(sample(SETTINGS)), SETTINGS)
    y, x = np.indices(high[0].shape[:2])
    texture = np.where((x // 3 + y // 3) % 2 == 0, -12, 12)
    for piece in high:
        opaque = piece[..., 3] == 255
        piece[opaque, :3] = piece[opaque, :3] + texture[opaque, None]

    room = wall.room_layout(6)
    low = [low_piece(piece, 32, 16) for piece in high]
    assert wall.seam_issues(high, low, room, 32) == ([], 19)

    opaque = high[2][..., 3] == 255
    high[2][opaque, :3] = high[2][opaque, :3] + shift
    problems, pairs = wall.seam_issues(high, low, room, 32)
    assert pairs == 19
    assert {(issue["type"], tuple(issue["pieces"])) for issue in problems} == {
        ("cap", (2, 0)), ("face", (2, 0)), ("cap", (2, 1)), ("face", (2, 1)),
    }


@pytest.mark.parametrize("defect", [False, True])
def test_final_artifacts_and_review_state(tmp_path, monkeypatch, defect):
    d = tmp_path / "art/make/stone_wall"
    shutil.copytree(PROP_FIXTURE, d)
    spec = read(d / "spec.json")
    del spec["prop"]
    spec.update(kind="wall", char=d.name, wall=SETTINGS)
    (width, height), _ = slots(SETTINGS)
    spec["criteria"].update(grid={"cols": width, "rows": height}, outline="none", palette={"file": None, "colors": COLORS})
    status.write_json_atomic(d / "spec.json", spec)
    manifest = read(d / "requests/manifest.json")
    manifest.update(char=d.name, view="quarter", specSha256=status.sha256(d / "spec.json"))
    manifest["steps"][-1] = {"id": "05-wall", "file": "requests/05-wall.md", "outDir": "05-wall", "gate": True}
    (d / "requests/05-prop.md").rename(d / "requests/05-wall.md")
    status.write_json_atomic(d / "requests/manifest.json", manifest)
    status.write_json_atomic(d / "decisions.json", {"version": 1, "char": d.name, "decisions": []})
    status.prepare(d)
    base = d / "04-touch/base.png"
    base.parent.mkdir(exist_ok=True)
    sheet = sample(SETTINGS)
    if defect:
        x, y = slots(SETTINGS)[1][2]
        sheet.paste("#606060", (x + 14, y + 5, x + 18, y + 8))
    sheet.save(base)
    original = base.read_bytes()
    for step in manifest["steps"][:-1]:
        status.finish(d, step["id"], "done")
    def roundtrip(path, image, colors):
        Image.fromarray(image).save(path, format="PNG")
        return image

    monkeypatch.setattr(finalize, "roundtrip_aseprite", roundtrip)
    assert finish_wall.run(d) == int(defect)
    assert base.read_bytes() == original
    assert Image.open(d / "walls.png").size == (192, 80)
    assert Image.open(d / "walls-low.png").size == (192, 32)
    assert Image.open(d / "05-wall/review/room.png").size == (320, 256)
    result = status.read_status(d)["steps"]["05-wall"]
    assert result["state"] == "needs_review"
    assert result["inputs"]["04-touch/base.png"] == status.sha256(base)
    assert {c["id"] for c in result["checks"] if not c["ok"]} == ({"seams"} if defect else set())
