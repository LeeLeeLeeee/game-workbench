import json
import sys
from pathlib import Path

MAKE = Path(__file__).resolve().parents[1]
REPO = MAKE.parents[1]
APP_FIXTURES = REPO / "app" / "tests" / "unit" / "fixtures" / "maker"
PROP_FIXTURE = APP_FIXTURES / "oak_tree"
sys.path.insert(0, str(MAKE))


def read(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def write(path, obj):
    Path(path).write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
