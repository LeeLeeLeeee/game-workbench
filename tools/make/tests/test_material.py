"""material.py: names from the game's .gpl, and the hue fallback without one."""
import shutil

import material
from conftest import REPO, read

PALETTES = REPO / "examples" / "part-lab" / "palettes"


def test_gpl_reads_colour_rows_and_skips_transparent(tmp_path):
    f = tmp_path / "p.gpl"
    f.write_text("GIMP Palette\nName: p\nColumns: 0\n#\n  0   0   0\ttransparent\n 30  13  10\toutline\n"
                 "159  80  61\tred.3\n255 255 255\n", encoding="utf-8")
    assert material.gpl(f) == [("#1e0d0a", "outline"), ("#9f503d", "red.3"), ("#ffffff", "")]


def test_materials_come_from_the_spec_palette_file_in_the_game_folder(char_dir):
    """char_dir is <game>/art/make/goblin_sword; the spec names palettes/gob_sword.gpl."""
    spec = read(char_dir / "spec.json")
    assert material.palette_file(char_dir, spec) is None
    (char_dir.parents[2] / "palettes").mkdir()
    shutil.copy(PALETTES / "gob_sword.gpl", char_dir.parents[2] / "palettes")
    mats = material.load(char_dir, spec)
    assert mats[(80, 90, 53)] == mats[(201, 199, 138)] == "skin"
    assert mats[(84, 93, 104)] == "iron" and mats[(56, 50, 62)] == "outline"
    assert len(mats) == len(spec["criteria"]["palette"]["colors"])


def test_without_names_greys_are_one_material_and_hues_split_at_a_jump():
    squad = [c for c, _ in material.gpl(PALETTES / "squad.gpl")]
    names = dict(material.gpl(PALETTES / "squad.gpl"))
    mats = material.by_colour(squad)
    by_name = {}
    for c in squad:
        by_name.setdefault(names[c].split(".")[0], set()).add(mats[tuple(int(c[i:i + 2], 16) for i in (1, 3, 5))])
    assert by_name["steel"] == by_name["dark"] == {"grey"}
    assert len(by_name["skin"]) == 1 and by_name["skin"] != by_name["leather"] and "grey" not in by_name["skin"]


def test_names_that_do_not_group_colours_fall_back_to_hues():
    """sprite-lab.gpl names each row by its hex, pixel-knights-24.gpl by a word per colour: one 'material' per colour
    would turn 03 speck cleaning off. A palette with one name for every colour would make everything one material."""
    for f in (REPO / "examples" / "sprite-lab" / "palettes" / "sprite-lab.gpl",
              REPO / "examples" / "pixel-knights" / "palettes" / "pixel-knights-24.gpl"):
        rows = material.gpl(f)
        colors = [c for c, _ in rows]
        assert material.by_colour(colors, dict(rows)) == material.by_colour(colors), f.name
    colors = [c for c, _ in material.gpl(PALETTES / "squad.gpl")]
    assert material.by_colour(colors, {c: "Untitled" for c in colors}) == material.by_colour(colors)
