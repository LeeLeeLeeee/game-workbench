"""Animation request, draft and run bookkeeping."""
import hashlib
import importlib
import json
from datetime import datetime, timezone
from pathlib import Path

import aseprite_io


LIMIT_MINUTES = 15


def digest(file):
    return hashlib.sha256(Path(file).read_bytes()).hexdigest()


def write_json(file, data):
    temp = file.with_suffix(".tmp")
    temp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    temp.replace(file)


def status(folder, state, message):
    write_json(folder / "status.json", {"version": 1, "state": state, "message": message,
               "updatedAt": datetime.now(timezone.utc).isoformat()})


def load(folder):
    folder = folder.resolve()
    spec = json.loads((folder / "request.json").read_text())
    if (folder / "published.json").exists() or (folder / "superseded.json").exists():
        raise ValueError("등록했거나 새 요청으로 대체한 작업입니다. 최신 요청을 사용하세요.")
    if spec.get("version") != 1 or spec.get("id") != folder.name:
        raise ValueError("request.json의 버전·ID가 작업 폴더와 다릅니다.")
    if not 2 <= spec["frameCount"] <= 16 or not spec["source"]["palette"]:
        raise ValueError("프레임 수 또는 팔레트가 잘못됐습니다.")
    return folder, spec


def fresh_draft(folder, restart, hint=""):
    """draft.aseprite is made once: hand edits are never overwritten."""
    draft = folder / "draft.aseprite"
    if draft.exists() and restart:
        # A retry whose pose changes starts a new draft from a new image; the inherited one (and partrig's history of
        # it, which anim_undo would otherwise put back) is kept beside it (2026-11-18).
        n = 1
        while (folder / f"draft-previous-{n}.aseprite").exists():
            n += 1
        draft.replace(folder / f"draft-previous-{n}.aseprite")
        if (folder / ".partrig-anim").exists():
            (folder / ".partrig-anim").replace(folder / f".partrig-anim-previous-{n}")
    if draft.exists():
        raise ValueError(f"draft.aseprite가 이미 있습니다. 손질한 파일을 덮지 않습니다. {hint}"
                         "자세가 바뀌는 수정 요청이면 --restart를 쓰세요.")


def branch(spec, has_rig=False):
    """Which way to make the motion. A two- or four-legged idle moves the registered original's own cells (hold,
    2026-11-21 E1). Any other motion of a character with a part rig is built from that rig (rig, 2026-11-21 golem
    attack: per-frame drawing hid the chest core, changed limb shapes and shimmered). The rest draw new poses (draw).
    The agent may take another way and writes why in plan.md."""
    if spec["motion"] == "idle" and spec.get("body") in ("biped", "quadruped"):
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


def _registration_dir(game, relative):
    if not isinstance(relative, str):
        return None
    parts = relative.split("/")
    if any(part in ("", ".", "..") or any(c in part for c in ("\\", ":", "\0")) for part in parts):
        return None
    path = game
    for part in parts:
        path = path / part
        if path.is_symlink():
            return None
    return path


def made_spec(folder, asset):
    """Find the make paired with a registered asset. Inconsistent v2 links cannot fall back to v1."""
    game = folder.parents[4]
    makers = folder.parents[2]
    settings = _registration_json(game / ".workbench" / "settings.json") or {}
    root = settings.get("characterDir") or "assets/characters"
    configured = asset if root == "." else f"{root}/{asset}"
    destination = _registration_dir(game, configured)
    if destination is None:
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
        if (record.get("version") == 2 and record.get("outputContractVersion") == 1
                and marker and marker.get("version") == 1
                and all(isinstance(value, str) and value for value in ids)
                and ids == [marker.get("sourceId"), marker.get("registrationId")]):
            matched.append(rec.parent)
    if len(matched) == 1:
        return matched[0], _registration_json(matched[0] / "spec.json")
    if marker_path.exists() or marker_path.is_symlink():
        return None, None
    for rec in makers.glob("*/registered.json"):
        v2 = rec.with_name("registered-v2.json")
        if rec.parent.is_symlink() or v2.exists() or v2.is_symlink():
            continue
        record = _registration_json(rec)
        if record and record.get("asset") == asset:
            return rec.parent, _registration_json(rec.parent / "spec.json")
    return None, None


def registered_original(folder, asset):
    """The asset's confirmed picture (<game>/assets/<kind>/<asset>/기준그림.png), None when it has none."""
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
    write_json(folder / "run.json", {"version": 1, "startedAt": datetime.now(timezone.utc).isoformat()})
    aseprite = aseprite_io.check(folder)
    try:
        importlib.import_module("partrig.tools")
    except ImportError as error:
        raise OSError(f"partrig 도구를 불러오지 못해 anim_* 손질을 쓸 수 없습니다: {error}") from error
    has_rig = (folder / "rig" / "rig.json").is_file()
    return {"limitMinutes": LIMIT_MINUTES, "aseprite": aseprite["route"], "partrig": "ok",
            "rig": has_rig, **branch(spec, has_rig)}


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
