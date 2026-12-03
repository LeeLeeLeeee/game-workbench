#!/usr/bin/env python3
"""Gym 실험 시도의 에이전트 쪽 기록 도구 (tools/gym/RUNBOOK.md).

시도 폴더(<game>/gym/experiments/<id>/attempts/<aN>)에 agent.json(진행/실패)과 result.json(결과)만 씁니다.
experiment.json(피드백·판정·채택)은 앱의 것이며 이 도구는 읽기만 합니다. 채택하는 명령은 없습니다.

  python3 tools/gym/gym.py show   <attempt-dir>
  python3 tools/gym/gym.py start  <attempt-dir>
  python3 tools/gym/gym.py fail   <attempt-dir> --reason '이유'
  python3 tools/gym/gym.py check  <attempt-dir> --bundle <bundle.json>
  python3 tools/gym/gym.py result <attempt-dir> --summary '요약' [--change '5:설명'] [--bundle <bundle.json>] [--file <게임 상대 경로>]
"""
import argparse
import hashlib
import json
import os
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

RULES = json.loads((Path(__file__).resolve().parents[2] / 'app/src/shared/rules/playRules.json').read_text(encoding='utf-8'))
ID = re.compile(RULES['idPattern'])
ATTEMPT_ID = re.compile(RULES['attemptPattern'])
STYLES = frozenset(RULES['effectStyles'])
ATTACH = frozenset(RULES['attachModes'])
DELIVERY_KINDS = tuple(RULES['deliveryKinds'])
LIMITS = RULES['limits']


class Fail(Exception):
    pass


def now():
    return datetime.now(timezone.utc).isoformat().replace('+00:00', 'Z')


def write_json(path, value):
    tmp = f'{path}.{os.getpid()}.tmp'
    with open(tmp, 'w', encoding='utf-8') as handle:
        json.dump(value, handle, ensure_ascii=False, indent=2)
        handle.write('\n')
    os.replace(tmp, path)


def read_json(path):
    with open(path, encoding='utf-8') as handle:
        return json.load(handle)


def attempt(path):
    """The attempt folder, its input.json and the game folder (four levels up)."""
    folder = os.path.realpath(path)
    if not ATTEMPT_ID.fullmatch(os.path.basename(folder)) or os.path.basename(os.path.dirname(folder)) != 'attempts':
        raise Fail(f'시도 폴더가 아닙니다: {path}')
    input_file = os.path.join(folder, 'input.json')
    if not os.path.isfile(input_file) or os.path.islink(input_file):
        raise Fail('input.json이 없습니다. 앱에서 요청을 저장한 시도 폴더인지 확인하세요.')
    data = read_json(input_file)
    for key in ('experiment', 'attempt', 'inputHash', 'kind'):
        if not isinstance(data.get(key), str):
            raise Fail(f'input.json에 {key}가 없습니다.')
    if data['attempt'] != os.path.basename(folder):
        raise Fail('input.json의 시도와 폴더 이름이 다릅니다.')
    game = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(folder)))))
    return folder, data, game


def status(folder, data, state, reason=''):
    write_json(os.path.join(folder, 'agent.json'), {
        'version': 1, 'experiment': data['experiment'], 'attempt': data['attempt'], 'inputHash': data['inputHash'],
        'status': state, 'reason': reason, 'at': now()})


def check_feedbacks(feedbacks, effect_ids):
    maximum = LIMITS['maxFeedbacks']
    if not isinstance(feedbacks, list) or len(feedbacks) > maximum:
        raise Fail(f'skill.feedbacks는 {maximum}개 이하의 목록이어야 합니다.')

    def integer(piece, key, maximum):
        value = piece.get(key)
        return type(value) is int and 0 <= value <= maximum

    for index, piece in enumerate(feedbacks, 1):
        path = f'skill.feedbacks[{index}]'
        if not isinstance(piece, dict):
            raise Fail(f'{path}는 객체여야 합니다.')
        kind = piece.get('kind')
        if kind == 'effect':
            effect = piece.get('effect')
            if not isinstance(effect, str) or effect not in effect_ids:
                raise Fail(f'{path}.effect가 묶음에 없는 이펙트를 참조합니다.')
            attach = piece.get('attach')
            if not isinstance(attach, str) or attach not in ATTACH:
                raise Fail(f'{path}.attach가 올바르지 않습니다.')
        elif kind == 'sound':
            sound = piece.get('sound')
            if not isinstance(sound, str) or not ID.fullmatch(sound) or not integer(piece, 'volume', 100):
                raise Fail(f'{path}의 소리 ID나 크기가 올바르지 않습니다.')
        elif kind == 'hitstop':
            if piece.get('target') not in ('both', 'attacker', 'target') or not integer(piece, 'ms', 1000):
                raise Fail(f'{path}의 타격 정지 대상이나 시간이 올바르지 않습니다.')
        elif kind == 'shake':
            if not integer(piece, 'amount', 32) or not integer(piece, 'ms', 2000):
                raise Fail(f'{path}의 흔들림 크기나 시간이 올바르지 않습니다.')
        elif kind == 'flash':
            color = piece.get('color')
            if (piece.get('target') not in ('attacker', 'target') or not isinstance(color, str)
                    or not re.fullmatch(r'#[0-9a-f]{6}', color) or not integer(piece, 'ms', 2000)):
                raise Fail(f'{path}의 번쩍임 대상·색·시간이 올바르지 않습니다.')
        else:
            raise Fail(f'{path}.kind가 올바르지 않습니다.')


def check_bundle(bundle, previous=None):
    """Shape and references; the app checks every range again and marks a bad result instead of using it."""
    if not isinstance(bundle, dict) or not isinstance(bundle.get('skill'), dict) or not isinstance(bundle.get('effects'), list):
        raise Fail('묶음은 {"skill": {...}, "effects": [...]} 형식이어야 합니다.')
    skill = bundle['skill']
    if skill.get('version', 1) not in (1, 2):
        raise Fail('skill.version은 1 또는 2여야 합니다.')
    if skill.get('version') == 2:
        combat = skill.get('combat')
        delivery = combat.get('delivery') if isinstance(combat, dict) else None
        if not isinstance(delivery, dict) or delivery.get('kind') not in DELIVERY_KINDS:
            raise Fail('skill.combat.delivery.kind가 올바르지 않습니다.')
        if not isinstance(skill.get('hitboxes'), list):
            raise Fail('skill.hitboxes는 목록이어야 합니다.')
    if 'sounds' not in skill and previous and 'sounds' in previous['skill']:
        skill['sounds'] = previous['skill']['sounds']
    for key in ('id', 'name', 'character', 'motion'):
        if not isinstance(skill.get(key), str) or not skill[key]:
            raise Fail(f'skill.{key}가 없습니다.')
    for key in ('activeStart', 'activeEnd', 'hitFrame'):
        if not isinstance(skill.get(key), int):
            raise Fail(f'skill.{key}는 0부터 세는 정수여야 합니다.')
    if not skill['activeStart'] <= skill['hitFrame'] <= skill['activeEnd']:
        raise Fail('발동 시작 ≤ 맞는 프레임 ≤ 발동 끝이어야 합니다.')
    ids = set()
    for effect in bundle['effects']:
        if not isinstance(effect, dict) or not ID.fullmatch(str(effect.get('id', ''))):
            raise Fail(f'이펙트 정의가 올바르지 않습니다: {effect}')
        version = effect.get('version', 1)
        if version == 2:
            layers = effect.get('layers')
            if not isinstance(layers, list) or not layers or any(
                not isinstance(layer, dict) or layer.get('style') not in STYLES for layer in layers
            ):
                raise Fail(f"이펙트 {effect['id']}의 층에 올바른 재료가 필요합니다.")
        elif version != 1 or effect.get('style') not in STYLES:
            raise Fail(f'이펙트 정의가 올바르지 않습니다: {effect}')
        ids.add(effect['id'])
    if skill.get('version') == 2 and delivery.get('bodyEffect') is not None and delivery['bodyEffect'] not in ids:
        raise Fail('skill.combat.delivery.bodyEffect가 묶음에 없는 이펙트를 참조합니다.')
    if skill.get('version') == 2 and 'feedbacks' in skill:
        check_feedbacks(skill['feedbacks'], ids)
    refs = skill.get('effects')
    if not isinstance(refs, list):
        raise Fail('skill.effects는 목록이어야 합니다.')
    for index, ref in enumerate(refs, 1):
        if not isinstance(ref, dict) or ref.get('effect') not in ids:
            raise Fail(f'skill.effects[{index}]가 묶음에 없는 이펙트를 참조합니다.')
        if ref.get('attach') not in ATTACH:
            raise Fail(f'skill.effects[{index}].attach가 올바르지 않습니다.')
    sounds = skill.get('sounds', [])
    maximum = LIMITS['maxSounds']
    if not isinstance(sounds, list) or len(sounds) > maximum:
        raise Fail(f'skill.sounds는 {maximum}개 이하의 목록이어야 합니다.')
    for ref in sounds:
        if not isinstance(ref, dict) or not ID.fullmatch(str(ref.get('sound', ''))):
            raise Fail('소리 참조가 올바르지 않습니다.')
        if ref.get('at') not in ('start', 'frame', 'hit') or ref.get('when') not in ('always', 'hit'):
            raise Fail('소리 시점과 재생 조건이 올바르지 않습니다.')
        if type(ref.get('frame')) is not int or not 0 <= ref['frame'] <= LIMITS['maxSoundFrame'] or type(ref.get('volume')) is not int or not 0 <= ref['volume'] <= 100:
            raise Fail('소리 프레임이나 크기가 올바르지 않습니다.')
    return bundle


def file_ref(game, rel):
    full = os.path.realpath(os.path.join(game, rel))
    if not full.startswith(os.path.realpath(game) + os.sep):
        raise Fail(f'게임 폴더 밖 파일입니다: {rel}')
    if not os.path.isfile(full):
        raise Fail(f'파일이 없습니다: {rel}')
    with open(full, 'rb') as handle:
        return {'path': rel, 'sha256': hashlib.sha256(handle.read()).hexdigest()}


def staging_files(game, data, bundle):
    settings = os.path.join(game, '.workbench', 'settings.json')
    char_dir = 'assets/characters'
    if os.path.isfile(settings):
        char_dir = read_json(settings).get('characterDir') or char_dir
    target = data['staging']['conditions']['target']
    skill = bundle['skill']
    paths = [f"{char_dir}/{skill['character']}/{skill['motion']}.png", f"{char_dir}/{target['name']}/{target['motion']}.png"]
    for name in (skill['character'], target['name']):
        metadata = f'{char_dir}/{name}/asset.json'
        if os.path.isfile(os.path.join(game, metadata)):
            paths.append(metadata)
    for effect in bundle['effects']:
        layers = effect['layers'] if effect.get('version', 1) == 2 else [effect]
        if any(layer['style'] == 'sheet' for layer in layers):
            paths.append(f"assets/effects/{effect['id']}/sheet.png")
    sound_ids = [ref['sound'] for ref in skill.get('sounds', [])]
    if skill.get('version') == 2:
        sound_ids.extend(piece['sound'] for piece in skill.get('feedbacks', []) if piece['kind'] == 'sound')
    for sound_id in dict.fromkeys(sound_ids):
        metadata = f'assets/sounds/{sound_id}/sound.json'
        file_ref(game, metadata)
        sound = read_json(os.path.join(game, metadata))
        if sound.get('id') != sound_id or sound.get('file') not in ('source.wav', 'source.ogg'):
            raise Fail('소리 파일 정보가 올바르지 않습니다.')
        paths += [metadata, f"assets/sounds/{sound_id}/{sound['file']}"]
    combat = data['staging']['conditions'].get('combat')
    if combat:
        for name in (combat.get('map'), combat.get('prop')):
            if not name:
                continue
            folder = os.path.join(game, char_dir, name)
            if os.path.isdir(folder):
                paths += [f'{char_dir}/{name}/{file}' for file in os.listdir(folder) if file.endswith(('.png', '.json'))]
        paths += [f"{char_dir}/{target['name']}/{name}.png" for name in combat['reactions'].values() if name]
    seen = []
    for path in paths:
        if path not in seen:
            seen.append(path)
    return [file_ref(game, path) for path in seen]


def change(text):
    match = re.match(r'^\s*(\d+)\s*:\s*(.+)$', text)
    return {'frame': int(match.group(1)), 'text': match.group(2).strip()} if match else {'frame': None, 'text': text.strip()}


def main(argv):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('command', choices=['show', 'start', 'fail', 'check', 'result'])
    parser.add_argument('attempt')
    parser.add_argument('--reason', default='')
    parser.add_argument('--summary', default='')
    parser.add_argument('--change', action='append', default=[])
    parser.add_argument('--bundle')
    parser.add_argument('--scene', help='잇기 결과의 게임 폴더 기준 전투 장면 경로')
    parser.add_argument('--file', action='append', default=[])
    args = parser.parse_args(argv)
    try:
        folder, data, game = attempt(args.attempt)
        if args.command in ('start', 'fail', 'result') and os.path.lexists(os.path.join(folder, 'result.json')):
            raise Fail('이미 결과가 저장된 시도입니다. 기존 결과는 보존하고 앱에서 새 시도를 만드세요.')
        if args.command == 'show':
            print(json.dumps({'experiment': data['experiment'], 'attempt': data['attempt'], 'kind': data['kind'], 'request': data.get('request'),
                              'feedback': data.get('feedback'), 'game': game}, ensure_ascii=False, indent=2))
        elif args.command == 'start':
            status(folder, data, 'working')
            print('작업 중으로 기록했습니다.')
        elif args.command == 'fail':
            if not args.reason.strip():
                raise Fail('--reason이 필요합니다.')
            status(folder, data, 'failed', args.reason.strip())
            print('실패와 이유를 기록했습니다. 앱에서 확인한 뒤 새 시도를 만들 수 있습니다.')
        elif args.command == 'check':
            if not args.bundle:
                raise Fail('--bundle이 필요합니다.')
            check_bundle(read_json(args.bundle), (data.get('staging') or {}).get('bundle'))
            print('묶음 형식과 참조가 맞습니다. 값의 범위는 앱이 다시 검사합니다.')
        else:
            if not args.summary.strip():
                raise Fail('--summary가 필요합니다.')
            bundle = None
            files = []
            if data['kind'] == 'staging':
                if not args.bundle:
                    raise Fail('연출 실험 결과에는 --bundle이 필요합니다.')
                bundle = check_bundle(read_json(args.bundle), data['staging']['bundle'])
                files = staging_files(game, data, bundle)
            else:
                files = [file_ref(game, rel) for rel in args.file]
            scene = {}
            if data['kind'] == 'wiring':
                rel = args.scene or ''
                if (not rel.endswith('.tscn') or ':' in rel or chr(92) in rel
                        or any(part in ('', '.', '..') for part in rel.split('/'))):
                    raise Fail('--scene에 게임 폴더 기준 .tscn 경로가 필요합니다.')
                file_ref(game, rel)
                scene = {'scene': rel}
            write_json(os.path.join(folder, 'result.json'), {
                'version': 1, 'experiment': data['experiment'], 'attempt': data['attempt'], 'inputHash': data['inputHash'],
                'summary': args.summary.strip(), 'changes': [change(text) for text in args.change], 'bundle': bundle, 'files': files, 'savedAt': now(), **scene})
            status(folder, data, 'done')
            print('결과를 저장했습니다. 사용자가 앱에서 재생·검토하고 채택합니다. 여기서 멈추세요.')
    except (Fail, OSError, ValueError, KeyError) as error:
        print(f'오류: {error}', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
