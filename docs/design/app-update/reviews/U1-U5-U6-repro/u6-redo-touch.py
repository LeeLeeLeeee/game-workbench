import sys, json, shutil, subprocess, hashlib
from pathlib import Path
tools, root = Path(sys.argv[1]), Path(sys.argv[2])
G = Path.home()/'agent-lab/games/ink-archive/art/make'
shutil.rmtree(root, ignore_errors=True); (root).mkdir(parents=True)
for n in ('archive_tiles','archive_floor'): shutil.copytree(G/n, root/n)
d = root/'archive_tiles'
sys.path.insert(0, str(tools))
import numpy as np
from PIL import Image
from tileset_geometry import entries, position, tile_size
settings = json.loads((d/'spec.json').read_text())['tileset']
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()[:10]
def cli(*a):
    r = subprocess.run([sys.executable, str(tools/a[0]), *map(str,a[1:])], capture_output=True, text=True, cwd=tools.parent.parent)
    return r.returncode, (r.stdout+r.stderr).strip()
def prepare():
    code,out = cli('status.py','prepare',d)
    try: j=json.loads(out); return {k:j.get(k) for k in ('next','message','notes') if j.get(k)}
    except Exception: return out[-300:]
def decide(step, kind, edits=None, reason='리뷰 재현'):
    data = json.loads((d/'decisions.json').read_text())
    dec = {"id": f"d{len(data['decisions'])+1}", "step": step, "kind": kind, "reason": reason, "choice": None, "at": "2026-11-27T04:00:00.000Z"}
    if edits is not None: dec["edits"]=edits
    data['decisions'].append(dec); (d/'decisions.json').write_text(json.dumps(data, ensure_ascii=False, indent=2))
def st(): 
    s=json.loads((d/'status.json').read_text())['steps']; return {k:(v['state'],v['attempt']) for k,v in s.items()}
def ls(p): 
    p=d/p; return sorted(x.name for x in p.iterdir()) if p.exists() else None
tile = entries(settings)[-1]; tx,ty = position(settings,*tile['source']); w,h = tile_size(settings); col,row = tile['atlas']
def mark(colour):
    """new 04 sample: previous confirmed sample with a 3x3 mark in the middle of the full tile"""
    prev = sorted((d/'04-touch').glob('_attempt-*/base.png'), key=lambda p:int(p.parent.name.split('-')[1]))[-1]
    img = np.array(Image.open(prev).convert('RGBA')); img[ty+h//2-1:ty+h//2+2, tx+w//2-1:tx+w//2+2] = colour
    Image.fromarray(img).save(d/'04-touch/base.png')
def atlas_mark(): 
    a = np.array(Image.open(d/'05-tileset/tiles.png').convert('RGBA')); return tuple(int(v) for v in a[row*h+h//2, col*w+w//2])
pal = json.loads((d/'spec.json').read_text())['criteria']['palette']['colors']
c1 = tuple(int(pal[0][i:i+2],16) for i in (1,3,5))+(255,); c2 = tuple(int(pal[-1][i:i+2],16) for i in (1,3,5))+(255,)
print('start', st()); print('atlas centre of full tile before', atlas_mark(), 'marks', c1, c2)
before_other = {p: sha(d/p) for p in ('01-design/design-v2.png','02-pixel/pixel.png','03-clean/clean.png')}
print('1 redo 04 (05 done):'); decide('04-touch','redo'); print('  prepare', prepare()); print('  ', st()); print('  05 dir', ls('05-tileset')); print('  05 attempt dirs', {x: ls('05-tileset/'+x) for x in (ls('05-tileset') or []) if x.startswith('_attempt')})
print('  root', [x for x in ls('.') if x.endswith(('.png','.json','.aseprite'))])
mark(c1); print('  finish04', cli('status.py','finish',d,'04-touch','needs_review')); decide('04-touch','confirm'); print('  prepare', prepare())
code,out = cli('tileset.py', d); print('2 run 05:', code, out[-200:]); print('  atlas mark', atlas_mark(), 'expected', c1)
chk = {c['id']:(c['ok'],c['detail'][:40]) for c in json.loads((d/'status.json').read_text())['steps']['05-tileset']['checks']}; print('  checks', chk)
print('3 local fix on 05 -> pending with carried work:'); decide('05-tileset','fix',{'tiles':[3]}); print('  prepare', prepare()); print('  ', st()['05-tileset'], ls('05-tileset'))
work = {n: sha(d/'05-tileset'/n) for n in ('tiles.png','lower.png','harmonize.json','edits.json') if (d/'05-tileset'/n).exists()}
print('4 redo 04 while 05 pending:'); decide('04-touch','redo'); print('  prepare', prepare()); print('  ', st()); print('  05 dir', ls('05-tileset'))
att = [x for x in (ls('05-tileset') or []) if x.startswith('_attempt')]
print('  archived same bytes?', {a: {n: (sha(d/'05-tileset'/a/n)==v if (d/'05-tileset'/a/n).exists() else None) for n,v in work.items()} for a in att[-1:]})
mark(c2); print('  finish04', cli('status.py','finish',d,'04-touch','needs_review')); decide('04-touch','confirm'); print('  prepare', prepare())
code,out = cli('tileset.py', d); print('5 run 05 again:', code, out[-200:]); print('  atlas mark', atlas_mark(), 'expected', c2)
chk = {c['id']:(c['ok'],c['detail'][:40]) for c in json.loads((d/'status.json').read_text())['steps']['05-tileset']['checks']}; print('  checks', chk)
print('other steps untouched', {p: sha(d/p)==v for p,v in before_other.items() if (d/p).exists()}, {k:ls(k) for k in ('01-design',)} if False else '')
print('04 attempts', [x for x in ls('04-touch') if x.startswith('_attempt')], '02', ls('02-pixel')[:6], '03', ls('03-clean')[:6])
