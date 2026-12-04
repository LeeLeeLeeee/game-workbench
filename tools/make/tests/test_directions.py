import subprocess
import sys

import numpy as np
from PIL import Image
import pytest

import directions
import quality
from clean import stair_double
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
    templates_file = d / 'requests/directions.json'
    templates = read(templates_file)
    templates['n']['prompt'] += '\nPOSE: Image 1 is the turned skeleton. Follow the posture, limb positions and direction marker.'
    write(templates_file, templates)
    assert directions.run(d, prepare=True) == 0
    prompt = read(folder / 'prompts.json')['n']
    assert prompt['references'] == [f'{STEP}/ref-n.png', '04-touch/base.png']
    assert '#16130a, #e8cb87' in prompt['prompt']
    assert '15 pixels tall' in prompt['prompt']
    assert 'Copy the pose from Image 2' in prompt['prompt']
    assert 'Use Image 1 only for the facing direction' in prompt['prompt']
    assert 'Follow the posture, limb positions' not in prompt['prompt']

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
        assert '기준 그림과 같은 자세' in question
        assert schema['properties']['samePose'] == {'type': 'boolean'}
        seen.append(direction)
        answer = {'sameCharacter': True, 'directionMatches': True,
                  'weaponSide': 'matches', 'samePose': direction == 's',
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
            f'{STEP}/s.png': ('pass', '같은 캐릭터 · 방향 맞음 · 무기 든 쪽 맞음 · 자세 같음'),
            f'{STEP}/n.png': ('warning', '같은 캐릭터 · 방향 맞음 · 무기 든 쪽 맞음 · 자세 다름 · 등이 보입니다.'),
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
    assert {c['id'] for c in result if not c['ok']} == {'height', 'ground', 'palette'}
    gap = next(c for c in result if c['id'] == 'outlineGaps')
    assert gap['ok'] and gap['severity'] == 'warning' and gap['count'] > 0


def test_direction_outline_accept_updates_only_that_direction_on_the_same_attempt(ready, monkeypatch):
    d = ready
    folder = d / STEP
    candidate, clean = d / 'candidate.png', d / 'clean.png'
    img = sprite()
    img[5, 8] = (232, 203, 135, 255)
    img[14, 8] = (22, 19, 10, 255)
    Image.fromarray(img).save(candidate)
    Image.fromarray(sprite()).save(clean)

    def roundtrip(file, pixels, _colors):
        Image.fromarray(pixels).save(file, format='PNG')
        return pixels

    monkeypatch.setattr(directions, 'roundtrip_aseprite', roundtrip)
    assert directions.run(d, 's', clean) == 0
    assert directions.run(d, 'n', candidate) == 0
    step = status.load(d)[3]['steps'][STEP]
    assert all(c['ok'] for c in step['checks'])
    assert {c['id']: c['count'] for c in step['checks'] if 'count' in c} == {
        'n.outline2px': 1, 'n.outlineGaps': 1,
    }
    assert (folder / 'n.aseprite').is_file()
    assert f'{STEP}/n.aseprite' in step['inputs']
    assert status.prepare(d)['next'] is None
    work_hash = status.sha256(folder / 'work/n.png')
    south_hash = status.sha256(folder / 's.png')
    patch = folder / 'patches/n/patches.json'

    def cli(*args, ok=True):
        result = subprocess.run([sys.executable, directions.__file__, str(d), 'n', *args],
                                text=True, capture_output=True)
        assert (result.returncode == 0) == ok, result.stderr
        return result.stdout if ok else result.stderr

    assert '8,5 #e8cb87' in cli('--read', '8,5')
    assert '상자 x 7–9, y 4–6' in cli('--box', '7', '4', '3', '3')
    cli('--outline')
    assert not patch.exists()
    assert (folder / 'review/n-outline-4x.png').is_file()
    assert '8,5 #e8cb87' in cli('--read', '8,5')

    # A manual change made after proposing an outline must survive acceptance.
    manual = {'x': 16, 'y': 10, 'before': '#16130a', 'after': '#e8cb87'}
    write(patch, {'patches': [manual]})
    assert '그림이 바뀌었습니다' in cli('--outline-accept', ok=False)
    assert read(patch)['patches'] == [manual]
    patch.unlink()

    cli('--outline-accept')
    assert '8,5 #16130a' in cli('--read', '8,5')
    assert '8,14 #e8cb87' in cli('--read', '8,14')
    assert {(p['x'], p['y']) for p in read(patch)['patches']} == {(8, 5), (8, 14)}
    assert status.load(d)[3]['steps'][STEP]['state'] != 'needs_review'
    assert directions.run(d) == 0
    checked = status.load(d)[3]['steps'][STEP]
    assert checked['attempt'] == step['attempt']
    assert checked['state'] == 'needs_review'
    assert status.sha256(folder / 'work/n.png') == work_hash
    assert status.sha256(folder / 's.png') == south_hash
    assert np.array_equal(directions.load_rgba(folder / 'n.png'), sprite())


def test_approved_base_passes_direction_checks_with_the_same_outline_advice(ready):
    line = (22, 19, 10)
    img = sprite()
    img[8:10, 5:7] = (*line, 255)
    img[2, 6:8] = img[3, 6] = img[4, 7] = (*line, 255)
    assert any(stair_double(img, y, x, line) for y, x in np.argwhere(img[..., 3]))
    assert quality.outline_clumps(img, line) > 0
    file = ready / '04-touch/base.png'
    Image.fromarray(img).save(file)
    base = directions.load_rgba(file)
    checks = directions.picture_checks(base, base, directions.palette(base), line)
    assert all(c['ok'] for c in checks), checks
    assert {c['id'] for c in checks if c['id'].startswith('outline')} == {
        'outline2px', 'outlineGaps', 'outlineMix', 'outlineClumps',
    }
    expected = {c['id']: c for c in quality.touch_checks(base, line, read(ready / 'spec.json'))}
    assert all(c == expected[c['id']] for c in checks if c['id'] in ('outlineMix', 'outlineClumps'))


@pytest.fixture
def direction_review(ready, monkeypatch):
    def roundtrip(file, img, _colors):
        Image.fromarray(img).save(file, format='PNG')
        return img

    monkeypatch.setattr(directions, 'roundtrip_aseprite', roundtrip)
    for direction in ('s', 'n'):
        source = ready / f'{direction}.png'
        Image.fromarray(sprite()).save(source)
        assert directions.run(ready, direction, source) == 0
    monkeypatch.setattr('aseprite_io.export', lambda file: directions.load_rgba(file))
    monkeypatch.setattr(directions, 'roundtrip_aseprite', lambda *_: pytest.fail('rewrote an editable file'))
    return ready


def edit_direction(d, color):
    ase = d / STEP / 'n.aseprite'
    img = directions.load_rgba(ase)
    img[8, 8] = color
    Image.fromarray(img).save(ase, format='PNG')
    return ase.read_bytes()


def test_reflect_repairs_a_direction_that_failed_its_first_check(ready, monkeypatch):
    d = ready
    folder = d / STEP
    source = d / 'candidate.png'
    Image.fromarray(sprite()).save(source)

    def roundtrip(file, img, _colors):
        Image.fromarray(img).save(file, format='PNG')
        return img

    monkeypatch.setattr(directions, 'roundtrip_aseprite', roundtrip)
    assert directions.run(d, 's', source) == 0
    patch = folder / 'patches/n/patches.json'
    patch.parent.mkdir(parents=True)
    write(patch, {'patches': [{'x': 8, 'y': 8, 'before': '#e8cb87', 'after': '#ff0000'}]})
    assert directions.run(d, 'n', source) == 1

    record = status.load(d)[3]['steps'][STEP]
    assert record['state'] == 'needs_review'
    assert {check['id'] for check in record['checks'] if not check['ok']} == {'n.palette'}
    for name in ('s', 'n'):
        for ext in ('png', 'aseprite'):
            file = f'{STEP}/{name}.{ext}'
            assert any(output['file'] == file for output in record['outputs'])
            assert record['inputs'][file] == status.sha256(d / file)

    saved = edit_direction(d, (232, 203, 135, 255))
    with pytest.raises(status.Stop):
        directions.run(d)
    assert (folder / 'n.aseprite').read_bytes() == saved

    monkeypatch.setattr('aseprite_io.export', directions.load_rgba)
    monkeypatch.setattr(directions, 'roundtrip_aseprite', lambda *_: pytest.fail('rewrote an editable file'))
    assert directions.reflect(d, 1) == 0
    assert (folder / 'n.aseprite').read_bytes() == saved
    write(d / 'decisions.json', {'version': 1, 'char': 'goblin_sword', 'decisions': [
        {'id': 'd1', 'step': STEP, 'kind': 'confirm', 'reason': None, 'choice': None, 'at': AT}
    ]})
    status.prepare(d)
    assert status.load(d)[3]['steps'][STEP]['state'] == 'done'


def test_reflect_records_failed_checks_and_accepts_a_second_save(direction_review):
    d = direction_review
    folder = d / STEP
    south = (folder / 's.aseprite').read_bytes()
    for direction, side in [('s', 'screen left'), ('n', 'screen right')]:
        write(folder / f'review/{direction}-look.json', {
            'expectedWeaponSide': side, 'baseSha256': status.sha256(d / '04-touch/base.png'),
            'pngSha256': status.sha256(folder / f'{direction}.png'), 'model': 'test',
            'sameCharacter': True, 'directionMatches': True, 'samePose': True, 'weaponSide': 'matches', 'observations': '',
        })
    edited = edit_direction(d, (255, 0, 0, 255))
    status.prepare(d)
    read_step = lambda: status.load(d)[3]['steps'][STEP]
    assert any(check['id'] == 'inputs' for check in read_step()['checks'])

    assert directions.reflect(d, 1) == 1
    record = read_step()
    assert record['state'] == 'needs_review' and record['attempt'] == 1
    assert {check['id'] for check in record['checks'] if not check['ok']} == {'n.palette'}
    assert record['inputs'][f'{STEP}/n.aseprite'] == status.sha256(folder / 'n.aseprite')
    assert record['inputs'][f'{STEP}/n.png'] == status.sha256(folder / 'n.png')
    assert (folder / 'n.aseprite').read_bytes() == edited
    looks = {c['candidate']: c['severity'] for c in record['checks'] if c['id'] == directions.LOOK_CHECK}
    assert looks == {f'{STEP}/s.png': 'pass', f'{STEP}/n.png': 'warning'}

    edited = edit_direction(d, (22, 19, 10, 255))
    assert directions.reflect(d, 1) == 0
    assert all(check['ok'] for check in read_step()['checks'])
    assert read(folder / 'patches/n/patches.json')['patches'] == [
        {'x': 8, 'y': 8, 'before': '#e8cb87', 'after': '#ff0000', 'reason': 'Aseprite에서 손질'},
        {'x': 8, 'y': 8, 'before': '#ff0000', 'after': '#16130a', 'reason': 'Aseprite에서 손질'},
    ]
    assert np.array_equal(directions.load_rgba(folder / 'n.png'), directions.load_rgba(folder / 'n.aseprite'))
    assert (folder / 'n.aseprite').read_bytes() == edited
    assert (folder / 's.aseprite').read_bytes() == south


@pytest.mark.parametrize('case', ['alpha', 'canvas', 'attempt', 'prior step', 'inputs', 'decision', 'clean', 'no record', 'racing save'])
def test_reflect_refuses_without_changing_status_or_patches(direction_review, monkeypatch, case):
    d = direction_review
    folder = d / STEP
    attempt = 2 if case == 'attempt' else 1
    if case != 'clean':
        edit_direction(d, (22, 19, 10, 128 if case == 'alpha' else 255))
    if case == 'inputs':
        Image.fromarray(np.roll(sprite(), 1, axis=1)).save(folder / 'ref-n.png')
    if case in ('prior step', 'no record'):
        state = status.load(d)[3]
        if case == 'prior step':
            state['steps']['04-touch']['state'] = 'needs_review'
        else:
            state['steps'][STEP]['inputs'].pop(f'{STEP}/n.aseprite')
        status.save(d, state)
    if case == 'decision':
        write(d / 'decisions.json', {'version': 1, 'char': 'goblin_sword', 'decisions': [
            {'id': 'd1', 'step': STEP, 'kind': 'confirm', 'reason': None, 'choice': None, 'at': AT}
        ]})
    if case == 'canvas':
        Image.fromarray(sprite()[1:]).save(folder / 'n.aseprite', format='PNG')
    if case == 'racing save':
        def export(ase):
            img = directions.load_rgba(ase)
            edit_direction(d, (22, 19, 10, 128))
            return img
        monkeypatch.setattr('aseprite_io.export', export)
    checked = (d / 'status.json').read_bytes()
    png = (folder / 'n.png').read_bytes()
    with pytest.raises((ValueError, status.Stop)) as refusal:
        directions.reflect(d, attempt)
    if case in ('attempt', 'prior step', 'decision'):
        assert str(refusal.value) == "현재 방향 그림 확인에서만 Aseprite 저장을 반영할 수 있습니다."
    assert (d / 'status.json').read_bytes() == checked
    assert (folder / 'n.png').read_bytes() == png
    assert not (folder / 'patches/n/patches.json').exists()
