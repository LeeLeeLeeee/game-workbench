"""Animation request, draft and run bookkeeping."""
import importlib
import json
import re
import unicodedata
from contextlib import nullcontext
from datetime import datetime, timezone
from pathlib import Path
from shutil import copyfile

import aseprite_io
from _common.animation_scope import anim_lock, target_frames
from _common.files import replace_bytes, sha256_file as digest


LIMIT_MINUTES = 15


def write_json(file, data):
    replace_bytes(file, json.dumps(data, ensure_ascii=False, indent=2).encode("utf-8"))


def verify_attachment_approval(folder, spec):
    """Check the app's attachment record beside (and outside) the agent's working directory."""
    file = folder.with_name(f"{folder.name}.attachments.json")
    working = spec.get("attachments", {})
    if not isinstance(working, dict) or file.is_symlink():
        raise ValueError("앱이 확정한 첨부 기록 형식이 올바르지 않습니다.")
    try:
        approved = json.loads(file.read_bytes())
    except FileNotFoundError:
        if spec.get("attachmentsApproved"):
            raise ValueError("앱이 확정한 첨부 기록을 찾을 수 없습니다.") from None
        if not working.get("userPoses") and (folder / "user-poses.json").exists():
            raise ValueError("request.json에 user-poses.json 첨부 정보가 없습니다.") from None
        return
    if (not isinstance(approved, dict) or approved.get("version") != 1 or approved.get("id") != folder.name
            or not isinstance(approved.get("attachments"), dict)):
        raise ValueError("앱이 확정한 첨부 기록 형식이 올바르지 않습니다.")
    saved = approved["attachments"]
    for key, name in (("userPoses", "user-poses.json"), ("path", "path.json"), ("markup", "표시")):
        if saved.get(key) != working.get(key):
            raise ValueError(f"request.json의 {name} 첨부 정보가 앱에서 확정한 기록과 다릅니다.")


def status(folder, state, message, *, cause=None, resolve_pose_conflict=False, **details):
    try:
        previous = json.loads((folder / "status.json").read_bytes())
    except (OSError, ValueError):
        previous = None
    if isinstance(previous, dict) and previous.get("state") == "failed":
        if previous.get("cause") == "scope":
            return
        if previous.get("cause") == "pose-conflict" and cause != "pose-conflict" and not resolve_pose_conflict:
            return
    record = {"version": 1, "state": state, "message": message,
              "updatedAt": datetime.now(timezone.utc).isoformat(), **details}
    if cause:
        record["cause"] = cause
    write_json(folder / "status.json", record)


def load(folder):
    folder = folder.resolve()
    spec = json.loads((folder / "request.json").read_text())
    if (folder / "published.json").exists() or (folder / "superseded.json").exists():
        raise ValueError("등록했거나 새 요청으로 대체한 작업입니다. 최신 요청을 사용하세요.")
    if spec.get("version") != 1 or spec.get("id") != folder.name:
        raise ValueError("request.json의 버전·ID가 작업 폴더와 다릅니다.")
    if not 2 <= spec["frameCount"] <= 16 or not spec["source"]["palette"]:
        raise ValueError("프레임 수 또는 팔레트가 잘못됐습니다.")
    durations = spec.get("durations")
    if durations is not None and (not isinstance(durations, list) or len(durations) != spec["frameCount"]
                                  or not all(type(ms) is int and 20 <= ms <= 60000 for ms in durations)):
        raise ValueError("기준 동작의 컷별 시간이 요청과 다릅니다.")
    target_frames(spec)
    return folder, spec


def require_draft(folder, restart, hint="", *, rebuild=False):
    draft = folder / "draft.aseprite"
    if not draft.is_file():
        return None
    before = digest(draft)
    if restart:
        record = folder / "result.json"
        if record.is_file() and json.loads(record.read_bytes()).get("asepriteSha256") != before:
            raise UnreviewedSave("저장된 그림에 손질이 있습니다. 앱에서 고친 그림을 확인하세요.")
    elif not rebuild:
        raise ValueError(f"draft.aseprite가 이미 있습니다. 손질한 파일을 덮지 않습니다. {hint}"
                         "자세가 바뀌는 수정 요청이면 --restart를 쓰세요.")
    return before


def install_draft(folder, candidate, before, record, *, archive, publish_rig=nullcontext()):
    """Publish a built draft and its provenance under the same lock used for frame edits."""
    draft = folder / "draft.aseprite"
    history = folder / ".partrig-anim"
    if not candidate.is_file():
        raise ValueError("새 작업본을 만들지 못했습니다.")
    staged_record = candidate.parent / "import.json"
    write_json(staged_record, record)
    with anim_lock(folder), publish_rig:
        if (digest(draft) if draft.is_file() else None) != before:
            raise UnreviewedSave("저장된 그림에 손질이 있습니다. 앱에서 고친 그림을 확인하세요.")
        backup = candidate.parent / "old-draft.aseprite"
        old_history = None
        moved = []
        installed = False
        try:
            if before is not None:
                if archive:
                    n = 1
                    while (folder / f"draft-previous-{n}.aseprite").exists() or (folder / f".partrig-anim-previous-{n}").exists():
                        n += 1
                    backup = folder / f"draft-previous-{n}.aseprite"
                    old_history = folder / f".partrig-anim-previous-{n}"
                copyfile(draft, backup)
                if old_history is not None:
                    entries = [p for p in history.iterdir() if p.name != "lock"]
                    if entries:
                        old_history.mkdir()
                        for path in entries:
                            path.replace(old_history / path.name)
                            moved.append(path.name)
            candidate.replace(draft)
            installed = True
            staged_record.replace(folder / "import.json")
        except OSError:
            if installed:
                if before is not None:
                    backup.replace(draft)
                else:
                    draft.unlink()
            else:
                backup.unlink(missing_ok=True)
            if old_history is not None and old_history.is_dir():
                for name in moved:
                    (old_history / name).replace(history / name)
                old_history.rmdir()
            raise


class UnreviewedSave(ValueError):
    pass


def branch(spec, has_rig=False, has_user_poses=False):
    """Which way to make the motion. A two- or four-legged idle moves the registered original's own cells (hold,
    2026-11-21 E1). Any other motion of a character with a part rig is built from that rig (rig, 2026-11-21 golem
    attack: per-frame drawing hid the chest core, changed limb shapes and shimmered). The rest draw new poses (draw).
    The agent may take another way and writes why in plan.md."""
    if has_user_poses:
        if not has_rig:
            raise ValueError("사용자가 잡은 자세를 쓰려면 부위 리그가 필요합니다.")
        return {"branch": "rig", "why": "사용자가 잡은 자세(user-poses.json)를 부위 리그에 적용합니다."}
    if spec.get("of", spec["motion"]) == "idle" and spec.get("body") in ("biped", "quadruped"):
        return {"branch": "hold", "why": "두 발·네 발 대기: 등록 원본의 부위나 줄을 1~3칸 옮겨 만듭니다(clip.py hold)."}
    if has_rig:
        return {"branch": "rig", "why": "부위 리그가 있어 계획한 자세를 부위로 짓습니다(계획 → 다른 모델이 보기 look → rigplan → rigbuild → 모양 손질)."}
    return {"branch": "draw", "why": "새 자세를 그립니다(자세 → 생성 → 가져오기)."}


def _registration_json(path):
    if path.is_symlink() or not path.is_file():
        return None
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return raw if isinstance(raw, dict) else None


# Record and journal readers mirror app/src/main/assets/registrationState.ts.
def _registration_path(value):
    return isinstance(value, str) and all(
        part not in ("", ".", "..") and not re.search(r"[\\:\x00-\x1f]", part)
        for part in value.split("/")
    )


def _registration_dir(game, relative):
    if not _registration_path(relative):
        return None
    path = game
    for part in relative.split("/"):
        path = path / part
        if path.is_symlink():
            return None
    return path


def _registration_id(value):
    return isinstance(value, str) and re.fullmatch(r"[a-zA-Z0-9-]{1,100}", value) is not None


# The same UTC millisecond format is checked by app/src/main/assets/registrationState.ts.
_REGISTRATION_TIMESTAMP = re.compile(r"(?!0000)[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z")


def _registration_date(value):
    if not isinstance(value, str) or not _REGISTRATION_TIMESTAMP.fullmatch(value):
        return False
    try:
        datetime.strptime(value, "%Y-%m-%dT%H:%M:%S.%fZ")
    except ValueError:
        return False
    return True


def _registration_integer(value):
    return type(value) in (int, float) and 1 <= value <= 2**53 - 1 and int(value) == value


# Keep this path/role policy in sync with app/src/main/assets/registrationState.ts.
def _registration_choice_path(kind, asset, path, role):
    outputs = {
        "character": ("기준그림.png",),
        "material": ("tiles.png", "material.json"),
        "map": ("map.json", "map-preview.png", "map-ground.png"),
        "wall": ("wall.json", "walls.png", "walls-low.png"),
        "tileset": ("tiles.png", "lower.png", "tileset.json", "variants.png"),
        "item": (f"{asset}.png", "item.json"),
        "prop": (f"{asset}.png", "prop.json"),
    }
    if role == "output":
        return path in outputs.get(kind, ()) or (
            kind == "map" and re.fullmatch(r"pictures/[a-z][a-z0-9-]{0,47}\.png", path) is not None)
    if role == "editor":
        editors = {
            "character": ("04-touch/base.aseprite", f"06-parts/{asset}.aseprite"),
            "tileset": ("tiles.aseprite",),
            "item": (f"{asset}.aseprite",),
            "prop": (f"{asset}.aseprite",),
        }
        return path in editors.get(kind, ())
    if kind != "character":
        return False
    pattern = {"part": r"06-parts/parts/[^/]+\.json", "layer": r"06-parts/layers/[^/]+\.png"}.get(role)
    return pattern is not None and re.fullmatch(pattern, path) is not None


def _valid_retained_files(record):
    if "retainedFileHashes" not in record:
        return True
    pairs = record["retainedFileHashes"]
    if not isinstance(pairs, dict):
        return False
    preserved = record.get("preservedLegacyPaths")
    for path, pair in pairs.items():
        file = record["files"].get(path)
        owned = (file and file["state"] == "active"
                 and _registration_choice_path(record["kind"], record.get("asset"), path, file["role"]))
        preserved_map_output = (not file and record["kind"] == "map"
                                and path in ("map.json", "map-preview.png", "map-ground.png")
                                and isinstance(preserved, list) and path in preserved)
        if ((not owned and not preserved_map_output)
                or not isinstance(pair, dict) or pair.keys() != {"maker", "game"}
                or not all(isinstance(h, str) and re.fullmatch(r"[0-9a-f]{64}", h) for h in pair.values())):
            return False
    return True


def _valid_registration(record):
    if (record.get("version") != 2 or record.get("outputContractVersion") != 1
            or type(record.get("outputContractVersion")) is bool
            or record.get("kind") not in ("character", "item", "prop", "material", "tileset", "map", "wall")
            or not _registration_path(record.get("dir"))
            or not all(_registration_id(record.get(key)) for key in ("sourceId", "registrationId", "transactionId"))
            or not all(_registration_date(record.get(key)) for key in ("at", "updatedAt"))
            or not _registration_integer(record.get("revision"))
            or not isinstance(record.get("files"), dict) or not isinstance(record.get("assetJsonFields"), list)):
        return False
    paths = {".workbench-registration", "asset.json"}
    for path, file in record["files"].items():
        key = unicodedata.normalize("NFC", path).lower()
        if (not _registration_path(path) or key in paths or not isinstance(file, dict)
                or not isinstance(file.get("sha256"), str) or not re.fullmatch(r"[0-9a-f]{64}", file["sha256"])
                or file.get("role") not in ("output", "editor", "rig", "part", "layer", "reference")
                or file.get("writer") != "make" or not _registration_path(file.get("source"))
                or file.get("origin") not in ("installed", "adopted") or file.get("state") not in ("active", "referenced")):
            return False
        paths.add(key)
    if not _valid_retained_files(record):
        return False
    fields = set()
    for field in record["assetJsonFields"]:
        if (not isinstance(field, dict) or not _registration_path(field.get("motion"))
                or field.get("field") not in ("frameWidth", "frameHeight", "frameCount")
                or not _registration_integer(field.get("value"))
                or field.get("evidence") not in ("v1 기본 모양 일치", "PNG 크기")):
            return False
        key = (field["motion"], field["field"])
        if key in fields:
            return False
        fields.add(key)
    return True


def _pending_registration(game, maker, destination):
    root = _registration_dir(game, ".workbench/registration")
    if root is None:
        return True
    try:
        if not root.exists():
            return False
        for registration in root.iterdir():
            if not _registration_id(registration.name):
                continue
            if registration.is_symlink():
                return True
            for transaction in registration.iterdir():
                if not _registration_id(transaction.name):
                    continue
                if transaction.is_symlink() or not transaction.is_dir():
                    return True
                journal = transaction / "journal"
                if not journal.exists() and not journal.is_symlink():
                    continue
                raw = _registration_json(journal)
                if not raw or not _registration_path(raw.get("maker")) or not _registration_path(raw.get("dir")):
                    return True
                if raw.get("state") not in ("complete", "restored") and (raw["maker"] == maker or raw["dir"] == destination):
                    return True
    except OSError:
        return True
    return False


def made_spec(folder, asset):
    """Find the make paired with a registered asset. Inconsistent v2 links cannot fall back to v1."""
    game = folder.parents[4]
    makers = folder.parents[2]
    settings = _registration_json(game / ".workbench" / "settings.json") or {}
    root = settings.get("characterDir") or "assets/characters"
    configured = asset if root == "." else f"{root}/{asset}"
    destination = _registration_dir(game, configured)
    if destination is None or _pending_registration(game, None, configured):
        return None, None
    marker_path = destination / ".workbench-registration"
    marker = _registration_json(marker_path)
    matched = []
    for rec in makers.glob("*/registered-v2.json"):
        if rec.parent.is_symlink():
            continue
        record = _registration_json(rec)
        if not record or record.get("asset") != asset or record.get("dir") != configured:
            continue
        ids = [record.get(key) for key in ("sourceId", "registrationId")]
        if (_valid_registration(record) and marker and type(marker.get("version")) in (int, float)
                and marker.get("version") == 1 and ids == [marker.get("sourceId"), marker.get("registrationId")]):
            matched.append(rec.parent)
    if len(matched) == 1 and not _pending_registration(game, matched[0].relative_to(game).as_posix(), configured):
        return matched[0], _registration_json(matched[0] / "spec.json")
    if marker_path.exists() or marker_path.is_symlink():
        return None, None
    for rec in makers.glob("*/registered.json"):
        v2 = rec.with_name("registered-v2.json")
        if rec.parent.is_symlink() or v2.exists() or v2.is_symlink():
            continue
        record = _registration_json(rec)
        if (record and record.get("asset") == asset
                and not _pending_registration(game, rec.parent.relative_to(game).as_posix(), configured)):
            return rec.parent, _registration_json(rec.parent / "spec.json")
    return None, None


def frame_duration(spec, index):
    return spec["durations"][index] if "durations" in spec else spec["durationMs"]


def has_direction_reference(spec):
    direction = spec.get("direction")
    return direction in ("e", "s", "n", "ne", "se") and spec.get("sourceMotion") == f"기준그림-{direction}"


def registered_original(folder, asset, spec=None):
    """Use the approved direction snapshot when the request picked a direction picture."""
    if spec and has_direction_reference(spec):
        return folder / "reference.png"
    return next((folder.parents[4] / "assets").glob(f"*/{asset}/기준그림.png"), None)


def started(folder, spec):
    """When this run began: `clip.py start` writes run.json. Requests from before it count from saving the request,
    which put a failed first run and the user's wait into the 15 minutes (2026-11-20 golem walk: 5 minutes of work
    ended as "15분 한도")."""
    run = folder / "run.json"
    at = json.loads(run.read_text(encoding="utf-8")).get("startedAt") if run.is_file() else spec.get("createdAt")
    return datetime.fromisoformat(at.replace("Z", "+00:00")) if at else None


def elapsed(folder, spec):
    """{minutes, left} of this run's LIMIT_MINUTES, None before it has a start."""
    since = started(folder, spec)
    if since is None:
        return None
    minutes = round((datetime.now(timezone.utc) - since).total_seconds() / 60)
    return {"minutes": minutes, "left": max(0, LIMIT_MINUTES - minutes)}


def start(folder, spec):
    """The run's clock, the branch to take, and what it needs, checked before any work: Aseprite by a real round trip in
    the folder, and the partrig server the anim_* tools come from (it needs the same packages). Raises OSError with the
    fix."""
    from .markup import read_markup_masks

    has_user_poses = (folder / "user-poses.json").is_file()
    if spec.get("attachments", {}).get("userPoses") is not None and not has_user_poses:
        raise ValueError("user-poses.json 요청 사본이 없습니다. 앱에서 다시 요청하세요.")
    selected = target_frames(spec)
    read_markup_masks(folder, spec)
    if selected is not None:
        from .scope import baseline
        baseline(folder, restore=True)
    write_json(folder / "run.json", {"version": 1, "startedAt": datetime.now(timezone.utc).isoformat()})
    aseprite = aseprite_io.check(folder)
    try:
        importlib.import_module("partrig.tools")
    except ImportError as error:
        raise OSError(f"partrig 도구를 불러오지 못해 anim_* 손질을 쓸 수 없습니다: {error}") from error
    has_rig = (folder / "rig" / "rig.json").is_file()
    route = branch(spec, has_rig, has_user_poses) if selected is None or has_user_poses else revision_branch(folder)
    return {"limitMinutes": LIMIT_MINUTES, "aseprite": aseprite["route"], "partrig": "ok",
            "rig": has_rig, **route, **({"targetFrames": sorted(selected)} if selected is not None else {})}


def revision_branch(folder):
    from .scope import BASELINE
    saved = folder / BASELINE
    if (saved / "rig-plan.json").is_file() and (saved / "parts-rig").is_dir():
        return {"branch": "rig", "why": "보존 사본의 부위 리그와 자세 계획을 이어 씁니다(clip.py rigplan · rigbuild)."}
    record = saved / "import.json"
    if not record.is_file():
        record = folder / "import.json"  # older partial requests kept only the inherited import record
    if record.is_file():
        data = json.loads(record.read_text(encoding="utf-8"))
        if isinstance(data, dict) and "hold" in data:
            return {"branch": "hold", "why": "원본 칸을 옮겨 만든 동작입니다. 지정 컷의 부위나 줄 이동을 고칩니다(clip.py hold)."}
    return {"branch": "draw", "why": "지정 컷의 그림을 손질하거나 새 후보를 적용합니다(clip.py import --only · patch-frames)."}


def metrics(folder, spec):
    """How long and how much (2026-11-18): minutes since this run started, image generations (raw-v<n>.png), and the
    partrig anim_* edits from .partrig-anim/log.jsonl."""
    created = started(folder, spec)
    raws = [f for f in folder.glob("raw-v*.png") if f.stem[5:].isdigit()]
    edits = touched = undos = 0
    log = folder / ".partrig-anim" / "log.jsonl"
    for line in (log.read_text(encoding="utf-8").splitlines() if log.is_file() else []):
        try:
            rec = json.loads(line)
        except ValueError:
            continue
        if rec.get("tool") == "anim_undo":
            undos += 1
        elif isinstance(rec.get("changed"), list):
            edits += 1
            touched += sum(int(c.get("px", 0)) for c in rec["changed"] if isinstance(c, dict))
    fitted = None
    record = folder / "import.json"
    if record.is_file():
        fitted = (json.loads(record.read_text(encoding="utf-8")).get("fit") or {}).get("step")
    return {"minutes": round((datetime.now(timezone.utc) - created).total_seconds() / 60) if created else None, "generations": len(raws),
            "edits": edits, "touchedPx": touched, "undos": undos, "importStep": fitted}
