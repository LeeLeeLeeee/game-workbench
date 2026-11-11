"""Summarise a request's pixel-edits.json (written by lua/apply_patch.lua inside Aseprite) into pixel-edits-summary.json/.md.
   python3 summarize_edits.py <request-folder>
Nothing is invented: every number is counted from the journal records."""
import json, sys
from pathlib import Path
from collections import defaultdict, Counter

KIND_TEXT = {
    'transform': 'TRANSFORMED: existing pixels moved/copied/sheared/rebuilt by a rule (block shifts, seam repeat/drop, column compress, shear, anchor copy, debris clear). Not hand drawing.',
    'recolor': 'RECOLOURED: pixels kept in place but re-mapped to another palette colour inside a stated region (colour consistency with the idle anchor).',
    'redraw': 'REDRAWN: pixels whose new value was authored by hand (ASCII patch / explicit pixel list) as a drawing decision (ears, chest patch, joints, outline notches, refills, repairs).',
}


def main():
    d = Path(sys.argv[1])
    j = json.loads((d / 'pixel-edits.json').read_text())
    recs = j['records']
    meta = j['meta']
    per_patch = defaultdict(list)
    for r in recs:
        per_patch[(r['step'], r['patch'], r['frame'], r['kind'], r['reason'])].append(r)
    rows = []
    for (step, patch, frame, kind, reason), rs in per_patch.items():
        xs = [r['x'] for r in rs]; ys = [r['y'] for r in rs]
        rows.append({'step': step, 'patch': patch, 'frame': frame, 'kind': kind, 'pixels': len(rs),
                     'bbox': [min(xs), min(ys), max(xs), max(ys)], 'reason': reason})
    rows.sort(key=lambda r: (r['step'], r['frame'], r['patch']))
    by_kind = Counter(r['kind'] for r in recs)
    by_frame_kind = defaultdict(Counter)
    for r in recs:
        by_frame_kind[r['frame']][r['kind']] += 1
    out = {'asset': meta['asset'], 'clip': meta['clip'], 'requestId': meta['requestId'], 'model': meta['model'], 'tool': meta['tool'],
           'steps': [{'step': s['step'], 'patches': s['patches'], 'aseprite': s.get('aseprite')} for s in j['steps']],
           'totalRecords': len(recs), 'byKind': dict(by_kind),
           'byFrameAndKind': {f'F{f}': dict(c) for f, c in sorted(by_frame_kind.items())},
           'kindMeaning': KIND_TEXT, 'patches': rows}
    (d / 'pixel-edits-summary.json').write_text(json.dumps(out, indent=2, ensure_ascii=False))
    md = [f"# pixel-edits summary - {meta['asset']} / {meta['clip']} ({meta['requestId']})", '',
          f"Counted from `pixel-edits.json` (journal written inside Aseprite by `lua/apply_patch.lua`, one record per changed pixel with before/after RGBA, reason, kind, patch, step). Model: {meta['model']}.", '',
          f"Total records: **{len(recs)}** - " + ', '.join(f'{k}: {v}' for k, v in sorted(by_kind.items())), '']
    for k, t in KIND_TEXT.items():
        if k in by_kind:
            md.append(f'- **{k}** - {t}')
    md += ['', '## Per frame', '', '| frame | ' + ' | '.join(sorted(by_kind)) + ' |', '|---|' + '---|' * len(by_kind)]
    for f, c in sorted(by_frame_kind.items()):
        md.append(f'| F{f} | ' + ' | '.join(str(c.get(k, 0)) for k in sorted(by_kind)) + ' |')
    md += ['', '## Per patch (step, frame, kind, pixels, bbox x0,y0,x1,y1, reason)', '']
    for r in rows:
        md.append(f"- `{r['step']}` / {r['patch']} / F{r['frame']} / {r['kind']} / {r['pixels']} px / {r['bbox']} - {r['reason']}")
    (d / 'pixel-edits-summary.md').write_text('\n'.join(md) + '\n')
    print(d.name, 'records', len(recs), dict(by_kind), '->', 'pixel-edits-summary.json/.md')


if __name__ == '__main__':
    main()
