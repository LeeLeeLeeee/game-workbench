"""Shared helpers for the partrig core tests (real Aseprite CLI, tiny fixture rig).

Run: cd tools/partrig && PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s tests -p 'test_core*.py'
"""
import sys

sys.dont_write_bytecode = True

import atexit  # noqa: E402
import contextlib  # noqa: E402
import copy  # noqa: E402
import hashlib  # noqa: E402
import json  # noqa: E402
import os  # noqa: E402
import shutil  # noqa: E402
import subprocess  # noqa: E402
import tempfile  # noqa: E402
import unittest  # noqa: E402
from pathlib import Path  # noqa: E402

TESTS = Path(__file__).resolve().parent
PKG = TESTS.parent
FIX = TESTS / "fixtures" / "core"
if str(PKG) not in sys.path:
    sys.path.insert(0, str(PKG))

from partrig import bridge, tools  # noqa: E402

SPEC = json.loads((FIX / "tiny.json").read_text())
CLEAN = {"fail": 0, "warn": 0, "findings": []}
_BUILT: dict[str, Path] = {}


def md5(p: Path) -> str:
    return hashlib.md5(Path(p).read_bytes()).hexdigest()


def sha(p: Path) -> str:
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def png_size(p: Path) -> tuple[int, int]:
    from PIL import Image
    with Image.open(p) as im:
        return im.size


def run_fixture_lua(script: str, file: Path, **params) -> None:
    extra = [a for k, v in params.items() for a in ("--script-param", f"{k}={v}")]
    subprocess.run(["aseprite", "-b", "--script-param", f"file={file}", *extra, "--script", str(FIX / script)],
                   check=True, capture_output=True, timeout=30)


@contextlib.contextmanager
def checks(result=None):
    """Replace both checks with a fixed report (the checks package is tested on its own)."""
    saved = bridge.all_checks
    bridge.all_checks = lambda *a, **k: copy.deepcopy(result or CLEAN)
    try:
        yield
    finally:
        bridge.all_checks = saved


class Rig:
    """One PARTRIG_ROOT with the tiny character, driven through tools.call."""

    def __init__(self, root: Path, char: str = "tiny"):
        self.root, self.char = root, char

    @property
    def dir(self) -> Path:
        return self.root / self.char

    @property
    def file(self) -> Path:
        return self.dir / f"{self.char}.aseprite"

    def call(self, tool: str, **args) -> dict:
        env, self.images = tools.call(tool, {"char": self.char, **args})
        return env

    def ok(self, tool: str, **args) -> dict:
        env = self.call(tool, **args)
        if not env["ok"]:
            raise AssertionError(f"{tool} failed: {json.dumps(env['error'])[:600]}")
        return env

    def head_sha(self) -> str:
        st = self.ok("cand_status")
        if st["head"]:
            return next(i["sha256"] for i in st["items"] if i["id"] == st["head"])
        return sha(self.file)

    def edit(self, tool: str, **args) -> dict:
        return self.ok(tool, base_sha256=self.head_sha(), **args)

    def try_edit(self, tool: str, **args) -> dict:
        return self.call(tool, base_sha256=self.head_sha(), **args)

    def rig(self, target: str = "original") -> dict:
        return self.ok("rig_read", target=target, inline=True)["rig"]

    def accept(self, request: str = "test") -> dict:
        st = self.ok("cand_status")
        with checks():
            return self.ok("accept", candidate=st["head"], base_sha256=sha(self.file), request=request,
                           review={"by": "user", "verdict": "not_worse", "note": "test"})

    def log(self) -> list[dict]:
        p = self.dir / "edits" / "log.jsonl"
        return [json.loads(x) for x in p.read_text().splitlines()] if p.exists() else []


def build(stage: str, root: Path) -> Rig:
    """stage 'new' = rig_new only; 'placed' = variants drawn, parts placed and accepted."""
    r = Rig(root)
    with checks():
        r.ok("rig_new", **SPEC["rig_new"])
        if stage == "new":
            return r
        for v in SPEC["variants"]:
            r.edit("variant_new", **v)
        for p in SPEC["placements"]:
            p = dict(p)
            r.edit(p.pop("tool"), **p)
    r.accept("fixture")
    return r


class CoreCase(unittest.TestCase):
    """Each test gets its own copy of a prebuilt PARTRIG_ROOT."""

    stage = "placed"

    @classmethod
    def setUpClass(cls):
        cls._saved_env = {k: os.environ.get(k) for k in ("PARTRIG_CHECKS", "PARTRIG_ROOT")}
        os.environ.setdefault("PYTHONDONTWRITEBYTECODE", "1")
        os.environ["PARTRIG_CHECKS"] = "off"  # core tests do not depend on the checks package
        if cls.stage not in _BUILT:
            base = Path(tempfile.mkdtemp(prefix=f"partrig-{cls.stage}-"))
            os.environ["PARTRIG_ROOT"] = str(base)
            build(cls.stage, base)
            _BUILT[cls.stage] = base

    @classmethod
    def tearDownClass(cls):
        for k, v in cls._saved_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="partrig-test-"))
        self.root = self.tmp / "root"
        shutil.copytree(_BUILT[self.stage], self.root, symlinks=True)
        self._env = os.environ.get("PARTRIG_ROOT")
        os.environ["PARTRIG_ROOT"] = str(self.root)
        self.r = Rig(self.root)

    def tearDown(self):
        if self._env is not None:
            os.environ["PARTRIG_ROOT"] = self._env
        shutil.rmtree(self.tmp, ignore_errors=True)

    def assertError(self, env: dict, code: str):
        self.assertFalse(env["ok"], f"expected {code}, got ok")
        self.assertEqual(env["error"]["code"], code, json.dumps(env["error"])[:600])
        return env["error"]

    def cand_dirs(self) -> list[str]:
        d = self.r.dir / "cand"
        return sorted(p.name for p in d.iterdir() if p.is_dir()) if d.exists() else []


@atexit.register
def _cleanup():
    for p in _BUILT.values():
        shutil.rmtree(p, ignore_errors=True)
