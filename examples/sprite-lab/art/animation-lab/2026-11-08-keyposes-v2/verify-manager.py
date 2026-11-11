"""Read-only fidelity checks on the final editable documents and preserved inputs."""
from pathlib import Path
from tempfile import TemporaryDirectory
import hashlib
import json
import subprocess
from PIL import Image

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[4]
sha = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()
records = {}
for relative, expected in json.loads((HERE / 'preserved-inputs.json').read_text()).items():
    actual = sha(ROOT / relative)
    assert actual == expected, f'Preserved input changed: {relative}'
records['preservedInputs'] = {'checked': 7, 'allUnchanged': True}
records['motions'] = {}
with TemporaryDirectory(prefix='atlas-manager-') as tmp:
    for motion in ['idle', 'walk', 'attack']:
        folder = HERE / motion
        request = json.loads((folder / 'request.json').read_text())
        result = json.loads((folder / 'result.json').read_text())
        png = Path(tmp) / f'{motion}.png'
        metadata = Path(tmp) / f'{motion}.json'
        subprocess.run(['/opt/homebrew/bin/aseprite', '--batch', str(folder / 'draft.aseprite'),
                        '--sheet-type', 'horizontal', '--format', 'json-array',
                        '--data', str(metadata), '--sheet', str(png)], check=True,
                       capture_output=True, text=True)
        actual = Image.open(png).convert('RGBA')
        sheet = Image.open(folder / 'sheet.png').convert('RGBA')
        assert actual.size == (96 * request['frameCount'], 84)
        assert actual.tobytes() == sheet.tobytes(), f'Export mismatch: {motion}'
        durations = [frame['duration'] for frame in json.loads(metadata.read_text())['frames']]
        assert durations == result['durations']
        hashes = {'requestSha256': sha(folder / 'request.json'),
                  'pngSha256': sha(folder / 'sheet.png'),
                  'asepriteSha256': sha(folder / 'draft.aseprite')}
        for field, actual_hash in hashes.items():
            assert result[field] == actual_hash, f'Hash mismatch: {motion}/{field}'
        palette = {tuple(bytes.fromhex(c[1:])) for c in request['source']['palette']}
        assert {a for r,g,b,a in actual.getdata()} <= {0, 255}
        assert {(r,g,b) for r,g,b,a in actual.getdata() if a} <= palette
        keys = {'idle': [1,3,5], 'walk': [1,3,5,7], 'attack': [1,3,4,6]}[motion]
        key_sheet = Image.open(folder / 'keyposes.png').convert('RGBA')
        key_matches = {}
        for index, final in enumerate(keys):
            before = key_sheet.crop((index*96, 0, (index+1)*96, 84))
            after = actual.crop(((final-1)*96, 0, final*96, 84))
            key_matches[f'f{final}'] = before.tobytes() == after.tobytes()
        stable_keys = ['f1', 'f5'] if motion == 'walk' else list(key_matches)
        assert all(key_matches[key] for key in stable_keys), f'Approved keys changed: {motion}'
        records['motions'][motion] = dict(frameCount=request['frameCount'], canvas=[96,84],
            durations=durations, asepriteExportMatchesSheet=True,
            approvedKeyMatches=key_matches, binaryAlpha=True, sourcePaletteOnly=True, **hashes)
(HERE / 'manager-verification.json').write_text(json.dumps(records, indent=2) + '\n')
print(json.dumps(records, indent=2))
