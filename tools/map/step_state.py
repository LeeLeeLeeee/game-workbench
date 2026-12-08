"""Shared state records and input checks for the make workflow."""
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.append(str(Path(__file__).resolve().parents[1]))
from _common.files import replace_bytes, sha256_file as sha256


RULES = json.loads((Path(__file__).resolve().parents[2] / "app/src/shared/rules/workflowRules.json").read_text(encoding="utf-8"))
KIND_STEPS = {kind: (tuple(order),) for kind, order in RULES["kindSteps"].items()}
KIND_STEPS["character"] += tuple(tuple(RULES[key]) for key in ("pictureSteps", "partsDirectionSteps", "pictureDirectionSteps"))
DIRECTION_STEP = "07-directions"
KIND_STEPS["item"] += (tuple(RULES["weaponItemSteps"]),)
WEAPON_POSE_ANGLES = {"held": -30, "raised": 110, "swing_a": 20, "swing_b": -70}
KIND_STEPS["map"] += (tuple(RULES["roomSteps"]),)
CAMERA_KINDS = frozenset(RULES["cameraKinds"])
RETIRED_STEPS = tuple(RULES["retiredSteps"])
RETIRED_MESSAGE = ("옛 요청은 더 이상 지원하지 않습니다. 관절과 부위를 한 단계로 만들던 요청입니다. "
                   "앱에서 요청을 다시 저장하면 새 단계로 이어집니다.")
CAUSES = tuple(RULES["causes"])
PICTURE_CHECKS = frozenset(RULES["pictureChecks"])
STEP_RULES = RULES["stepRules"]
SUPPORTED_STEPS = tuple(STEP_RULES)
STEP_LABELS = {sid: rule["label"] for sid, rule in STEP_RULES.items()}


def step_label(sid, kind="character"):
    return "칸 색상표" if kind == "map" and sid == "02-pixel" else STEP_LABELS[sid]


END_STATES = ("done", "needs_review", "failed")
PICK_LABEL = "고른 디자인"
STEP_INPUTS = {"05-map": ("02-pixel/pixel.png", "02-pixel/terrain.json"), "03-clean": ("02-pixel/pixel.png",), "04-touch": ("03-clean/clean.png",),
               "05-joints": ("04-touch/base.png", "skeleton.json"),
               "06-parts": ("04-touch/base.png", "skeleton.json", "05-joints/fit.json"),
               "05-item": ("04-touch/base.png",), "06-poses": ("04-touch/base.png", "item.json"), "05-prop": ("04-touch/base.png",), "05-material": ("04-touch/base.png",), "05-wall": ("04-touch/base.png",), "05-tileset": ("04-touch/base.png",)}


def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def json_bytes(obj):
    """Same bytes as the app's writeJsonAtomic: 2-space indent, trailing newline."""
    return (json.dumps(obj, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


def write_json_atomic(path, obj):
    content = json_bytes(obj)
    replace_bytes(path, content)
    return content


def blank_record(attempt=1, handled=()):
    return {"state": "pending", "attempt": attempt, "startedAt": None, "endedAt": None, "handled": list(handled),
            "outputs": [], "candidates": [], "checks": [], "message": None}


def direction_ids(spec):
    options = spec.get("directions")
    view = options.get("set") if isinstance(options, dict) else None
    if view == "quarter":
        return ("ne",)
    if view == "top-down":
        if spec.get("parts") is False and spec.get("view") == "front":
            return ("e", "n")
        return ("e", "s", "n") if spec.get("parts") is False and spec.get("view") == "three-quarter" else ("s", "n")
    return ()


def direction_pictures(spec):
    return [f"{DIRECTION_STEP}/{direction}.{ext}" for direction in direction_ids(spec) for ext in ("png", "aseprite")]


def direction_base(steps):
    return "06-parts/recompose.png" if "06-parts" in steps else "04-touch/base.png"


def save(d, status, now=None):
    status["updatedAt"] = now or now_iso()
    write_json_atomic(Path(d) / "status.json", status)


def tileset_work_matches(d, record):
    hashes = record.get("workPngSha256", {})
    if not isinstance(hashes, dict) or set(hashes) != {"tiles.png", "lower.png"}:
        return False
    work = Path(d) / "05-tileset"
    if work.is_symlink():
        return False
    try:
        return all(not (work / name).is_symlink() and sha256(work / name) == digest for name, digest in hashes.items())
    except OSError:
        return False


def changed_inputs(d, rec):
    """Recorded input files that are gone or differ now."""
    return [f for f, h in rec.get("inputs", {}).items() if not (Path(d) / f).exists() or sha256(Path(d) / f) != h]


def aseprite_edited(d):
    """04-touch/base.aseprite changed since touch.py last exported base.png from it (04-touch/touch.json)."""
    ase, rec = Path(d) / "04-touch" / "base.aseprite", Path(d) / "04-touch" / "touch.json"
    if not (ase.exists() and rec.exists()):
        return False
    return sha256(ase) != json.loads(rec.read_text(encoding="utf-8")).get("aseprite")
