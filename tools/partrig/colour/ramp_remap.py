"""Off-ramp remap (spec 7-4): turn B4 suggestions into palette_remap maps, and apply them."""
from __future__ import annotations

from pathlib import Path

from . import aseprite_run

LUA = Path(__file__).with_name("lua") / "remap.lua"


def plan(check_report: dict) -> dict:
    """{"auto": [{part, variant, map: [{from, to}], index_map: [[from, to]], px}], "ask": [suggestion]}.

    A colour of a variant is remapped without asking only when every pixel of it has the same
    `auto` suggestion; otherwise all its pixels go to `ask` with their suggestions.
    """
    auto, ask = [], []
    for f in check_report["findings"]:
        if f["check"] != "B4":
            continue
        by_colour = {}
        for s in f["data"]["suggest"]:
            by_colour.setdefault(s["index"], []).append(s)
        entry = {"part": f["part"], "variant": f["variant"], "map": [], "index_map": [], "px": 0}
        for c, sugs in by_colour.items():
            targets = {s.get("to_index") for s in sugs}
            if all(s["auto"] for s in sugs) and len(targets) == 1:
                entry["map"].append({"from": sugs[0]["from"], "to": sugs[0]["to"]})
                entry["index_map"].append([c, sugs[0]["to_index"]])
                entry["px"] += len(sugs)
            else:
                ask += [dict(s, part=f["part"], variant=f["variant"]) for s in sugs]
        if entry["map"]:
            auto.append(entry)
    return {"auto": auto, "ask": ask}


def apply(file, auto: list[dict], out=None, timeout=aseprite_run.TIMEOUT) -> dict:
    """Rewrite the named tiles of `file` (or write `out`). Returns {"px": {"part.variant": n}}."""
    file = Path(file).resolve()
    edits = [{"part": e["part"], "variant": e["variant"], "map": e["index_map"]} for e in auto]
    res = aseprite_run.run_lua(LUA, {"file": str(file), "out": str(Path(out).resolve() if out else file),
                                     "edits": edits}, timeout)
    return {"px": res.get("px") or {}}
