"""Driver for the method-2 redraw workflow.  Python plans/compiles patches and renders previews;
Aseprite (Lua, lua/zombie_apply_patch.lua) applies them and writes pixel-edits.json.

  tool.py export  ASSET CLIP                     export current draft frames -> cur/<asset>-<clip>/f{i}.png (via Aseprite Lua)
  tool.py dump    ASSET CLIP FRAME x0 y0 x1 y1   ASCII dump (palette chars, '.' transparent) of the current draft
  tool.py dumpkey ASSET KEY x0 y0 x1 y1          ASCII dump of a raw key (no baseline shift)
  tool.py dumpref ASSET x0 y0 x1 y1              ASCII dump of the registered reference
  tool.py apply   ASSET CLIP PATCHFILE [--dry]   compile patch file, apply in Aseprite, re-export, report
  tool.py view    ASSET CLIP OUT [--frames 0,1,..] [--zoom N] [--crop x0,y0,x1,y1] [--bg r,g,b]
"""
import json, os, re, shlex, subprocess, sys, shutil, time
from pathlib import Path
import numpy as np
from PIL import Image
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE / 'lib'))
import lib
sys.path.insert(0, str(HERE / 'lib'))
from zoomview import render

MODEL = 'claude-sonnet-5-5 (Claude Sonnet 5.5, effort max)'


def D(asset, clip): return lib.CLIPS[asset][clip]
def curdir(asset, clip):
    p = HERE / 'cur' / f'{asset[:3]}-{clip}'; p.mkdir(parents=True, exist_ok=True); return p


def run_lua(script, params):
    cmd = [lib.ASEPRITE, '-b']
    for k, v in params.items():
        cmd += ['--script-param', f'{k}={v}']
    cmd += ['--script', str(script)]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
    return r


def export(asset, clip):
    cd = curdir(asset, clip)
    r = run_lua(HERE / 'lua/zombie_export_frames.lua', {'draft': D(asset, clip) / 'draft.aseprite', 'outdir': cd, 'prefix': 'f'})
    if r.returncode != 0:
        raise SystemExit(f'export failed rc={r.returncode}\n{r.stdout}\n{r.stderr}')
    return r.stdout.strip()


def frames(asset, clip):
    cd = curdir(asset, clip)
    out = []
    for i in range(8):
        a = np.array(Image.open(cd / f'f{i}.png').convert('RGBA'))
        a[a[..., 3] == 0] = 0
        out.append(a)
    return out


def parse_attrs(line):
    parts = shlex.split(line)
    head, attrs = parts[0], {}
    name = parts[1] if len(parts) > 1 and '=' not in parts[1] else None
    for p in parts[1:]:
        if '=' in p:
            k, v = p.split('=', 1); attrs[k] = v
    return head, name, attrs


def pix(a): return [int(v) for v in a]


def compile_patchfile(asset, clip, text, fr):
    """Return list of patches (job format). `fr` is the working copy of the 8 frames; it is updated as patches compile."""
    c2rgb, rgb2c = lib.char_maps(asset)
    lines = text.splitlines()
    patches, i = [], 0
    while i < len(lines):
        ln = lines[i].rstrip('\n')
        if not ln.strip() or ln.lstrip().startswith('#'):
            i += 1; continue
        head, name, at = parse_attrs(ln)
        kind = at.get('kind', 'redraw'); reason = at.get('reason', '')
        frame = int(at['frame'])
        if head == '@patch':
            x0, y0 = int(at['x']), int(at['y'])
            rows = []
            i += 1
            while not lines[i].startswith('@end'):
                if lines[i].strip() and not lines[i].lstrip().startswith('#'):
                    rows.append(lines[i].rstrip())
                i += 1
            w = len(rows[0])
            for r in rows: assert len(r) == w, f'{name}: ragged row {r!r} ({len(r)} vs {w})'
            lst = []
            for dy, r in enumerate(rows):
                for dx, ch in enumerate(r):
                    if ch == '~': continue
                    x, y = x0 + dx, y0 + dy
                    cur = fr[frame][y, x]
                    after = [0, 0, 0, 0] if ch == '.' else [*c2rgb[ch], 255]
                    before = pix(cur) if cur[3] else [0, 0, 0, 0]
                    if before != after:
                        lst.append({'x': x, 'y': y, 'before': before, 'after': after})
                        fr[frame][y, x] = after
            patches.append({'name': name, 'frame': frame, 'kind': kind, 'reason': reason, 'ops': [{'op': 'pixels', 'list': lst}]})
        elif head == '@px':
            toks = []
            i += 1
            while not lines[i].startswith('@end'):
                if lines[i].strip() and not lines[i].lstrip().startswith('#'):
                    toks += lines[i].split()
                i += 1
            lst = []
            for t in toks:
                pos, ch = t.split('=')
                x, y = [int(v) for v in pos.split(',')]
                cur = fr[frame][y, x]
                after = [0, 0, 0, 0] if ch == '.' else [*c2rgb[ch], 255]
                before = pix(cur) if cur[3] else [0, 0, 0, 0]
                if before != after:
                    lst.append({'x': x, 'y': y, 'before': before, 'after': after})
                    fr[frame][y, x] = after
            patches.append({'name': name, 'frame': frame, 'kind': kind, 'reason': reason, 'ops': [{'op': 'pixels', 'list': lst}]})
        elif head == '@copy':
            # copy rect from a source frame (current draft frame N, or "clip:<clip>:<n>" of another clip's draft) at an offset
            x0, y0, x1, y1 = [int(v) for v in at['rect'].split(',')]
            dx, dy = [int(v) for v in at.get('to', '0,0').split(',')]
            mode = at.get('mode', 'opaque')       # opaque: transparent source pixels do not overwrite; all: replace rect fully
            src = at.get('src', str(frame))
            if src.startswith('clip:'):
                _, sclip, sn = src.split(':'); sfr = frames(asset, sclip)[int(sn)]
            elif src.startswith('before:'):
                sfr = lib.load_png(D(asset, clip) / 'before' / f'frame-{int(src.split(":")[1])}.png')
            elif src == 'ref':
                sfr = lib.load_png(D(asset, clip) / 'reference.png')
            elif src.startswith('key:'):
                sfr = lib.load_png(lib.M2 / asset / 'keys' / f'{int(src.split(":")[1]):02d}.png')
            else:
                sfr = fr[int(src)].copy()
            lst = []
            if mode == 'all':
                # clear the whole destination rect first, then paste
                for y in range(y0 + dy, y1 + dy + 1):
                    for x in range(x0 + dx, x1 + dx + 1):
                        cur = fr[frame][y, x]; before = pix(cur) if cur[3] else [0, 0, 0, 0]
                        s = sfr[y - dy, x - dx] if (x0 <= x - dx <= x1 and y0 <= y - dy <= y1) else np.zeros(4, np.uint8)
                        after = pix(s) if s[3] else [0, 0, 0, 0]
                        if before != after:
                            lst.append({'x': x, 'y': y, 'before': before, 'after': after}); fr[frame][y, x] = after
            else:
                for y in range(y0, y1 + 1):
                    for x in range(x0, x1 + 1):
                        s = sfr[y, x]
                        if not s[3]: continue
                        xx, yy = x + dx, y + dy
                        cur = fr[frame][yy, xx]; before = pix(cur) if cur[3] else [0, 0, 0, 0]
                        after = pix(s)
                        if before != after:
                            lst.append({'x': xx, 'y': yy, 'before': before, 'after': after}); fr[frame][yy, xx] = after
            patches.append({'name': name, 'frame': frame, 'kind': kind, 'reason': reason, 'ops': [{'op': 'pixels', 'list': lst}]})
        elif head == '@clear':
            x0, y0, x1, y1 = [int(v) for v in at['rect'].split(',')]
            only = at.get('only')
            lst = []
            for y in range(y0, y1 + 1):
                for x in range(x0, x1 + 1):
                    cur = fr[frame][y, x]
                    if not cur[3]: continue
                    if only and rgb2c.get(tuple(int(v) for v in cur[:3])) not in only: continue
                    lst.append({'x': x, 'y': y, 'before': pix(cur), 'after': [0, 0, 0, 0]}); fr[frame][y, x] = 0
            patches.append({'name': name, 'frame': frame, 'kind': kind, 'reason': reason, 'ops': [{'op': 'pixels', 'list': lst}]})
        elif head in ('@line', '@rect'):
            color = c2rgb[at['color']] if at['color'] != '.' else None
            col = [*color, 255] if color else [0, 0, 0, 0]
            if head == '@line':
                x0, y0 = [int(v) for v in at['p0'].split(',')]; x1, y1 = [int(v) for v in at['p1'].split(',')]
                op = {'op': 'line', 'x0': x0, 'y0': y0, 'x1': x1, 'y1': y1, 'color': col}
                # mirror in the working copy so later patches see it
                dx_, dy_ = abs(x1 - x0), -abs(y1 - y0); sx = 1 if x0 < x1 else -1; sy = 1 if y0 < y1 else -1; err = dx_ + dy_
                xx, yy = x0, y0
                while True:
                    fr[frame][yy, xx] = col
                    if xx == x1 and yy == y1: break
                    e2 = 2 * err
                    if e2 >= dy_: err += dy_; xx += sx
                    if e2 <= dx_: err += dx_; yy += sy
            else:
                x0, y0, x1, y1 = [int(v) for v in at['rect'].split(',')]
                fill = at.get('fill', '1') == '1'
                op = {'op': 'rect', 'x0': x0, 'y0': y0, 'x1': x1, 'y1': y1, 'color': col, 'fill': fill}
                for yy in range(y0, y1 + 1):
                    for xx in range(x0, x1 + 1):
                        if fill or xx in (x0, x1) or yy in (y0, y1): fr[frame][yy, xx] = col
            patches.append({'name': name, 'frame': frame, 'kind': kind, 'reason': reason, 'ops': [op]})
        else:
            raise SystemExit(f'unknown directive {head}')
        i += 1
    return patches


def apply(asset, clip, patchfile, dry=False):
    d = D(asset, clip)
    print(export(asset, clip))
    fr = frames(asset, clip)
    before_all = [f.copy() for f in fr]
    text = Path(patchfile).read_text(encoding='utf-8')
    patches = compile_patchfile(asset, clip, text, fr)
    step = Path(patchfile).stem
    n_expected = sum(len(o['list']) for p in patches for o in p['ops'] if o['op'] == 'pixels')
    print(f'compiled {len(patches)} patches, {n_expected} explicit pixel ops')
    if dry:
        return
    stepfile = HERE / 'patches' / clip / f'{Path(patchfile).stem}.records.json'
    job = {'draft': str(d / 'draft.aseprite'), 'log': str(d / 'pixel-edits.json'), 'stepLog': str(stepfile),
           'meta': {'asset': asset, 'clip': clip, 'requestId': d.name, 'model': MODEL, 'frameIndexBase': 0,
                    'tool': 'Aseprite Lua batch: Image:drawPixel via lua/zombie_apply_patch.lua'},
           'step': step, 'patches': patches}
    jobfile = HERE / 'patches' / clip / f'{step}.job.json'
    jobfile.parent.mkdir(parents=True, exist_ok=True)
    jobfile.write_text(json.dumps(job))
    hist = HERE / 'history'
    n = len(list(hist.glob(f'{asset[:3]}-{clip}-*.aseprite')))
    shutil.copyfile(d / 'draft.aseprite', hist / f'{asset[:3]}-{clip}-{n:02d}-before-{step}.aseprite')
    # keep a log copy so a failed job can be rolled back
    logp = d / 'pixel-edits.json'
    if logp.exists(): shutil.copyfile(logp, hist / f'{asset[:3]}-{clip}-{n:02d}-before-{step}.pixel-edits.json')
    t0 = time.time()
    r = run_lua(HERE / 'lua/zombie_apply_patch.lua', {'job': jobfile})
    sys.stdout.write(r.stdout)
    if r.returncode != 0:
        sys.stderr.write(r.stderr)
        shutil.copyfile(hist / f'{asset[:3]}-{clip}-{n:02d}-before-{step}.aseprite', d / 'draft.aseprite')
        raise SystemExit(f'Aseprite apply FAILED (rc={r.returncode}); draft restored from history')
    # merge this step's Lua-written records into the clip's pixel-edits.json (python only concatenates)
    step_log = json.loads(stepfile.read_text())
    logp = d / 'pixel-edits.json'
    main = json.loads(logp.read_text()) if logp.exists() else {'version': 1, 'meta': job['meta'], 'steps': [], 'records': []}
    main['steps'].append({**step_log['run'], 'step': step_log['step'], 'records': len(step_log['records'])})
    main['records'].extend(step_log['records'])
    logp.write_text(json.dumps(main))
    with open(HERE / 'logs' / f'{asset[:3]}-{clip}-apply.log', 'a') as f:
        f.write(f'[{time.strftime("%Y-%m-%d %H:%M:%S")}] {step} rc={r.returncode} {time.time()-t0:.2f}s\n{r.stdout}\n')
    print(export(asset, clip))
    after = frames(asset, clip)
    bad = 0
    for i in range(8):
        if not np.array_equal(after[i], fr[i]):
            diff = int((np.any(after[i] != fr[i], axis=2)).sum()); bad += diff
            print(f'  !! frame {i}: Aseprite result differs from compiled expectation in {diff} px')
    print('verify: Aseprite output == compiled expectation' if bad == 0 else f'verify: {bad} px mismatched')
    for i in range(8):
        ch = int((np.any(after[i] != before_all[i], axis=2)).sum())
        if ch: print(f'  frame {i}: {ch} px changed by this step')


def view(asset, clip, out, frames_=None, zoom=4, crop=None, bg=(200, 200, 200), titles=True, ruler=False):
    fr = frames(asset, clip)
    idx = frames_ if frames_ is not None else list(range(8))
    imgs = [Image.fromarray(fr[i]) for i in idx]
    render(imgs, zoom=zoom, crop=crop, bg=bg, titles=[f'F{i}' for i in idx] if titles else None, ruler=ruler, grid=10).save(out)


def preview(asset, clip, patchfile, out, frames_, crop, zoom, bg=(200, 200, 200), dump=None):
    export(asset, clip)
    fr = frames(asset, clip)
    patches = compile_patchfile(asset, clip, Path(patchfile).read_text(encoding='utf-8'), fr)
    n = sum(len(o['list']) for p in patches for o in p['ops'] if o['op'] == 'pixels')
    print(f'preview: {len(patches)} patches, {n} pixel ops (NOT applied)')
    imgs = [Image.fromarray(fr[i]) for i in frames_]
    render(imgs, zoom=zoom, crop=crop, bg=bg, titles=[f'F{i} (preview)' for i in frames_], ruler=True, grid=5).save(out)
    if dump:
        x0, y0, x1, y1 = dump
        for i in frames_:
            print(f'--- preview frame {i}'); print(lib.dump(fr[i], asset, x0, y0, x1, y1))


if __name__ == '__main__':
    a = sys.argv[1:]
    cmd = a[0]
    if cmd == 'export':
        print(export(a[1], a[2]))
    elif cmd == 'dump':
        asset, clip, f = a[1], a[2], int(a[3]); x0, y0, x1, y1 = [int(v) for v in a[4:8]]
        print(lib.dump(frames(asset, clip)[f], asset, x0, y0, x1, y1))
    elif cmd == 'dumpkey':
        asset, k = a[1], int(a[2]); x0, y0, x1, y1 = [int(v) for v in a[3:7]]
        print(lib.dump(lib.load_png(lib.M2 / asset / 'keys' / f'{k:02d}.png'), asset, x0, y0, x1, y1))
    elif cmd == 'dumpref':
        asset = a[1]; x0, y0, x1, y1 = [int(v) for v in a[2:6]]
        ref = lib.CLIPS[asset]['idle'] / 'reference.png'
        print(lib.dump(lib.load_png(ref), asset, x0, y0, x1, y1))
    elif cmd == 'apply':
        apply(a[1], a[2], a[3], dry='--dry' in a)
    elif cmd == 'preview':
        asset, clip, pf, out = a[1], a[2], a[3], a[4]
        kw = {'frames_': [0], 'crop': None, 'zoom': 8, 'dump': None}
        i = 5
        while i < len(a):
            if a[i] == '--frames': kw['frames_'] = [int(v) for v in a[i+1].split(',')]; i += 2
            elif a[i] == '--zoom': kw['zoom'] = int(a[i+1]); i += 2
            elif a[i] == '--crop': kw['crop'] = tuple(int(v) for v in a[i+1].split(',')); i += 2
            elif a[i] == '--dump': kw['dump'] = tuple(int(v) for v in a[i+1].split(',')); i += 2
            else: raise SystemExit('bad arg ' + a[i])
        preview(asset, clip, pf, out, **kw)
    elif cmd == 'view':
        asset, clip, out = a[1], a[2], a[3]
        kw = {}
        i = 4
        while i < len(a):
            if a[i] == '--frames': kw['frames_'] = [int(v) for v in a[i+1].split(',')]; i += 2
            elif a[i] == '--zoom': kw['zoom'] = int(a[i+1]); i += 2
            elif a[i] == '--crop': kw['crop'] = tuple(int(v) for v in a[i+1].split(',')); i += 2
            elif a[i] == '--bg': kw['bg'] = tuple(int(v) for v in a[i+1].split(',')); i += 2
            elif a[i] == '--ruler': kw['ruler'] = True; i += 1
            else: raise SystemExit('bad arg ' + a[i])
        export(asset, clip)
        view(asset, clip, out, **kw)
        print('saved', out)
