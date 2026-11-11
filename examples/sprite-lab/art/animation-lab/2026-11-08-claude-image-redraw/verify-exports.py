"""Independently reopen saved Aseprite files and compare the real exports."""
import hashlib
import json
from pathlib import Path
import struct
import subprocess
from PIL import Image

ROOT = Path(__file__).resolve().parent
report = {'clips': [], 'preservedInputs': {}, 'models': {}, 'modelChecks': {},
          'scope': 'File/export checks only; appearance is reviewed separately.'}
for name in ['sonnet', 'opus']:
    model_colors = set()
    model_canvases = set()
    for line in (ROOT / name / 'claude-run.jsonl').read_text().splitlines():
        try:
            event = json.loads(line)
        except json.JSONDecodeError:
            continue
        if event.get('type') == 'system' and event.get('subtype') == 'init':
            report['models'][name] = {'actualModel': event['model'],
                                      'sessionId': event['session_id']}
            break
    for motion in ['idle', 'walk', 'attack']:
        folder = ROOT / name / motion
        ase = folder / 'draft.aseprite'
        destination = ROOT / 'manager' / 'independent-exports' / name / motion
        destination.mkdir(parents=True, exist_ok=True)
        output = destination / 'sheet.png'
        metadata = destination / 'export.json'
        command = ['/opt/homebrew/bin/aseprite', '-b', str(ase),
                   '--sheet-type', 'horizontal', '--sheet', str(output),
                   '--format', 'json-array', '--data', str(metadata)]
        completed = subprocess.run(command, capture_output=True, text=True)
        if completed.returncode or not output.exists():
            raise RuntimeError(f'{name}/{motion}: {completed.stderr} {completed.stdout}')
        header = ase.read_bytes()[:128]
        magic, count, width, height, depth = struct.unpack_from('<5H', header, 4)
        actual = Image.open(output).convert('RGBA')
        delivered = Image.open(folder / 'sheet.png').convert('RGBA')
        meta = json.loads(metadata.read_text())
        frames = meta['frames']
        if isinstance(frames, dict):
            frames = list(frames.values())
        frame_matches = []
        transparent_borders = []
        for index in range(4):
            path = folder / 'frames' / f'{index:02}.png'
            expected = actual.crop((index * width, 0, (index + 1) * width, height))
            image = Image.open(path).convert('RGBA')
            frame_matches.append(image.size == expected.size and image.tobytes() == expected.tobytes())
            alpha = expected.getchannel('A')
            transparent_borders.append(all(alpha.crop(box).getbbox() is None for box in
                                           [(0, 0, width, 1), (0, height - 1, width, height),
                                            (0, 0, 1, height), (width - 1, 0, width, height)]))
        checks = {'asepriteHeader': magic == 0xA5E0, 'fourFrames': count == 4 and len(frames) == 4,
                  'rgbaDepth': depth == 32, 'allowedCanvas': (width, height) in [(96, 84), (128, 112)],
                  'stripSize': actual.size == (width * 4, height),
                  'sheetMatchesIndependentExport': actual.size == delivered.size and actual.tobytes() == delivered.tobytes(),
                  'framePngsMatchExport': all(frame_matches),
                  'transparentOuterBorders': all(transparent_borders),
                  'binaryAlpha': set(actual.getchannel('A').getdata()).issubset({0, 255}),
                  'fourDurations200ms': [frame['duration'] for frame in frames] == [200] * 4}
        colors = sorted({pixel[:3] for pixel in actual.getdata() if pixel[3]})
        model_colors.update(colors)
        model_canvases.add((width, height))
        report['clips'].append({'model': name, 'motion': motion, 'canvas': [width, height],
                                'colors': len(colors), 'checks': checks,
                                'asepriteSha256': hashlib.sha256(ase.read_bytes()).hexdigest(),
                                'command': command, 'exitCode': completed.returncode})
    report['modelChecks'][name] = {
        'commonCanvas': len(model_canvases) == 1,
        'combinedPaletteAtMost48': len(model_colors) <= 48,
        'combinedColorCount': len(model_colors),
    }

preserved = json.loads((ROOT / 'preserved-inputs.json').read_text())
changed = [record['file'] for record in preserved
           if not Path(record['file']).exists() or
           hashlib.sha256(Path(record['file']).read_bytes()).hexdigest() != record['sha256']]
report['preservedInputs'] = {'count': len(preserved), 'changed': changed}
references = json.loads((ROOT / 'inputs.json').read_text())
changed_references = [record['copy'] for record in references
                      if hashlib.sha256((ROOT / record['copy']).read_bytes()).hexdigest() != record['sha256']]
report['sourceCopies'] = {'count': len(references), 'changed': changed_references}
report['passed'] = (not changed and not changed_references
                    and all(all(clip['checks'].values()) for clip in report['clips'])
                    and all(check['commonCanvas'] and check['combinedPaletteAtMost48']
                            for check in report['modelChecks'].values()))
(ROOT / 'manager-verification.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
print(json.dumps({'passed': report['passed'], 'clips': len(report['clips']),
                  'changedPriorInputs': len(changed),
                  'failedChecks': [{key: clip[key] for key in ['model', 'motion']} |
                                   {'failed': [key for key, ok in clip['checks'].items() if not ok]}
                                   for clip in report['clips'] if not all(clip['checks'].values())]}, indent=2))
if not report['passed']:
    raise SystemExit(1)
