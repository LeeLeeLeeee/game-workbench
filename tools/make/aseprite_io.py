"""Fixed Aseprite build/export operations, through Workbench when its file bridge is alive.

python3 tools/make/aseprite_io.py check <asset_dir> first checks the Python packages every step tool needs (Pillow,
numpy: tools/make/requirements.txt), then performs a real PNG -> Aseprite -> PNG round trip.
No shell, arbitrary command, or agent-supplied Lua crosses the bridge.
"""
import argparse
import importlib.util
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

try:
    import numpy as np
    from PIL import Image
except ImportError:  # check() names what is missing in Korean; nothing else here runs without them
    np = Image = None

HERE = Path(__file__).resolve().parent
sys.path.append(str(HERE.parent))

from _common.aseprite_runner import AsepriteExecSpec, BridgeJob, bridge_host as host, find_binary, run_aseprite

TIMEOUT = 125
PACKAGES = (("numpy", "numpy"), ("PIL", "Pillow"))     # (import name, pip name)


class AsepriteError(OSError):
    """A save or export failed twice."""


def retry_aseprite(operation, *args):
    try:
        return operation(*args)
    except (OSError, subprocess.SubprocessError):
        try:
            return operation(*args)
        except (OSError, subprocess.SubprocessError) as error:
            raise AsepriteError(str(error)) from error


def missing_packages():
    """pip names of the packages the step tools import that this python3 cannot find."""
    return [pip for module, pip in PACKAGES if importlib.util.find_spec(module) is None]


def binary():
    found = find_binary()
    if found:
        return found
    for path in (Path("/opt/homebrew/bin/aseprite"), Path("/usr/local/bin/aseprite"),
                 Path.home() / "Applications/Aseprite.app/Contents/MacOS/aseprite",
                 Path("/Applications/Aseprite.app/Contents/MacOS/aseprite")):
        if path.is_file() and os.access(path, os.X_OK):
            return str(path)
    return None


def available(file):
    return host(file) is not None or binary() is not None


def run(args):
    timeout = 120
    aseprite = binary()
    if not aseprite:
        raise OSError("Aseprite가 없습니다. Workbench와 Aseprite 설치를 확인하세요.")
    try:
        result = run_aseprite(AsepriteExecSpec([aseprite, *args], timeout=timeout)).process
    except subprocess.TimeoutExpired as e:
        raise OSError(f"Aseprite 실행 시간 초과 ({timeout}초): {e.stderr or ''}") from e
    if result.returncode == 0:
        return
    abort = result.returncode in (-6, 134)
    hint = (" macOS 앱 초기화가 차단됐을 수 있습니다. Workbench를 켠 뒤 같은 저장 단계를 재시도하세요."
            if abort else "")
    raise OSError(f"Aseprite exit={result.returncode}.{hint}\nstdout: {result.stdout[-8000:]}\nstderr: {result.stderr[-8000:]}")


def request(file, operation, fill, timeout=TIMEOUT, label="Aseprite"):
    """One job for the Workbench app beside `file`; None when no app listens. `label` names it in errors."""
    bridge = BridgeJob(file, operation, fill, label)
    return run_aseprite(AsepriteExecSpec(timeout=timeout, bridge=bridge)).job


def copy_atomic(source, target):
    target = Path(target)
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=target.parent, suffix=target.suffix, delete=False) as f:
        temp = Path(f.name)
    try:
        shutil.copyfile(source, temp)
        temp.replace(target)
    finally:
        temp.unlink(missing_ok=True)


def build_layers(file, canvas, colors, layers):
    def fill(job):
        names = []
        for i, (name, png) in enumerate(layers):
            shutil.copyfile(png, job / f"layer-{i}.png")
            names.append(name)
        return {"canvas": list(canvas), "palette": colors, "layers": names}
    remote = request(file, "build", fill)
    if remote:
        copy_atomic(remote / "output.aseprite", file)
        return
    # Save to a temporary file first: a failed launch must not destroy a hand-edited .aseprite.
    with tempfile.TemporaryDirectory() as tmp:
        output, job = Path(tmp) / "output.aseprite", Path(tmp) / "in.json"
        job.write_text(json.dumps({"file": str(output), "canvas": list(canvas), "palette": colors,
                                   "layers": [{"name": name, "png": str(Path(png).resolve())} for name, png in layers]}))
        run(["-b", "--script-param", f"in={job}", "--script", str(HERE / "parts.lua")])
        copy_atomic(output, file)


def build(file, image, colors):
    with tempfile.TemporaryDirectory() as tmp:
        png = Path(tmp) / "base.png"
        Image.fromarray(image).save(png)
        build_layers(file, [image.shape[1], image.shape[0]], colors, [("base", png)])


def export(file):
    def fill(job):
        shutil.copyfile(file, job / "source.aseprite")
        return {}
    remote = request(file, "export", fill)
    if remote:
        image = np.array(Image.open(remote / "output.png").convert("RGBA"))
    else:
        with tempfile.TemporaryDirectory() as tmp:
            flat = Path(tmp) / "output.png"
            run(["-b", str(Path(file).resolve()), "--save-as", str(flat)])
            image = np.array(Image.open(flat).convert("RGBA"))
    image[image[..., 3] == 0] = 0
    return image


def build_animation(file, frames, colors, durations):
    """Fixed animation operation; the same script is used locally and through Workbench."""
    canvas = list(Image.open(frames[0]).size)
    def fill(job):
        for i, frame in enumerate(frames):
            shutil.copyfile(frame, job / f"frame-{i}.png")
        return {"canvas": canvas, "palette": colors, "durations": durations}
    remote = request(file, "animation", fill)
    if remote:
        copy_atomic(remote / "output.aseprite", file)
        return
    with tempfile.TemporaryDirectory() as tmp:
        output, job = Path(tmp) / "output.aseprite", Path(tmp) / "in.json"
        job.write_text(json.dumps({"file": str(output), "canvas": canvas, "palette": colors,
            "frames": [{"png": str(Path(p).resolve()), "duration": ms} for p, ms in zip(frames, durations)]}))
        run(["-b", "--script-param", f"in={job}", "--script", str(HERE / "parts.lua")])
        copy_atomic(output, file)


def patch_frames(source, output, canvas, count, frames, expected=None):
    """Apply one-based {frame: (png, ms)} to a copy. None keeps the draft pixels or time."""
    expected = expected or {}
    if (not frames or set(expected) - frames.keys() or
            any(type(n) is not int or not 1 <= n <= count
                or (ms is not None and (type(ms) is not int or not 20 <= ms <= 60000))
                or (png is None and (ms is None or n in expected))
                for n, (png, ms) in frames.items())):
        raise ValueError("바꿀 프레임 번호와 시간(20~60000ms)을 확인하세요.")

    def fill(job):
        shutil.copyfile(source, job / "source.aseprite")
        entries = []
        for n, (png, ms) in frames.items():
            entry = {"frame": n, "pixels": png is not None}
            if ms is not None:
                entry["duration"] = ms
            if png is not None:
                shutil.copyfile(png, job / f"frame-{n}.png")
            if n in expected:
                shutil.copyfile(expected[n], job / f"expected-{n}.png")
                entry["expected"] = True
            entries.append(entry)
        return {"canvas": list(canvas), "count": count, "frames": entries}

    def install(folder):
        conflict = folder / "conflict.json"
        if conflict.is_file():
            n = json.loads(conflict.read_text())["frame"]
            raise ValueError(f"{n}번 컷의 리그 그림을 바꾸면 손수정이 덮입니다. 기존 작업본에서 해당 컷을 직접 손질하세요.")
        copy_atomic(folder / "output.aseprite", output)

    remote = request(source, "patch-frames", fill)
    if remote:
        install(remote)
        return
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)
        entries = []
        for n, (png, ms) in frames.items():
            entry = {"frame": n}
            if ms is not None:
                entry["duration"] = ms
            if png is not None:
                entry["png"] = str(Path(png).resolve())
            if n in expected:
                entry["expected"] = str(Path(expected[n]).resolve())
            entries.append(entry)
        job = {"source": str(Path(source).resolve()), "file": str(folder / "output.aseprite"),
               "conflict": str(folder / "conflict.json"), "canvas": list(canvas), "count": count, "frames": entries}
        params = folder / "in.json"
        params.write_text(json.dumps(job))
        run(["-b", "--script-param", f"in={params}", "--script", str(HERE / "patch_frames.lua")])
        install(folder)


def restore_frames(source, baseline, output, canvas, count, frame):
    """Write a copy of `source` whose one-based `frame` has every image layer's cel from `baseline`. Times stay."""
    if type(frame) is not int or not 1 <= frame <= count:
        raise ValueError("되돌릴 컷 번호를 확인하세요.")

    def fill(job):
        shutil.copyfile(source, job / "source.aseprite")
        shutil.copyfile(baseline, job / "baseline.aseprite")
        return {"canvas": list(canvas), "count": count, "frame": frame}

    def install(folder):
        if (folder / "mismatch.json").is_file():
            raise ValueError("작업본의 캔버스, 프레임 수, 레이어가 수정 전 보존 사본과 다릅니다. 앱에서 이 컷을 다시 요청하세요.")
        copy_atomic(folder / "output.aseprite", output)

    remote = request(source, "restore-frames", fill)
    if remote:
        install(remote)
        return
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)
        job = {"source": str(Path(source).resolve()), "baseline": str(Path(baseline).resolve()),
               "file": str(folder / "output.aseprite"), "mismatch": str(folder / "mismatch.json"),
               "canvas": list(canvas), "count": count, "frame": frame}
        params = folder / "in.json"
        params.write_text(json.dumps(job))
        run(["-b", "--script-param", f"in={params}", "--script", str(HERE / "restore_frames.lua")])
        install(folder)


def build_rig(file, spec):
    """Build body and optional FX cels on separate layers, with frame times and tags."""
    def fill(job):
        frames = []
        for i, frame in enumerate(spec["frames"]):
            shutil.copyfile(frame["body"], job / f"body-{i}.png")
            fx = []
            for j, slot in enumerate(spec["fx"]):
                if slot in frame["fx"]:
                    shutil.copyfile(frame["fx"][slot], job / f"fx-{i}-{j}.png")
                    fx.append(j)
            frames.append({"ms": frame["ms"], "fx": fx})
        return {"canvas": spec["canvas"], "palette": spec["palette"], "fx": spec["fx"],
                "frames": frames, "tags": spec["tags"]}
    remote = request(file, "rig-build", fill)
    if remote:
        copy_atomic(remote / "output.aseprite", file)
        return
    with tempfile.TemporaryDirectory() as tmp:
        output, job = Path(tmp) / "output.aseprite", Path(tmp) / "in.json"
        job.write_text(json.dumps({**spec, "file": str(output)}))
        run(["-b", "--script-param", f"in={job}", "--script", str(HERE / "build.lua")])
        copy_atomic(output, file)


def export_animation(file):
    def fill(job):
        shutil.copyfile(file, job / "source.aseprite")
        return {}
    remote = request(file, "animation-export", fill)
    if remote:
        return Image.open(remote / "output.png").convert("RGBA"), json.loads((remote / "output.json").read_text())
    with tempfile.TemporaryDirectory() as tmp:
        png, data = Path(tmp) / "output.png", Path(tmp) / "output.json"
        run(["-b", str(Path(file).resolve()), "--sheet-type", "horizontal", "--format", "json-array",
             "--sheet", str(png), "--data", str(data)])
        return Image.open(png).convert("RGBA"), json.loads(data.read_text())


def check(asset):
    missing = missing_packages()
    if missing:
        raise OSError(f"파이썬 패키지가 없습니다: {', '.join(missing)}. 제작 도구가 그림을 읽고 쓰는 데 필요합니다. "
                      "터미널에서 python3 -m pip install -r tools/make/requirements.txt 로 설치한 뒤 다시 실행하세요.")
    # Inside the asset folder so sandboxed agents use exactly the same bridge route as production.
    with tempfile.TemporaryDirectory(prefix=".aseprite-check-", dir=asset) as tmp:
        file = Path(tmp) / "probe.aseprite"
        image = np.array([[[23, 47, 89, 255], [0, 0, 0, 0]]], np.uint8)
        route = "workbench" if host(file) else "direct"
        retry_aseprite(build, file, image, ["#172f59"])
        if not np.array_equal(retry_aseprite(export, file), image):
            raise OSError("Aseprite 왕복 검사에서 픽셀이 바뀌었습니다.")
        return {"ok": True, "route": route, "detail": "PNG → Aseprite → PNG 픽셀 일치"}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["check"])
    parser.add_argument("asset", type=Path)
    args = parser.parse_args()
    try:
        print(json.dumps(check(args.asset), ensure_ascii=False))
    except OSError as error:
        print(json.dumps({"ok": False, "error": str(error)}, ensure_ascii=False))
        raise SystemExit(1)
