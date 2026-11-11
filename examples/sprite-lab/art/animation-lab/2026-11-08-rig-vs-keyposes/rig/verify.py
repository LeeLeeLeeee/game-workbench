from pathlib import Path
import hashlib
import json
import sys
import tempfile

import numpy as np
from PIL import Image, ImageSequence

ROOT = Path(__file__).resolve().parents[6]
HERE = Path(__file__).resolve().parent
WALK = HERE / 'walk'
SHARED = HERE.parent / 'shared'
sys.path.insert(0, str(ROOT / 'tools' / 'make'))
import aseprite_io


def read(path):
    return json.loads(path.read_text())


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def image(path):
    a = np.array(Image.open(path).convert('RGBA'))
    a[a[:, :, 3] == 0] = 0
    return a


sources = read(HERE / 'source-hashes.json')
for path, expected in sources.items():
    assert digest(Path(path)) == expected, path
base_manifest = read(SHARED / 'base-ready.json')
for info in base_manifest['files'].values():
    assert digest(Path(info['path'])) == info['sha256'], info['path']
assert base_manifest['ready'] and digest(SHARED / 'base.png') == base_manifest['sha256']
snapshot = read(HERE / 'revision-1-before' / 'hashes.json')
protected = {Path(path): expected for path, expected in snapshot['protectedFiles'].items()}
for path, expected in protected.items():
    assert digest(path) == expected, path
for name, expected in snapshot['snapshotFiles'].items():
    assert digest(HERE / 'revision-1-before' / name) == expected, name
for directory in (SHARED, HERE / 'puppet'):
    actual = {p for p in directory.rglob('*') if p.is_file()}
    before = {p for p in protected if p.is_relative_to(directory)}
    assert actual == before, directory

with tempfile.TemporaryDirectory(prefix='.verify-', dir=HERE) as tmp:
    old = tempfile.tempdir
    tempfile.tempdir = tmp
    try:
        base_export = aseprite_io.export(SHARED / 'base.aseprite')
        export, metadata = aseprite_io.export_animation(WALK / 'draft.aseprite')
    finally:
        tempfile.tempdir = old
assert np.array_equal(base_export, image(SHARED / 'base.png'))
exported = np.array(export)
exported[exported[:, :, 3] == 0] = 0
sheet = image(WALK / 'sheet.png')
assert sheet.shape == (84, 768, 4) and np.array_equal(exported, sheet)
assert np.array_equal(sheet, image(WALK / 'post-preview.png'))
frames = [sheet[:, i * 96:(i + 1) * 96, :] for i in range(8)]
before_sheet = image(HERE / 'revision-1-before' / 'sheet.png')
assert before_sheet.shape == sheet.shape
edit_frames = {edit['frame']: edit for edit in read(HERE / 'revision-1-work' / 'edits.json')['frames']}
revision_counts = []
for i, frame in enumerate(frames):
    diff = np.any(frame != before_sheet[:, i * 96:(i + 1) * 96], axis=2)
    revision_counts.append(int(diff.sum()))
    actual = {(int(x), int(y)) for y, x in zip(*np.where(diff))}
    edit = edit_frames.get(i, {'erase': [], 'paint': []})
    expected = {(x, y) for x, y, *_ in edit['erase'] + edit['paint']}
    assert actual == expected, (i, actual ^ expected)
assert revision_counts == [0, 0, 0, 0, 12, 10, 0, 0]
assert len({hashlib.sha256(f.tobytes()).hexdigest() for f in frames}) == 8
assert set(np.unique(sheet[:, :, 3])) == {0, 255}
palette = set(base_manifest['palette'])
used = {'#%02x%02x%02x' % tuple(rgb) for rgb in np.unique(sheet[:, :, :3][sheet[:, :, 3] == 255], axis=0)}
assert used <= palette
base = image(SHARED / 'base.png')
source = image(Path(next(iter(sources))))
assert np.array_equal(base[19:33, 48:72], source[19:33, 48:72])
bobs = [0, 1, 0, -1, 0, 1, 0, -1]
for frame, bob in zip(frames, bobs):
    assert np.array_equal(frame[19 + bob:33 + bob, 48:72], source[19:33, 48:72])
    assert int(np.where(frame[:, :, 3] != 0)[0].max()) == 82

inspection = read(WALK / 'aseprite-inspection.json')
assert (inspection['width'], inspection['height'], inspection['frameCount']) == (96, 84, 8)
assert [f['durationMs'] for f in inspection['frames']] == [100] * 8
assert [f['duration'] for f in metadata['frames']] == [100] * 8
assert len(inspection['layers']) == 2 and all(layer['celFrames'] == list(range(8)) for layer in inspection['layers'])
assert {'name': 'walk', 'from': 0, 'to': 7} in inspection['tags']
joints = read(HERE / 'joints.json')
assert len(joints) == 8 and all(j['clipped_pixels'] == 0 for j in joints)
near_stance = [joints[i]['bones']['foot_near']['x'] for i in [0, 1, 2, 3]]
far_stance = [joints[i]['bones']['foot_far']['x'] for i in [4, 5, 6, 7, 0]]
assert all(a > b for a, b in zip(near_stance, near_stance[1:]))
assert all(a > b for a, b in zip(far_stance, far_stance[1:]))
pre = image(HERE / 'pre-cleanup.png')
assert pre.shape == sheet.shape
counts = [int(np.any(pre[:, i * 96:(i + 1) * 96] != frames[i], axis=2).sum()) for i in range(8)]
assert counts == [x['changedPixels'] for x in read(HERE / 'cleanup-counts.json')]
result = read(WALK / 'result.json')
assert result['pngSha256'] == digest(WALK / 'sheet.png')
assert result['asepriteSha256'] == digest(WALK / 'draft.aseprite')
assert result['requestSha256'] == digest(WALK / 'request.json')
assert result['durations'] == [100] * 8
assert read(WALK / 'status.json')['state'] == 'review'

for name, bg in [('dark', (32, 35, 42)), ('light', (232, 232, 232))]:
    for scale in (1, 4):
        expected = Image.new('RGB', (384 * scale, 168 * scale), bg)
        for i, frame in enumerate(frames):
            im = Image.fromarray(frame).resize((96 * scale, 84 * scale), Image.Resampling.NEAREST)
            expected.paste(im, ((i % 4) * 96 * scale, (i // 4) * 84 * scale), im.getchannel('A'))
        actual = Image.open(WALK / f'contact-{name}-{scale}x.png').convert('RGB')
        assert np.array_equal(np.array(actual), np.array(expected))
    gif = Image.open(WALK / f'walk-preview-{name}.gif')
    gif_frames = [frame.copy() for frame in ImageSequence.Iterator(gif)]
    assert len(gif_frames) == 8
    for frame, gif_frame in zip(frames, gif_frames):
        assert gif_frame.info['duration'] == 100
        expected = Image.new('RGBA', (96, 84), (*bg, 255))
        expected.alpha_composite(Image.fromarray(frame))
        expected = expected.convert('RGB').resize((384, 336), Image.Resampling.NEAREST)
        assert np.array_equal(np.array(gif_frame.convert('RGB')), np.array(expected))

report = {
    'sourceFilesUnchanged': len(sources),
    'baseManifestFilesUnchanged': len(base_manifest['files']),
    'baseAsepriteExportMatches': True,
    'walkAsepriteExportMatchesSheet': True,
    'dimensions': [96, 84], 'frameCount': 8, 'distinctFrames': 8,
    'durationsMs': [100] * 8, 'tag': 'walk', 'editableLayers': [x['name'] for x in inspection['layers']],
    'palette': sorted(used), 'alphaValues': [0, 255], 'groundY': [82] * 8,
    'sourceHeadPixelsUnchangedWithIntegerBob': True,
    'clippedRigPixels': [0] * 8, 'nearStanceFootPivotX': near_stance, 'farStanceFootPivotX': far_stance,
    'cleanupChangedPixels': counts, 'clipStatus': 'review',
    'revisionProtectedFilesUnchanged': len(protected),
    'sharedAndPuppetFileSetsUnchanged': True,
    'previousDeliveryFilesVerified': len(snapshot['snapshotFiles']),
    'revisionChangedPixelsByFrame': revision_counts,
    'revisionCoordinatesMatchEditPlan': True,
    'contactSheetsMatchExport': True,
    'gifFramesAndTimingMatchExport': True,
}
(HERE / 'verification.json').write_text(json.dumps(report, indent=2) + '\n')
print(json.dumps(report, indent=2))
