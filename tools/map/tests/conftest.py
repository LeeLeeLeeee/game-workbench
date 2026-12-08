import json
import sys
from pathlib import Path

import pytest
from PIL import Image

MAKE = Path(__file__).resolve().parents[1]
REPO = MAKE.parents[1]
APP_FIXTURES = REPO / "app" / "tests" / "unit" / "fixtures" / "maker"
PROP_FIXTURE = APP_FIXTURES / "oak_tree"
sys.path.insert(0, str(MAKE))

import status


def read(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def write(path, obj):
    Path(path).write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


@pytest.fixture
def room_request(tmp_path):
    def create(steps=None):
        room = tmp_path / "new_room"
        (room / "requests").mkdir(parents=True)
        steps = status.KIND_STEPS["map"][0] if steps is None else steps
        write(room / "spec.json", {"version": 1, "kind": "map", "map": {
            "size": [8, 9], "tileSize": 16, "view": "side", "tilesets": [], "props": [], "description": ""
        }, "criteria": {"palette": {"colors": ["#205020", "#805030"]}}})
        write(room / "requests/manifest.json", {
            "version": 1, "char": room.name, "specSha256": status.sha256(room / "spec.json"), "view": "side",
            "steps": [{"id": step, "file": f"requests/{step}.md", "outDir": step, "gate": step == "01-design"}
                      for step in steps]
        })
        return room
    return create


@pytest.fixture
def room(room_request):
    return room_request()


@pytest.fixture
def room_design(room):
    assert status.prepare(room)["next"] == "01-design"
    candidate = room / "01-design/design-v1.png"
    candidate.parent.mkdir()
    Image.new("RGB", (128, 144), "#205020").save(candidate)
    return candidate
