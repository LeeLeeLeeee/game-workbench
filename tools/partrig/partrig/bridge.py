"""The only door to the checks side ([B], spec 5-1): tools/partrig/checks and tools/partrig/colour.

Names come from spec 5-1: check_rig.run(rig, frames_dir, phase) and
check_colors.run(rig, colors, frames_dir, phase). As built, they are checks.run and colour.check;
the module paths are tried as fallbacks. Optional keywords (root, colors, rig_path) are passed only
when the function takes them.
If the packages are not there yet, every call raises E_CHECKS_UNAVAILABLE.
"""
from __future__ import annotations

import importlib
import inspect
import os
import re
import sys
from pathlib import Path

from .errors import ToolError

_HERE = str(Path(__file__).resolve().parent.parent)


def _find(candidates: list[tuple[str, str]]):
    if os.environ.get("PARTRIG_CHECKS") == "off":  # test hook; accept still refuses without checks
        raise ToolError("E_CHECKS_UNAVAILABLE", "checks are off (PARTRIG_CHECKS=off)", {"tried": [], "import_errors": []})
    if _HERE not in sys.path:
        sys.path.append(_HERE)
    tried, broken = [], []
    for mod_name, attr in candidates:
        tried.append(f"{mod_name}.{attr}")
        try:
            mod = importlib.import_module(mod_name)
        except ModuleNotFoundError as e:
            if e.name and (mod_name == e.name or mod_name.startswith(e.name + ".")):
                continue
            broken.append(f"{mod_name}: {e}")
            continue
        except Exception as e:  # noqa: BLE001 - a half-written checks package is "not there yet"
            broken.append(f"{mod_name}: {type(e).__name__}: {e}")
            continue
        fn = getattr(mod, attr, None)
        if callable(fn):
            return fn
    raise ToolError("E_CHECKS_UNAVAILABLE", "checks package is not available: none of " + ", ".join(tried),
                    {"tried": tried, "import_errors": broken})


def _rank(check):
    m = re.fullmatch(r"([A-Z]+)(\d+)", check or "")
    return (0 if m.group(1) == "R" else 1, m.group(1), int(m.group(2))) if m else (2, check or "", 0)


def _call(fn, positional: list, extra: dict):
    params = inspect.signature(fn).parameters
    kwargs = {k: v for k, v in extra.items() if k in params}
    if any(p.kind == p.VAR_KEYWORD for p in params.values()):
        kwargs = dict(extra)
    return fn(*positional, **kwargs)


def _report(res) -> dict:
    if isinstance(res, dict) and "findings" in res:
        fs = list(res["findings"])
        out = dict(res)
    else:
        fs = list(res or [])
        out = {}
    out["findings"] = fs
    out["fail"] = sum(f.get("level") == "FAIL" for f in fs)
    out["warn"] = sum(f.get("level") == "WARN" for f in fs)
    return out


def rig_check(rig: dict, frames_dir: Path, phase: str, rig_path: Path, root: Path, colors: dict | None = None) -> dict:
    fn = _find([("checks", "run"), ("checks.rig_check", "run"), ("checks.check_rig", "run")])
    return _report(_call(fn, [rig, frames_dir], {"phase": phase, "rig_path": rig_path, "root": root,
                                                  "colors": colors}))


def color_check(rig: dict, colors: dict, frames_dir: Path, phase: str, rig_path: Path, root: Path) -> dict:
    fn = _find([("colour", "check"), ("colour", "run"), ("colour.color_check", "run"), ("colour.check_colors", "run")])
    return _report(_call(fn, [rig, colors, frames_dir], {"phase": phase, "rig_path": rig_path, "root": root}))


def all_checks(rig, colors, frames_dir, phase, rig_path, root) -> dict:
    """Both checks merged. Missing packages give an empty report flagged 'unavailable'."""
    findings, unavailable, extra = [], [], {}
    for name, run in (("rig_check", lambda: rig_check(rig, frames_dir, phase, rig_path, root, colors)),
                      ("color_check", lambda: color_check(rig, colors or {}, frames_dir, phase, rig_path, root))):
        try:
            r = run()
        except ToolError as e:
            if e.code != "E_CHECKS_UNAVAILABLE":
                raise
            unavailable.append(name)
            continue
        findings += r["findings"]
        if "ramps" in r:
            extra["ramps"] = r["ramps"]
    order = {f["label"]: f["frame"] for f in rig.get("frames", [])}
    findings.sort(key=lambda f: (f.get("level") != "FAIL", _rank(f.get("check")), order.get(f.get("frame"), -1)))
    out = {"fail": sum(f.get("level") == "FAIL" for f in findings),
           "warn": sum(f.get("level") == "WARN" for f in findings), "findings": findings}
    if unavailable:
        out["unavailable"] = unavailable
    return out


def recompose(rig: dict) -> dict:
    """label -> H x W x 4 RGBA of every frame, drawn from rig.json alone by checks/rig_render.py (spec 6-1).
    Not a check, so PARTRIG_CHECKS=off does not turn it off."""
    if _HERE not in sys.path:
        sys.path.append(_HERE)
    from checks import rig_render
    v = rig_render.RigView(rig)
    return {lab: rig_render.render(v, lab) for lab in v.labels}
