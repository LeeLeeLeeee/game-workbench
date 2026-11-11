#!/usr/bin/env python3
"""Optional one-shot preview from Aseprite's exported pixels, not an art source."""
from pathlib import Path
import json
from PIL import Image

HERE=Path(__file__).resolve().parent
sheet=Image.open(HERE/'pre-review-sheet.png').convert('RGBA')
durations=[f['duration'] for f in json.loads((HERE/'pre-review-export.json').read_text())['frames']]
frames=[]
for i in range(8):
    frame=sheet.crop((i*96,0,(i+1)*96,84))
    background=Image.new('RGBA',frame.size,(248,247,241,255))
    background.alpha_composite(frame)
    frames.append(background.convert('RGB').resize((384,336),Image.Resampling.NEAREST))
frames[0].save(HERE/'local-preview.gif',save_all=True,append_images=frames[1:],
               duration=durations,disposal=2,optimize=False)
