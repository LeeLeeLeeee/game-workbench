"""Shared room fixtures and the JSON interface for the TypeScript tests.

Run `python3 tools/map/tests/layer47/cases.py expected` or use `baseline`
for the pre-change fixtures. Each image is {width, height, data} with base64
RGBA bytes. Run `bake-baseline` only on the pre-change renderer.
"""
import argparse
import base64
import json
import sys
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1]))

if __package__:
    from . import markers, stamp
else:
    import markers
    import stamp
from map_geometry import render_ground, render_ground_motion

COLORS = {"grass": "#2a5257", "sand": "#ffce73", "water": "#82d9e6",
          "rock": "#646293", "void": "#101018"}


def pair(name, upper="grass", lower="sand", layout=47, **options):
    return dict(name=name, upper=upper, lower=lower, layout=layout, **options)


def cover(name="wcov", terrain="water", **options):
    return pair(name, terrain, None, 16, **options)


def expected_cases():
    cases = {path.stem: json.loads(path.read_text(encoding="utf-8")) for path in sorted((HERE / "scenes").glob("*.json"))}
    cases["j-32px-cell-alignment"] = {**cases["a-three-sand-grass-water"], "title": "32px 타일의 조각 자리", "tileSize": 32}
    return cases


def motion_cases():
    scene = expected_cases()["i-four-terrain-edge"]
    tilesets = [dict(ts, motion=ts["name"] in ("wcov", "rcov")) for ts in scene["tilesets"]]
    return {f"motion-{size}px": {**scene, "tileSize": size, "tilesets": tilesets} for size in (9, 15)}


def baseline_cases():
    way, water = pair("way"), cover()
    sand, grass = cover("scov", "sand"), cover("gcov", "grass")
    rock = pair("rg", "rock", "grass", 16)
    legend = {name[0].upper(): name for name in COLORS}
    scene = {"view": "top-down", "tileSize": 8, "seed": 1, "legend": legend,
             "terrain": ["G G S R", "G W S R", "S S W G"],
             "terrainOrder": ["sand", "grass", "water", "rock"], "hidden": [], "tilesets": [way, water]}
    two = {**scene, "terrain": ["G G S", "G S S", "S S G"],
           "terrainOrder": ["sand", "grass"], "tilesets": [way]}
    off = {**two, "terrainOrder": None}
    return {
        "off-47": off,
        "off-16-side": {**off, "view": "side", "tilesets": [pair("way16", layout=16, variants=True)]},
        "off-quarter-hidden-material": {
            **scene, "view": "quarter", "terrainOrder": None, "hidden": ["sand"],
            "tilesets": [dict(way, variants=True), rock], "materials": {"rock": "#a06777"},
        },
        "view-quarter": {**two, "view": "quarter"},
        "view-side": {**scene, "view": "side", "tilesets": [way, pair("rs", "rock", "sand", 16), water]},
        "reversed": {**scene, "terrainOrder": ["grass", "sand", "water", "rock"]},
        "several": {**scene, "tilesets": [way, pair("ws", "water", "sand")]},
        "several-shared-upper": {**scene, "tilesets": [way, pair("gw", "grass", "water")]},
        "several-cycle": {**scene, "tilesets": [way, pair("sw", "sand", "water"), pair("wg", "water", "grass")]},
        "hidden": {**two, "hidden": ["sand"]},
        "material": {**scene, "tilesets": [way, grass, water], "materials": {"sand": "#a06777"}},
        "empty-lower": {**two, "tilesets": [dict(way, lowerEmpty=True)]},
        "translucent-tile": {**scene, "tilesets": [dict(way, translucent="tile"), water]},
        "translucent-lower": {**two, "tilesets": [dict(way, translucent="lower")]},
        "translucent-upper-variant": {**two, "tilesets": [dict(way, variants=True, translucent="upperVariant")]},
        "translucent-lower-variant": {**two, "tilesets": [dict(way, variants=True, translucent="lowerVariant")]},
        "motion-47": {**two, "tilesets": [dict(way, motion=True)]},
        "pure": {**scene, "tilesets": [rock, way, water]},
        "covered-47": {**scene, "tilesets": [way, grass, water]},
        "covers-only": {**scene, "tilesets": [sand, grass, dict(water, motion=True), cover("rcov", "rock")]},
        "paired-16": {**two, "tilesets": [pair("way16", layout=16)]},
    }


def inputs(scene):
    grid = [[scene["legend"][letter] for letter in row.split()] for row in scene["terrain"]]
    material_colors = scene.get("materials", {})
    terrains = [
        {"id": terrain, "name": terrain, "color": COLORS[terrain], "pass": "walk",
         **({"draw": False} if terrain in scene["hidden"] else {}),
         **({"material": f"{terrain}_material"} if terrain in material_colors else {})}
        for terrain in scene["legend"].values()
    ]
    settings = dict(size=[len(grid[0]), len(grid)], tileSize=scene["tileSize"], view=scene["view"],
                    tilesets=[], props=[], description="")
    room = dict(terrain=grid, terrains=terrains, seed=scene["seed"])
    if scene.get("terrainOrder") is not None:
        room["terrainOrder"] = scene["terrainOrder"]
    materials = {f"{terrain}_material": Image.new("RGBA", (scene["tileSize"],) * 2, color)
                 for terrain, color in material_colors.items()}
    return settings, room, markers.build(scene), materials


def draw(settings, room, sets, materials, **kwargs):
    diagnostics = {}
    image, _, _ = render_ground(settings, room["terrain"], room["terrains"], sets, room["seed"],
                                terrain_order=room.get("terrainOrder"), materials=materials,
                                diagnostics=diagnostics, **kwargs)
    return image, diagnostics


def expected_picture(scene, sets, materials):
    return stamp.compose(scene, sets, {key.removesuffix("_material"): image for key, image in materials.items()})


def read_baseline(name):
    folder = HERE / "baseline"
    metadata = json.loads((folder / f"{name}.json").read_text())
    with Image.open(folder / f"{name}.png") as source:
        image = source.convert("RGBA")
    motion = metadata["motion"]
    if motion is not None:
        with Image.open(folder / f"{name}-motion.png") as source:
            motion = source.convert("RGBA"), motion
    return image, metadata["diagnostics"], motion


def bake_baseline():
    folder = HERE / "baseline"
    folder.mkdir(exist_ok=True)
    for name, scene in baseline_cases().items():
        settings, room, sets, materials = inputs(scene)
        image, diagnostics = draw(settings, room, sets, materials)
        assert "layer47" not in diagnostics, "Baselines must be baked on the pre-change renderer"
        image.save(folder / f"{name}.png")
        motion = render_ground_motion(settings, room, sets, materials=materials)
        if motion:
            motion[0].save(folder / f"{name}-motion.png")
        (folder / f"{name}.json").write_text(json.dumps(
            {"diagnostics": diagnostics, "motion": motion[1] if motion else None}, indent=2) + "\n")


def serialize(value):
    if isinstance(value, Image.Image):
        return {"width": value.width, "height": value.height, "data": base64.b64encode(value.tobytes()).decode("ascii")}
    raise TypeError(type(value).__name__)


def export_cases(kind):
    cases = {"expected": expected_cases, "baseline": baseline_cases, "motion": motion_cases}
    for name, scene in cases[kind]().items():
        settings, room, sets, materials = inputs(scene)
        if kind == "motion":
            yield dict(name=name, settings=settings, map=room, sets=sets, materials=materials)
            continue
        if kind == "expected":
            image = expected_picture(scene, sets, materials)
            diagnostics = {**scene["expect"]["diagnostics"], "layer47": scene["expect"]["layer47"],
                           "stops47": [], "motionOverlaps": 0}
            motion = None
        else:
            image, diagnostics, motion = read_baseline(name)
        yield dict(name=name, settings=settings, map=room, sets=sets, materials=materials,
                   expected=dict(image=image, diagnostics=diagnostics,
                                 motion=dict(image=motion[0], motion=motion[1]) if motion else None))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("kind", choices=("expected", "baseline", "motion", "bake-baseline"))
    args = parser.parse_args()
    if args.kind == "bake-baseline":
        bake_baseline()
    else:
        print(json.dumps(list(export_cases(args.kind)), default=serialize))
