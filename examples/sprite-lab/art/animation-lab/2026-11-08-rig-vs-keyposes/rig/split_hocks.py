from pathlib import Path
import json, shutil
root=Path('examples/sprite-lab/art/animation-lab/2026-11-08-rig-vs-keyposes/rig/puppet')
src=Path('examples/sprite-lab/art/make/werewolf_sheet/06-parts'); archive=root/'source';archive.mkdir(exist_ok=True);shutil.copy2(src/'rig.json',archive/'rig.json')
if not (archive/'parts').exists():shutil.copytree(src/'parts',archive/'parts')
for side,low_end,hock_start in [('far',75,72),('near',76,74)]:
 name=f'leg_{side}_lo'; raw=json.loads((archive/'parts'/f'{name}.json').read_text()); ax,ay=raw['at']; rows=raw['rows']
 def part(f):return {'at':[ax,ay],'rows':[row if f(ay+i) else '.'*len(row) for i,row in enumerate(rows)]}
 (root/'parts'/f'{name}.json').write_text(json.dumps(part(lambda y:y<=low_end),indent=2)+'\n')
 (root/'parts'/f'hock_{side}.json').write_text(json.dumps(part(lambda y:y>=hock_start),indent=2)+'\n')
rig=json.loads((root/'rig.json').read_text());rig['slots']=[s for s in rig['slots'] if s['name'] not in ['hock_far','hock_near']]
for side in ('far','near'):
 i=next(i for i,s in enumerate(rig['slots']) if s['name']==f'leg_{side}_lo')
 rig['slots'].insert(i+1,{'name':f'hock_{side}','bone':f'hock_{side}','part':f'hock_{side}','bones':[f'hock_{side}']})
(root/'rig.json').write_text(json.dumps(rig,ensure_ascii=False,indent=2)+'\n')
