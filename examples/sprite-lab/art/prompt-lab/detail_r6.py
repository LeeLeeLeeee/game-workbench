"""Round 6 (detail sentences): do exact sentences about knee guards and leather colours change the walk sheets?

    python3 art/prompt-lab/detail_r6.py      (from examples/sprite-lab)

p9 = p6 + a DETAILS paragraph (knee guards are 4x3 steel caps; boots, belt, grip and buckler wood use only the
leather ramp; hair colours only in the hair, brass only on crest, buckle and crossguard). Every walk sheet is cut
into frames as in outfit_r5.py and measured against the idle key frame, per frame, relative to the lowest
opaque row (the sole):
  knee   steel pixels in rows sole-11 .. sole-6 (the knee caps; idle has two small caps there)
  boots  of the non-outline pixels in rows sole-5 .. sole, the share in the leather ramp (the rest is hair or brass)
Writes metrics-r6.json.
"""
import json
import sys
from pathlib import Path

import numpy as np

sys.dont_write_bytecode = True
LAB = Path(__file__).resolve().parent
sys.path.insert(0, str(LAB))
sys.path.insert(0, str(LAB.parent))
import pipeline as pl  # noqa: E402
from outfit_r5 import frames_of  # noqa: E402

SHEETS = ['walk-p5-v1', 'walk-p5-v2', 'walk-p6-v1', 'walk-p6-v2', 'walk-p7-v1', 'walk-p7-v2',
          'walk-p8a-v1', 'walk-p8a-v2', 'walk-p8b-v1', 'walk-p8b-v2', 'walk-p9-v1', 'walk-p9-v2']
STEEL = [pl.hex_rgb(h) for h in pl.DESIGN_24[1:5]]
LEATHER = [pl.hex_rgb(h) for h in pl.DESIGN_24[10:14]]
OUTLINE = pl.hex_rgb(pl.DESIGN_24[0])


def of(f, colours):
    return (f[..., 3] == 255) & np.any([(f[..., :3] == c).all(-1) for c in colours], axis=0)


def measure(f):
    sole = int(np.nonzero(f[..., 3].any(1))[0].max())
    knee = of(f[sole - 11:sole - 5], STEEL)
    boots = f[sole - 5:sole + 1]
    body = (boots[..., 3] == 255) & ~of(boots, [OUTLINE])
    return {'kneeSteel': int(knee.sum()),
            'bootsLeatherShare': round(float(of(boots, LEATHER)[body].mean()) if body.any() else 0.0, 3)}


def main():
    key = measure(pl.load(pl.FRAMES_DIR / 'idle.png')[:, :pl.W])
    out = {'idleKey': key, 'sheets': {}}
    print(f"idle key: knee steel {key['kneeSteel']}, boots leather share {key['bootsLeatherShare']}")
    for sheet in SHEETS:
        ms = [measure(f) for f in frames_of(sheet)]
        mean = {k: round(float(np.mean([m[k] for m in ms])), 3) for k in ('kneeSteel', 'bootsLeatherShare')}
        out['sheets'][sheet] = {'perFrame': ms, 'mean': mean}
        print(f"{sheet:12s} knee steel {mean['kneeSteel']:6.1f}   boots leather share {mean['bootsLeatherShare']:.2f}")
    (LAB / 'metrics-r6.json').write_text(json.dumps(out, indent=1) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
