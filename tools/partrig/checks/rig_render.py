"""Recompose frames from rig.json alone, without Aseprite (spec 6-1).

Draw order is Aseprite's (src/doc/render_plan.cpp): cels sorted by (layer + zIndex, zIndex),
smaller first. `layer` counts every layer from the bottom, hidden ones included (spec 3-3).
"""
from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image

from .common import hex6, hex_rgba, load_json

NONE = -1


class RigView:
    """rig.json decoded once: tile index arrays, palette, frame lookup."""

    def __init__(self, rig):
        rig = load_json(rig)
        self.rig = rig
        self.W, self.H = (int(v) for v in rig["canvas"])
        pal = rig["palette"]
        self.colors = np.array([hex_rgba(c) for c in pal["colors"]], dtype=np.uint8).reshape(-1, 4)
        self.hex = [hex6(c) for c in pal["colors"]]
        self.symbols = list(pal["symbols"])
        self.symtab = {s: i for i, s in enumerate(self.symbols)}
        self.layers = {int(l["index"]): l for l in rig.get("layers", [])}
        self.parts = rig.get("parts", {})
        self.frames = rig.get("frames", [])
        self.labels = [f["label"] for f in self.frames]
        self.frame_order = {lab: i for i, lab in enumerate(self.labels)}
        self.bad_symbols = []   # (part, variant, x, y, symbol)
        self.bad_size = []      # (part, variant, [w, h] got, tile_size)
        self.tiles = {}         # (part, variant) -> int16 array, 0 = transparent, -1 = unknown symbol
        self.by_tile = {}       # (part, tile number) -> variant name
        for p, pd in self.parts.items():
            for v, vd in pd.get("variants", {}).items():
                self.tiles[(p, v)] = self._decode(p, v, vd.get("rows", []), pd.get("tile_size"))
                self.by_tile[(p, int(vd["tile"]))] = v
        self.used_in = {key: [] for key in self.tiles}
        for f in self.frames:
            for pl in f.get("parts", []):
                v = self.variant_of(pl)
                if v is not None:
                    self.used_in[(pl["part"], v)].append(f["label"])

    def _decode(self, part, variant, rows, tile_size):
        h = len(rows)
        w = max((len(r) for r in rows), default=0)
        arr = np.zeros((h, w), dtype=np.int16)
        for y, row in enumerate(rows):
            for x, ch in enumerate(row):
                idx = self.symtab.get(ch)
                if idx is None:
                    self.bad_symbols.append((part, variant, x, y, ch))
                    idx = NONE
                arr[y, x] = idx
        if tile_size and (list(tile_size) != [w, h] or any(len(r) != w for r in rows)):
            self.bad_size.append((part, variant, [w, h], list(tile_size)))
        return arr

    # -- lookup -----------------------------------------------------------------------------
    def frame(self, label):
        """Frame dict by "walk:3", "#5" (1-based overall number) or int."""
        if isinstance(label, dict):
            return label
        if isinstance(label, int):
            return self.frames[label - 1]
        if label.startswith("#"):
            return self.frames[int(label[1:]) - 1]
        i = self.frame_order.get(label)
        if i is None:
            raise KeyError(f"no frame {label!r}; choices: {', '.join(self.labels)}")
        return self.frames[i]

    def variant_of(self, pl) -> str | None:
        """Variant name of a placement. The tile number decides, as it does in Aseprite."""
        if "tile" in pl:
            return self.by_tile.get((pl["part"], int(pl["tile"])))
        v = pl.get("variant")
        return v if (pl["part"], v) in self.tiles else None

    def tile(self, pl):
        v = self.variant_of(pl)
        return v, (None if v is None else self.tiles[(pl["part"], v)])

    def layer_of(self, part) -> int:
        return int(self.parts[part]["layer"])

    def visible(self, part) -> bool:
        lay = self.layers.get(self.layer_of(part))
        return True if lay is None else bool(lay.get("visible", True))

    def key(self, pl):
        z = int(pl.get("z", 0))
        return (self.layer_of(pl["part"]) + z, z)

    def placements(self, label) -> dict:
        return {pl["part"]: pl for pl in self.frame(label).get("parts", [])}

    def draw_list(self, label, visible_only=True):
        """Placements in drawing order (back to front)."""
        pls = [pl for pl in self.frame(label).get("parts", [])
               if pl["part"] in self.parts and (not visible_only or self.visible(pl["part"]))]
        return sorted(pls, key=self.key)

    # -- pictures ---------------------------------------------------------------------------
    def placed(self, pl):
        """(mask, index) canvas-sized arrays of one placement's own pixels, ignoring others."""
        mask = np.zeros((self.H, self.W), dtype=bool)
        idx = np.zeros((self.H, self.W), dtype=np.int16)
        _, arr = self.tile(pl)
        if arr is None or arr.size == 0:
            return mask, idx
        x0, y0 = (int(v) for v in pl["pos"])
        h, w = arr.shape
        sx0, sy0 = max(0, -x0), max(0, -y0)
        sx1, sy1 = min(w, self.W - x0), min(h, self.H - y0)
        if sx1 <= sx0 or sy1 <= sy0:
            return mask, idx
        sub = arr[sy0:sy1, sx0:sx1]
        m = sub > 0
        mask[y0 + sy0:y0 + sy1, x0 + sx0:x0 + sx1] = m
        idx[y0 + sy0:y0 + sy1, x0 + sx0:x0 + sx1] = np.where(m, sub, 0)
        return mask, idx

    def compose(self, label):
        """(index, owner, names) for a frame. owner holds positions into `names`, -1 = nobody."""
        idx = np.zeros((self.H, self.W), dtype=np.int16)
        owner = np.full((self.H, self.W), NONE, dtype=np.int16)
        names = []
        for pl in self.draw_list(label):
            m, pix = self.placed(pl)
            names.append(pl["part"])
            idx[m] = pix[m]
            owner[m] = len(names) - 1
        return idx, owner, names

    def rgba(self, idx: np.ndarray) -> np.ndarray:
        out = self.colors[np.clip(idx, 0, len(self.colors) - 1)].copy()
        out[idx <= 0] = 0
        return out


def _view(rig) -> RigView:
    return rig if isinstance(rig, RigView) else RigView(rig)


def render(rig, label) -> np.ndarray:
    """H x W x 4 uint8 RGBA of one frame; fully transparent pixels are (0, 0, 0, 0)."""
    v = _view(rig)
    idx, _, _ = v.compose(label)
    return v.rgba(idx)


def render_index(rig, label) -> np.ndarray:
    """H x W palette indices of one frame (0 = transparent)."""
    return _view(rig).compose(label)[0]


def owner_map(rig, label) -> list[list[str | None]]:
    """Per pixel, the part that drew it last (None where nothing is drawn)."""
    v = _view(rig)
    _, owner, names = v.compose(label)
    return [[names[o] if o >= 0 else None for o in row] for row in owner.tolist()]


def pick(rig, label, x: int, y: int) -> dict:
    """What is drawn at (x, y): the top hit and the whole stack, front to back."""
    v = _view(rig)
    f = v.frame(label)
    stack = []
    for pl in reversed(v.draw_list(f)):
        var, arr = v.tile(pl)
        if arr is None:
            continue
        tx, ty = x - int(pl["pos"][0]), y - int(pl["pos"][1])
        if 0 <= ty < arr.shape[0] and 0 <= tx < arr.shape[1] and arr[ty, tx] > 0:
            i = int(arr[ty, tx])
            stack.append({"part": pl["part"], "variant": var, "tile": int(pl["tile"]), "tx": tx, "ty": ty,
                          "sym": v.symbols[i], "color": v.hex[i]})
    return {"frame": f["label"], "x": x, "y": y, "top": stack[0] if stack else None, "stack": stack}


def save_frames(rig, out_dir) -> list:
    """Write <tag>-<i>.png for every frame (1-based i). Used by tests and previews."""
    v = _view(rig)
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    paths = []
    for f in v.frames:
        p = out / f"{f['tag']}-{f['i']}.png"
        Image.fromarray(render(v, f["label"]), "RGBA").save(p)
        paths.append(p)
    return paths
