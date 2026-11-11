"""Replay actual Aseprite pixel journals against before/ and the exported result.

Earlier journals were reset by an Aseprite JSON-userdata bug. Recover only real
saved history records, and accept the recovery only when every before/after
pixel replays exactly to the final export. No drawing is changed here.
"""
from collections import Counter
import json
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent
experiment = json.loads((ROOT / 'experiment.json').read_text())
results = []
errors = []


def pixels(path):
    a = np.array(Image.open(path).convert('RGBA'))
    a[a[..., 3] == 0] = 0
    return a


for clip in experiment['clips']:
    if clip['method'] != 2:
        continue
    folder = Path(clip['dir'])
    label = f"{clip['asset']}/{clip['motion']}"
    try:
        path = folder / 'pixel-edits.json'
        current = json.loads(path.read_text())
        work = ROOT / 'method-2' / clip['asset'] / 'work'
        history = sorted(work.glob(f"history/*-{clip['motion']}-*.pixel-edits.json"))
        private_work = ROOT / 'method-2' / clip['asset'] / 'work-walk'
        if clip['motion'] == 'walk':
            history += sorted(private_work.glob(f"history/*-{clip['motion']}-*.pixel-edits.json"))
        present = {s['step'] for s in current['steps']}
        missing = {}
        for old_path in history:
            old = json.loads(old_path.read_text())
            for step in old['steps']:
                name = step['step']
                if name in present or name in missing:
                    continue
                missing[name] = (step, [r for r in old['records'] if r['step'] == name], str(old_path))
        records = [r for _, rs, _ in missing.values() for r in rs] + current['records']
        frames = [pixels(folder / 'before' / f'frame-{i}.png') for i in range(8)]
        for i, record in enumerate(records):
            frame = frames[record['frame']]
            x, y = record['x'], record['y']
            if frame[y, x].tolist() != record['before']:
                raise ValueError(f"journal before mismatch at record {i}, {record['step']}, frame {record['frame']}, {x},{y}")
            frame[y, x] = record['after']
        sheet = pixels(folder / 'sheet.png')
        if not all(np.array_equal(frame, sheet[:, 96*i:96*(i+1)]) for i, frame in enumerate(frames)):
            raise ValueError('replayed journal differs from actual Aseprite export')
        if missing:
            backup = folder / 'pixel-edits.pre-root-recovery.json'
            if not backup.exists():
                backup.write_text(path.read_text())
            current['steps'] = [s for s, _, _ in missing.values()] + current['steps']
            current['records'] = records
            current['rootRecovery'] = {
                'reason': 'Earlier Aseprite JSON userdata journal reset',
                'savedHistoryFiles': [p for _, _, p in missing.values()],
                'verification': 'Every before/after record replays exactly from before/ to the final Aseprite export',
            }
            path.write_text(json.dumps(current, ensure_ascii=False, indent=2) + '\n')
        results.append({
            'clip': label, 'exactReplay': True, 'recoveredSteps': list(missing),
            'recordsByKind': dict(Counter(r.get('kind', 'unspecified') for r in records)),
            'editedCoordinatesPerFrame': [len({(r['x'], r['y']) for r in records if r['frame'] == i}) for i in range(8)],
        })
    except (OSError, KeyError, ValueError) as exc:
        errors.append(f'{label}: {exc}')

for asset in ('zombie_sheet', 'werewolf_sheet'):
    base = ROOT / 'method-2' / asset
    try:
        idle, attack = pixels(base / 'idle.png'), pixels(base / 'attack.png')
        if not np.array_equal(idle[:, :96], attack[:, :96]) or not np.array_equal(idle[:, :96], attack[:, -96:]):
            errors.append(f'{asset}: attack must start and finish at natural idle frame 0')
    except OSError as exc:
        errors.append(f'{asset}: {exc}')

(ROOT / 'redraw-audit.json').write_text(json.dumps({'clips': results, 'errors': errors}, ensure_ascii=False, indent=2) + '\n')
print(json.dumps({'exactlyReplayedClips': len(results), 'errors': errors}, ensure_ascii=False))
raise SystemExit(bool(errors))
