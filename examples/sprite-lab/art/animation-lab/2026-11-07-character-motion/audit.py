"""Validate the real Aseprite exports and preserve evidence for this comparison."""
from pathlib import Path
import hashlib
import json
import sys
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent
experiment = json.loads((ROOT / 'experiment.json').read_text())
results = []
errors = []
for source in experiment['sources']:
    current = hashlib.sha256(Path(source['file']).read_bytes()).hexdigest()
    if current != source['sha256']:
        errors.append(f"Source changed: {source['asset']}")
    reference = ROOT / 'references' / f"{source['asset']}.png"
    if hashlib.sha256(reference.read_bytes()).hexdigest() != source['sha256']:
        errors.append(f"Reference copy differs: {source['asset']}")
for clip in experiment['clips']:
    folder = Path(clip['dir'])
    label = f"{clip['method']}/{clip['asset']}/{clip['motion']}"
    output = ROOT / f"method-{clip['method']}" / clip['asset']
    needed = [folder / 'result.json', folder / 'sheet.png', output / f"{clip['motion']}.png",
              output / f"{clip['motion']}.aseprite"]
    if not all(p.exists() for p in needed):
        errors.append(f'Missing reviewed output: {label}')
        continue
    spec = json.loads((folder / 'request.json').read_text())
    review = json.loads((folder / 'result.json').read_text())
    status = json.loads((folder / 'status.json').read_text())
    expected = ([100, 100, 140, 45, 100, 65, 110, 160] if clip['motion'] == 'attack'
                else [160 if clip['motion'] == 'idle' else 120 if clip['asset'] == 'zombie_sheet' else 100] * 8)
    checks = {
        'reviewState': status['state'] == 'review',
        'durationMatches': review['durations'] == expected,
        'asepriteMatchesReview': hashlib.sha256((folder / 'draft.aseprite').read_bytes()).hexdigest() == review['asepriteSha256'],
        'comparisonAsepriteMatches': (folder / 'draft.aseprite').read_bytes() == (output / f"{clip['motion']}.aseprite").read_bytes(),
        'sourceUnpublished': not (folder / 'published.json').exists(),
    }
    im = Image.open(folder / 'sheet.png').convert('RGBA')
    comparison = Image.open(output / f"{clip['motion']}.png").convert('RGBA')
    checks['comparisonPixelsMatch'] = im.size == comparison.size and im.tobytes() == comparison.tobytes()
    checks['canvasMatches'] = im.size == (768, 84)
    rgba = np.array(im)
    checks['binaryAlpha'] = bool(np.isin(rgba[..., 3], [0, 255]).all())
    palette = {tuple(bytes.fromhex(c[1:])) for c in spec['source']['palette']}
    checks['sourcePaletteOnly'] = {tuple(c) for c in rgba[..., :3][rgba[..., 3] == 255].tolist()} <= palette
    frames = [im.crop((96*i, 0, 96*(i+1), 84)) for i in range(8)]
    checks['allFramesNonempty'] = all(f.getbbox() is not None for f in frames)
    unique = len({f.tobytes() for f in frames})
    checks['actualMotion'] = unique > 1
    edge = []
    for i, frame in enumerate(frames):
        a = np.array(frame)[..., 3]
        if a[0].any() or a[-1].any() or a[:, 0].any() or a[:, -1].any():
            edge.append(i+1)
    # An edge pixel is a flag to inspect, not automatic proof of clipping.
    item = dict(clip=label, checks=checks, uniqueFrames=unique,
                bounds=[f.getbbox() for f in frames], edgePixelFrames=edge,
                durations=review['durations'])
    results.append(item)
    errors.extend(f'{label}: {name}' for name, passed in checks.items() if not passed)
report = dict(sourceHashesUnchanged=not any(e.startswith('Source changed') for e in errors),
              clips=results, expectedClips=18, reviewedClips=len(results), errors=errors,
              scope='File validity, provenance, timing and preserved sources. Artistic judgment is in report.md.')
(ROOT / 'audit.json').write_text(json.dumps(report, ensure_ascii=False, indent=2))
print(json.dumps(dict(reviewed=len(results), expected=18, errors=errors), ensure_ascii=False))
sys.exit(bool(errors))
