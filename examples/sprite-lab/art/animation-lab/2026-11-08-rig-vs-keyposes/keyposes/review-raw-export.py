#!/usr/bin/env python3
"""Run clip.py review while keeping its verified sheet byte-identical to Aseprite.

clip.py normally decodes and re-encodes the sheet with Pillow. The RGBA pixels
are unchanged but the PNG bytes differ. This local adapter captures a fresh
actual Aseprite export and, only after comparing every RGBA pixel with the
image clip.py validated, writes those exact PNG bytes at clip.py's save step.
No project tool is modified, and all original review checks still run.
"""
from pathlib import Path
from PIL import Image
import hashlib
import runpy
import shutil
import subprocess
import sys

here = Path(__file__).resolve().parent
repo = here.parents[5]
walk = here / 'walk'
draft = walk / 'draft.aseprite'
raw = here / 'actual-export.png'
data = here / 'actual-export.json'
sha = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
draft_hash = sha(draft)
subprocess.run([
    '/opt/homebrew/bin/aseprite', '-b', '--list-tags', '--list-layers',
    str(draft), '--sheet-type', 'horizontal', '--format', 'json-array',
    '--sheet', str(raw), '--data', str(data),
], check=True)
if sha(draft) != draft_hash:
    raise RuntimeError('draft changed during independent export')
with Image.open(raw) as opened:
    exported = opened.convert('RGBA')
expected_raw_hash = sha(raw)
original_save = Image.Image.save

def exact_export_save(image, destination, *args, **kwargs):
    if Path(destination).resolve() != (walk / 'sheet.png').resolve():
        return original_save(image, destination, *args, **kwargs)
    if image.mode != 'RGBA' or image.size != exported.size or image.tobytes() != exported.tobytes():
        raise RuntimeError('clip review image differs from the fresh Aseprite export')
    if sha(raw) != expected_raw_hash or sha(draft) != draft_hash:
        raise RuntimeError('export or draft changed during review')
    shutil.copyfile(raw, destination)

Image.Image.save = exact_export_save
sys.argv = [str(repo / 'tools/animate/clip.py'), 'review', str(walk), '--notes', 'review.md']
runpy.run_path(sys.argv[0], run_name='__main__')
