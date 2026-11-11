"""Shared setup: tools/make on the import path, and the app's goblin_sword fixture (docs/character-maker-architecture.md §6-2)."""
import json
import shutil
import sys
from pathlib import Path

import pytest

MAKE = Path(__file__).resolve().parents[1]
REPO = MAKE.parents[1]
FIXTURE = REPO / "app" / "tests" / "unit" / "fixtures" / "maker" / "goblin_sword"
ITEM_FIXTURE = FIXTURE.parent / "iron_sword"
PROP_FIXTURE = FIXTURE.parent / "oak_tree"
sys.path.insert(0, str(MAKE))


def read(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


@pytest.fixture
def char_dir(tmp_path):
    """A character folder as the app leaves it after "요청 저장": spec, skeleton, requests, no status."""
    d = tmp_path / "art" / "make" / "goblin_sword"
    d.mkdir(parents=True)
    for f in ("spec.json", "skeleton.json"):
        shutil.copy(FIXTURE / f, d / f)
    shutil.copytree(FIXTURE / "requests", d / "requests")
    return d


def decide(d, upto):
    """decisions.json with the fixture's decisions d1..d<upto>."""
    dec = read(FIXTURE / "decisions.json")
    dec["decisions"] = dec["decisions"][:upto]
    (Path(d) / "decisions.json").write_text(json.dumps(dec, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
