#!/usr/bin/env python3
"""Redraw the two passing legs as individual pixel outlines, preserving the source paws."""
import importlib.util
from pathlib import Path

here = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('draw_keyposes', here / 'draw-keyposes.py')
artist = importlib.util.module_from_spec(spec)
spec.loader.exec_module(artist)

# Open the swing foot away from the supporting shin. Both outlines are keyed
# explicitly, on the original canvas; they do not depend on a rig or the other route.
artist.POSES['passing'] = {
    'outline': [(50,58),(55,58),(60,60),(63,62),(64,64),(63,66),
                (60,68),(58,70),(58,71),(59,72),(61,74),(58,75),
                (55,73),(54,71),(55,69),(56,67),(54,66),(51,65),(49,63)],
    'shadow': [(50,59),(54,59),(54,64),(57,66),(56,68),(55,71),
               (56,73),(58,75),(55,74),(53,72),(53,70),(54,67),(51,65)],
    'light': [(56,59),(59,60),(62,62),(63,64),(61,66),(58,66),(55,64)],
    'foot': (53,72),
}
for frame, side, name in [(2,'far','far-leg'), (6,'near','near-leg')]:
    out = here / 'pass1' / f'{frame:02d}'
    out.mkdir(parents=True, exist_ok=True)
    artist.leg(side, 'passing').save(out / f'{name}.png')
