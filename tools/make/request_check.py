"""Read checks for saved make requests and their frozen inputs."""
import hashlib
import json
import re
from pathlib import Path

from map_height import RULES as HEIGHT_RULES
from step_state import sha256


class Stop(Exception):
    """A reason to do nothing this run, in words for the user."""


class UnsupportedMapVersion(Stop):
    """Keep maps produced by a newer tool intact."""


def registered_root(d):
    game = d.resolve().parents[2]
    settings_path = game / ".workbench/settings.json"
    settings = json.loads(settings_path.read_text(encoding="utf-8")) if settings_path.exists() else {}
    character_dir = settings.get("characterDir") if isinstance(settings, dict) else None
    registered = (game / (character_dir.strip() if isinstance(character_dir, str) and character_dir.strip() else "assets/characters")).resolve()
    registered.relative_to(game)
    return registered


def require_supported_map(d):
    d = Path(d)
    paths = [d / "05-map/placement.json", d / "map.json"]
    if d.parent.name == "make" and d.parent.parent.name == "art":
        try:
            registered = registered_root(d)
            folder = (registered / d.name).resolve()
            folder.relative_to(registered)
            installed = (folder / "map.json").resolve()
            installed.relative_to(folder)
        except (OSError, Stop, ValueError, RuntimeError):
            pass
        else:
            paths.append(installed)
    for path in paths:
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        version = data.get("version") if isinstance(data, dict) else None
        if type(version) in (int, float) and version > HEIGHT_RULES["mapVersion"]:
            raise UnsupportedMapVersion(
                f"지원하지 않는 맵 형식({version}판)입니다. 이 Workbench가 읽을 수 있는 형식보다 새롭습니다. "
                "이 방 형식을 지원하는 최신 Workbench로 업데이트한 뒤 방을 다시 여세요."
            )


def read_json(path):
    obj = json.loads(Path(path).read_text(encoding="utf-8"))
    if obj.get("version") != 1:
        raise Stop(f"{Path(path).name}: 이 도구가 모르는 형식입니다 (version {obj.get('version')}).")
    return obj


def verified_sketch(d, manifest, spec):
    """The app's 01 reference snapshot, or None for a request without a sketch."""
    if "sketchSha256" not in spec and "sketchRefSha256" not in manifest:
        return None
    digest = manifest.get("sketchRefSha256")
    message = "내 그림 첨부가 없거나 내용이 바뀌었습니다. "
    if (Path(d) / "status.json").exists():
        message += "requests/manifest.json의 sketchRefSha256과 일치하는 PNG를 sketch-ref.png로 복원하세요."
    else:
        message += "앱에서 요청을 다시 저장하세요."
    if not isinstance(digest, str) or not re.fullmatch(r"[0-9a-f]{64}", digest) or digest != spec.get("sketchSha256"):
        raise Stop(message)
    path = Path(d) / "sketch-ref.png"
    try:
        if path.is_symlink() or not path.is_file():
            raise Stop(message)
        with path.open("rb") as image:
            limit = 1024 * 1024
            content = image.read(limit + 1)
    except OSError as e:
        raise Stop(message) from e
    if not content or len(content) > limit or hashlib.sha256(content).hexdigest() != digest:
        raise Stop(message)
    return path


def valid_room_doodle_ref(ref):
    if not isinstance(ref, dict):
        return False
    revision, digest = ref.get("revision"), ref.get("sha256")
    return (type(revision) is int and 0 < revision <= 2**53 - 1 and
            isinstance(digest, str) and re.fullmatch(r"[0-9a-f]{64}", digest) is not None)


def valid_room_doodle_revision(base, path, ref):
    try:
        if path.is_symlink() or not path.resolve().is_relative_to(base) or not path.is_file():
            return False
        content = path.read_bytes()
        if hashlib.sha256(content).hexdigest() != ref["sha256"]:
            return False
        doodle = json.loads(content.decode("utf-8"))
        return (isinstance(doodle, dict) and
                type(doodle.get("version")) is int and doodle["version"] == 1 and
                type(doodle.get("revision")) is int and doodle["revision"] == ref["revision"])
    except (OSError, ValueError, RuntimeError):
        return False


def verified_room_doodle(d, manifest):
    """Verify the frozen JSON and PNG without loading the image pipeline."""
    if not isinstance(manifest, dict):
        raise Stop("requests/manifest.json 형식을 확인하세요.")
    if "roomDoodle" not in manifest:
        return None
    attachment = manifest["roomDoodle"]
    message = "낙서 첨부를 읽을 수 없거나 파일 내용이 바뀌었습니다. requests/manifest.json이 가리키는 두 파일을 확인하세요."
    if not valid_room_doodle_ref(attachment):
        raise Stop(message)
    base = Path(d).resolve()
    folder = f"requests/room-doodle/rev-{attachment['revision']}-{attachment['sha256']}"
    drawing, layout = f"{folder}/doodle.json", f"{folder}/layout-ref.png"
    if attachment.get("path") != drawing or not valid_room_doodle_revision(base, base / drawing, attachment):
        raise Stop(message)
    path = base / layout
    try:
        if attachment.get("layoutPath") != layout or path.is_symlink() or not path.resolve().is_relative_to(base) or not path.is_file():
            raise Stop(message)
        if sha256(path) != attachment.get("layoutSha256"):
            raise Stop(message)
    except (OSError, ValueError, RuntimeError) as error:
        raise Stop(message) from error
    return path


def spec_matches(d, spec, manifest):
    if sha256(d / "spec.json") == manifest["specSha256"]:
        return True
    if not (spec.get("kind") == "map" and manifest.get("roomDoodleEditable") is True and (d / "status.json").exists()):
        return False
    saved = d / "requests" / "map-spec.json"
    if not saved.is_file() or sha256(saved) != manifest["specSha256"]:
        return False
    from_request = read_json(saved)
    # Without a pointer change, only the original bytes can satisfy this request.
    previous, current = from_request.get("roomDoodle"), spec.get("roomDoodle")
    if previous == current:
        return False
    # A cleared draft removes the pointer. Its original revision remains on disk.
    ref = current if "roomDoodle" in spec else previous
    if not valid_room_doodle_ref(ref):
        return False
    base = d.resolve()
    if not valid_room_doodle_revision(base, base / f".room-doodle/rev-{ref['revision']}.json", ref):
        return False
    from_request.pop("roomDoodle", None)
    without_draft = {key: value for key, value in spec.items() if key != "roomDoodle"}
    return json.dumps(from_request, sort_keys=True) == json.dumps(without_draft, sort_keys=True)


