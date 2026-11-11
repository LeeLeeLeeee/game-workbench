"""palette_reorder driver (spec 7-3): ramp-order palette, identical pixels, proven by same_pixels."""
from __future__ import annotations

import os
import tempfile
from pathlib import Path

from . import aseprite_run, same_pixels
from .color_check import palette_findings

try:
    from ..checks.common import hex6, load_json
except ImportError:  # top-level `colour`
    from checks.common import hex6, load_json

LUA = Path(__file__).with_name("lua") / "palette_reorder.lua"
MAX_PALETTE = 36


class ColourError(Exception):
    """A tool error with a spec 5-3 code (E_CHECK_FAIL, E_OFF_RAMP, E_NOT_ZERO, E_PALETTE, E_ARGS)."""

    def __init__(self, code, message, details=None):
        super().__init__(message)
        self.code = code
        self.details = details or {}


def target_palette(colors: dict) -> list[str]:
    """[transparent, outline, every ramp in material_order, dark to light] as #rrggbbaa."""
    order = list(colors.get("material_order") or [])
    if sorted(order) != sorted(colors["ramps"]) or len(set(order)) != len(order):
        raise ColourError("E_ARGS", "material_order must name every ramp exactly once",
                          {"field": "material_order", "reason": f"{order} vs {sorted(colors['ramps'])}"})
    out = ["#00000000", hex6(colors["outline"]) + "ff"]
    for r in order:
        out += [hex6(h) + "ff" for h in colors["ramps"][r]]
    return out


def reorder(file, colors, out=None, dry_run=False, verify=True, timeout=aseprite_run.TIMEOUT) -> dict:
    """Rewrite `file` (or write `out`) with the 7-1 palette order. Pixels do not change.

    Returns {old_to_new: {"<old>": new}, dropped: [old], palette: [#rrggbbaa], verified: {...}}.
    Raises ColourError: E_CHECK_FAIL (A1/A2 FAIL), E_OFF_RAMP (a drawn colour has no place),
    E_PALETTE (too many colours / not indexed), E_NOT_ZERO (export differs; nothing is written).
    """
    colors = load_json(colors)
    file = Path(file).resolve()
    out = Path(out).resolve() if out else file
    new = target_palette(colors)
    if len(new) > MAX_PALETTE:
        raise ColourError("E_PALETTE", f"{len(new)} colours > {MAX_PALETTE}", {"size": len(new)})
    info = aseprite_run.run_lua(LUA, {"file": str(file), "mode": "read"}, timeout)
    if info["mode"] != "indexed":
        raise ColourError("E_PALETTE", "sprite is not in indexed mode", {"mode": info["mode"]})
    old = info["palette"]
    used = {int(k): v for k, v in (info.get("used") or {}).items()}
    tr = int(info["transparent"])
    # Undeclared colours that no pixel uses are dropped, so they cannot be confused: leave them out
    # of the A1/A2 gate (otherwise a remapped near-duplicate would block the reorder that drops it).
    drawn = [old[tr]] + [h for i, h in enumerate(old) if i != tr and i in used]
    fails = [f for f in palette_findings(colors, drawn)[0] if f["level"] == "FAIL" and f["check"] in ("A1", "A2")]
    if fails:
        raise ColourError("E_CHECK_FAIL", f"{len(fails)} A1/A2 FAIL; colours must be distinct to reorder",
                          {"findings": fails})
    where_new = {h.lower(): i for i, h in enumerate(new) if i}
    old_to_new, dropped, off = {}, [], []
    for i, h in enumerate(old):
        if i == tr:
            old_to_new[str(i)] = 0
            continue
        j = where_new.get(h.lower()) if h[7:9].lower() != "00" else None  # alpha 0 never matches
        if j is not None:
            old_to_new[str(i)] = j
        elif i in used:
            off.append({"hex": hex6(h), "index": i, "px": used[i]["px"], "where": used[i]["where"]})
        else:
            dropped.append(i)
    if off:
        raise ColourError("E_OFF_RAMP", f"{len(off)} drawn colours are not in colors.json; remap them first",
                          {"colors": off})
    result = {"old_to_new": old_to_new, "dropped": dropped, "palette": new}
    if dry_run:
        return result
    tmp = Path(tempfile.mkstemp(prefix=".reorder-", suffix=".aseprite", dir=out.parent)[1])
    try:
        aseprite_run.run_lua(LUA, {"file": str(file), "mode": "apply", "out": str(tmp), "palette": new,
                                   "map": [[int(k), v] for k, v in old_to_new.items()]}, timeout)
        if verify:
            cmp = same_pixels.compare_files(file, tmp)
            result["verified"] = {"files": cmp["files"], "px": cmp["px"]}
            if not cmp["same"]:
                raise ColourError("E_NOT_ZERO", f"palette reorder changed {cmp['px']} px",
                                  {"frames": sorted(cmp["differ"]), "px": cmp["px"], "missing": cmp["missing"]})
        os.replace(tmp, out)
    finally:
        if tmp.exists():
            tmp.unlink()
    return result
