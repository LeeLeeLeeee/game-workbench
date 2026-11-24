"""One command for the part-rig motion process (tools/animate/PART_RIG.md, 2026-11-21).

  python3 -B tools/animate/rigmotion.py plan  --rig <rig dir> --plan <poses.json> --original <기준그림.png> [--keep "#rrggbb,..."]
  python3 -B tools/animate/rigmotion.py build --rig <rig dir> --plan <poses.json> --original <기준그림.png> \\
                                              --root <PARTRIG_ROOT> --char <name> [--tag attack] [--keep ...] [--aseprite]

plan   checks the plan alone (motion_check.py without frames) -> <plan dir>/check-<tag>/. Fix the plan until it passes
       before drawing anything.
build  checks the plan, then writes the partrig character (rig_partrig.py, keeping touched variants at unchanged
       angles), renders it with partrig preview_data, and checks the frames against the rig as built from untouched
       variants (motion_check.py --built) -> <root>/<char>/build/<tag>-frames/, <root>/<char>/build/<tag>-check/.
       --aseprite also (re)builds <root>/<char>/<char>.aseprite with partrig rig_build.
Prints one JSON summary; exit 0 when every hard rule passes.
"""
import argparse
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
sys.path.insert(0, str(HERE))
import rig_partrig  # noqa: E402


def check(args, out, frames=None, built=None, palette=None):
    cmd = [sys.executable, '-B', str(HERE / 'motion_check.py'), '--rig', args.rig, '--poses', args.plan,
           '--original', args.original, '--out', str(out)]
    if args.keep:
        cmd += ['--keep', args.keep]
    if frames:
        cmd += ['--frames', str(frames)]
    if built:
        cmd += ['--built', str(built), '--palette', str(palette)]
    subprocess.run(cmd, capture_output=True, text=True)
    r = json.loads((out / 'check.json').read_text(encoding='utf-8'))
    return {'pass': r['pass'], 'fails': [x['text'] for x in r['fails']], 'warnings': len(r['warnings']),
            'feedback': str(out / 'feedback.md'), 'sheet': str(out / 'sheet.png')}


def partrig(root, tool, payload):
    env = {'PARTRIG_ROOT': str(Path(root).resolve()), 'PYTHONPATH': str(REPO / 'tools/partrig'), 'PYTHONDONTWRITEBYTECODE': '1',
           'PATH': __import__('os').environ.get('PATH', '')}
    r = subprocess.run([sys.executable, '-m', 'partrig', tool, json.dumps(payload)], capture_output=True, text=True, env=env)
    try:
        return json.loads(r.stdout)
    except json.JSONDecodeError:
        return {'ok': False, 'error': {'message': (r.stdout + r.stderr)[-600:]}}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('step', choices=['plan', 'build'])
    ap.add_argument('--rig', required=True)
    ap.add_argument('--plan', required=True)
    ap.add_argument('--original', required=True)
    ap.add_argument('--keep', default='')
    ap.add_argument('--root')
    ap.add_argument('--char')
    ap.add_argument('--tag', default='attack')
    ap.add_argument('--aseprite', action='store_true')
    args = ap.parse_args()
    plan_check = check(args, Path(args.plan).parent / f'check-{args.tag}')
    summary = {'plan': plan_check}
    if args.step == 'plan' or not plan_check['pass']:
        print(json.dumps(summary, ensure_ascii=False, indent=1))
        sys.exit(0 if plan_check['pass'] else 1)
    if not (args.root and args.char):
        sys.exit('build needs --root and --char')
    made = rig_partrig.build(args.rig, args.plan, args.root, args.char, args.tag)
    summary['rig'] = {'kept': len(made['kept']), 'new': made['new']}
    char_dir = Path(args.root) / args.char
    with tempfile.TemporaryDirectory() as tmp:
        # the same plan with nothing touched: what the drawing is compared with
        fresh_root = Path(tmp)
        colors = char_dir / f'{args.char}.colors.json'
        ramps = json.loads(colors.read_text(encoding='utf-8'))['ramps']
        rig_partrig.build(args.rig, args.plan, fresh_root, args.char, args.tag, ramps=ramps)
        pv = partrig(args.root, 'preview_data', {'dir': args.char, 'tags': [args.tag], 'scale': [1], 'bg': ['light']})
        if not pv.get('ok'):
            summary['preview'] = pv.get('error')
            print(json.dumps(summary, ensure_ascii=False, indent=1))
            sys.exit(1)
        frames = char_dir / 'build' / f'{args.tag}-frames'
        shutil.rmtree(frames, ignore_errors=True)
        frames.mkdir(parents=True)
        src = char_dir / 'build' / 'preview' / 'frames'
        for i in range(len(json.loads(Path(args.plan).read_text(encoding='utf-8'))['poses'])):
            shutil.copy(src / f'{args.tag}-{i + 1}.png', frames / f'frame-{i}.png')
        summary['frames'] = check(args, char_dir / 'build' / f'{args.tag}-check', frames,
                                  fresh_root / args.char, Path(args.root) / 'palettes' / f'{args.char}.gpl')
    summary['frames']['dir'] = str(frames)
    if args.aseprite:
        (char_dir / f'{args.char}.aseprite').unlink(missing_ok=True)
        b = partrig(args.root, 'rig_build', {'char': args.char, 'dir': args.char})
        summary['aseprite'] = b.get('path') if b.get('ok') else b.get('error')
    print(json.dumps(summary, ensure_ascii=False, indent=1))
    sys.exit(0 if summary['frames']['pass'] else 1)


if __name__ == '__main__':
    main()
