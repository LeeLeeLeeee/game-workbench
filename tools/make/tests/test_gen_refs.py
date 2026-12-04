"""gen.sh attachment arguments and recorded provenance, using a Codex process stub."""
import os
import subprocess
import sys
from pathlib import Path

import pytest

import status
from conftest import MAKE, read, write
from test_design_markup import marked_candidate
from test_status import NOW, save_sketch


@pytest.fixture
def run_gen(tmp_path):
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    calls = tmp_path / "codex.json"
    stub = bin_dir / "codex"
    stub.write_text(
        f"#!{sys.executable}\n"
        "import json, os, sys\n"
        "from pathlib import Path\n"
        "Path(os.environ['GEN_TEST_CALLS']).write_text(json.dumps(sys.argv[1:]))\n"
        "if os.environ.get('GEN_TEST_EXIT'): sys.exit(int(os.environ['GEN_TEST_EXIT']))\n"
        "Path(sys.argv[-1].split('prompt in the file ')[1].split('.prompt.txt')[0] + '.png').write_bytes(b'stub')\n"
    )
    stub.chmod(0o755)
    env = {**os.environ, "PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}", "GEN_TEST_CALLS": str(calls)}

    def run(d, *refs, name="design-v1", error=None, codex_exit=None):
        run_env = {**env, "GEN_TEST_EXIT": str(codex_exit)} if codex_exit is not None else env
        result = subprocess.run([str(MAKE / "gen.sh"), str(d), name, *map(str, refs)],
                                env=run_env, capture_output=True, text=True)
        if codex_exit is not None:
            assert result.returncode == codex_exit, result.stderr + result.stdout
            return
        if error:
            assert result.returncode != 0 and error in result.stderr
            assert not calls.exists()
            return []
        assert result.returncode == 0, result.stderr + result.stdout
        args = read(calls)
        attached = [value for flag, value in zip(args, args[1:]) if flag == "-i"]
        step = Path(name).parent if "/" in name else Path("01-design")
        assert read(d / step / f"{Path(name).name}.json")["references"] == attached
        return attached

    return run


def test_casts_a_sketch_with_ordered_unique_references(char_dir, run_gen):
    sketch = save_sketch(char_dir)
    skeleton = char_dir / "skeleton-ref.png"
    style = char_dir / "style-ref.png"
    candidate = char_dir / "candidate.png"
    alias = char_dir / "drawing.png"
    for file in (skeleton, candidate, style):
        file.touch()
    alias.symlink_to(sketch)
    assert run_gen(char_dir, style, candidate, alias, skeleton, candidate) == [
        str(file.resolve()) for file in (skeleton, sketch, candidate, style)
    ]


@pytest.mark.parametrize("filename", ["design-v2.main.png", "design-v2.png"])
def test_uses_the_recorded_candidate_filename_in_the_previous_attempt(char_dir, run_gen, filename):
    sketch = save_sketch(char_dir)
    skeleton = char_dir / "skeleton-ref.png"
    skeleton.touch()
    assert status.prepare(char_dir, now=NOW)["next"] == "01-design"
    status.start(char_dir, "01-design", now=NOW)
    choice = f"01-design/{filename}"
    (char_dir / "01-design").mkdir(exist_ok=True)
    (char_dir / choice).write_bytes(b"chosen candidate")
    status.finish(char_dir, "01-design", "needs_review", candidates=[choice], now=NOW)
    write(char_dir / "decisions.json", {"version": 1, "char": char_dir.name, "decisions": [
        {"id": "d1", "step": "01-design", "kind": "pick", "choice": choice, "reason": None, "at": NOW},
        {"id": "d2", "step": "01-design", "kind": "redo", "choice": None, "reason": "장식을 바꿔 주세요", "at": NOW},
    ]})
    prepared = status.prepare(char_dir, now=NOW)
    assert (prepared["next"], prepared["attempt"]) == ("01-design", 2)
    pick = read(char_dir / "decisions.json")["decisions"][0]
    candidate = char_dir / "01-design" / f"_attempt-{prepared['attempt'] - 1}" / Path(pick["choice"]).name
    assert candidate.read_bytes() == b"chosen candidate"
    assert run_gen(char_dir, candidate) == [str(file) for file in (skeleton, sketch, candidate)]


@pytest.mark.parametrize("with_sketch", [False, True])
def test_missing_candidate_stops_before_image_tool(char_dir, run_gen, with_sketch):
    if with_sketch:
        save_sketch(char_dir)
    (char_dir / "skeleton-ref.png").touch()
    run_gen(char_dir, char_dir / "01-design/_attempt-1/design-v2.main.png", error="design-v2.main.png")


@pytest.mark.parametrize("problem", ["missing", "changed", "too-many"])
def test_refuses_to_open_image_tool_for_broken_sketch_or_extra_candidate(char_dir, run_gen, problem):
    sketch = save_sketch(char_dir)
    (char_dir / "skeleton-ref.png").touch()
    if problem == "too-many":
        run_gen(char_dir, char_dir / "first.png", char_dir / "second.png", error="한 장만")
    else:
        if problem == "missing":
            sketch.unlink()
        else:
            sketch.write_bytes(b"changed")
        run_gen(char_dir, error="요청을 다시 저장")


def test_started_sketch_failure_points_to_the_saved_hash(char_dir, run_gen):
    sketch = save_sketch(char_dir)
    assert status.prepare(char_dir, now=NOW)["next"] == "01-design"
    status.start(char_dir, "01-design", now=NOW)
    sketch.unlink()
    run_gen(char_dir, error="sketchRefSha256")


@pytest.mark.parametrize("kind", ["character", "prop"])
def test_legacy_design_order_ignores_unattached_sketch(char_dir, run_gen, kind):
    spec = read(char_dir / "spec.json")
    write(char_dir / "spec.json", {**spec, "kind": kind})
    attached = [char_dir / f"{'skeleton' if kind == 'character' else 'prop'}-ref.png",
                char_dir / "candidate.png", char_dir / "style-ref.png"]
    for file in [*attached, char_dir / "sketch-ref.png"]:
        file.touch()
    assert run_gen(char_dir, attached[1]) == [str(file.resolve()) for file in attached]


def test_other_steps_use_only_explicit_images(char_dir, run_gen):
    sketch = save_sketch(char_dir)
    sketch.unlink()
    (char_dir / "skeleton-ref.png").touch()
    mask = char_dir / "mask.png"
    mask.touch()
    step = char_dir / "06-parts/draw"
    step.mkdir(parents=True)
    (step / "design-v1.prompt.txt").write_text("Part reference")
    assert run_gen(char_dir, mask, name="06-parts/draw/design-v1") == [str(mask.resolve())]


@pytest.mark.parametrize("with_sketch", [False, True])
def test_marked_sheet_uses_the_same_verified_paths_as_the_native_tool(char_dir, run_gen, marked_candidate, with_sketch, capsys):
    sketch = save_sketch(char_dir) if with_sketch else None
    skeleton = char_dir / "skeleton-ref.png"
    style = char_dir / "style-ref.png"
    for file in (skeleton, style):
        file.touch()
    marked_candidate()
    assert status.prepare(char_dir, now=NOW)["attempt"] == 2
    assert status.main(["markup-ref", str(char_dir), "--paths"]) == 0
    source, mask = capsys.readouterr().out.splitlines()
    step = char_dir / "01-design"
    (step / "sheet-v1.prompt.txt").write_text("Three corrected candidates; use the mask as a guide.")
    order = [skeleton, *([sketch] if sketch else []), source, mask, style]
    assert run_gen(char_dir, source, "--mask", mask, name="sheet-v1") == list(map(str, order))


@pytest.mark.parametrize("problem", ["missing", "duplicate", "no-candidate"])
def test_rejects_invalid_mask_options(char_dir, run_gen, problem):
    mask = char_dir / "mask.png"
    if problem != "missing":
        mask.touch()
    if problem == "duplicate":
        run_gen(char_dir, "--mask", mask, "--mask", mask, error="한 번만")
    else:
        run_gen(char_dir, "--mask", mask, error="마스크를 읽을 수 없습니다" if problem == "missing" else "원본 후보 한 장")


def test_active_markup_rejects_wrong_reference_and_damaged_mask(char_dir, run_gen, marked_candidate):
    marked_candidate()
    markup = status.prepare(char_dir, now=NOW)["markup"]
    (char_dir / "01-design/sheet-v1.prompt.txt").write_text("Use the supplied marks.")
    wrong = char_dir / "wrong.png"
    wrong.touch()
    run_gen(char_dir, wrong, "--mask", markup["mask"], name="sheet-v1", error="확인한 원본")
    Path(markup["mask"]).write_bytes(b"changed")
    run_gen(char_dir, markup["source"], "--mask", markup["mask"], name="sheet-v1", error="보낸 디자인 표시")


def test_failed_generation_preserves_previous_provenance(char_dir, run_gen):
    run_gen(char_dir)
    out = char_dir / "01-design"
    png, provenance = out / "design-v1.png", out / "design-v1.json"
    old_png, old_provenance = png.read_bytes(), provenance.read_bytes()
    (out / "design-v1.prompt.txt").write_text("A different prompt.")

    run_gen(char_dir, codex_exit=17)

    assert png.read_bytes() == old_png
    assert provenance.read_bytes() == old_provenance
