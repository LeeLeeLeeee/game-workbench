"""The layout command keeps placed characters and items, and draws those with files."""
import subprocess
import sys

from PIL import Image

import map_terrain
import pixel
import status
from conftest import MAKE, PROP_FIXTURE, read, write


def test_layout_finishes_and_draws_registered_character_and_item(tmp_path):
    room = tmp_path / "art/make/trail"
    (room / "requests").mkdir(parents=True)
    spec = read(PROP_FIXTURE / "spec.json")
    del spec["prop"]
    spec.update(kind="map", char="trail", map={
        "size": [8, 8], "tileSize": 16, "view": "side", "tilesets": [], "props": [], "description": "숲길",
    })
    spec["criteria"].update(grid={"cols": 8, "rows": 8}, outline="none",
                            palette={"file": None, "colors": ["#205020"]})
    write(room / "spec.json", spec)
    manifest = read(PROP_FIXTURE / "requests/manifest.json")
    manifest.update(char="trail", view="side", specSha256=status.sha256(room / "spec.json"))
    manifest["steps"] = [
        {"id": step, "file": f"requests/{step}.md", "outDir": step, "gate": step != "02-pixel"}
        for step in ("01-design", "02-pixel", "05-map")
    ]
    write(room / "requests/manifest.json", manifest)
    write(room / "decisions.json", {"version": 1, "char": "trail", "decisions": []})
    status.prepare(room)
    (room / "01-design").mkdir()
    Image.new("RGBA", (320, 320), "#205020").save(room / "01-design/picked.png")
    status.finish(room, "01-design", "done", [{"file": "01-design/picked.png", "label": "컨셉"}])
    assert pixel.run(room) == 0
    map_terrain.confirm(room, map_terrain.review(room)["revision"], [])

    actor = {"asset": "guard", "at": [32, 64], "scale": 1, "tag": "경비", "order": 0}
    standins = [{"asset": "@hero", "at": [16, 96], "scale": 1, "tag": "player", "order": 2},
                {"asset": "@enemy", "at": [96, 96], "scale": 1, "tag": "enemy", "order": 3}]
    item = {"asset": "potion", "at": [80, 64], "order": 1}
    temporary = {"asset": "@item", "at": [48, 64], "order": 4}
    goal = {"item": "@item", "count": 1, "area": [6, 6, 1, 1]}
    for name, metadata, image_name, color in (
        ("guard", {"asset.json": {"kind": "character", "motions": {"idle": {
            "frameWidth": 8, "frameHeight": 8, "anchor": [4, 8],
        }}}}, "idle.png", (230, 20, 120, 255)),
        ("potion", {"item.json": {"version": 1}}, "potion.png", (20, 210, 240, 255)),
    ):
        registered = tmp_path / "assets/characters" / name
        registered.mkdir(parents=True)
        for file, data in metadata.items():
            write(registered / file, data)
        Image.new("RGBA", (8, 8), color).save(registered / image_name)

    terrain = "color:#205020"
    (room / "05-map").mkdir()
    write(room / "05-map/placement.json", {
        "version": 2, "size": [8, 8], "view": "side", "tileSize": 16,
        "terrain": [[terrain] * 8 for _ in range(8)], "terrainEdits": [],
        "terrains": [{"id": terrain, "name": "숲길", "color": "#205020", "pass": "walk"}],
        "props": [], "tilesets": [], "actors": [actor, *standins], "items": [item, temporary], "goal": goal, "feet": {},
        "wallSets": [], "walls": [[None] * 8 for _ in range(8)], "wallPieces": [[-1] * 8 for _ in range(8)],
        "exits": [], "passEdits": [], "pass": ["........"] * 8, "seed": 1,
        "ground": {"file": "map-ground.png", "size": [128, 128]},
    })

    result = subprocess.run(
        [sys.executable, str(MAKE / "map.py"), str(room), "--suggest-prop", "큰", "소나무", "2", "1", "3", "숲길 옆 소나무"],
        capture_output=True, text=True, timeout=30,
    )

    assert result.returncode == 0, result.stdout + result.stderr + str(read(room / "status.json")["steps"]["05-map"]["message"])
    assert read(room / "status.json")["steps"]["05-map"]["state"] == "needs_review"
    exported = read(room / "map.json")
    assert exported["actors"] == [actor, *standins]
    assert "캐릭터 그림을 읽을 수 없습니다" not in result.stdout
    assert exported["items"] == [item, temporary]
    assert exported["goal"] == goal
    assert "아이템 그림을 읽을 수 없습니다" not in result.stdout
    x, y = exported["preview"]["origin"]
    with Image.open(room / "map-preview.png") as preview:
        assert preview.getpixel((x + 32, y + 60)) == (230, 20, 120, 255)
        assert preview.getpixel((x + 80, y + 60)) == (20, 210, 240, 255)


def test_quarter_flipped_bench_picture_and_passage():
    from map_geometry import facing_prop, pass_rows, prop_position

    bench = {"image": Image.new("RGBA", (192, 169)), "footprint": [4, 1], "anchor": [95, 157]}
    placed = {"name": "bench", "x": 16, "y": 16, "facing": "left", "swapFootprint": True}
    layout = {"size": [30, 30], "tileSize": 64, "view": "quarter", "version": 2, "props": [placed],
              "terrains": [{"id": "floor"}], "terrain": [["floor"] * 30 for _ in range(30)]}
    flipped = facing_prop(bench, placed)
    assert flipped["footprint"] == [1, 4]
    assert prop_position(layout, placed, flipped) == (815, 435)
    rows = pass_rows(layout, {"bench": bench["footprint"]})
    assert [row[16:20] for row in rows[16:20]] == ["#..."] * 4
    for marker in (False, None):
        placed["swapFootprint"] = marker
        assert facing_prop(bench, placed)["footprint"] == [4, 1]
        assert pass_rows(layout, {"bench": bench["footprint"]})[16][16:20] == "####"
