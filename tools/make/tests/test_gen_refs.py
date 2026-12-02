"""gen.sh attachment arguments and recorded provenance, using a Codex process stub."""
import os
import subprocess
import sys
from pathlib import Path

import pytest

from conftest import MAKE, read, write
from test_status import save_sketch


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
        "Path('design-v1.png').write_bytes(b'stub')\n"
    )
    stub.chmod(0o755)
    env = {**os.environ, "PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}", "GEN_TEST_CALLS": str(calls)}

    def run(d, *refs, name="design-v1", error=None):
        result = subprocess.run([str(MAKE / "gen.sh"), str(d), name, *map(str, refs)], env=env, capture_output=True, text=True)
        if error:
            assert result.returncode != 0 and error in result.stderr
            assert not calls.exists()
            return []
        assert result.returncode == 0, result.stderr + result.stdout
        args = read(calls)
        attached = [value for flag, value in zip(args, args[1:]) if flag == "-i"]
        step = Path(name).parent if "/" in name else Path("01-design")
        assert read(d / step / "design-v1.json")["references"] == attached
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
