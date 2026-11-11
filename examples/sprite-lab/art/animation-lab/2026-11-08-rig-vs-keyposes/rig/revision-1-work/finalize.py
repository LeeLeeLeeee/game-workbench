from pathlib import Path
import hashlib
import json
import os

HERE = Path(__file__).resolve().parent.parent


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


current = json.loads((HERE / 'ready.json').read_text())
assert current['ready'] is False
manifest = json.loads((HERE / 'revision-1-before' / 'ready.json').read_text())
verification = json.loads((HERE / 'verification.json').read_text())
assert verification['revisionChangedPixelsByFrame'] == [0, 0, 0, 0, 12, 10, 0, 0]
assert verification['walkAsepriteExportMatchesSheet'] and verification['clipStatus'] == 'review'
assert verification['sharedAndPuppetFileSetsUnchanged']
assert verification['contactSheetsMatchExport'] and verification['gifFramesAndTimingMatchExport']
for entry in (manifest['sharedBase'], manifest['sharedBaseReady']):
    assert digest(Path(entry['path'])) == entry['sha256']

extra = [
    'walk/post-preview.png', 'walk/post-4x-dark.png', 'walk/post-4x-light.png',
    'walk/make_previews.py', 'frame4-12x.png', 'terra-summary.md',
    'revision-1-work/edit.lua', 'revision-1-work/edits.json',
    'revision-1-work/focus-before-after.png', 'revision-1-work/update_previews.py',
    'revision-1-work/finalize.py', 'revision-1-before/hashes.json',
]
snapshot = json.loads((HERE / 'revision-1-before' / 'hashes.json').read_text())
extra += [f'revision-1-before/{name}' for name in snapshot['snapshotFiles']]
for name in extra:
    manifest['files'][name] = {'path': str(HERE / name)}
for entry in manifest['files'].values():
    entry['sha256'] = digest(Path(entry['path']))
for entry in manifest['puppetFiles'].values():
    assert digest(Path(entry['path'])) == entry['sha256']

manifest['ready'] = True
manifest['revision'] = 1
manifest['executor'] = ('Manager executors.json records gpt-6.1-terra and max; Fast requested, '
                        'but served service tier is not exposed.')
manifest['review'] = ('Revision 1 static 1x/4x light/dark sheets, frames 2–6 and 7-to-0 '
                      'boundary inspected; GIF frames and timing verified, real-time playback not verified.')
manifest['limitations'] = [
    'Far shin remains predominantly upright in frames 4–5 and is partly occluded in frame 5.',
    'Passing feet crowd and partly occlude the back paw in frames 2 and 6.',
    'Far hand is subdued against the torso, especially on dark backgrounds.',
]
temp = HERE / '.ready.json.tmp'
with temp.open('w') as stream:
    json.dump(manifest, stream, indent=2, ensure_ascii=False)
    stream.write('\n')
    stream.flush()
    os.fsync(stream.fileno())
os.replace(temp, HERE / 'ready.json')
print(f"Ready for review: {len(manifest['files'])} files and {len(manifest['puppetFiles'])} puppet files")
