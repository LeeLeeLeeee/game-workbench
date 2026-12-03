import numpy as np
from PIL import Image
import pytest

import directions
import status
from _common import vlm_review
from conftest import read, write

STEP = '07-directions'
AT = '2026-12-03T01:00:00.000Z'


def sprite():
    img = np.zeros((24, 24, 4), dtype=np.uint8)
    img[5:20, 7:17] = (22, 19, 10, 255)
    img[6:19, 8:16] = (232, 203, 135, 255)
    return img


@pytest.fixture
def ready(char_dir):
    d = char_dir
    spec = read(d / 'spec.json')
    spec.update(view='side', directions={'set': 'top-down'})
    spec['criteria']['outline'] = 'darkest'
    write(d / 'spec.json', spec)
    write(d.parent / '_game.json', {'version': 1, 'view': 'top-down', 'tileSize': 32})
    manifest_path = d / 'requests/manifest.json'
    manifest = read(manifest_path)
    manifest['specSha256'] = status.sha256(d / 'spec.json')
    manifest['steps'].append({'id': STEP, 'file': f'requests/{STEP}.md', 'outDir': STEP, 'gate': True})
    write(manifest_path, manifest)
    folder = d / STEP
    folder.mkdir()
    templates = {}
    for name, label, facing, side in [('s', '아래', 'south', 'screen left'), ('n', '위', 'north', 'screen right')]:
        Image.fromarray(sprite()).save(folder / f'ref-{name}.png')
        templates[name] = {'label': label, 'facing': facing, 'weaponSide': side, 'prompt': 'Draw this character.'}
    write(d / 'requests/directions.json', templates)
    (d / '04-touch').mkdir()
    Image.fromarray(sprite()).save(d / '04-touch/base.png')
    state = status.load(d)[3]
    for step, record in state['steps'].items():
        if step != STEP:
            record['state'] = 'done'
    status.save(d, state)
    return d


def test_rechecks_direction_patches_before_confirmation(ready, monkeypatch):
    d = ready
    folder = d / STEP
    source = d / 'candidate.png'
    Image.fromarray(sprite()).save(source)
    def roundtrip(file, img, _colors):
        Image.fromarray(img).save(file, format='PNG')
        return img

    monkeypatch.setattr(directions, 'roundtrip_aseprite', roundtrip)
    assert directions.run(d, 's', source) == 0
    assert directions.run(d, 'n', source) == 0

    patch = folder / 'patches/n/patches.json'
    patch.parent.mkdir(parents=True)
    write(patch, {'patches': [{'x': 8, 'y': 6, 'before': '#e8cb87', 'after': '#ff0000'}]})
    assert directions.run(d) == 1
    record = status.load(d)[3]['steps'][STEP]
    assert not next(check for check in record['checks'] if check['id'] == 'n.palette')['ok']
    patch.unlink()
    assert directions.run(d) == 0


@pytest.mark.parametrize('mutate, review', [(False, False), (False, True), (True, True)])
def test_direction_preparation_checks_and_confirmation(ready, monkeypatch, mutate, review):
    d = ready
    folder = d / STEP

    def roundtrip(file, img, colors):
        assert colors == ['#16130a', '#e8cb87']
        Image.fromarray(img).save(file, format='PNG')
        return directions.load_rgba(file)

    monkeypatch.setattr(directions, 'roundtrip_aseprite', roundtrip)
    assert directions.run(d, prepare=True) == 0
    prompt = read(folder / 'prompts.json')['n']
    assert prompt['references'] == [f'{STEP}/ref-n.png', '04-touch/base.png']
    assert '#16130a, #e8cb87' in prompt['prompt']
    assert '15 pixels tall' in prompt['prompt']

    source = d / 'candidate.png'
    candidate = sprite()
    candidate[6:19, 8:16, :3] = (235, 202, 131)
    Image.fromarray(candidate).resize((96, 96), Image.Resampling.NEAREST).save(source)
    assert directions.run(d, 's', source) == 0
    assert not (folder / 's.png').exists()
    assert directions.run(d, 'n', source) == 0
    checked = status.load(d)[3]['steps'][STEP]
    assert checked['state'] == 'needs_review'
    assert len(checked['checks']) == 22
    assert all(check['ok'] for check in checked['checks'])
    def look_rows(checks):
        return {row['candidate']: (row['severity'], row['detail']) for row in checks if row['id'] == directions.LOOK_CHECK}

    missing = ('warning', '다른 모델 검사 안 함')
    assert look_rows(checked['checks']) == {f'{STEP}/s.png': missing, f'{STEP}/n.png': missing}
    assert checked['inputs'][f'{STEP}/n.png'] == status.sha256(folder / 'n.png')
    assert np.array_equal(directions.load_rgba(folder / 'n.png'), sprite())
    assert Image.open(folder / 'review/directions.png').size == (320, 96)

    seen = []

    def ask_review(_command, by, _work, pictures, question, *, schema, **_paths):
        assert by == 'claude'
        assert pictures[0] == d / '04-touch/base.png'
        direction = pictures[1].stem
        side = {'s': 'screen left', 'n': 'screen right'}[direction]
        assert side in question
        assert schema['properties']['weaponSide']['enum'] == ['matches', 'opposite', 'occluded', 'unclear']
        seen.append(direction)
        answer = {'sameCharacter': True, 'directionMatches': True,
                  'weaponSide': 'opposite' if direction == 'n' else 'matches',
                  'observations': '등이 보입니다.' if direction == 'n' else ''}
        vlm_review.validate_review_answer(answer, schema)
        return answer, 'review-model'

    if review:
        monkeypatch.setattr(vlm_review, 'ask_review', ask_review)
        assert directions.run(d, review_by='claude') == 0
        assert seen == ['s', 'n']
        saved = folder / 'review/n-look.json'
        assert read(saved)['expectedWeaponSide'] == 'screen right'
        expected = {
            f'{STEP}/s.png': ('pass', '같은 캐릭터 · 방향 맞음 · 무기 든 쪽 맞음'),
            f'{STEP}/n.png': ('warning', '같은 캐릭터 · 방향 맞음 · 무기 든 쪽 반대 · 등이 보입니다.'),
        }
        reviewed = status.load(d)[3]['steps'][STEP]
        assert reviewed['state'] == 'needs_review'
        assert all(check['ok'] for check in reviewed['checks'])
        assert look_rows(reviewed['checks']) == expected
        assert read(folder / 'checks.json') == reviewed['checks']
        assert directions.run(d) == 0
        assert look_rows(status.load(d)[3]['steps'][STEP]['checks']) == expected
        if mutate:
            write(saved, {**read(saved), 'pngSha256': 'stale'})
            assert directions.run(d) == 0
            assert look_rows(status.load(d)[3]['steps'][STEP]['checks']) == {**expected, f'{STEP}/n.png': missing}

    write(d / 'decisions.json', {'version': 1, 'char': 'goblin_sword', 'decisions': [
        {'id': 'd1', 'step': STEP, 'kind': 'confirm', 'reason': None, 'choice': None, 'at': AT}
    ]})
    if mutate:
        Image.fromarray(candidate).save(folder / 'n.png')
    status.prepare(d)
    after = status.load(d)[3]['steps'][STEP]
    assert after['state'] == ('needs_review' if mutate else 'done')


def test_reports_bad_height_palette_outline_and_ground():
    base = sprite()
    off = base.copy()
    off[18:] = 0
    off[5, 8] = (250, 0, 0, 255)
    result = directions.picture_checks(off, base, directions.palette(base), (22, 19, 10))
    assert {c['id'] for c in result if not c['ok']} >= {'height', 'ground', 'palette', 'outlineGaps'}
