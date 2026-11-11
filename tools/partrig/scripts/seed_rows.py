"""Fill empty variant files with rough rows cut from the seed frames, so artists clean up instead of
drawing from nothing.

  python3 seed_rows.py <data_dir> <seeds_dir> [--force]

For every art/parts/<part>.<variant>.json whose "rows" is null (or all of them with --force), finds
the first motion frame that uses the variant (idle before walk), cuts the variant's tile at that
placement's "pos" from the matching seed (idle:* -> idle.png, walk:n -> walk-n.png), snaps every
pixel to the nearest colour the part may use, and makes edge pixels outline. The result is rough:
other parts' pixels inside the tile and the hidden areas still need the artist.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.dont_write_bytecode = True


def load(p: Path) -> dict:
    return json.loads(p.read_text(encoding="utf-8"))


def hex_rgb(h: str) -> list[int]:
    return [int(h[i:i + 2], 16) for i in (1, 3, 5)]


def main() -> None:
    data, seeds = Path(sys.argv[1]), Path(sys.argv[2])
    force = "--force" in sys.argv
    P = load(data / "parts" / "parts.json")
    root = data.parent
    colors = load(root / P["colors"])
    sym_of = {v: k for k, v in P["symbols"].items()}
    outline = sym_of["outline"]
    uses: dict[tuple[str, str], tuple[str, list[int]]] = {}
    for tag in sorted((data / "motions").glob("*.json"), key=lambda p: p.stem != P["base_tag"]):
        for fr in load(tag)["frames"]:
            for q in fr["parts"]:
                uses.setdefault((q["part"], q["variant"]), (fr["label"], q["pos"]))
    filled = []
    for L in P["layers"]:
        part, (w, h) = L["part"], L["tile_size"]
        allowed = [(s, hex_rgb(colors["ramps"][n.split(".")[0]][int(n.split(".")[1])]))
                   for s, n in P["symbols"].items() if "." in n and n.split(".")[0] in colors["parts"][part]]
        cols = np.array([c for _, c in allowed], float)
        for name in L["variants"]:
            f = data / "parts" / f"{part}.{name}.json"
            V = load(f) if f.is_file() else {"part": part, "variant": name, "tile_size": [w, h], "rows": None}
            if V.get("rows") and not force or V.get("from") or (part, name) not in uses:
                continue
            label, (x, y) = uses[(part, name)]
            tag, n = label.split(":")
            seed = np.array(Image.open(seeds / ("idle.png" if tag != "walk" else f"walk-{n}.png")).convert("RGBA"))
            tile = np.zeros((h, w, 4), np.uint8)
            sy, sx = slice(max(0, y), min(seed.shape[0], y + h)), slice(max(0, x), min(seed.shape[1], x + w))
            tile[sy.start - y:sy.stop - y, sx.start - x:sx.stop - x] = seed[sy, sx]
            solid = tile[..., 3] > 0
            pad = np.pad(solid, 1)
            edge = solid & ~(pad[:-2, 1:-1] & pad[2:, 1:-1] & pad[1:-1, :-2] & pad[1:-1, 2:])
            near = ((tile[..., None, :3].astype(float) - cols[None, None]) ** 2).sum(-1).argmin(-1)
            V["rows"] = ["".join("." if not solid[r, c] else outline if edge[r, c] else allowed[near[r, c]][0]
                                 for c in range(w)) for r in range(h)]
            f.write_text(json.dumps(V, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            filled.append(f"{part}.{name} <- {label}")
    print(json.dumps({"filled": filled}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
