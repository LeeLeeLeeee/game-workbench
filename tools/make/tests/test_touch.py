"""touch.py: base.aseprite as the touch-up surface (edits in Aseprite become patches), hints, the PNG path without the CLI,
the quality warnings and review images."""
import hashlib
import json
import shutil
import subprocess

import numpy as np
import pytest
from PIL import Image

import material
import touch
from conftest import REPO, read, write

POKE = """local spr = app.open(app.params["file"])
local cel = spr.layers[1]:cel(1)
local img = cel.image:clone()
img:drawPixel(tonumber(app.params["x"]) - cel.position.x, tonumber(app.params["y"]) - cel.position.y,
  app.pixelColor.rgba(tonumber(app.params["r"]), tonumber(app.params["g"]), tonumber(app.params["b"]), 255))
cel.image = img
spr:saveAs(app.params["file"])
"""


def rgb(c):
    return tuple(int(c[i:i + 2], 16) for i in (1, 3, 5))


def cleaned(char_dir):
    """03-clean/clean.png: an outlined box of the spec's first fill colour on the skeleton canvas."""
    spec, sk = read(char_dir / "spec.json"), read(char_dir / "skeleton.json")
    colors = spec["criteria"]["palette"]["colors"]
    w, h = sk["canvas"]
    img = np.zeros((h, w, 4), np.uint8)
    img[20:40, 30:50] = (*touch.darkest(colors), 255)
    img[21:39, 31:49] = (*rgb(colors[1]), 255)
    (char_dir / "03-clean").mkdir()
    Image.fromarray(img).save(char_dir / "03-clean" / "clean.png")
    return img


def checks(char_dir):
    return {c["id"]: c for c in read(char_dir / "04-touch" / "checks.json")}


@pytest.mark.skipif(not shutil.which("aseprite"), reason="needs the Aseprite CLI")
def test_an_edit_in_aseprite_becomes_a_patch(char_dir, tmp_path):
    img = cleaned(char_dir)
    out = char_dir / "04-touch"
    assert touch.run(char_dir) == 0
    assert (np.array(Image.open(out / "base.png")) == img).all() and checks(char_dir)["aseprite"]["ok"]
    layers = subprocess.run(["aseprite", "-b", "--list-layers", str(out / "base.aseprite")], capture_output=True, text=True)
    assert layers.stdout.split() == ["base"]
    assert read(out / "touch.json")["aseprite"] == touch.status.sha256(out / "base.aseprite")

    (tmp_path / "poke.lua").write_text(POKE)
    subprocess.run(["aseprite", "-b", *[a for k, v in dict(file=out / "base.aseprite", x=35, y=25, r=255, g=0, b=0).items()
                                        for a in ("--script-param", f"{k}={v}")],
                    "--script", str(tmp_path / "poke.lua")], check=True, capture_output=True)
    assert touch.run(char_dir) == 0
    before = "#{:02x}{:02x}{:02x}".format(*img[25, 35, :3])
    assert read(out / "patches.json")["patches"] == [{"x": 35, "y": 25, "before": before, "after": "#ff0000",
                                                      "reason": touch.EDITED}]
    assert tuple(np.array(Image.open(out / "base.png"))[25, 35]) == (255, 0, 0, 255)
    assert not checks(char_dir)["palette"]["ok"]       # the edit is off the palette: the agent sees it

    assert touch.run(char_dir) == 0                    # nothing new to take over
    assert len(read(out / "patches.json")["patches"]) == 1


def test_without_the_cli_base_png_is_03_plus_patches(char_dir, monkeypatch):
    img = cleaned(char_dir)
    monkeypatch.setattr(touch.aseprite_io, "available", lambda _: False)
    (char_dir / "04-touch").mkdir()
    (char_dir / "04-touch" / "patches.json").write_text(json.dumps({"patches": [
        {"x": 30, "y": 20, "before": "#{:02x}{:02x}{:02x}".format(*img[20, 30, :3]), "after": ".", "reason": "test"}]}))
    assert touch.run(char_dir) == 0
    base = np.array(Image.open(char_dir / "04-touch" / "base.png"))
    assert base[20, 30, 3] == 0 and (base != img).any(-1).sum() == 1
    assert not (char_dir / "04-touch" / "base.aseprite").exists()
    c = checks(char_dir)["aseprite"]
    assert c["ok"] and "CLI가 없어" in c["detail"]
    assert {"palette", "outline2px", "orphans", "outlineGaps", "patches", "hints"} <= set(checks(char_dir))


def test_failed_save_can_retry_without_changing_prior_pixels(char_dir, monkeypatch):
    img = cleaned(char_dir)
    pixel = char_dir / "02-pixel" / "pixel.png"
    pixel.parent.mkdir(exist_ok=True)
    Image.fromarray(img).save(pixel)
    prior = [pixel, char_dir / "03-clean" / "clean.png"]
    before = [file.read_bytes() for file in prior]
    monkeypatch.setattr(touch.aseprite_io, "available", lambda _: True)
    def fail(*args):
        raise OSError("exit=-6: LaunchServices denied")
    monkeypatch.setattr(touch, "build", fail)
    assert touch.run(char_dir) == 0
    out = char_dir / "04-touch"
    assert not checks(char_dir)["aseprite"]["ok"]
    error = read(out / "aseprite-error.json")
    assert "LaunchServices" in error["error"] and error["preserved"] == ["02-pixel", "03-clean"]
    assert [file.read_bytes() for file in prior] == before
    monkeypatch.setattr(touch, "build", lambda file, *_: file.write_bytes(b"aseprite"))
    monkeypatch.setattr(touch, "export", lambda _: img.copy())
    assert touch.run(char_dir) == 0
    assert checks(char_dir)["aseprite"]["ok"] and not (out / "aseprite-error.json").exists()
    assert [file.read_bytes() for file in prior] == before
    assert np.array_equal(touch.load_rgba(out / "base.png"), img)


def test_quality_warnings_and_review_images_read_coloured_keep_items(char_dir, monkeypatch):
    spec = read(char_dir / "spec.json")
    colors = spec["criteria"]["palette"]["colors"]
    spec["criteria"]["mustKeep"] = ["tusk", {"text": "눈", "color": colors[1]}]
    write(char_dir / "spec.json", spec)
    manifest = read(char_dir / "requests" / "manifest.json")
    manifest["specSha256"] = hashlib.sha256((char_dir / "spec.json").read_bytes()).hexdigest()
    write(char_dir / "requests" / "manifest.json", manifest)
    img = cleaned(char_dir)
    monkeypatch.setattr(touch.aseprite_io, "available", lambda _: False)
    assert touch.run(char_dir) == 0
    got = checks(char_dir)
    for cid in ("clusters", "outlineMix", "valueRange", "thinParts", "outlineClumps", "strayPixels", "nearColours"):
        assert got[cid]["ok"] and got[cid]["severity"] in ("pass", "warning"), got[cid]
    assert got["mustKeepColors"] == {"id": "mustKeepColors", "ok": True, "severity": "pass",
                                     "detail": f"눈 {colors[1].lower()} {18 * 18}칸"}
    review = char_dir / "04-touch" / "review"
    sil, gray = (np.array(Image.open(review / f"{n}-4x.png")) for n in ("silhouette", "gray"))
    assert sil.shape == gray.shape == (img.shape[0] * 4, img.shape[1] * 4, 4)
    assert tuple(sil[25 * 4, 35 * 4]) == touch.DARK and tuple(sil[0, 0]) == tuple(gray[0, 0]) == touch.LIGHT
    g = gray[25 * 4, 35 * 4]
    assert g[0] == g[1] == g[2] == round(img[25, 35, :3] / 255 @ touch.quality.LUMA * 255)


def test_hints_list_gaps_foreign_specks_and_missing_keep_colours():
    squad = [c for c, _ in material.gpl(REPO / "examples" / "part-lab" / "palettes" / "squad.gpl")]
    mats = material.by_colour(squad, dict(material.gpl(REPO / "examples" / "part-lab" / "palettes" / "squad.gpl")))
    line, skin, leather = rgb("#1e0d0a"), rgb("#86803e"), rgb("#965e40")
    img = np.zeros((10, 10, 4), np.uint8)
    img[1:9, 1:9] = (*line, 255)
    img[2:8, 2:8] = (*skin, 255)
    img[4, 4] = (*leather, 255)                        # a brown dot in a green foot
    img[1, 6] = (*skin, 255)                           # the outer line open at the top
    spec = {"criteria": {"mustKeep": ["orange eyes with a dark pupil", "tusk"], "palette": {"colors": squad}}}
    got = touch.hints(img, line, mats, spec)
    assert [h["kind"] for h in got] == ["outlineGap", "foreignSpeck", "missingColour"]
    assert got[0]["cells"] == [[6, 1]] and got[1]["cells"] == [[4, 4]] and "leather" in got[1]["detail"]
    assert "orange" in got[2]["detail"]


def test_missing_colours_read_colour_words_in_english_and_korean():
    squad = [c for c, _ in material.gpl(REPO / "examples" / "part-lab" / "palettes" / "squad.gpl")]
    gob = [c for c, _ in material.gpl(REPO / "examples" / "part-lab" / "palettes" / "gob_sword.gpl")]
    keep = ["small fierce orange eyes", "brass belt buckle", "주황 눈", "red loincloth", "tusk"]
    assert touch.missing_colours(keep, squad) == [("small fierce orange eyes", "orange"), ("brass belt buckle", "brass"),
                                                  ("주황 눈", "주황")]
    assert touch.missing_colours(keep, gob) == [("red loincloth", "red")]
