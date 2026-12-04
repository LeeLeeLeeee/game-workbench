"""Run agy's first design in app-owned scratch space, then collect it for 01 review."""
import argparse
from datetime import datetime, timezone
import fcntl
import json
import os
from pathlib import Path
import re
import shutil
import signal
from stat import S_ISREG
import subprocess
from tempfile import TemporaryDirectory
import time
from urllib.parse import unquote

from agy_design_run import FAILURE_FILE, RUN_ID, STEP, collection_failure, enabled_for, launch_time, scoped_run
from request_check import Stop, read_json, verified_sketch
from status import load
from step_state import sha256, write_json_atomic

MODEL = "gemini-4-neon-high"
TIMEOUT = 300
COLLECT_WAIT = 20
SHEET = "sheet-v2.png"
SHEET_RECORD = "sheet-v2.json"
RAW_FILES = ("sheet-agy-v1.jpg", "sheet-agy-v1.raw.png")
SESSION_ID = re.compile(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")
IMAGE_SUFFIXES = {".jpg", ".jpeg", ".png"}
CHANGED = "01 디자인이 멈췄거나 다른 시도로 바뀌었습니다."
TIMED_OUT = "agy 그림을 300초 안에 받지 못했습니다."
OCCUPIED = "01에 같은 이름의 시트나 기록이 있어 agy 그림을 가져오지 않았습니다."


def rgb(code):
    return tuple(bytes.fromhex(code.removeprefix("#")))


def distance2(a, b):
    return sum((x - y) ** 2 for x, y in zip(a, b))


def background_for(spec):
    palette = spec.get("criteria", {}).get("palette", {}).get("colors", [])
    colors = [rgb(code) for code in palette if re.fullmatch(r"#?[a-fA-F0-9]{6}", code)]
    magenta = "#ff00ff"
    if not colors or min(distance2(rgb(magenta), color) for color in colors) > 50**2:
        return magenta
    return max(("#00ff00", "#00ffff"), key=lambda code: min(distance2(rgb(code), color) for color in colors))


def take_region(remaining, seeds, stride):
    region = list(seeds)
    for i in region:
        remaining[i] = 0
    for i in region:
        for j in (i - 1, i + 1, i - stride, i + stride):
            if remaining[j]:
                remaining[j] = 0
                region.append(j)
    return region


def remove_background(source, destination, background="#ff00ff"):
    """Key edge-connected background, large matching holes, and strongly tinted fringe."""
    import numpy as np
    from PIL import Image

    with Image.open(source) as image:
        rgba = np.array(image.convert("RGBA"))
    pixels = rgba[:, :, :3].astype(np.int32)
    height, width, _ = pixels.shape
    if min(height, width) < 3:
        raise Stop("받은 시트가 너무 작습니다.")
    edge = np.concatenate((pixels[0], pixels[-1], pixels[1:-1, 0], pixels[1:-1, -1]))
    key = np.array(rgb(background))
    if np.any(np.sum((edge - key) ** 2, axis=1) > 50**2):
        raise Stop("시트 네 변에 배경색이 아닌 칸이 있습니다.")
    median = np.rint(np.median(edge, axis=0)).astype(np.int32)
    distance_squared = np.sum((pixels - median) ** 2, axis=2)
    close = distance_squared <= 50**2
    if not (close[0].all() and close[-1].all() and close[:, 0].all() and close[:, -1].all()):
        raise Stop("시트 끝에 배경색과 다른 칸이 남았습니다.")

    # A padded row lets horizontal and vertical neighbors share the same four offsets.
    stride = width + 2
    remaining = bytearray(np.pad(close, 1).tobytes())
    edges = [*range(stride + 1, stride + width + 1), *range(height * stride + 1, height * stride + width + 1)]
    edges.extend(y * stride + x for y in range(2, height) for x in (1, width))
    outside = take_region(remaining, edges, stride)
    mask = np.zeros((height + 2, stride), dtype=bool)
    mask.flat[outside] = True
    connected = mask[1:-1, 1:-1]

    hole_candidates = np.pad(~connected & (distance_squared <= 30**2), 1)
    remaining = bytearray(hole_candidates.tobytes())
    holes = np.zeros_like(mask)
    for seed in np.flatnonzero(hole_candidates):
        if not remaining[seed]:
            continue
        region = take_region(remaining, (int(seed),), stride)
        if len(region) >= 64:
            holes.flat[region] = True

    beside = mask[:-2, 1:-1] | mask[2:, 1:-1] | mask[1:-1, :-2] | mask[1:-1, 2:]
    tint = pixels[:, :, key == 255].min(axis=2) - pixels[:, :, key == 0].max(axis=2)
    fringe = beside & ~connected & (tint >= 100) & (distance_squared <= 90**2)
    rgba[connected | holes[1:-1, 1:-1] | fringe, 3] = 0
    opaque = rgba[:, :, 3] > 0
    opaque_count = int(opaque.sum())
    if not opaque_count:
        raise Stop("배경을 지운 뒤 남은 그림이 없습니다.")
    hole_count = int(holes.sum())
    if hole_count * 50 > opaque_count:
        raise Stop(f"구멍으로 지운 {hole_count}칸이 남은 불투명 {opaque_count}칸의 2%를 넘었습니다.")

    transparent = ~np.pad(opaque, 1)
    border = opaque & (transparent[:-2, 1:-1] | transparent[2:, 1:-1] |
                       transparent[1:-1, :-2] | transparent[1:-1, 2:])
    border_count = int(border.sum())
    fringe_count = int(fringe.sum())
    settings = {"key": background, "edgeMedian": median.tolist(), "distance": 50, "connectivity": 4,
                "backgroundPixels": len(outside), "holeDistance": 30, "holePixels": hole_count,
                "holeMinComponentPixels": 64, "fringePixels": fringe_count, "remainingBorderPixels": border_count,
                "fringeDistance": 90, "fringeTint": 100, "size": [width, height]}
    Image.fromarray(rgba).save(destination)
    return settings


def design_state(asset):
    manifest, spec, _, status, decisions = load(asset)
    design = status["steps"].get(STEP)
    if not enabled_for(spec) or not design:
        raise Stop("첫 캐릭터 디자인에서 agy 후보를 선택한 요청만 받을 수 있습니다.")
    if design["attempt"] != 1 or any(
        dec["step"] == STEP and dec["kind"] in ("pick", "redo") and dec["id"] not in design["handled"]
        for dec in decisions
    ):
        raise Stop(CHANGED)
    return manifest, spec, design


def require_running(asset, started_at):
    _, _, design = design_state(asset)
    if design["state"] != "running" or design["startedAt"] != started_at:
        raise Stop(CHANGED)


def generation_inputs(asset, scratch, manifest, spec):
    request = (asset / "requests" / "01-design.md").read_text(encoding="utf-8")
    block = re.search(r"^\x60{3}text\n(.*?)\n\x60{3}$", request, re.M | re.S)
    if not block:
        raise Stop("01 요청의 그림 프롬프트를 찾지 못했습니다.")
    background = background_for(spec)
    prompt = block[1]
    for old, new in (
        ("separated by wide transparent gaps", f"separated by wide solid {background} gaps"),
        ("Truly transparent background", f"A flat, perfectly uniform solid {background} background"),
    ):
        if old not in prompt:
            raise Stop("01 요청에서 단색으로 바꿀 배경 문구를 찾지 못했습니다.")
        prompt = prompt.replace(old, new, 1)
    prompt += f"\nDo not use {background} or similar colors on the character."
    inputs = [asset / "skeleton-ref.png", verified_sketch(asset, manifest, spec)]
    if spec.get("styleRef"):
        inputs.append(asset / "style-ref.png")
    refs = []
    for path in filter(None, inputs):
        if path.is_symlink() or not path.is_file():
            raise Stop(f"저장한 참조 그림이 없습니다. {path.name}")
        copied = scratch / path.name
        shutil.copyfile(path, copied)
        refs.append({"path": str(path), "sha256": sha256(copied)})
    return prompt, background, refs


def mentioned_artifact(text, files):
    decoded = unquote(text)
    matches = [path for path in files if re.search(re.escape(str(path)) + r"(?![\w./-])", decoded)]
    return matches[0] if len(matches) == 1 else None


def reported_artifact(events, brain, launched, exited):
    sessions = set()
    response = ""
    command = ""
    for line in events.read_text(encoding="utf-8", errors="replace").splitlines():
        try:
            event = json.loads(line)
        except ValueError:
            continue  # agy may still be writing the last line
        if event.get("event") == "init":
            sessions.add(event.get("conversation_id"))
        step = event.get("step_update") or {}
        subagents = (step.get("subagent_info") or {}).get("subagents") or []
        sessions.update(agent.get("conversation_id") for agent in subagents if agent.get("type_name") == "image-generator")
        if step.get("tool_name") == "run_command":
            parameters = (step.get("tool_info") or {}).get("parameters") or {}
            if parameters.get("CommandLine"):
                command = parameters["CommandLine"]
        if event.get("event") == "result":
            result = event.get("result") or {}
            if result.get("status") != "SUCCESS":
                raise Stop("agy 그림 작업이 실패했습니다. 실행 파일과 로그인 상태를 확인하세요.")
            response = result.get("response") or ""
    files = {}
    for sid in sessions:
        if not isinstance(sid, str) or not SESSION_ID.fullmatch(sid):
            continue
        folder = brain / sid
        if folder.is_symlink():
            continue
        for path in folder.glob("*"):
            if path.suffix.lower() not in IMAGE_SUFFIXES:
                continue
            try:
                info = path.lstat()
            except FileNotFoundError:
                continue
            if S_ISREG(info.st_mode) and info.st_mtime >= launched:
                files[path] = info.st_mtime_ns

    source = mentioned_artifact(response, files)
    if source is not None:
        return source, False
    if not exited or not files:
        return None, False

    source = mentioned_artifact(command, files)
    if source is None:
        latest = max(files.values())
        newest = [path for path, written in files.items() if written == latest]
        if len(newest) != 1:
            return None, True
        source = newest[0]
    if time.time_ns() - files[source] < 5_000_000_000:
        return None, False
    return source, False


def generate(executable, asset, scratch, started_at, prompt, refs, deadline):
    references = "\n".join(str(scratch / Path(ref["path"]).name) for ref in refs)
    instruction = (
        "Call the image-generator subagent exactly once, passing the IMAGE PROMPT verbatim and attaching these "
        "reference images in this order. Wait for the subagent's final result, then reply with only the absolute "
        "path to the final image on one line. Leave the artifact in its original location. Make no other edits.\n\n"
        f"REFERENCES\n{references}\n\nIMAGE PROMPT\n{prompt}"
    )
    brain = (Path.home() / ".gemini" / "antigravity-cli" / "brain").resolve()
    events = scratch / "events.ndjson"
    launched = time.time()
    with events.open("x", encoding="utf-8") as output, (scratch / "stderr.txt").open("x", encoding="utf-8") as errors:
        remaining = max(1, int(deadline - time.monotonic()))
        child = subprocess.Popen(
            [executable, "--mode", "accept-edits", "--print-timeout", f"{remaining}s", "--output-format",
             "stream-json", "--model", MODEL, "-p", instruction],
            cwd=scratch, stdin=subprocess.DEVNULL, stdout=output, stderr=errors,
        )
        try:
            ambiguous = False
            while time.monotonic() < deadline:
                require_running(asset, started_at)
                code = child.poll()
                if code not in (None, 0):
                    raise Stop("agy를 실행하지 못했거나 그림 작업이 실패했습니다. 실행 파일과 로그인 상태를 확인하세요.")
                source, ambiguous = reported_artifact(events, brain, launched, code == 0)
                if source is not None:
                    return source
                time.sleep(1)
            raise Stop("agy가 여러 시트를 만들었지만 어느 것이 최종인지 확인하지 못했습니다." if ambiguous else TIMED_OUT)
        finally:
            if child.poll() is None:
                child.terminate()
                try:
                    child.wait(timeout=2)
                except subprocess.TimeoutExpired:
                    child.kill()
                    child.wait()


def run(asset, run_id):
    deadline = time.monotonic() + TIMEOUT
    expires_at = time.time() + TIMEOUT
    executable = os.environ.get("WB_AGY_DESIGN_EXECUTABLE")
    app_started = os.environ.get("WB_AGY_DESIGN_STARTED_AT")
    if not executable or not app_started or not Path(executable).is_absolute() or os.environ.get("WB_AGENT_SCOPE"):
        raise Stop("agy 그림은 Workbench 앱이 실행합니다.")
    root = asset / ".agy-design"
    root.mkdir(mode=0o700, exist_ok=True)
    if root.is_symlink():
        raise Stop("agy 임시 폴더를 사용할 수 없습니다.")
    scratch = root / run_id
    scratch.mkdir(mode=0o700)
    write_json_atomic(scratch / "deadline.json", {"version": 1, "expiresAt": expires_at})
    started_at = None
    try:
        manifest, spec, design = design_state(asset)
        prompt, background, refs = generation_inputs(asset, scratch, manifest, spec)
        while time.monotonic() < deadline:
            _, _, design = design_state(asset)
            if design["state"] == "running" and design["startedAt"] and design["startedAt"] >= app_started:
                started_at = design["startedAt"]
                break
            if design["state"] != "pending":
                raise Stop(CHANGED)
            time.sleep(0.25)
        if not started_at:
            raise Stop(TIMED_OUT)
        source = generate(executable, asset, scratch, started_at, prompt, refs, deadline)
        suffix = ".raw.png" if source.suffix.lower() == ".png" else ".jpg"
        raw = scratch / f"raw{suffix}"
        shutil.copyfile(source, raw)
        sheet = scratch / "sheet.png"
        settings = remove_background(raw, sheet, background)
        write_json_atomic(scratch / "sheet.json", {
            "tool": f"agy {MODEL}", "image": SHEET, "prompt": prompt,
            "agyRunId": run_id, "startedAt": started_at, "imageSha256": sha256(sheet),
            "references": [ref["path"] for ref in refs],
            "referenceSha256": [ref["sha256"] for ref in refs],
            "raw": f"sheet-agy-v1{suffix}", "rawSha256": sha256(raw),
            "backgroundRemoval": settings, "at": datetime.now(timezone.utc).isoformat(),
        })
        require_running(asset, started_at)
        if time.monotonic() >= deadline:
            raise Stop(TIMED_OUT)
        result = {"ok": True, "attempt": 1, "startedAt": started_at, "suffix": suffix}
    except (Stop, OSError, ValueError, ImportError) as error:
        result = {"ok": False, "reason": str(error), "attempt": 1, "startedAt": started_at}
    write_json_atomic(scratch / "result.json", {"version": 1, **result})
    return result


def regular_file(path):
    return not path.is_symlink() and path.is_file()


def verify_published(stage, run_id, started_at):
    record = stage / SHEET_RECORD
    image = stage / SHEET
    if not regular_file(record) or not regular_file(image):
        raise Stop(OCCUPIED)
    metadata = json.loads(record.read_text(encoding="utf-8"))
    if not isinstance(metadata, dict) or metadata.get("agyRunId") != run_id or metadata.get("startedAt") != started_at:
        raise Stop(OCCUPIED)
    raw_name = metadata.get("raw")
    if raw_name not in RAW_FILES:
        raise Stop(OCCUPIED)
    raw = stage / raw_name
    if not regular_file(raw) or sha256(raw) != metadata.get("rawSha256") or sha256(image) != metadata.get("imageSha256"):
        raise Stop(OCCUPIED)
    return {"ok": True, "sheet": f"{STEP}/{SHEET}"}


def require_current_stage(asset, stage, fd, started_at):
    require_running(asset, started_at)
    if not os.path.samestat(stage.lstat(), os.fstat(fd)):
        raise Stop(CHANGED)


def publish(asset, scratch, run_id, started_at):
    stage = asset / STEP
    require_running(asset, started_at)
    stage.mkdir(exist_ok=True)
    fd = os.open(stage, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    renamed = {}
    try:
        # Serialize collectors and keep a handle for rollback if a redo moves the step.
        fcntl.flock(fd, fcntl.LOCK_EX)
        require_current_stage(asset, stage, fd, started_at)
        if scratch.resolve() != scratch:
            raise Stop("agy 임시 폴더를 사용할 수 없습니다.")
        if not os.path.lexists(stage / SHEET):
            result_file = scratch / "result.json"
            if not regular_file(result_file):
                raise Stop("agy 임시 기록을 사용할 수 없습니다.")
            result = read_json(result_file)
            if result.get("attempt") != 1 or result.get("startedAt") not in (started_at, None):
                raise Stop(CHANGED)
            if not result.get("ok"):
                return {"ok": False, "reason": result["reason"]}
            if result.get("startedAt") != started_at:
                raise Stop(CHANGED)
            suffix = result.get("suffix")
            raw_name = f"sheet-agy-v1{suffix}"
            if raw_name not in RAW_FILES:
                raise Stop("agy 원본의 파일 형식을 확인하지 못했습니다.")
            if any(os.path.lexists(stage / name) for name in RAW_FILES if name != raw_name):
                raise Stop(OCCUPIED)
            # Show the sheet only after both companions exist. A retry can reuse
            # companions left by a hard stop, but only if they match byte for byte.
            files = {raw_name: f"raw{suffix}", SHEET_RECORD: "sheet.json", SHEET: "sheet.png"}
            with TemporaryDirectory(dir=scratch) as copies:
                staged = {}
                for name, source_name in files.items():
                    source = scratch / source_name
                    if not regular_file(source):
                        raise Stop("agy 임시 그림이나 기록을 읽지 못했습니다.")
                    target = stage / name
                    if os.path.lexists(target):
                        if name == SHEET or not regular_file(target) or sha256(target) != sha256(source):
                            raise Stop(OCCUPIED)
                        continue
                    staged[name] = Path(copies) / name
                    shutil.copyfile(source, staged[name])
                for name, temporary in staged.items():
                    require_current_stage(asset, stage, fd, started_at)
                    if os.path.lexists(stage / name):
                        raise Stop(OCCUPIED)
                    renamed[name] = temporary.stat()
                    os.rename(temporary, name, dst_dir_fd=fd)
        response = verify_published(stage, run_id, started_at)
        require_current_stage(asset, stage, fd, started_at)
    except BaseException:
        for name, identity in reversed(renamed.items()):
            try:
                if os.path.samestat(identity, os.stat(name, dir_fd=fd, follow_symlinks=False)):
                    os.unlink(name, dir_fd=fd)
            except FileNotFoundError:
                pass
        raise
    else:
        try:
            shutil.rmtree(scratch)
        except FileNotFoundError:
            pass
        return response
    finally:
        os.close(fd)


def collect(asset, wait):
    run_id = scoped_run(asset)
    if run_id == "unavailable":
        raise Stop("앱 설정에서 agy 실행 파일을 찾지 못했습니다.")
    if run_id == "python-unavailable":
        raise Stop("agy 그림의 배경을 지울 Python을 찾지 못했습니다. Python 3에 NumPy와 Pillow가 필요합니다.")
    if not run_id:
        raise Stop("이 실행에 연결된 agy 그림 작업이 없습니다.")
    _, _, design = design_state(asset)
    started_at = design["startedAt"]
    launch = launch_time(run_id)
    if design["state"] != "running" or not started_at or datetime.fromisoformat(started_at.replace("Z", "+00:00")) < launch:
        raise Stop(CHANGED)
    scratch = asset / ".agy-design" / run_id
    if scratch.resolve() != scratch:
        raise Stop("agy 임시 폴더를 사용할 수 없습니다.")
    if reason := collection_failure(scratch, started_at):
        return {"ok": False, "reason": reason}
    try:
        response = wait_for_result(asset, scratch, run_id, started_at, launch, wait)
    except (Stop, OSError, ValueError) as error:
        response = {"ok": False, "reason": str(error)}
    if response.get("reason") and scratch.is_dir() and scratch.resolve() == scratch:
        require_running(asset, started_at)
        try:
            write_json_atomic(scratch / FAILURE_FILE, {
                "version": 1, "startedAt": started_at, "reason": response["reason"],
            })
        except FileNotFoundError:
            if scratch.is_dir():
                raise
    return response


def wait_for_result(asset, scratch, run_id, started_at, launch, wait):
    result_file = scratch / "result.json"
    deadline_file = scratch / "deadline.json"
    sheet = asset / STEP / SHEET
    wait_until = time.monotonic() + wait
    # A finished result may still be collected after the agent finishes its own drawing.
    while True:
        require_running(asset, started_at)
        if scratch.resolve() != scratch:
            raise Stop("agy 임시 폴더를 사용할 수 없습니다.")
        if result_file.is_symlink() or deadline_file.is_symlink():
            raise Stop("agy 임시 기록을 사용할 수 없습니다.")
        if os.path.lexists(sheet) or result_file.is_file():
            return publish(asset, scratch, run_id, started_at)
        try:
            expires_at = read_json(deadline_file).get("expiresAt")
            if type(expires_at) not in (int, float):
                raise Stop("agy 시작 시각을 확인하지 못했습니다.")
        except FileNotFoundError:
            # Use the run ID only if a worker has yet to record its start.
            expires_at = launch.timestamp() + TIMEOUT
        time_left = expires_at - time.time()
        if time_left <= 0:
            if os.path.lexists(sheet) or result_file.is_file():
                return publish(asset, scratch, run_id, started_at)
            raise Stop(TIMED_OUT)
        wait_left = wait_until - time.monotonic()
        if wait_left <= 0:
            return {"ok": False, "pending": True}
        time.sleep(min(0.5, time_left, wait_left))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("run", "collect"))
    parser.add_argument("asset", type=Path)
    parser.add_argument("--run")
    parser.add_argument("--wait", type=int, default=COLLECT_WAIT, metavar="SECONDS")
    args = parser.parse_args()
    if args.wait < 0:
        parser.error("--wait must be zero or greater")
    try:
        asset = args.asset.resolve(strict=True)
        if args.action == "run":
            if not args.run or not RUN_ID.fullmatch(args.run):
                raise Stop("앱 실행 ID를 확인하지 못했습니다.")
            result = run(asset, args.run)
        else:
            result = collect(asset, args.wait)
    except (Stop, OSError, ValueError) as error:
        result = {"ok": False, "reason": str(error)}
    print(json.dumps(result, ensure_ascii=False))
    return 0 if result["ok"] or result.get("pending") else 1


if __name__ == "__main__":
    def stopped(_signum, _frame):
        raise Stop("agy 그림 작업을 멈췄습니다.")

    signal.signal(signal.SIGTERM, stopped)
    raise SystemExit(main())
