#!/usr/bin/env python3
"""Make separated passing and advancing leg drawings for the second art pass."""
import importlib.util
from pathlib import Path

here = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('draw_keyposes', here / 'draw-keyposes.py')
artist = importlib.util.module_from_spec(spec)
spec.loader.exec_module(artist)

# Move the swing hock clear of the supporting shin; keep the hip attached.
artist.POSES['passing'] = {
    'outline': [(50,58),(55,58),(60,59),(64,60),(66,62),(67,64),
                (67,66),(66,68),(65,70),(64,71),(64,72),(65,73),
                (66,74),(64,76),(61,75),(60,73),(60,71),(60,69),
                (61,67),(58,66),(54,65),(50,63)],
    'shadow': [(50,59),(54,59),(55,63),(59,65),(63,66),(62,69),
               (61,71),(61,73),(63,75),(60,74),(59,72),(59,69),(60,67),(55,65)],
    'light': [(56,59),(60,60),(64,61),(66,63),(66,65),(64,66),(60,65),(57,63)],
    'foot': (58,72),
}
artist.POSES['advance']['foot'] = (58,74)
for frame, side, kind, name in [
    (2,'far','passing','far-leg'), (6,'near','passing','near-leg'),
    (3,'far','advance','far-leg'), (7,'near','advance','near-leg'),
]:
    out = here / 'pass2' / f'{frame:02d}'
    out.mkdir(parents=True, exist_ok=True)
    artist.leg(side, kind).save(out / f'{name}.png')
