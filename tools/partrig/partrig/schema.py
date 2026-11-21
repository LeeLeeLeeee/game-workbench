"""Tool input schemas (spec 5-3, 5-4) and a small JSON Schema validator for them."""
from __future__ import annotations

import copy
import re

from .errors import bad_args

NAME_P = r"^[a-z][a-z0-9_]{0,31}$"
NAME = {"type": "string", "pattern": NAME_P}
CHAR = {"type": "string", "pattern": NAME_P, "description": "character name under PARTRIG_ROOT"}
SHA = {"type": "string", "pattern": r"^[0-9a-f]{64}$"}
TARGET = {"type": "string", "pattern": r"^(original|head|c\d{4,})$"}
FRAME = {"type": "string", "pattern": r"^([a-z][a-z0-9_]{0,31}:[1-9]\d*|#[1-9]\d*)$"}
FRAMES = {"type": "array", "minItems": 1,
          "items": {"type": "string", "pattern": r"^([a-z][a-z0-9_]{0,31}:([1-9]\d*|\*)|#[1-9]\d*|\*)$"}}
INT = {"type": "integer"}
PT = {"type": "array", "items": INT, "minItems": 2, "maxItems": 2}
RECT = {"type": "array", "items": INT, "minItems": 4, "maxItems": 4}
PAIR = {"type": "array", "items": INT, "minItems": 2, "maxItems": 2}
BUDGET = {"type": "object", "properties": {"dw": PAIR, "dh": PAIR, "dpx": PAIR},
          "required": ["dw", "dh", "dpx"], "additionalProperties": False}
SYM = {"type": "string", "minLength": 1}
HEX = {"type": "string", "pattern": r"^#[0-9a-fA-F]{6}$"}
COLORREF = {"anyOf": [{"type": "integer", "minimum": 0}, {"type": "string", "minLength": 1}]}
EDIT = {"type": "object", "properties": {"x": INT, "y": INT, "before": SYM, "after": SYM},
        "required": ["x", "y", "before", "after"], "additionalProperties": False}
REVIEW = {"type": "object", "properties": {"by": {"enum": ["ai", "user"]}, "verdict": {"enum": ["better", "not_worse"]},
                                           "note": {"type": "string"}},
          "required": ["by", "verdict", "note"], "additionalProperties": False}
COLORS = {"type": "object", "properties": {
    "outline": HEX, "ramps": {"type": "object", "additionalProperties": {"type": "array", "items": HEX, "minItems": 2, "maxItems": 8}},
    "material_order": {"type": "array", "items": NAME}, "parts": {"type": "object", "additionalProperties": {"type": "array", "items": NAME}},
    "grey_ramps": {"type": "array", "items": NAME}, "fx_parts": {"type": "array", "items": NAME}},
    "required": ["outline", "ramps", "material_order", "parts"], "additionalProperties": False}
PART_DECL = {"type": "object", "properties": {
    "name": NAME, "tile_size": PT, "parent": {"type": ["string", "null"]}, "attach": {"type": ["string", "null"]},
    "slack": {"type": "integer", "minimum": 0, "maximum": 4}, "kind": {"enum": ["body", "equip", "fx"]},
    "base_variant": NAME, "budget": BUDGET, "ramps": {"type": "array", "items": NAME}},
    "required": ["name", "tile_size", "parent", "attach", "base_variant"], "additionalProperties": False}
RULE = {"type": "object", "properties": {
    "type": {"enum": ["inside", "not_cover", "above", "one_variant", "variants", "hang"]}, "part": NAME, "of": NAME,
    "target": NAME, "max_dx": {"type": "integer", "minimum": 0, "maximum": 16}, "parts": {"type": "array", "items": NAME}, "allow": {"type": "array", "items": NAME},
    "tags": {"type": "array", "items": NAME}}, "required": ["type"], "additionalProperties": False}
GROUPS = {"type": "object", "additionalProperties": {"type": "array", "items": NAME}}
DIR = {"type": "string", "pattern": r"^[A-Za-z0-9_][A-Za-z0-9_.-]*(/[A-Za-z0-9_][A-Za-z0-9_.-]*)*$",
       "description": "folder relative to PARTRIG_ROOT"}
SCALE = {"enum": [1, 2, 4, 8]}
BG = {"enum": ["light", "dark", "green"]}


def _obj(props: dict, required: list[str]) -> dict:
    return {"type": "object", "properties": props, "required": required, "additionalProperties": False}


def _read(extra: dict, req: list[str] = ()) -> dict:
    return _obj({"char": CHAR, **extra}, ["char", *req])


def _edit(extra: dict, req: list[str] = ()) -> dict:
    return _obj({"char": CHAR, "base_sha256": SHA, **extra}, ["char", "base_sha256", *req])


# anim_* (2026-11-18): a plain frame-by-frame .aseprite (an animation request's draft), not a part rig.
AFILE = {"type": "string", "pattern": r"^[A-Za-z0-9_][A-Za-z0-9_.-]*(/[A-Za-z0-9_][A-Za-z0-9_.-]*)*\.aseprite$",
         "description": "an .aseprite file relative to PARTRIG_ROOT, e.g. draft.aseprite"}
AFRAME = {"type": "integer", "minimum": 1, "maximum": 256, "description": "frame number, from 1"}
ACOLOR = {"type": "string", "pattern": r"^(#[0-9a-fA-F]{6}|\.)$", "description": "#rrggbb, or . for transparent"}
AEDIT = {"type": "object", "properties": {"x": INT, "y": INT, "before": ACOLOR, "after": ACOLOR},
         "required": ["x", "y", "before", "after"], "additionalProperties": False}
ALAYER = {"type": "string", "minLength": 1, "maxLength": 64, "description": "layer name (default: the only non-fx. layer)"}
APNG = {"type": "string", "pattern": r"^[A-Za-z0-9_][A-Za-z0-9_.-]*(/[A-Za-z0-9_][A-Za-z0-9_.-]*)*\.png$",
        "description": "a PNG relative to PARTRIG_ROOT, e.g. fix-v2/frame-3.png from clip.py import --only"}


def _aread(extra: dict, req: list[str] = ()) -> dict:
    return _obj({"file": AFILE, **extra}, ["file", *req])


def _aedit(extra: dict, req: list[str] = ()) -> dict:
    return _obj({"file": AFILE, "base_sha256": SHA, **extra}, ["file", "base_sha256", *req])


TOOLS: dict[str, tuple[str, dict]] = {
    # read and check
    "rig_read": ("Dump the rig to rig.json and return a summary (inline: also the rig).",
                 _read({"target": TARGET, "inline": {"type": "boolean"}})),
    "variant_rows": ("Pixel rows, legend, ref/anchors and usage of one variant.",
                     _read({"part": NAME, "variant": {"type": "string"}, "target": TARGET}, ["part", "variant"])),
    "pick": ("What is drawn at canvas pixel (x, y) of a frame, front to back.",
             _read({"frame": FRAME, "x": INT, "y": INT, "target": TARGET}, ["frame", "x", "y"])),
    "render": ("Render frames as one strip image (scale 1/2/4/8, light/dark bg, onion).",
               _read({"frames": FRAMES, "scale": {"enum": [1, 2, 4, 8]}, "bg": {"enum": ["light", "dark"]},
                      "onion": {"type": "boolean"}, "target": TARGET}, ["frames"])),
    "rig_check": ("Run rig checks R0-R9.", _read({"target": TARGET, "phase": {"enum": ["edit", "accept"]}})),
    "color_check": ("Run colour checks A1-A8, B1-B8.", _read({"target": TARGET, "phase": {"enum": ["edit", "accept"]}})),
    "cand_status": ("Candidate chain: root sha, head and items.", _read({})),
    "export": ("Export frames, per-tag sheets, per-part strips, gif, review images or game strips (assets).",
               _read({"what": {"type": "array", "minItems": 1,
                               "items": {"enum": ["frames", "sheets", "parts", "gif", "review", "assets"]}},
                      "target": TARGET}, ["what"])),
    # edits (one candidate per call)
    "variant_new": ("New variant from rows or from another variant (\"<variant>\" or \"<part>.<variant>\") (+ optional edits).",
                    _edit({"part": NAME, "name": NAME,
                           "from": {"type": "string", "pattern": r"^([a-z][a-z0-9_]{0,31}\.)?[a-z][a-z0-9_]{0,31}$"},
                           "rows": {"type": "array", "items": {"type": "string"}, "minItems": 1},
                           "ref": PT, "anchors": {"type": "object", "additionalProperties": PT},
                           "open_region": {"type": "array", "items": RECT}, "budget": BUDGET,
                           "edits": {"type": "array", "items": EDIT}}, ["part", "name"])),
    "variant_patch": ("Change pixels of one variant with before checks.",
                      _edit({"part": NAME, "variant": NAME, "edits": {"type": "array", "items": EDIT, "minItems": 1, "maxItems": 256}},
                            ["part", "variant", "edits"])),
    "variant_remove": ("Delete an unused, non-base variant.", _edit({"part": NAME, "variant": NAME}, ["part", "variant"])),
    "variant_rename": ("Rename a variant or name an unnamed tile (\"#<tile>\").",
                       _edit({"part": NAME, "variant": {"type": "string", "pattern": r"^([a-z][a-z0-9_]{0,31}|#[1-9]\d*)$"}, "to": NAME},
                             ["part", "variant", "to"])),
    "anchor_set": ("Set or delete an anchor (name \"ref\" sets the ref point).",
                   _edit({"part": NAME, "variant": NAME, "name": NAME, "at": {"anyOf": [PT, {"type": "null"}]}},
                         ["part", "variant", "name", "at"])),
    "meta_set": ("Set or clear sprite, part or variant metadata.",
                 _edit({"scope": {"enum": ["sprite", "part", "variant"]}, "part": NAME, "variant": NAME,
                        "set": {"type": "object", "minProperties": 1}}, ["scope", "set"])),
    "part_move": ("Move a part (with descendants) or a group's parts by (dx, dy) in some frames.",
                  _edit({"part": NAME, "group": NAME, "frames": FRAMES, "dx": INT, "dy": INT, "with_children": {"type": "boolean"}},
                        ["frames", "dx", "dy"])),
    "part_place": ("Place, re-place or remove a part's cel in some frames.",
                   _edit({"part": NAME, "frames": FRAMES, "variant": {"anyOf": [NAME, {"type": "null"}]},
                          "at": {"anyOf": [{"enum": ["anchor"]}, PT]}, "with_children": {"type": "boolean"}}, ["part", "frames"])),
    "variant_swap": ("Swap a part's variant in some frames keeping its ref point.",
                     _edit({"part": NAME, "frames": FRAMES, "variant": NAME, "with_children": {"type": "boolean"}},
                           ["part", "frames", "variant"])),
    "part_order": ("Draw a part below/above another part in some frames (sets zIndex).",
                   _edit({"part": NAME, "frames": FRAMES, "below": NAME, "above": NAME, "reset": {"enum": [True]}},
                         ["part", "frames"])),
    "frame_add": ("Insert a frame into a tag as an unlinked copy of another frame.",
                  _edit({"tag": NAME, "after": {"anyOf": [{"enum": ["start"]}, FRAME]}, "copy_of": FRAME},
                        ["tag", "after", "copy_of"])),
    "frame_remove": ("Delete frames (a tag may not become empty).", _edit({"frames": FRAMES}, ["frames"])),
    "frame_duration": ("Set frame durations in ms.",
                       _edit({"frames": FRAMES, "ms": {"type": "integer", "minimum": 10, "maximum": 10000}}, ["frames", "ms"])),
    "ramp_set": ("Replace the colours of one ramp in palette and colors.json.",
                 _edit({"ramp": NAME, "colors": {"type": "array", "items": HEX, "minItems": 1}}, ["ramp", "colors"])),
    "palette_remap": ("Remap colours inside a part's variants.",
                      _edit({"part": NAME, "variant": NAME, "dry_run": {"type": "boolean"},
                             "map": {"type": "array", "minItems": 1, "items": _obj({"from": COLORREF, "to": COLORREF}, ["from", "to"])}},
                            ["part", "map"])),
    "palette_reorder": ("Reorder the palette to colors.json order without changing pixels.",
                        _edit({"dry_run": {"type": "boolean"}})),
    # finish and create
    "accept": ("Make the chain head the new original after checks pass.",
               _obj({"char": CHAR, "candidate": {"type": "string", "pattern": r"^c\d{4,}$"}, "base_sha256": SHA,
                     "request": {"type": "string", "minLength": 1}, "review": REVIEW},
                    ["char", "candidate", "base_sha256", "request", "review"])),
    "cand_reset": ("Drop candidates after `to` (all when omitted).",
                   _read({"to": {"type": "string", "pattern": r"^c\d{4,}$"}})),
    "rig_new": ("Create a new empty part rig (indexed, tilemap layer per part).",
                _obj({"char": CHAR, "dir": {**NAME, "description": "folder under PARTRIG_ROOT (default: char)"},
                      "canvas": PT, "ground_y": INT, "base_tag": NAME,
                      "colors": {"anyOf": [COLORS, {"type": "string", "pattern": r"^[A-Za-z0-9_./-]+\.(colors\.json|gpl)$"}]},
                      "parts": {"type": "array", "items": PART_DECL, "minItems": 1},
                      "tags": {"type": "array", "minItems": 1, "items": _obj(
                          {"name": NAME, "frames": {"type": "integer", "minimum": 1, "maximum": 256},
                           "ms": {"type": "integer", "minimum": 10, "maximum": 10000}}, ["name", "frames", "ms"])},
                      "groups": GROUPS, "rules": {"type": "array", "items": RULE}},
                     ["char", "canvas", "ground_y", "base_tag", "colors", "parts", "tags"])),
    # data folder (parts/*.json, motions/*.json) -> preview or a new file
    "preview_data": ("Render and check a character data folder (parts/, motions/) without Aseprite: "
                     "per-tag strips, contact sheet, heights, checks, problems by file.",
                     _obj({"dir": DIR, "tags": {"type": "array", "items": NAME, "minItems": 1},
                           "scale": {"anyOf": [SCALE, {"type": "array", "items": SCALE, "minItems": 1}]},
                           "bg": {"anyOf": [BG, {"type": "array", "items": BG, "minItems": 1}]},
                           "phase": {"enum": ["edit", "accept"]}, "out": DIR}, ["dir"])),
    "rig_build": ("Create <dir>/<char>.aseprite from its data folder in one apply_ops run, re-read it, check it "
                  "(export: also game strips and review images).",
                  _obj({"char": CHAR, "dir": DIR,
                        "export": {"type": "boolean"}}, ["char", "dir"])),
    # animation drafts (anim.py): reads, then one checked edit per call, each undoable
    "anim_read": ("Animation draft (a plain frame-by-frame sprite, not a part rig): canvas, frames and ms, layers, palette, "
                  "sha256, and every frame beside reference.png in one image. Call it first.", _aread({})),
    "anim_render": ("Frames of an animation draft in one image (scale 1/2/4/8, dark/light bg; onion: the frame before faintly "
                    "under each; reference: reference.png first).",
                    _aread({"frames": {"type": "array", "items": AFRAME, "minItems": 1}, "scale": SCALE,
                            "bg": {"enum": ["light", "dark"]}, "onion": {"type": "boolean"}, "reference": {"type": "boolean"}})),
    "anim_pixels": ("Colours of one layer in a rectangle of one frame (at most 64x64): rows of letters and a legend.",
                    _aread({"frame": AFRAME, "rect": RECT, "layer": ALAYER}, ["frame"])),
    "anim_patch": ("Change pixels of one frame. Every before must match and every after must be a palette colour, "
                   "or nothing changes.", _aedit({"frame": AFRAME, "layer": ALAYER,
                                                  "edits": {"type": "array", "items": AEDIT, "minItems": 1, "maxItems": 1024}},
                                                 ["frame", "edits"])),
    "anim_copy": ("Copy a rectangle from another frame, from reference.png (\"reference\") or from a PNG in the folder (a frame "
                  "made by clip.py import --only) onto a frame (at: where it lands, default the same place; mode exact also "
                  "copies transparent pixels, over only opaque ones).",
                  _aedit({"frame": AFRAME, "from": {"anyOf": [AFRAME, {"enum": ["reference"]}, APNG]}, "rect": RECT, "at": PT,
                          "mode": {"enum": ["exact", "over"]}, "layer": ALAYER}, ["frame", "from", "rect"])),
    "anim_shift": ("Move the picture of some frames by dx, dy (pixels pushed off the canvas are lost). With rect only that "
                   "area moves (an arm a cell up): it is cleared and its opaque pixels land over what is there; patch the "
                   "seam it leaves.",
                   _aedit({"frames": {"type": "array", "items": AFRAME, "minItems": 1}, "dx": INT, "dy": INT, "rect": RECT,
                           "layer": ALAYER}, ["frames", "dx", "dy"])),
    "anim_timing": ("Set frame durations in ms (all frames when frames is left out).",
                    _aedit({"frames": {"type": "array", "items": AFRAME, "minItems": 1},
                            "ms": {"type": "integer", "minimum": 20, "maximum": 60000}}, ["ms"])),
    "anim_undo": ("Put back the file as it was before the last anim_* edit.", _aedit({})),
}

ANIM_TOOLS = ["anim_read", "anim_render", "anim_pixels", "anim_patch", "anim_copy", "anim_shift", "anim_timing", "anim_undo"]
READ_TOOLS = ["rig_read", "variant_rows", "pick", "render", "rig_check", "color_check", "cand_status", "export"]
EDIT_TOOLS = ["variant_new", "variant_patch", "variant_remove", "variant_rename", "anchor_set", "meta_set",
              "part_move", "part_place", "variant_swap", "part_order", "frame_add", "frame_remove",
              "frame_duration", "ramp_set", "palette_remap", "palette_reorder"]


def tool_list() -> list[dict]:
    return [{"name": n, "description": d, "inputSchema": copy.deepcopy(s)} for n, (d, s) in TOOLS.items()]


_TYPES = {"object": dict, "array": list, "string": str, "boolean": bool, "null": type(None)}


def _type_ok(v, t: str):
    if t == "integer":
        return isinstance(v, int) and not isinstance(v, bool)
    if t == "number":
        return isinstance(v, (int, float)) and not isinstance(v, bool)
    return isinstance(v, _TYPES[t])


def _join(path: str, k: str) -> str:
    return f"{path}.{k}" if path else k


def _coerce(v):
    """1.0 is taken as 1 (spec 5-3); 1.5 stays a float and fails an integer check."""
    if isinstance(v, float) and v.is_integer():
        return int(v)
    return v


def validate(v, s: dict, path: str = ""):
    """Return v with integer coercion applied, or raise E_ARGS {field, reason}."""
    if "anyOf" in s:
        last = None
        for sub in s["anyOf"]:
            try:
                return validate(copy.deepcopy(v), sub, path)
            except Exception as e:  # noqa: BLE001 - try the next branch
                last = e
        raise last
    if "enum" in s:
        cv = _coerce(v)
        if not any(cv == e and type(cv) is type(e) for e in s["enum"]):
            raise bad_args(path, f"must be one of {s['enum']}")
        return cv
    if "type" in s:
        types = s["type"] if isinstance(s["type"], list) else [s["type"]]
        if "integer" in types:
            v = _coerce(v)
        if not any(_type_ok(v, t) for t in types):
            raise bad_args(path, f"must be {' or '.join(types)}")
    if isinstance(v, str):
        if len(v) < s.get("minLength", 0):
            raise bad_args(path, "is empty")
        if "pattern" in s and not re.search(s["pattern"], v):
            raise bad_args(path, f"does not match {s['pattern']}")
    if isinstance(v, int) and not isinstance(v, bool):
        if "minimum" in s and v < s["minimum"]:
            raise bad_args(path, f"must be >= {s['minimum']}")
        if "maximum" in s and v > s["maximum"]:
            raise bad_args(path, f"must be <= {s['maximum']}")
    if isinstance(v, list):
        if len(v) < s.get("minItems", 0):
            raise bad_args(path, f"needs at least {s['minItems']} items")
        if "maxItems" in s and len(v) > s["maxItems"]:
            raise bad_args(path, f"allows at most {s['maxItems']} items")
        if "items" in s:
            v = [validate(x, s["items"], f"{path}[{i}]") for i, x in enumerate(v)]
    if isinstance(v, dict):
        if len(v) < s.get("minProperties", 0):
            raise bad_args(path, "is empty")
        for k in s.get("required", []):
            if k not in v:
                raise bad_args(_join(path, k), "is required")
        props = s.get("properties", {})
        extra = s.get("additionalProperties", True)
        out = {}
        for k, x in v.items():
            if k in props:
                out[k] = validate(x, props[k], _join(path, k))
            elif extra is False:
                raise bad_args(_join(path, k), "unknown argument")
            elif isinstance(extra, dict):
                out[k] = validate(x, extra, _join(path, k))
            else:
                out[k] = x
        v = out
    return v
