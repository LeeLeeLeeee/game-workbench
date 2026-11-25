"""PARTRIG_ROOT sandbox, per-character paths, lock, edit log and candidate chain (spec 5-1, 5-5, 5-6).

NOTICE: resolving a path fully before checking it stays inside the root follows
MalloyTheDev/aseprite-mcp (MIT), src/aseprite_mcp/core/config.py. See tools/partrig/NOTICE.
"""
from __future__ import annotations

import contextlib
import fcntl
import hashlib
import json
import os
import re
import shutil
from contextvars import ContextVar
from datetime import datetime
from pathlib import Path

from .errors import ToolError, bad_args, not_found

NAME_RE = re.compile(r"^[a-z][a-z0-9_]{0,31}$")
CAND_RE = re.compile(r"^c\d{4,}$")
_root_override: ContextVar[Path | None] = ContextVar("partrig_root", default=None)


def now_iso() -> str:
    return datetime.now().astimezone().isoformat(timespec="seconds")


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 16), b""):
            h.update(chunk)
    return h.hexdigest()


def read_json(path: Path, default=None):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return default


def pretty(x, width: int = 100, pad: str = "") -> str:
    """JSON with nesting broken into lines only where a value does not fit in `width`."""
    flat = json.dumps(x, ensure_ascii=False, separators=(", ", ": "))
    if len(flat) + len(pad) <= width or not isinstance(x, (dict, list)) or not x:
        return flat
    inner = pad + " "
    if isinstance(x, dict):
        items = [f"{inner}{json.dumps(k, ensure_ascii=False)}: {pretty(v, width, inner)}" for k, v in x.items()]
        return "{\n" + ",\n".join(items) + "\n" + pad + "}"
    return "[\n" + ",\n".join(inner + pretty(v, width, inner) for v in x) + "\n" + pad + "]"


def write_json(path: Path, data, indent: int | None = 1) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(pretty(data) if indent else json.dumps(data, ensure_ascii=False, separators=(",", ":")))
        f.write("\n")
    os.replace(tmp, path)


def root() -> Path:
    raw = _root_override.get() or os.environ.get("PARTRIG_ROOT")
    if not raw:
        raise ToolError("E_ARGS", "PARTRIG_ROOT is not set", {"field": "PARTRIG_ROOT", "reason": "unset"})
    p = Path(raw).resolve()
    if not p.is_dir():
        raise ToolError("E_ARGS", "PARTRIG_ROOT is not a directory", {"field": "PARTRIG_ROOT", "reason": "missing"})
    return p


@contextlib.contextmanager
def using_root(path: Path | None):
    """Select the root for one in-process call, including its nested lookups."""
    if path is None:
        yield
        return
    token = _root_override.set(path)
    try:
        yield
    finally:
        _root_override.reset(token)


def char_folders(base: Path) -> dict[str, list[Path]]:
    """Character name -> folders directly under PARTRIG_ROOT that hold <name>.aseprite."""
    out: dict[str, list[Path]] = {}
    for d in sorted(base.iterdir()):
        real = Path(os.path.realpath(d))
        if d.is_dir() and base in real.parents:
            for f in sorted(d.glob("*.aseprite")):
                if NAME_RE.match(f.stem):
                    out.setdefault(f.stem, []).append(d)
    return out


def safe_path(base: Path, path: Path) -> Path:
    """path itself, once its fully resolved form is known to stay inside base (PARTRIG_ROOT)."""
    real = Path(os.path.realpath(path))
    if real != base and base not in real.parents:
        raise bad_args("char", "path escapes PARTRIG_ROOT")
    return path


class Char:
    """Paths of one character under PARTRIG_ROOT. Every path is checked to stay inside the root.

    The character folder is <root>/<name>/ (spec 5-1) or any one folder directly under the root
    that holds <name>.aseprite (e.g. art/, like examples/sprite-lab/art/knight.aseprite).
    `folder` names the folder for a new character (rig_new); the default is <name>.
    """

    def __init__(self, name: str, must_exist: bool = True, folder: str | None = None):
        if not isinstance(name, str) or not NAME_RE.match(name):
            raise bad_args("char", "must match ^[a-z][a-z0-9_]{0,31}$")
        self.root = root()
        self.name = name
        found = char_folders(self.root)
        dirs = found.get(name, [])
        if self.root / name in dirs:
            dirs = [self.root / name]
        if len(dirs) > 1:
            raise bad_args("char", f"{name}.aseprite is in more than one folder: "
                                   + ", ".join(self.rel(d) for d in dirs))
        self.dir = self.safe(dirs[0] if dirs else self.root / (folder or name))
        if must_exist and not dirs:
            raise not_found("char", name, found)
        # cand/, edits/ and build/ carry no character name, so a folder holds one character
        others = [n for n, ds in found.items() if n != name and self.dir in ds]
        if others:
            raise bad_args("char", f"{self.rel(self.dir)} also holds {', '.join(o + '.aseprite' for o in others)}; "
                                   "one character per folder (cand/, edits/ and build/ would be shared)")

    def safe(self, path: Path) -> Path:
        return safe_path(self.root, path)

    def p(self, *parts: str) -> Path:
        return self.safe(self.dir.joinpath(*parts))

    def rel(self, path: Path) -> str:
        return Path(os.path.relpath(path, self.root)).as_posix()

    @property
    def file(self) -> Path:
        return self.p(f"{self.name}.aseprite")

    @property
    def colors(self) -> Path:
        return self.p(f"{self.name}.colors.json")

    @property
    def log_path(self) -> Path:
        return self.p("edits", "log.jsonl")

    @contextlib.contextmanager
    def lock(self):
        self.dir.mkdir(parents=True, exist_ok=True)
        with open(self.p(".partrig.lock"), "a+") as f:
            fcntl.flock(f, fcntl.LOCK_EX)
            try:
                yield
            finally:
                fcntl.flock(f, fcntl.LOCK_UN)

    # --- edit log -------------------------------------------------------
    def log(self, event: str, **fields) -> int:
        path = self.log_path
        path.parent.mkdir(parents=True, exist_ok=True)
        rec = {"v": 1, "ts": now_iso(), "event": event, "char": self.name, **fields}
        with open(path, "a", encoding="utf-8") as f:
            f.write(json.dumps(rec, ensure_ascii=False, separators=(",", ":")) + "\n")
        with open(path, encoding="utf-8") as f:
            return sum(1 for _ in f)

    def log_events(self) -> list[dict]:
        try:
            with open(self.log_path, encoding="utf-8") as f:
                return [json.loads(line) for line in f if line.strip()]
        except FileNotFoundError:
            return []

    # --- candidate chain -------------------------------------------------
    def chain(self) -> dict:
        c = read_json(self.p("cand", "chain.json"))
        return c or {"root_sha256": None, "head": None, "items": [], "next": 1}

    def save_chain(self, c: dict) -> None:
        write_json(self.p("cand", "chain.json"), c)

    def cand_dir(self, cid: str) -> Path:
        return self.p("cand", cid)


class Target:
    """The file a read or edit works on: the original or one candidate."""

    def __init__(self, char: Char, cid: str | None):
        self.char = char
        self.id = cid or "original"
        if cid is None:
            self.file = char.file
            self.colors = char.colors
            self.out = char.p("build")
            self.rig_path = char.p("build", f"{char.name}.rig.json")
        else:
            d = char.cand_dir(cid)
            self.file = char.safe(d / f"{char.name}.aseprite")
            self.colors = char.safe(d / f"{char.name}.colors.json")
            self.out = d
            self.rig_path = char.safe(d / "rig.json")
        self.frames_dir = char.safe(self.out / "frames")


def resolve_target(char: Char, target: str | None) -> Target:
    target = target or "original"
    if target == "original":
        return Target(char, None)
    chain = char.chain()
    if target == "head":
        if not chain["head"]:
            return Target(char, None)
        target = chain["head"]
    if not CAND_RE.match(target) or target not in chain["items"]:
        raise not_found("candidate", target, ["original", "head", *chain["items"]])
    return Target(char, target)


def copy_into(src: Path, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(src, dst)
