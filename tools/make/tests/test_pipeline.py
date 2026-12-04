"""02 → 06 on the goblin_sword fixture with a synthetic design (a figure drawn along the skeleton, at 8x).
No image_gen: 01 is finished by hand the way the skill does it. The Aseprite check runs only with the CLI.
Joints and parts use new_char (the character requested with parts)."""
import json
import shutil
import subprocess

import numpy as np
import pytest
from PIL import Image

import clean
import pixel
import split
import status
from request_check import verified_room_doodle
import touch
from conftest import MAKE, read

SCALE = 8
BLADE = [12, 5]


def rgb(c):
    return tuple(int(c[i:i + 2], 16) for i in (1, 3, 5))


def design(spec, sk, blade=False):
    """Thick limbs between the skeleton's joints, a round head, random mid tones, a 1 px darkest outline; with blade, a
    sword held out forward and down from the hand (02 would place it off the joints: only for 05 tests)."""
    colors = spec["criteria"]["palette"]["colors"]
    line = "#{:02x}{:02x}{:02x}".format(*clean.darkest(colors))
    w, h = sk["canvas"]
    yy, xx = np.mgrid[0:h, 0:w]
    piv = {b["name"]: np.array(b["pivot"], float) for b in sk["bones"]}
    segs = [(piv[b["parent"]], piv[b["name"]]) for b in sk["bones"] if b["parent"]]
    segs += [(piv[c["bones"][1]], np.array(c["end"], float)) for c in sk["ik"].values()]
    segs += [(piv[f], piv[f] + [6, 0]) for f in ("foot_far", "foot_near")]
    segs += [(piv["weapon"], piv["weapon"] + BLADE)] if blade else []
    mask = np.hypot(xx - piv["head"][0], yy - (piv["head"][1] - 8)) <= 8
    for a, b in segs:
        d = b - a
        t = np.clip(((xx - a[0]) * d[0] + (yy - a[1]) * d[1]) / max(1e-9, d @ d), 0, 1)
        mask |= np.hypot(xx - (a[0] + t * d[0]), yy - (a[1] + t * d[1])) <= 2.2
    mask[sk["ground_y"] + 1:] = False
    fills = [c for c in colors if c != line][:6]
    rng = np.random.default_rng(1)
    img = np.zeros((h, w, 4), np.uint8)
    for y, x in zip(*np.nonzero(mask)):
        img[y, x] = (*rgb(fills[rng.integers(len(fills))]), 255)
    inner = np.roll(mask, 1, 0) & np.roll(mask, -1, 0) & np.roll(mask, 1, 1) & np.roll(mask, -1, 1)
    img[mask & ~inner] = (*rgb(line), 255)
    return img


def checks(d, step):
    return {c["id"]: c for c in status.read_status(d)["steps"][step]["checks"]}


def test_design_to_parts(new_char, capsys):
    char_dir = new_char
    spec, sk = read(char_dir / "spec.json"), read(char_dir / "skeleton.json")
    status.prepare(char_dir)
    status.start(char_dir, "01-design")
    (char_dir / "01-design").mkdir()
    Image.fromarray(design(spec, sk)).resize((sk["canvas"][0] * SCALE, sk["canvas"][1] * SCALE), Image.NEAREST) \
        .save(char_dir / "01-design" / "design-v1.png")
    status.finish(char_dir, "01-design", "done", [{"file": "01-design/design-v1.png", "label": "디자인"}])

    assert status.prepare(char_dir)["next"] == "02-pixel"
    assert pixel.run(char_dir) == 0, checks(char_dir, "02-pixel")
    c = checks(char_dir, "02-pixel")
    assert c["size"]["detail"] == "84×72" and c["height"]["ok"] and c["grid"]["detail"].startswith("격자 8.0×8.0px")

    # 03 ran inside the same pixel.py command and recorded its own step
    rec = status.read_status(char_dir)["steps"]["03-clean"]
    assert rec["state"] == "done" and rec["startedAt"] and all(c["ok"] for c in rec["checks"]), rec
    assert (char_dir / "03-clean" / "clean.png").exists()
    assert status.prepare(char_dir)["next"] == "04-touch"

    status.start(char_dir, "04-touch")
    base = np.array(Image.open(char_dir / "03-clean" / "clean.png"))
    ys, xs = np.nonzero(base[..., 3])
    y, x = int(ys[0]), int(xs[0])
    before = "#{:02x}{:02x}{:02x}".format(*base[y, x, :3])
    (char_dir / "04-touch").mkdir()
    status.write_json_atomic(char_dir / "04-touch" / "patches.json",
                             {"patches": [{"x": x, "y": y, "before": before, "after": ".", "reason": "test"}]})
    assert touch.run(char_dir) == 0
    touched = np.array(Image.open(char_dir / "04-touch" / "base.png"))
    assert touched[y, x, 3] == 0 and (touched != base).any(-1).sum() == 1
    assert sorted(p.name for p in (char_dir / "04-touch" / "review").iterdir()) == \
        ["base-1x-dark.png", "base-1x-light.png", "base-4x-dark.png", "base-4x-light.png", "gray-4x.png", "silhouette-4x.png"]
    status.finish(char_dir, "04-touch", "needs_review",
                  [{"file": "04-touch/base.png", "label": "기준 그림"}, {"file": "04-touch/patches.json", "label": "고친 칸 목록"}],
                  checks=read(char_dir / "04-touch" / "checks.json"))
    decisions = [{"id": "d1", "step": "04-touch", "kind": "confirm", "reason": None, "choice": None, "at": "2026-11-03T06:00:00.000Z"}]
    status.write_json_atomic(char_dir / "decisions.json", {"version": 1, "char": "goblin_sword", "decisions": decisions})
    assert status.prepare(char_dir)["next"] == "05-joints"

    # the agent leaves the stick figure's joints where skeleton.json has them: an empty fit.json
    status.start(char_dir, "05-joints")
    (char_dir / "05-joints").mkdir()
    (char_dir / "05-joints" / "fit.json").write_text("{}")
    assert split.run(char_dir, joints=True) == 0
    joint_checks = {c["id"]: c for c in read(char_dir / "05-joints" / "checks.json")}
    assert set(joint_checks) == {"boneOnFill", "offPicture", "sharedLine", "boneLength", "sides"}
    assert all(c["ok"] for c in joint_checks.values()), "joint checks only inform"
    assert split.run(char_dir, joints="leg_near") == 0 and (char_dir / "05-joints" / "review" / "joints-leg_near-16x.png").exists()
    with pytest.raises(SystemExit, match="no_such"):
        split.run(char_dir, joints="no_such")
    status.finish(char_dir, "05-joints", "needs_review", [{"file": "05-joints/fit.json", "label": "관절"}])
    decisions.append({"id": "d2", "step": "05-joints", "kind": "confirm", "reason": None, "choice": None, "at": "2026-11-03T06:10:00.000Z"})
    status.write_json_atomic(char_dir / "decisions.json", {"version": 1, "char": "goblin_sword", "decisions": decisions})
    assert status.prepare(char_dir)["next"] == "06-parts"

    status.start(char_dir, "06-parts")
    split.run(char_dir)
    got = checks06(char_dir)
    assert all(got[k]["ok"] for k in ("recompose", "crumbs", "stand")), got
    assert got["joints"]["ok"], got["joints"]
    assert {"tinyParts", "boneOnPart"} <= set(got), "the design has no blade: the weapon part is a few hand pixels"
    rig = read(char_dir / "06-parts" / "rig.json")
    assert {k: rig[k] for k in ("bones", "ik", "slots", "canvas", "ground_y")} == \
        {k: sk[k] for k in ("bones", "ik", "slots", "canvas", "ground_y")}, "an empty fit.json never moves joints"
    assert sorted(p.stem for p in (char_dir / "06-parts" / "parts").glob("*.json")) == sorted(s["part"] for s in sk["slots"])
    assert len(sk["slots"]) == 13
    assert {p.name for p in (char_dir / "06-parts" / "review").iterdir()} >= \
        {"parts-sheet.png", "stand-4x.png", "joints-4x.png", "order.png", "misassigned-4x.png", "motion-weapon.png",
         "flex-4x.png"}
    assert got["flex"]["ok"] and set(got["flex"]["limbs"]) == {"arm_far", "arm_near", "leg_far", "leg_near"}
    assert [q["pose"] for q in got["flex"]["limbs"]["leg_near"]] == list(split.FLEX_POSES)
    assert got["stub"]["ok"], "stubs only inform"
    if shutil.which("aseprite"):
        assert got["aseprite"]["ok"] and (char_dir / "06-parts" / "goblin_sword.aseprite").exists(), got

    # the agent's edit to a part is kept by the next run; one pixel more in front of everything breaks recompose
    part = read(char_dir / "06-parts" / "parts" / "weapon.json")
    part["rows"][0] = "1" + part["rows"][0][1:] if part["rows"][0][0] == "." else "." + part["rows"][0][1:]
    (char_dir / "06-parts" / "parts" / "weapon.json").write_text(json.dumps(part))
    split.run(char_dir)
    assert not checks06(char_dir)["recompose"]["ok"]
    assert read(char_dir / "06-parts" / "parts" / "weapon.json") == part


def picked(char_dir, logical, scale):
    """01 finished by hand: the design (logical pixels resized by scale) drawn at SCALE is the picked design."""
    h, w = logical.shape[:2]
    img = Image.fromarray(logical).resize((round(w * scale), round(h * scale)), Image.NEAREST)
    status.prepare(char_dir)
    status.start(char_dir, "01-design")
    (char_dir / "01-design").mkdir()
    img.resize((img.width * SCALE, img.height * SCALE), Image.NEAREST).save(char_dir / "01-design" / "design-v1.png")
    status.finish(char_dir, "01-design", "done", [{"file": "01-design/design-v1.png", "label": "디자인"}])
    assert status.prepare(char_dir)["next"] == "02-pixel"


def test_a_design_drawn_too_fine_is_thinned_to_the_height(char_dir):
    """image_gen kept the block size but drew 1.5x the rows: 02 takes lines out to the asked height, no redraw."""
    spec, sk = read(char_dir / "spec.json"), read(char_dir / "skeleton.json")
    picked(char_dir, design(spec, sk), 1.5)
    assert pixel.run(char_dir) == 0, checks(char_dir, "02-pixel")
    c = checks(char_dir, "02-pixel")["height"]
    assert c["ok"] and c["detail"].startswith(f"키 {sk['height']}px")
    assert read(char_dir / "02-pixel/resample.json")["method"] == "line-removal"
    assert [o["file"] for o in status.read_status(char_dir)["steps"]["02-pixel"]["outputs"]] == ["02-pixel/pixel.png"]


@pytest.mark.parametrize("scale", [1.7, 0.8])
def test_a_design_far_off_the_height_is_postprocessed(char_dir, scale):
    spec, sk = read(char_dir / "spec.json"), read(char_dir / "skeleton.json")
    picked(char_dir, design(spec, sk), scale)
    assert pixel.run(char_dir) == 0
    rec = status.read_status(char_dir)["steps"]["02-pixel"]
    assert rec["state"] == "done" and checks(char_dir, "02-pixel")["height"]["ok"]
    report = read(char_dir / "02-pixel/resample.json")
    assert report["heightOk"] and report["mustReview"] == spec["criteria"]["mustKeep"]
    assert (char_dir / "02-pixel/candidate-area.png").exists()
    assert (char_dir / "02-pixel/candidate-nearest.png").exists()


def test_outline_gaps_count_edge_pixels_clearly_lighter_than_the_outline():
    line, near, skin = (30, 13, 10), (47, 26, 23), (103, 96, 46)
    img = np.zeros((5, 5, 4), np.uint8)
    img[1:4, 1:4] = (*line, 255)
    img[2, 2] = (*skin, 255)
    assert touch.outline_gaps(img, line) == []
    img[1, 2] = (*near, 255)                           # one ramp step from the outline: still closed
    img[3, 2] = (*skin, 255)                           # fill on the edge: open
    assert touch.outline_gaps(img, line) == [(3, 2)]


def test_rig2d_renders_the_part_lab_examples(tmp_path):
    """rig2d.py moved from examples/part-lab/skel/ to tools/make/: the sk_* folders still render to their base."""
    for name in ("sk_sword", "sk_archer", "sk_shield"):
        src = MAKE.parents[1] / "examples" / "part-lab" / "skel" / name
        dst = tmp_path / name
        shutil.copytree(src, dst, ignore=shutil.ignore_patterns("build", "*.aseprite"))
        out = subprocess.run(["python3", "-B", str(MAKE / "rig2d.py"), "render", str(dst), "idle"], capture_output=True,
                             text=True, check=True)
        setup = json.loads(out.stdout)["setup"]
        assert setup["iou"] == 1.0 and setup["rgb_diff_px"] == 0, name
        ref = np.array(Image.open(src / "build" / "idle-1.png"))
        assert (np.array(Image.open(dst / "build" / "idle-1.png")) == ref).all(), name


@pytest.mark.skipif(not shutil.which("zsh"), reason="gen.sh is a zsh script")
@pytest.mark.parametrize("reference", ["skeleton-ref.png", "prop-ref.png", None])
def test_gen_sh_writes_the_prompt_and_records_the_request(char_dir, tmp_path, reference):
    """A stand-in codex records arguments and supplies an image, with or without a reference."""
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    (bin_dir / "codex").write_text('#!/bin/sh\nprintf "%s\\n" "$@" > "$GEN_ARGS"\ncp "$GEN_IMAGE" design-v1.png\n')
    (bin_dir / "codex").chmod(0o755)
    img = tmp_path / "generated.png"
    Image.new("RGBA", (4, 4)).save(img)
    if reference:
        shutil.copy(img, char_dir / reference)
    args = tmp_path / "args.txt"
    env = {"PATH": f"{bin_dir}:/usr/bin:/bin", "GEN_IMAGE": str(img), "GEN_ARGS": str(args)}
    assert subprocess.run(["zsh", "-n", str(MAKE / "gen.sh")]).returncode == 0
    out = subprocess.run(["zsh", str(MAKE / "gen.sh"), str(char_dir), "design-v1"], env=env, capture_output=True, text=True)
    assert out.returncode == 0, out.stdout + out.stderr
    d = char_dir / "01-design"
    request = (char_dir / "requests" / "01-design.md").read_text(encoding="utf-8")
    prompt = (d / "design-v1.prompt.txt").read_text(encoding="utf-8")
    assert prompt.startswith("Create one pixel-art character model sheet") and prompt.strip() in request
    rec = read(d / "design-v1.json")
    assert (rec["asset"], rec["version"], rec["raw"], rec["prompt"]) == ("design", 1, "design-v1.png", prompt)
    assert rec["references"] == ([str(char_dir.resolve() / reference)] if reference else [])
    assert ("-i" in args.read_text().splitlines()) == bool(reference)


@pytest.mark.skipif(not shutil.which("zsh"), reason="gen.sh is a zsh script")
@pytest.mark.parametrize("kind,files,refs,background", [
    ("character", ["skeleton-ref.png", "style-ref.png"], ["skeleton-ref.png", "extra.png", "style-ref.png"], "request a transparent background"),
    ("item", ["style-ref.png"], ["extra.png", "style-ref.png"], "request a transparent background"),
    ("material", ["style-ref.png"], ["extra.png", "style-ref.png"], "request an opaque picture"),
    ("map", ["terrain-ref.png", "style-ref.png"], ["terrain-ref.png", "extra.png", "style-ref.png"], "map footprint and opacity"),
])
def test_gen_sh_follows_the_kind_and_attaches_the_style_reference_last(char_dir, tmp_path, kind, files, refs, background):
    """Materials are opaque edge to edge, maps get terrain-ref.png, style-ref.png (spec styleRef) always comes last."""
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    (bin_dir / "codex").write_text('#!/bin/sh\nprintf "%s\\n" "$@" > "$GEN_ARGS"\ncp "$GEN_IMAGE" design-v1.png\n')
    (bin_dir / "codex").chmod(0o755)
    img = tmp_path / "extra.png"
    Image.new("RGBA", (4, 4)).save(img)
    spec = read(char_dir / "spec.json")
    status.write_json_atomic(char_dir / "spec.json", {**spec, "kind": kind})
    for name in files:
        shutil.copy(img, char_dir / name)
    args = tmp_path / "args.txt"
    env = {"PATH": f"{bin_dir}:/usr/bin:/bin", "GEN_IMAGE": str(img), "GEN_ARGS": str(args)}
    out = subprocess.run(["zsh", str(MAKE / "gen.sh"), str(char_dir), "design-v1", str(img)], env=env, capture_output=True, text=True)
    assert out.returncode == 0, out.stdout + out.stderr
    lines = args.read_text().splitlines()
    want = [str((tmp_path if name == "extra.png" else char_dir).resolve() / name) for name in refs]
    assert [lines[i + 1] for i, line in enumerate(lines) if line == "-i"] == want
    assert background in lines[-1] and read(char_dir / "01-design" / "design-v1.json")["references"] == want


@pytest.mark.skipif(not shutil.which("zsh"), reason="gen.sh is a zsh script")
@pytest.mark.parametrize("view", ["side", "quarter"])
def test_gen_sh_verifies_the_map_drawing_and_attaches_it_first(char_dir, tmp_path, view):
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    codex = bin_dir / "codex"
    codex.write_text('#!/bin/sh\ncp "$GEN_IMAGE" design-v1.png\n')
    codex.chmod(0o755)
    spec = read(char_dir / "spec.json")
    status.write_json_atomic(char_dir / "spec.json", {**spec, "kind": "map", "map": {"view": view}})
    manifest_path = char_dir / "requests/manifest.json"
    manifest = read(manifest_path)
    source = tmp_path / "doodle.json"
    status.write_json_atomic(source, {
        "version": 1, "revision": 1, "view": view, "size": [24, 16], "tileSize": 16,
        "cells": [{"x": 0, "y": 0, "key": "structure:wall"}],
    })
    digest = status.sha256(source)
    folder = char_dir / "requests" / "room-doodle" / f"rev-1-{digest}"
    folder.mkdir(parents=True)
    drawing = folder / "doodle.json"
    shutil.copy(source, drawing)
    layout, terrain, style = folder / "layout-ref.png", char_dir / "terrain-ref.png", char_dir / "style-ref.png"
    for img in (layout, terrain, style):
        Image.new("RGBA", (4, 4), "white").save(img)
    manifest["roomDoodle"] = {
        "revision": 1, "path": drawing.relative_to(char_dir).as_posix(), "sha256": digest,
        "layoutPath": layout.relative_to(char_dir).as_posix(), "layoutSha256": status.sha256(layout),
    }
    status.write_json_atomic(manifest_path, manifest)
    env = {"PATH": f"{bin_dir}:/usr/bin:/bin", "GEN_IMAGE": str(layout)}
    cmd = ["zsh", str(MAKE / "gen.sh"), str(char_dir)]
    out = subprocess.run(cmd + ["design-v1", str(style), str(layout)], env=env, capture_output=True, text=True)
    assert out.returncode == 0, out.stdout + out.stderr
    assert read(char_dir / "01-design/design-v1.json")["references"] == [str(p.resolve()) for p in (layout, terrain, style)]
    for path in (drawing, layout):
        original = path.read_bytes()
        path.write_bytes(b"corrupted attachment")
        out = subprocess.run(cmd + ["design-v2"], env=env, capture_output=True, text=True)
        assert out.returncode != 0 and "낙서 첨부" in out.stderr
        assert not (char_dir / "01-design/design-v2.prompt.txt").exists()
        path.write_bytes(original)


@pytest.mark.parametrize("field,value", [("version", True), ("version", 1.0), ("revision", True), ("revision", 1.0)])
def test_frozen_room_doodle_requires_integer_version_and_revision(tmp_path, field, value):
    drawing = tmp_path / "doodle.json"
    content = {"version": 1, "revision": 1, field: value}
    status.write_json_atomic(drawing, content)
    digest = status.sha256(drawing)
    folder = tmp_path / f"requests/room-doodle/rev-1-{digest}"
    folder.mkdir(parents=True)
    shutil.move(drawing, folder / drawing.name)
    layout = folder / "layout-ref.png"
    Image.new("RGBA", (4, 4), "white").save(layout)
    manifest = {"roomDoodle": {
        "revision": 1, "sha256": digest, "path": (folder / drawing.name).relative_to(tmp_path).as_posix(),
        "layoutPath": layout.relative_to(tmp_path).as_posix(), "layoutSha256": status.sha256(layout),
    }}
    with pytest.raises(status.Stop, match="낙서 첨부"):
        verified_room_doodle(tmp_path, manifest)


@pytest.mark.skipif(not shutil.which("zsh"), reason="gen.sh is a zsh script")
def test_gen_sh_for_a_part_drawing_attaches_only_the_given_pictures(char_dir, tmp_path):
    """06-parts/draw (2026-11-23): the part to edit first, the whole sprite next; no skeleton or style reference."""
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    (bin_dir / "codex").write_text('#!/bin/sh\nprintf "%s\\n" "$@" > "$GEN_ARGS"\ncp "$GEN_IMAGE" abdomen-v1.png\n')
    (bin_dir / "codex").chmod(0o755)
    img = tmp_path / "x.png"
    Image.new("RGBA", (4, 4)).save(img)
    for name in ("skeleton-ref.png", "style-ref.png"):
        shutil.copy(img, char_dir / name)
    draw = char_dir / "06-parts" / "draw"
    args = tmp_path / "args.txt"
    env = {"PATH": f"{bin_dir}:/usr/bin:/bin", "GEN_IMAGE": str(img), "GEN_ARGS": str(args)}
    gen = ["zsh", str(MAKE / "gen.sh"), str(char_dir), "06-parts/draw/abdomen-v1"]
    assert subprocess.run(gen, env=env, capture_output=True).returncode != 0   # no prompt file: nothing asked
    draw.mkdir(parents=True)
    (draw / "abdomen-v1.prompt.txt").write_text("Pixel art edit.\n")
    for name in ("abdomen-v1.in.png", "whole.png"):
        shutil.copy(img, draw / name)
    out = subprocess.run(gen + [str(draw / "abdomen-v1.in.png"), str(draw / "whole.png")], env=env, capture_output=True, text=True)
    assert out.returncode == 0, out.stdout + out.stderr
    lines = args.read_text().splitlines()
    want = [str(draw.resolve() / "abdomen-v1.in.png"), str(draw.resolve() / "whole.png")]
    assert [lines[i + 1] for i, line in enumerate(lines) if line == "-i"] == want
    assert "first reference image is the picture to edit" in lines[-1] and "transparent" in lines[-1]
    rec = read(draw / "abdomen-v1.json")
    assert (rec["asset"], rec["version"], rec["raw"], rec["references"]) == ("abdomen", 1, "abdomen-v1.png", want)


def confirmed(char_dir, blade=False, joints=True):
    """04 confirmed by hand: the synthetic design, cleaned, is 04-touch/base.png; with joints, 05-joints is confirmed
    too, with 05-joints/fit.json as it is (an empty one when there is none). (skeleton, base)"""
    spec, sk = read(char_dir / "spec.json"), read(char_dir / "skeleton.json")
    (char_dir / "04-touch").mkdir()
    base = clean.clean(design(spec, sk, blade), spec["criteria"]["palette"]["colors"], "darkest")[0]
    Image.fromarray(base).save(char_dir / "04-touch" / "base.png")
    status.prepare(char_dir)
    for step in ("01-design", "02-pixel", "03-clean", "04-touch"):
        status.finish(char_dir, step, "done")
    if joints:
        joints_confirmed(char_dir)
    return sk, base


def joints_confirmed(char_dir):
    fit = char_dir / "05-joints" / "fit.json"
    if not fit.exists():
        fit.parent.mkdir(exist_ok=True)
        fit.write_text("{}")
    status.finish(char_dir, "05-joints", "done")


def layer(char_dir, part):
    return np.array(Image.open(char_dir / "06-parts" / "layers" / f"{part}.png"))[..., 3] > 0


def checks06(char_dir):
    return {c["id"]: c for c in read(char_dir / "06-parts" / "checks.json")}


def test_fit_json_puts_the_joints_on_the_drawing(new_char, capsys):
    """06 cuts at the agent's fitted joints (05-joints/fit.json); skeleton.json stays; a fit changed after the cut
    needs --recut."""
    char_dir = new_char
    sk, _ = confirmed(char_dir, joints=False)
    fit_dir, out = char_dir / "05-joints", char_dir / "06-parts"
    fit_dir.mkdir()
    knee = next(b for b in sk["bones"] if b["name"] == "leg_near_lo")["pivot"]
    moved = [knee[0] + 1, knee[1]]
    (fit_dir / "fit.json").write_text(json.dumps({"pivots": {"leg_near_lo": moved}}))

    assert split.run(char_dir, joints=True) == 0 and (fit_dir / "review" / "joints-8x.png").exists()
    assert not (out / "rig.json").exists()
    joints_confirmed(char_dir)
    split.run(char_dir)
    rig = read(out / "rig.json")
    assert next(b for b in rig["bones"] if b["name"] == "leg_near_lo")["pivot"] == moved
    assert [b["name"] for b in rig["bones"]] == [b["name"] for b in sk["bones"]] and rig["slots"] == sk["slots"]
    assert read(char_dir / "skeleton.json") == sk
    got = {c["id"]: c for c in read(out / "checks.json")}
    assert got["fit"]["detail"].startswith("관절 1개를 그림에 맞춤") and (out / "review" / "joints-4x.png").exists()

    (fit_dir / "fit.json").write_text(json.dumps({"pivots": {"leg_near_lo": knee}}))
    with pytest.raises(SystemExit, match="--recut"):
        split.run(char_dir)
    (fit_dir / "fit.json").write_text(json.dumps({"pivots": {"no_such_bone": [1, 1]}}))
    with pytest.raises(SystemExit, match="no_such_bone"):
        split.run(char_dir)


def test_a_base_aseprite_edited_after_its_export_stops_05_until_touch_runs(new_char):
    """The user may edit 04-touch/base.aseprite after the pixel confirm; 05 must not use the base.png from before."""
    char_dir = new_char
    confirmed(char_dir, joints=False)
    (char_dir / "04-touch" / "base.aseprite").write_bytes(b"edited")
    (char_dir / "04-touch" / "touch.json").write_text(json.dumps({"aseprite": "0" * 64}))
    with pytest.raises(SystemExit, match="픽셀 그림이 바뀌었습니다"):
        split.run(char_dir, proposal=True)
    (char_dir / "04-touch" / "touch.json").write_text(json.dumps({"aseprite": status.sha256(char_dir / "04-touch" / "base.aseprite")}))
    assert split.run(char_dir, proposal=True) == 0


def test_a_girdle_follows_its_limb_and_tips_end_open_bones(char_dir):
    """A shoulder girdle (0 px long from the side) moves with its arm unless fit.json names it; a tip closes a bone
    with no child and no IK end (the blade's point), and only such a bone."""
    sk = read(char_dir / "skeleton.json")
    piv = {b["name"]: b["pivot"] for b in sk["bones"]}
    (char_dir / "05-joints").mkdir()
    arm = [piv["arm_far_up"][0] - 2, piv["arm_far_up"][1] + 1]
    (char_dir / "05-joints" / "fit.json").write_text(json.dumps({"pivots": {"arm_far_up": arm}, "tips": {"weapon": [65, 53]}}))
    rig = split.fitted(char_dir, sk)
    got = {b["name"]: b["pivot"] for b in rig["bones"]}
    assert got["shoulder_far"] == arm and got["shoulder_near"] == piv["shoulder_near"] and got["torso"] == piv["torso"]
    assert rig["tips"] == {"weapon": [65, 53]} and split.segments(rig)["weapon"][2] is False
    assert split.segments(split.fitted(char_dir, {**sk, "bones": sk["bones"]}))["foot_far"][2], "no tip: open"
    (char_dir / "05-joints" / "fit.json").write_text(json.dumps({"tips": {"arm_far_lo": [1, 1]}}))
    with pytest.raises(SystemExit, match="tips"):
        split.fitted(char_dir, sk)


def test_bones_join_into_parts_and_no_fill_goes_under_the_weapon(new_char):
    """13 parts by the slots' bones (root and the hip girdles in the torso, the neck in the head); the hidden fill of
    the hand never goes under the held weapon; the stand preview is made. The far upper arm starts inside the torso;
    made whole under it (split.whole), its bone line lies on its own cells."""
    char_dir = new_char
    sk, base = confirmed(char_dir, blade=True)
    split.run(char_dir)
    got = checks06(char_dir)
    assert all(got[k]["ok"] for k in ("recompose", "crumbs", "stand")), got
    assert got["joints"]["ok"], got["joints"]
    assert got["boneOnPart"]["severity"] == "pass" and got["whole"]["ok"], (got["boneOnPart"], got["whole"])
    assert sorted(p.stem for p in (char_dir / "06-parts" / "parts").glob("*.json")) == sorted(s["part"] for s in sk["slots"])
    piv = {b["name"]: b["pivot"] for b in sk["bones"]}
    assert layer(char_dir, "torso")[piv["root"][1], piv["root"][0]] and layer(char_dir, "head")[piv["head"][1], piv["head"][0]]
    weapon = layer(char_dir, "weapon")
    assert weapon.sum() > 40
    assert not any((layer(char_dir, s["part"]) & weapon).any() for s in sk["slots"] if s["part"] != "weapon")
    assert all((char_dir / "06-parts" / "review" / f).exists() for f in ("stand-4x.png", "parts-sheet.png"))


def test_edits_json_claims_survive_a_recut_and_crumbs_find_a_stray_cell(new_char):
    """A blade cell claimed by the hand is left floating when the weapon is hidden (a crumb); --recut keeps the claims,
    applied in order, so a box claim later in the file gives it back."""
    char_dir = new_char
    confirmed(char_dir, blade=True)
    out = char_dir / "06-parts"
    split.run(char_dir)
    weapon = layer(char_dir, "weapon")
    inner = weapon & ~split.grow(~weapon)
    y, x = (int(v[0]) for v in np.nonzero(inner))
    edits = [{"part": "arm_near_lo", "cells": [[x, y]]}]
    (out / "edits.json").write_text(json.dumps(edits))
    with pytest.raises(SystemExit, match="--recut"):
        split.run(char_dir)
    split.run(char_dir, recut=True)
    assert layer(char_dir, "arm_near_lo")[y, x] and not layer(char_dir, "weapon")[y, x]
    got = checks06(char_dir)
    assert not got["crumbs"]["ok"] and got["crumbs"]["detail"] == "부스러기: weapon 숨기면 1칸" and got["recompose"]["ok"]

    edits.append({"part": "weapon", "box": [x - 1, y - 1, x + 1, y + 1], "from": "arm_near_lo"})
    (out / "edits.json").write_text(json.dumps(edits))
    split.run(char_dir, recut=True)
    assert layer(char_dir, "weapon")[y, x] and checks06(char_dir)["crumbs"]["ok"]
    (out / "edits.json").write_text(json.dumps([{"part": "tail", "cells": [[x, y]]}]))
    with pytest.raises(SystemExit, match="unknown part"):
        split.run(char_dir, recut=True)


def test_propose_snaps_the_stick_figure_to_the_drawing(new_char, capsys):
    """--propose writes a first fit.json (every joint, IK end and open bone's tip) near the drawn limbs, and leaves
    one that exists alone."""
    char_dir = new_char
    sk, _ = confirmed(char_dir, blade=True, joints=False)
    assert split.run(char_dir, proposal=True) == 0
    fit = read(char_dir / "05-joints" / "fit.json")
    piv = {b["name"]: b["pivot"] for b in sk["bones"]}
    assert set(fit["pivots"]) == set(piv) and set(fit["ends"]) == set(sk["ik"])
    assert set(fit["tips"]) == {"head", "weapon", "foot_far", "foot_near"}
    near = [n for n, p in fit["pivots"].items() if np.hypot(*np.subtract(p, piv[n])) <= 3]
    assert len(near) >= 15, sorted(set(piv) - set(near))
    assert all(np.hypot(*np.subtract(p, sk["ik"][k]["end"])) <= 3 for k, p in fit["ends"].items())
    assert np.hypot(*np.subtract(fit["tips"]["weapon"], np.add(piv["weapon"], BLADE))) <= 3
    joints_confirmed(char_dir)
    assert split.run(char_dir) in (0, 1) and checks06(char_dir)["recompose"]["ok"]

    fit["pivots"]["root"] = [0, 0]
    (char_dir / "05-joints" / "fit.json").write_text(json.dumps(fit))
    split.run(char_dir, proposal=True)
    assert read(char_dir / "05-joints" / "fit.json") == fit
