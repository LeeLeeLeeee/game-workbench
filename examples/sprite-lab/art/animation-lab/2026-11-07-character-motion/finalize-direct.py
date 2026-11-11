"""Package the two Codex sheet routes through the existing animation harness."""
from pathlib import Path
import json
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parents[4]
PYTHON = '/Users/iyeonghyeon/.pyenv/shims/python3'
sys.path.insert(0, str(REPO / 'tools/make'))
import aseprite_io

experiment = json.loads((ROOT / 'experiment.json').read_text())
roles = {
    'idle': ['자연 대기', '상체 내려감', '무게 실림', '정점', '되돌림', '상체 올라옴', '손·꼬리 지연', '반복 연결'],
    'walk': ['왼발 접지', '체중 이동', '오른발 통과', '오른발 뻗기', '오른발 접지', '체중 이동', '왼발 통과', '왼발 뻗기'],
    'attack': ['자연 대기', '예비', '최대 예비', '타격 시작', '타격 끝', '회수 시작', '회수', '자연 대기 복귀'],
}
for clip in experiment['clips']:
    if clip['method'] == 2:
        continue
    folder = Path(clip['dir'])
    source = ROOT / f"method-{clip['method']}" / clip['asset']
    motion = clip['motion']
    spec = json.loads((folder / 'request.json').read_text())
    durations = ([100, 100, 140, 45, 100, 65, 110, 160] if motion == 'attack'
                 else [spec['durationMs']] * 8)
    plan = f"# 공정 {clip['method']} · {clip['asset']} · {motion}\n\n"
    plan += '기준 그림은 얼굴·체형·옷·색의 참조이며 제작용 팔 벌린 자세를 동작으로 복제하지 않는다.\n\n'
    plan += '\n'.join(f'{i+1}. {role} · {durations[i]}ms' for i, role in enumerate(roles[motion]))
    plan += '\n\n좀비는 축 처진 손목·뒤늦은 발 회수·잡기, 늑대인간은 낮은 발톱·탄력 있는 걸음·전방 할퀴기.\n'
    plan += '공정 1·3에는 중간 자세 재작화를 추가하지 않는다. 전체 시트에 공통 배율·좌표·팔레트·알파 정리만 적용한다.\n'
    (folder / 'plan.md').write_text(plan)
    for name in ('raw-v1.png', 'raw-v1.prompt.txt', 'raw-v1.json', 'normalization.json'):
        shutil.copyfile(source / name, folder / name)
    if not (folder / 'draft.aseprite').exists():
        subprocess.run([PYTHON, str(REPO/'tools/animate/clip.py'), 'import', str(folder),
                        str(source / f'{motion}-input.png'), '--columns', '8'], check=True)
    if not (folder / 'before-timing.aseprite').exists():
        shutil.copyfile(folder / 'draft.aseprite', folder / 'before-timing.aseprite')
        aseprite_io.build_animation(folder / 'draft.aseprite',
                                   [folder / f'frame-{i}.png' for i in range(8)],
                                   spec['source']['palette'], durations)
    sheet, data = aseprite_io.export_animation(folder / 'draft.aseprite')
    sheet.save(source / f'{motion}.png')
    shutil.copyfile(folder / 'draft.aseprite', source / f'{motion}.aseprite')
    (source / f'{motion}.export.json').write_text(json.dumps(data, indent=2))
    print(clip['method'], clip['asset'], motion, 'packaged', flush=True)
