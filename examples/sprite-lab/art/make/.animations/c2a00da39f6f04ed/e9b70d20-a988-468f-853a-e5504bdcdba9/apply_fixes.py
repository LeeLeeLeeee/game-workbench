"""Apply fixes.json to frame-N.png -> fixed-N.png (row offset + tiny pixel fixes). Stops if a 'before' does not match."""
import json, sys
from pathlib import Path
import numpy as np
from PIL import Image

def hexrgb(h): return tuple(bytes.fromhex(h.lstrip("#")))

def main(folder):
    D = Path(folder)
    spec = json.loads((D / "fixes.json").read_text())
    by = {}
    for p in spec["pixels"]:
        by.setdefault(p["f"], []).append(p)
    for n in range(1, 9):
        a = np.array(Image.open(D / f"frame-{n-1}.png").convert("RGBA"))
        off = spec["rowOffsetY"][str(n)]
        out = np.zeros_like(a)
        out[off:] = a[:a.shape[0] - off]
        if (a[a.shape[0] - off:, :, 3] > 0).any():
            raise SystemExit(f"frame {n}: offset +{off} would clip opaque pixels")
        for p in by.get(n, []):
            px = out[p["y"], p["x"]]
            if px[3] != 255 or tuple(px[:3]) != hexrgb(p["before"]):
                raise SystemExit(f"frame {n} ({p['x']},{p['y']}): before {p['before']} != actual {px.tolist()}")
            out[p["y"], p["x"], :3] = hexrgb(p["after"])
        Image.fromarray(out).save(D / f"fixed-{n-1}.png")
        print(f"frame {n}: +{off} rows, {len(by.get(n, []))} pixel fixes")

if __name__ == "__main__":
    main(sys.argv[1])
