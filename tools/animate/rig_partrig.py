"""A part rig (rig2d bones + parts) and a motion plan -> a partrig character data folder (2026-11-21).

  python3 -B tools/animate/rig_partrig.py --rig <rig dir> --plan <poses.json> --root <PARTRIG_ROOT> --char <name>
                                          [--tag attack] [--tol 2.5] [--ramps ramps.json]

Writes <root>/<char>/parts/<part>.<variant>.json, parts/parts.json, motions/<tag>.json, <char>.colors.json and
<root>/palettes/<char>.gpl, which partrig's preview_data / rig_build read (tools/partrig/README.md).

- One layer per rig slot, back to front in the rig's slot order.
- A variant is the rig part turned once (RotSprite, as rig2d draws it); a later frame whose angle is within --tol of
  a variant already made reuses it. Every part keeps its setup drawing as 'base'.
- A frame places each variant where rig2d would draw it (offsets make the partrig formula exact) and gives the plan's
  front-back order (poses[].order) as partrig z.
- A variant file already in <root>/<char>/parts with the same name and pivot is kept as it is: touch-ups survive a
  plan change, and only variants at new angles come out untouched. Other tags' motions stay.
- Palette ramps come from --ramps ({ramp: [hex dark -> light]}) or are grouped by hue from the rig's symbols.
How this fits the process: tools/animate/PART_RIG.md.
"""
import argparse
import colorsys
import json
import sys
import tempfile
from contextlib import contextmanager
from pathlib import Path

import numpy as np

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / 'tools/make'))
sys.path.insert(0, str(REPO / 'tools/partrig'))
import rig2d  # noqa: E402
from _common.files import replace_bytes  # noqa: E402
from partrig.rig_build import SYMBOLS as SYM  # noqa: E402


def luma(h):
    r, g, b = bytes.fromhex(h[1:])
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def auto_ramps(colours):
    """Group colours into ramps by hue (greys together), each dark -> light; a lone colour joins the nearest ramp."""
    groups = {}
    for c in colours:
        r, g, b = (v / 255 for v in bytes.fromhex(c[1:]))
        h, s, v = colorsys.rgb_to_hsv(r, g, b)
        key = 'grey' if s < 0.22 or v < 0.12 else f'h{int(((h * 360 + 15) % 360) // 30)}'
        groups.setdefault(key, []).append(c)

    def hue_of(cs):
        return np.mean([colorsys.rgb_to_hsv(*(v / 255 for v in bytes.fromhex(c[1:])))[0] for c in cs]) * 360

    while any(len(cs) < 2 for cs in groups.values()) and len(groups) > 1:
        k = next(k for k, cs in groups.items() if len(cs) < 2)
        lone = groups.pop(k)
        near = min(groups, key=lambda o: min(abs(hue_of(lone) - hue_of(groups[o])), 360 - abs(hue_of(lone) - hue_of(groups[o]))))
        groups[near] += lone
    ramps = []
    for _, cs in sorted(groups.items()):                  # partrig ramps hold at most 8: split a big group by hue
        cs = sorted(cs, key=lambda c: colorsys.rgb_to_hsv(*(v / 255 for v in bytes.fromhex(c[1:])))[0])
        n = -(-len(cs) // 8)
        size = -(-len(cs) // n)
        ramps += [cs[i:i + size] for i in range(0, len(cs), size)]
    return {f'r{i}': sorted(cs, key=luma) for i, cs in enumerate(ramps)}


def vname(deg):
    return 'base' if deg == 0 else ('p' if deg > 0 else 'n') + f'{abs(deg):05.1f}'.replace('.', '_')


def fixed_angle(deg):
    return round((float(deg) + 180) % 360 - 180, 1)


def build(rig_dir, plan_file, root, char, tag='attack', tol=2.5, ramps=None, pinned=None, fixed=()):
    rig, parts = rig2d.load(Path(rig_dir))
    plan = json.loads(Path(plan_file).read_text(encoding='utf-8'))
    poses = sorted(plan['poses'], key=lambda p: p['frame'])
    out = Path(root) / char
    bones = {b['name']: b for b in rig['bones']}
    slots = rig['slots']
    order = [s['name'] for s in slots]
    colours = sorted({v.lower() for v in rig['symbols'].values() if v})
    outline = min(colours, key=luma)
    made_colours = out / f'{char}.colors.json'
    if ramps is None and made_colours.exists():      # keep the letters touched variants were drawn with
        ramps = json.loads(made_colours.read_text(encoding='utf-8'))['ramps']
    ramps = ramps or auto_ramps([c for c in colours if c != outline])
    names = ['outline'] + [f'{r}.{i}' for r, cs in ramps.items() for i in range(len(cs))]
    flat = [outline] + [c.lower() for cs in ramps.values() for c in cs]
    if len(flat) + 1 > len(SYM):
        raise SystemExit(f'{len(flat)} colours: partrig symbols hold {len(SYM) - 1}')
    hex_to_sym = {c: SYM[i + 1] for i, c in enumerate(flat)}
    ramp_of = {SYM[i + 1]: n.split('.')[0] for i, n in enumerate(names)}

    slot_of = {b: s['name'] for s in slots for b in s.get('bones', [s['bone']])}
    parent_part = {}
    for s in slots:
        b = s['bone']
        while bones[b]['parent'] is not None and slot_of.get(bones[b]['parent'], s['name']) == s['name']:
            b = bones[b]['parent']
        up = bones[b]['parent']
        parent_part[s['name']] = slot_of.get(up) if up else None

    frames = []
    for p in poses:
        key = {k: p[k] for k in ('rot', 'world', 'move', 'ik', 'attach', 'order') if k in p}
        W = rig2d.solve(rig, rig2d.sample({'keys': [{'t': 0, **key}]}, 0))
        frames.append({s['name']: (float(W[s['bone']][0]), np.round(W[s['bone']][1]).astype(int)) for s in slots})

    variants, use = {n: [0.0] for n in order}, []
    pinned = {**(pinned or {}), **{i: {n: fixed_angle(deg) for n, (deg, _) in frames[i - 1].items()} for i in fixed}}
    for pick in pinned.values():
        for n, deg in pick.items():
            if deg not in variants[n]:
                variants[n].append(deg)
    for i, f in enumerate(frames, 1):
        if i in pinned:
            use.append(pinned[i])
            continue
        pick = {}
        for n in order:
            deg = f[n][0]
            near = 0.05 if abs(deg) < 0.05 else tol
            hit = next((v for v in variants[n] if abs(((v - deg + 180) % 360) - 180) <= near), None)
            if hit is None:
                hit = round(deg, 1)
                variants[n].append(hit)
            pick[n] = hit
        use.append(pick)

    tiles = {}
    for s in slots:
        n, sp = s['name'], np.array(bones[s['bone']]['pivot'], float)
        for deg in variants[n]:
            big = np.zeros((rig['canvas'][1] + 80, rig['canvas'][0] + 80, 4), np.uint8)
            rig2d.draw(big, s['part'], parts[s['part']], sp, sp + 40, deg)
            ys, xs = np.nonzero(big[..., 3])
            x0, y0 = xs.min(), ys.min()
            crop = big[y0:ys.max() + 1, x0:xs.max() + 1]
            ref = (sp + 40).astype(int) - [x0, y0]
            anchors = {}
            for c in order:
                if parent_part[c] == n:
                    cj = np.array(bones[slots[order.index(c)]['bone']]['pivot'], float)
                    anchors[c] = [int(round(v)) for v in sp + rig2d.rot(cj - sp, deg) - sp + ref]
            rows = [''.join(hex_to_sym['#%02x%02x%02x' % tuple(crop[y, x, :3])] if crop[y, x, 3] else '.'
                            for x in range(crop.shape[1])) for y in range(crop.shape[0])]
            tiles[(n, deg)] = {'rows': rows, 'ref': [int(v) for v in ref], 'anchors': anchors}

    (out / 'parts').mkdir(parents=True, exist_ok=True)
    (out / 'motions').mkdir(exist_ok=True)
    kept, made = [], []
    files = {}
    for n in order:
        for deg in variants[n]:
            f = out / 'parts' / f'{n}.{vname(deg)}.json'
            t = tiles[(n, deg)]
            old = json.loads(f.read_text(encoding='utf-8')) if f.exists() else None
            if old and old.get('ref') == t['ref']:
                files[f] = old
                kept.append(f.stem)
            else:
                files[f] = {'part': n, 'variant': vname(deg), 'ref': t['ref'], 'anchors': t['anchors'], 'open_region': [],
                            'budget': None, 'rows': t['rows']}
                made.append(f.stem)
    for f in (out / 'parts').glob('*.*.json'):        # other tags' variants stay in the character
        if f not in files and f.name != 'parts.json':
            files[f] = json.loads(f.read_text(encoding='utf-8'))
    size = {n: [0, 0] for n in order}
    for v in files.values():
        w, h = max(map(len, v['rows'])), len(v['rows'])
        size[v['part']] = [max(size[v['part']][0], w), max(size[v['part']][1], h)]
    for f, v in files.items():
        W, H = size[v['part']]
        v['rows'] = [r.ljust(W, '.') for r in v['rows']] + ['.' * W] * (H - len(v['rows']))
        v['tile_size'] = [W, H]
        v['ramps'] = sorted({ramp_of[ch] for r in v['rows'] for ch in r if ch in ramp_of and ramp_of[ch] != 'outline'})
        replace_bytes(f, (json.dumps(v, ensure_ascii=False, indent=1) + '\n').encode('utf-8'))
    by_part = {n: sorted(v['variant'] for v in files.values() if v['part'] == n) for n in order}
    part_ramps = {n: sorted({r for v in files.values() if v['part'] == n for r in v['ramps']}) for n in order}
    layers = [{'layer': i + 1, 'part': n, 'tile_size': size[n], 'parent': parent_part[n], 'attach': n if parent_part[n] else None,
               'slack': 1, 'base_variant': 'base', 'budget': {'dw': [-12, 12], 'dh': [-12, 12], 'dpx': [-60, 60]},
               'kind': 'body', 'variants': by_part[n]} for i, n in enumerate(order)]
    symbols = {'.': 'transparent', **{SYM[i + 1]: nm for i, nm in enumerate(names)}}
    (out / 'parts' / 'parts.json').write_text(json.dumps({
        'char': char, 'canvas': rig['canvas'], 'ground_y': rig['ground_y'], 'base_tag': tag, 'airborne_tags': [],
        'facing': 'right', 'palette': f'palettes/{char}.gpl', 'colors': f'{char}/{char}.colors.json', 'symbols': symbols,
        'layers': layers, 'groups': {}, 'rules': []}, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    (out / f'{char}.colors.json').write_text(json.dumps({'outline': outline, 'ramps': ramps, 'material_order': list(ramps),
                                                         'parts': part_ramps}, indent=1) + '\n', encoding='utf-8')
    (Path(root) / 'palettes').mkdir(exist_ok=True)
    (Path(root) / 'palettes' / f'{char}.gpl').write_text('\n'.join(
        ['GIMP Palette', f'Name: {char}', 'Columns: 8', '#', '0 0 0 transparent']
        + [' '.join(str(v) for v in bytes.fromhex(c[1:])) + f' {nm}' for c, nm in zip(flat, names)]) + '\n', encoding='utf-8')

    out_frames = []
    for k, (f, pick) in enumerate(zip(frames, use)):
        want = poses[k].get('order', {})
        drawn = [n for _, _, n in sorted((want.get(n, 0), i, n) for i, n in enumerate(order))]
        z = {n: i - order.index(n) for i, n in enumerate(drawn)}       # partrig draws by (layer + z, z)
        pos = {n: (f[n][1] - files[out / 'parts' / f'{n}.{vname(pick[n])}.json']['ref']).tolist() for n in order}
        entries = []
        for n in order:
            e = {'part': n, 'variant': vname(pick[n]), 'z': z[n]}
            if parent_part[n] is None:
                e.update(at=pos[n], offset=[0, 0], pos=pos[n])
            else:
                par = parent_part[n]
                anchor = files[out / 'parts' / f'{par}.{vname(pick[par])}.json']['anchors'][n]
                ref = files[out / 'parts' / f'{n}.{vname(pick[n])}.json']['ref']
                e.update(anchor=f'{par}.{n}', offset=[int(pos[n][i] - pos[par][i] - anchor[i] + ref[i]) for i in (0, 1)],
                         pos=pos[n])
            entries.append(e)
        out_frames.append({'label': f'{tag}:{k + 1}', 'ms': poses[k].get('ms', 100), 'note': poses[k].get('note', ''),
                           'parts': entries})
    (out / 'motions' / f'{tag}.json').write_text(json.dumps({
        'tag': tag, 'direction': 'forward', 'repeat': 0,
        'formula': 'pos = pos[parent] + parent.anchors[anchor] - ref + offset; root uses at', 'frames': out_frames},
        ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    return {'variants': {n: len(v) for n, v in variants.items()}, 'kept': kept, 'new': made, 'dir': str(out)}


def build_preview(rig_dir, plan_file, root, char, tag, pinned=None, fixed=()):
    from partrig import tools

    made = build(rig_dir, plan_file, root, char, tag, pinned=pinned, fixed=fixed)
    preview, _ = tools.call('preview_data', {'dir': char, 'tags': [tag], 'scale': [1], 'bg': ['light']},
                            root=Path(root))
    return made, preview


@contextmanager
def pristine_build(rig_dir, plan_file, root, char, tag, pinned=None, fixed=()):
    """Build untouched variants with the same palette as the character under review."""
    colors = Path(root) / char / f'{char}.colors.json'
    ramps = json.loads(colors.read_text(encoding='utf-8'))['ramps']
    with tempfile.TemporaryDirectory() as tmp:
        build(rig_dir, plan_file, tmp, char, tag, ramps=ramps, pinned=pinned, fixed=fixed)
        yield Path(tmp) / char


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--rig', required=True)
    ap.add_argument('--plan', required=True)
    ap.add_argument('--root', required=True)
    ap.add_argument('--char', required=True)
    ap.add_argument('--tag', default='attack')
    ap.add_argument('--tol', type=float, default=2.5)
    ap.add_argument('--ramps')
    a = ap.parse_args()
    ramps = json.loads(Path(a.ramps).read_text(encoding='utf-8')) if a.ramps else None
    print(json.dumps(build(a.rig, a.plan, a.root, a.char, a.tag, a.tol, ramps), ensure_ascii=False))


if __name__ == '__main__':
    main()
