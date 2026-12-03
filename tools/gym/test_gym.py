import json

import pytest

import gym


@pytest.fixture
def bundle():
    return {
        'skill': {
            'version': 2, 'id': 'strike', 'name': 'Strike', 'character': 'hero', 'motion': 'attack',
            'activeStart': 0, 'hitFrame': 0, 'activeEnd': 0, 'hitboxes': [],
            'combat': {'delivery': {'kind': 'melee'}}, 'effects': [],
            'feedbacks': [
                {'kind': 'effect', 'effect': 'impact', 'attach': 'contact'},
                {'kind': 'sound', 'sound': 'thud', 'volume': 100},
                {'kind': 'hitstop', 'target': 'both', 'ms': 40},
                {'kind': 'shake', 'amount': 2, 'ms': 100},
                {'kind': 'flash', 'target': 'target', 'color': '#ffffff', 'ms': 100},
            ],
        },
        'effects': [{'version': 2, 'id': 'impact', 'layers': [
            {'style': style} for style in ('ring', 'dust', 'sparks', 'trail', 'slash', 'lines', 'orb', 'streak', 'sheet')
        ]}],
    }


def make_attempt(game, name, **input_fields):
    folder = game / 'gym' / 'experiments' / 'experiment' / 'attempts' / name
    folder.mkdir(parents=True)
    data = {'experiment': 'experiment', 'attempt': name, 'inputHash': 'hash', 'kind': 'staging', **input_fields}
    (folder / 'input.json').write_text(json.dumps(data), encoding='utf-8')
    return folder


def test_check_and_result_accept_wave_three_bundle(tmp_path, bundle):
    folder = make_attempt(tmp_path, 'a9999', staging={
        'bundle': bundle, 'conditions': {'target': {'name': 'dummy', 'motion': 'idle'}},
    })
    bundle_file = folder / 'bundle.json'
    bundle_file.write_text(json.dumps(bundle), encoding='utf-8')
    assets = {
        'assets/characters/hero/attack.png': b'attack',
        'assets/characters/dummy/idle.png': b'idle',
        'assets/effects/impact/sheet.png': b'sheet',
        'assets/sounds/thud/sound.json': b'{"id":"thud","file":"source.wav"}',
        'assets/sounds/thud/source.wav': b'sound',
    }
    for rel, content in assets.items():
        file = tmp_path / rel
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_bytes(content)

    assert gym.main(['check', str(folder), '--bundle', str(bundle_file)]) == 0
    assert gym.main(['result', str(folder), '--bundle', str(bundle_file), '--summary', 'Test']) == 0
    result = gym.read_json(folder / 'result.json')
    assert result['bundle'] == bundle
    assert result['files'] == [gym.file_ref(tmp_path, rel) for rel in assets]


def test_attempt_rejects_more_than_four_digits(tmp_path):
    with pytest.raises(gym.Fail, match='시도 폴더가 아닙니다'):
        gym.attempt(make_attempt(tmp_path, 'a10000'))


@pytest.mark.parametrize('feedbacks', [
    None, [None], [{'kind': 'unknown'}],
    [{'kind': 'effect', 'effect': 'absent', 'attach': 'contact'}],
    [{'kind': 'effect', 'effect': 'impact', 'attach': 'invalid'}],
    [{'kind': 'sound', 'sound': 'BAD', 'volume': 50}],
    [{'kind': 'sound', 'sound': 'thud', 'volume': True}],
    [{'kind': 'sound', 'sound': 'thud', 'volume': 101}],
    [{'kind': 'hitstop', 'ms': 40}], [{'kind': 'shake', 'amount': '2', 'ms': 100}],
    [{'kind': 'flash', 'target': 'target', 'color': 123, 'ms': 100}],
])
def test_rejects_invalid_feedbacks(bundle, feedbacks):
    bundle['skill']['feedbacks'] = feedbacks
    with pytest.raises(gym.Fail, match=r'skill\.feedbacks'):
        gym.check_bundle(bundle)


def test_feedback_limit_matches_app(bundle):
    piece = bundle['skill']['feedbacks'][0]
    bundle['skill']['feedbacks'] = [{**piece, 'id': f'piece-{i}'} for i in range(64)]
    assert gym.check_bundle(bundle) == bundle
    bundle['skill']['feedbacks'].append({**piece, 'id': 'extra'})
    with pytest.raises(gym.Fail, match='64개 이하'):
        gym.check_bundle(bundle)


def test_legacy_bundle_keeps_sounds_from_previous_attempt(bundle):
    skill = bundle['skill']
    for key in ('version', 'combat', 'hitboxes', 'feedbacks'):
        del skill[key]
    sounds = [{'sound': 'thud', 'at': 'hit', 'frame': 0, 'when': 'hit', 'volume': 50}]
    assert gym.check_bundle(bundle, {'skill': {'sounds': sounds}})['skill']['sounds'] == sounds


def test_wiring_result_saves_an_existing_game_scene(tmp_path):
    folder = make_attempt(tmp_path, 'a1', kind='wiring')
    scene = tmp_path / 'battle.tscn'
    scene.write_text('[gd_scene format=3]\n', encoding='utf-8')
    args = ['result', str(folder), '--summary', 'Connected', '--file', scene.name]
    for invalid in ('../battle.tscn', 'res://battle.tscn', './battle.tscn', 'absent.tscn', 'battle.gd'):
        assert gym.main([*args, '--scene', invalid]) != 0
        assert not (folder / 'result.json').exists()
    assert gym.main(args) != 0
    assert gym.main([*args, '--scene', scene.name]) == 0
    result = gym.read_json(folder / 'result.json')
    assert result['scene'] == scene.name
    assert result['files'] == [gym.file_ref(tmp_path, scene.name)]
