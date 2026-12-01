"""Shared setup: tools/make on the import path, and the goblin_sword fixture (docs/character-maker-architecture.md §6-2).

fixtures/goblin_sword is the app's goblin_sword fixture as a character without parts (spec "parts": false, manifest
01-04), copied when the old 05-split request was retired (2026-11-17). new_char is the same character with parts.
"""
import hashlib
import json
import shutil
import sys
from pathlib import Path

import pytest

MAKE = Path(__file__).resolve().parents[1]
REPO = MAKE.parents[1]
FIXTURE = MAKE / "tests" / "fixtures" / "goblin_sword"
APP_FIXTURES = REPO / "app" / "tests" / "unit" / "fixtures" / "maker"
APP_FIXTURE = APP_FIXTURES / "goblin_sword"
ITEM_FIXTURE = APP_FIXTURES / "iron_sword"
PROP_FIXTURE = APP_FIXTURES / "oak_tree"
sys.path.insert(0, str(MAKE))


def read(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def write(path, obj):
    Path(path).write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


@pytest.fixture
def char_dir(tmp_path):
    """A character folder as the app leaves it after "요청 저장": spec, skeleton, requests, no status."""
    d = tmp_path / "art" / "make" / "goblin_sword"
    d.mkdir(parents=True)
    for f in ("spec.json", "skeleton.json"):
        shutil.copy(FIXTURE / f, d / f)
    shutil.copytree(FIXTURE / "requests", d / "requests")
    return d


@pytest.fixture
def new_char(char_dir):
    """The character requested with parts: 05-joints and 06-parts follow 04."""
    spec = read(char_dir / "spec.json")
    spec["parts"] = True
    write(char_dir / "spec.json", spec)
    manifest = read(char_dir / "requests" / "manifest.json")
    manifest["specSha256"] = hashlib.sha256((char_dir / "spec.json").read_bytes()).hexdigest()
    manifest["steps"] = manifest["steps"][:4] + [
        {"id": step, "file": f"requests/{step}.md", "gate": True, "outDir": step}
        for step in ("05-joints", "06-parts")]
    write(char_dir / "requests" / "manifest.json", manifest)
    return char_dir


def decide(d, upto):
    """decisions.json with the fixture's decisions d1..d<upto>."""
    dec = read(FIXTURE / "decisions.json")
    dec["decisions"] = dec["decisions"][:upto]
    write(Path(d) / "decisions.json", dec)

@pytest.fixture
def touch_roundtrip(monkeypatch):
    """An editable-file round trip for tests that exercise pixel checks without Aseprite."""
    import touch
    from PIL import Image

    def build(file, img, _colors):
        Image.fromarray(img).save(file, format="PNG")

    monkeypatch.setattr(touch.aseprite_io, "available", lambda _: True)
    monkeypatch.setattr(touch, "build", build)
    monkeypatch.setattr(touch, "export", touch.load_rgba)
