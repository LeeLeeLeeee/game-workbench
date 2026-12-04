"""touch.py: base.aseprite as the touch-up surface (edits in Aseprite become patches), hints, the PNG path without the CLI,
the quality warnings and review images."""
import hashlib
import json
import os
import shutil
import subprocess
import sys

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
    progress = touch.status.load(char_dir)[3]
    for step in ("01-design", "02-pixel", "03-clean"):
        progress["steps"][step]["state"] = "done"
    touch.status.save(char_dir, progress)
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


def test_without_aseprite_touch_records_tool_failure_before_writing_picture(char_dir, monkeypatch):
    cleaned(char_dir)
    monkeypatch.setattr(touch.aseprite_io, "host", lambda _: None)
    monkeypatch.setattr(touch.aseprite_io, "binary", lambda: None)
    out = char_dir / "04-touch"
    out.mkdir()
    patches = out / "patches.json"
    patches.write_text('{"patches": []}')
    assert touch.run(char_dir) == 1
    assert patches.read_text() == '{"patches": []}'
    assert not any((out / name).exists() for name in ("base.png", "base.aseprite", "touch.json"))
    step = touch.status.read_status(char_dir)["steps"][touch.STEP]
    assert step["state"] == "failed" and step["cause"] == "tool"
    assert "Aseprite" in checks(char_dir)["aseprite"]["detail"]


def test_read_prints_cell_colours_of_03_plus_patches_and_changes_nothing(char_dir):
    img = cleaned(char_dir)
    line, fill = "#{:02x}{:02x}{:02x}".format(*img[20, 30, :3]), "#{:02x}{:02x}{:02x}".format(*img[25, 35, :3])
    (char_dir / "04-touch").mkdir()
    pf = char_dir / "04-touch" / "patches.json"
    pf.write_text(json.dumps({"patches": [{"x": 31, "y": 21, "before": fill, "after": line, "reason": "test"}]}))
    before = sorted((p, p.stat().st_mtime_ns) for p in char_dir.rglob("*") if p.is_file())
    out = touch.read_cells(char_dir, [(30, 20), (31, 21), (0, 0), (999, 0)])
    assert out[1:] == [f"30,20 {line}", f"31,21 {line}", "0,0 .", "999,0 캔버스 밖"]     # the patch is applied
    box = touch.read_cells(char_dir, box=(29, 19, 4, 3))
    assert box[3:6] == ["y19  ....", "y20  .aaa", "y21  .aab"] and box[6:] == [f"a {line}", f"b {fill}"]
    assert sorted((p, p.stat().st_mtime_ns) for p in char_dir.rglob("*") if p.is_file()) == before
    with pytest.raises(ValueError, match="64칸"):
        touch.read_cells(char_dir, box=(0, 0, 65, 1))
    # the same through the command line, the form tools/agent/run passes (target folder first)
    run = subprocess.run([sys.executable, str(REPO / "tools/make/touch.py"), str(char_dir), "--read", "30,20"],
                         capture_output=True, text=True)
    assert run.returncode == 0 and run.stdout.splitlines()[-1] == f"30,20 {line}"


def test_replace_records_both_colours_in_one_region_through_agent_wrapper(char_dir):
    img = cleaned(char_dir)
    colors = read(char_dir / "spec.json")["criteria"]["palette"]["colors"]
    line, fill = touch.colour(img[20, 30]), touch.colour(img[21, 31])
    other = next(c for c in colors if c not in (line, fill))
    out = char_dir / "04-touch"
    out.mkdir()
    pf = out / "patches.json"
    existing = {"x": 31, "y": 21, "before": fill, "after": line, "reason": "기존 손질"}
    write(pf, {"patches": [existing]})
    env = {**os.environ, "WB_AGENT_SCOPE": json.dumps({"dirs": [str(char_dir)]})}
    command = [str(REPO / "tools/agent/run"), "python3", "tools/make/touch.py", str(char_dir)]
    result = subprocess.run([*command, "--replace", line.upper(), fill, "--replace", fill, other,
                             "--region", "30", "20", "3", "2", "--reason", "재질 색 맞춤"],
                            cwd=REPO, env=env, capture_output=True, text=True)
    assert result.returncode == 0, result.stderr
    patches = read(pf)["patches"]
    assert patches[0] == existing and [p["count"] for p in patches[1:]] == [5, 1]
    assert {p["reason"] for p in patches[1:]} == {"재질 색 맞춤"}
    after = touch.apply_patches(img, patches)
    assert touch.colour(after[21, 31]) == fill  # The earlier patch is visible. No A → B → C cascade.
    assert touch.colour(after[21, 32]) == other
    assert (after != img).any(-1).sum() == 5
    saved = pf.read_bytes()
    for args in (["--replace", fill, "#abcdef"], ["--replace", "#abcdef", fill],
                 ["--replace", fill, other, "--region", "-1", "0", "5", "5"]):
        result = subprocess.run([*command, *args, "--reason", "재질 색 맞춤"], cwd=REPO, env=env,
                                capture_output=True, text=True)
        assert result.returncode != 0 and pf.read_bytes() == saved
    result = subprocess.run([*command, "--undo-replace"], cwd=REPO, env=env, capture_output=True, text=True)
    assert result.returncode == 0, result.stderr
    undone = touch.apply_patches(img, read(pf)["patches"])
    assert touch.colour(undone[21, 32]) == fill
    assert touch.colour(undone[21, 31]) == fill
    result = subprocess.run([*command, "--undo-replace"], cwd=REPO, env=env, capture_output=True, text=True)
    assert result.returncode == 0, result.stderr
    assert read(pf)["patches"] == [existing]


def test_replace_undo_is_compact_and_keeps_original_target_and_later_edit(char_dir, touch_roundtrip):
    small = cleaned(char_dir)
    before, after = touch.colour(small[21, 31]), touch.colour(small[20, 30])
    img = np.tile(small[20:40, 30:50], (8, 8, 1))
    Image.fromarray(img).save(char_dir / "03-clean" / "clean.png")
    pf = char_dir / "04-touch" / "patches.json"
    assert touch.replace_colours(char_dir, [(before, after)], None, "치환")[0]["count"] == 20736
    assert pf.stat().st_size < 5000
    assert touch.run(char_dir) == 0
    out = pf.parent
    replaced = np.array(Image.open(out / "base.png"))
    assert (replaced != img).any(-1).sum() == 20736
    assert checks(char_dir)["patches"]["detail"] == "고친 칸 20736개"
    patches = read(pf)["patches"]
    patches += [{"x": 1, "y": 1, "before": after, "after": ".", "reason": "나중에 손질"}]
    write(pf, {"patches": patches})
    touch.undo_replace(char_dir)
    assert touch.run(char_dir) == 0
    img[1, 1] = (0, 0, 0, 0)
    np.testing.assert_array_equal(np.array(Image.open(out / "base.png")), img)
    assert checks(char_dir)["patches"]["detail"] == "고친 칸 1개"


@pytest.mark.parametrize("state", ["needs_review", "done"])
def test_replace_and_undo_require_an_open_touch_stage(char_dir, state):
    img = cleaned(char_dir)
    pair = (touch.colour(img[21, 31]), touch.colour(img[20, 30]))
    touch.replace_colours(char_dir, [pair], None, "열려 있을 때")
    pf = char_dir / "04-touch" / "patches.json"
    saved = pf.read_bytes()
    _, _, _, job, _ = touch.status.load(char_dir)
    job["steps"]["04-touch"]["state"] = state
    touch.status.save(char_dir, job)
    with pytest.raises(ValueError, match="다시 요청"):
        touch.replace_colours(char_dir, [pair[::-1]], None, "닫힌 뒤")
    with pytest.raises(ValueError, match="다시 요청"):
        touch.undo_replace(char_dir)
    assert pf.read_bytes() == saved


@pytest.mark.parametrize("operation", ["save", "export", "read-edits"])
@pytest.mark.parametrize("failures", [1, 2])
def test_retries_aseprite_io_and_preserves_pixels(char_dir, monkeypatch, operation, failures):
    img = cleaned(char_dir)
    pixel = char_dir / "02-pixel" / "pixel.png"
    pixel.parent.mkdir(exist_ok=True)
    Image.fromarray(img).save(pixel)
    prior = [pixel, char_dir / "03-clean" / "clean.png"]
    before = [file.read_bytes() for file in prior]
    out = char_dir / "04-touch"
    ase = out / "base.aseprite"
    error = out / "aseprite-error.json"
    affected_calls, remaining_failures = 0, 0

    def maybe_fail(phase):
        nonlocal affected_calls, remaining_failures
        if phase != operation:
            return
        affected_calls += 1
        if remaining_failures:
            remaining_failures -= 1
            raise OSError(f"{phase}: exit=-6, LaunchServices denied")

    def build(file, image, _colors):
        Image.fromarray(image).save(file, format="PNG")
        maybe_fail("save")

    def export(file):
        maybe_fail("read-edits" if file == ase else "export")
        return touch.load_rgba(file)

    monkeypatch.setattr(touch.aseprite_io, "available", lambda _: True)
    monkeypatch.setattr(touch, "build", build)
    monkeypatch.setattr(touch, "export", export)
    assert touch.run(char_dir) == 0
    drawing = img.copy()
    drawing[25, 35] = (255, 0, 0, 255)
    Image.fromarray(drawing).save(ase, format="PNG")
    work = [ase, out / "base.png", out / "touch.json", out / "patches.json"]
    checkpoint = [file.read_bytes() for file in work]

    affected_calls, remaining_failures = 0, failures
    touch.status.prepare(char_dir)
    progress = touch.status.read_status(char_dir)
    for step_id in ("01-design", "02-pixel", "03-clean"):
        progress["steps"][step_id]["state"] = "done"
    touch.status.save(char_dir, progress)
    touch.status.start(char_dir, touch.STEP)
    assert touch.run(char_dir) == (0 if failures == 1 else 1)
    assert affected_calls == 2
    step = touch.status.read_status(char_dir)["steps"][touch.STEP]
    if failures == 2:
        assert step["state"] == "failed" and step["cause"] == "tool"
        assert "LaunchServices" in checks(char_dir)["aseprite"]["detail"]
        assert not checks(char_dir)["aseprite"]["ok"]
        assert read(error)["preserved"] == ["02-pixel", "03-clean"]
        assert [file.read_bytes() for file in work] == checkpoint
        write(char_dir / "decisions.json", {"version": 1, "char": char_dir.name, "decisions": [
            {"id": "d1", "step": touch.STEP, "kind": "redo", "reason": "현재 손질 파일로 재시도",
             "resumeTouch": True, "choice": None, "at": "2026-12-01T01:00:00Z"}
        ]})
        pending = touch.status.prepare(char_dir)
        assert pending["handled"] == ["d1"] and pending["next"] == touch.STEP
        assert [file.read_bytes() for file in work] == checkpoint
        assert not list(out.glob("_attempt-*"))
        touch.status.start(char_dir, touch.STEP)
        assert touch.run(char_dir) == 0
    else:
        assert step["state"] == "running"

    assert checks(char_dir)["aseprite"]["ok"] and not error.exists()
    assert [file.read_bytes() for file in prior] == before
    assert np.array_equal(touch.load_rgba(out / "base.png"), drawing)
    assert [patch["after"] for patch in read(out / "patches.json")["patches"]] == ["#ff0000"]


@pytest.mark.parametrize("mismatch", ["canvas", "pixels"])
def test_bad_export_keeps_hand_edits(char_dir, touch_roundtrip, monkeypatch, mismatch):
    img = cleaned(char_dir)
    assert touch.run(char_dir) == 0
    out = char_dir / "04-touch"
    ase = out / "base.aseprite"
    img[25, 35] = (255, 0, 0, 255)
    Image.fromarray(img).save(ase, format="PNG")
    work = [ase, out / "base.png", out / "touch.json", out / "patches.json"]
    before = [p.read_bytes() for p in work]
    staged_exports = []

    def changed_export(file):
        flat = touch.load_rgba(file)
        if file == ase:
            return flat
        staged_exports.append(file)
        if mismatch == "canvas":
            return flat[1:]
        flat[25, 35] = (0, 0, 0, 0)
        return flat

    monkeypatch.setattr(touch, "export", changed_export)
    assert touch.run(char_dir) == 1
    assert len(staged_exports) == 1
    assert [p.read_bytes() for p in work] == before
    assert touch.status.read_status(char_dir)["steps"][touch.STEP]["cause"] == "tool"


def test_quality_warnings_and_review_images_read_coloured_keep_items(char_dir, touch_roundtrip):
    spec = read(char_dir / "spec.json")
    colors = spec["criteria"]["palette"]["colors"]
    spec["criteria"]["mustKeep"] = ["tusk", {"text": "눈", "color": colors[1]}]
    write(char_dir / "spec.json", spec)
    manifest = read(char_dir / "requests" / "manifest.json")
    manifest["specSha256"] = hashlib.sha256((char_dir / "spec.json").read_bytes()).hexdigest()
    write(char_dir / "requests" / "manifest.json", manifest)
    img = cleaned(char_dir)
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


# ------------------------------------------- --outline (2026-11-22) ---

EXAMPLES = REPO / "examples" / "sprite-lab" / "art" / "make"

def reopen_outline_fixture(char):
    _, _, _, progress, _ = touch.status.load(char)
    progress["steps"][touch.STEP]["state"] = "pending"
    touch.status.save(char, progress)
    out = char / touch.STEP
    aseprite = out / "base.aseprite"
    if aseprite.exists():
        write(out / "touch.json", {"aseprite": touch.status.sha256(aseprite)})



@pytest.mark.parametrize("name", ["rock_golem", "mouse", "bat_cave", "slime_lava"])
def test_outline_tidy_thins_clumps_and_keeps_the_silhouette_height_and_details(tmp_path, name):
    char = tmp_path / name
    shutil.copytree(EXAMPLES / name, char)          # the examples are only read
    reopen_outline_fixture(char)
    spec = read(char / "spec.json")
    line = touch.darkest(spec["criteria"]["palette"]["colors"])
    _, now = touch.picture_now(char)
    got = touch.outline_propose(char)
    before, after = got["before"], got["after"]
    assert after["outlineClumps"] <= before["outlineClumps"]
    if before["outlineClumps"] > 8:                  # bat 34, slime 35: the warning goes away
        assert after["outlineClumps"] <= 8
    assert after["outlineGaps"] <= before["outlineGaps"] and after["height"] == before["height"]
    # the candidates recompose the proposed picture: same silhouette, keep-list and accent colours where they were
    done = touch.apply_patches(now, got["patches"])
    assert (done[..., 3] == now[..., 3]).all()
    assert touch.outline_measure(done, line) == after
    protected = touch.outline_protected(now, spec)
    for p in got["patches"]:
        assert p["before"] != p["after"] and touch.key(now[p["y"], p["x"]]) not in protected
    assert (char / "04-touch" / "review" / "outline-4x.png").exists()
    assert not (EXAMPLES / name / "04-touch" / touch.OUTLINE_FILE).exists()


def test_outline_accept_appends_the_candidates_but_the_skipped_and_stops_on_a_changed_cell(tmp_path):
    char = tmp_path / "slime_lava"
    shutil.copytree(EXAMPLES / "slime_lava", char)
    reopen_outline_fixture(char)
    pf = char / "04-touch" / "patches.json"
    had = read(pf)["patches"]
    got = touch.outline_propose(char)
    first = got["patches"][0]
    out = touch.outline_accept(char, [(first["x"], first["y"])])
    assert out == {"added": len(got["patches"]) - 1, "skipped": 1, "patches": len(had) + len(got["patches"]) - 1,
                   "next": "touch.py를 다시 돌립니다"}
    assert read(pf)["patches"][:len(had)] == had and first not in read(pf)["patches"]
    assert not (char / "04-touch" / touch.OUTLINE_FILE).exists()
    # candidates made, then the picture changed under one of them: accepting stops and patches.json stays
    got = touch.outline_propose(char)
    if got["patches"]:
        p = got["patches"][0]
        write(pf, {"patches": read(pf)["patches"] + [{"x": p["x"], "y": p["y"], "before": p["before"], "after": ".", "reason": "test"}]})
        kept = read(pf)
        with pytest.raises(ValueError, match="--outline을 다시"):
            touch.outline_accept(char)
        assert read(pf) == kept
    (char / "04-touch" / touch.OUTLINE_FILE).unlink(missing_ok=True)
    with pytest.raises(ValueError, match="먼저 --outline"):
        touch.outline_accept(char)


def test_outline_refuses_unrecorded_aseprite_save(tmp_path):
    char = tmp_path / "slime_lava"
    shutil.copytree(EXAMPLES / "slime_lava", char)
    reopen_outline_fixture(char)
    out = char / touch.STEP
    aseprite = out / "base.aseprite"
    touch.outline_propose(char)
    candidate = out / touch.OUTLINE_FILE
    patches = out / "patches.json"
    before = {p: p.read_bytes() for p in (candidate, patches)}
    aseprite.write_bytes(b"unrecorded save")
    for action in (touch.outline_propose, touch.outline_accept):
        with pytest.raises(ValueError, match="Aseprite 손질이 남아 있습니다"):
            action(char)
        assert {p: p.read_bytes() for p in before} == before


def test_default_touch_refuses_a_confirmed_picture(char_dir):
    cleaned(char_dir)
    _, _, _, progress, _ = touch.status.load(char_dir)
    for step in ("01-design", "02-pixel", "03-clean", touch.STEP):
        progress["steps"][step]["state"] = "done"
    touch.status.save(char_dir, progress)
    before = (char_dir / "status.json").read_bytes()

    with pytest.raises(touch.status.Stop):
        touch.run(char_dir)

    assert (char_dir / "status.json").read_bytes() == before
    assert not (char_dir / touch.STEP).exists()
