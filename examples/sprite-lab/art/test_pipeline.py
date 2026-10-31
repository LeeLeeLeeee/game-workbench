"""Mechanical checks on the knight strips written by pipeline.py (not an art review).

    python3 art/test_pipeline.py            (from examples/sprite-lab; any cwd works)

The last test re-runs the pipeline (about 20 s) and needs the same hashes.
"""
import hashlib
import json
import sys
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

ART = Path(__file__).resolve().parent
sys.dont_write_bytecode = True  # keep art/ free of __pycache__
sys.path.insert(0, str(ART))
import pipeline  # noqa: E402

GAME = ART.parent
SETTINGS = json.loads((GAME / '.workbench' / 'settings.json').read_text(encoding='utf-8'))
EXPECTED = {'idle': 4, 'walk': 8, 'attack': 6}
FW, FH = SETTINGS['frameWidth'], SETTINGS['frameHeight']
GROUND = pipeline.GROUND_Y


def strip_path(motion):
    return GAME / SETTINGS['characterDir'] / 'knight' / f'{motion}.png'


def frames(motion):
    with Image.open(strip_path(motion)) as im:
        a = np.array(im.convert('RGBA'))
    return [a[:, i * FW:(i + 1) * FW] for i in range(a.shape[1] // FW)]


def read_gpl(path):
    lines = path.read_text(encoding='utf-8').splitlines()
    assert lines[0] == 'GIMP Palette'
    colors = set()
    for line in lines[1:]:
        if not line.strip() or line.startswith(('#', 'Name:', 'Columns:')):
            continue
        colors.add(tuple(int(v) for v in line.split()[:3]))
    return colors


def output_hashes():
    paths = [strip_path(m) for m in EXPECTED] + [GAME / SETTINGS['palette'], pipeline.RESULTS]
    paths += sorted(pipeline.REVIEW.iterdir())
    return {str(p.relative_to(GAME)): hashlib.sha256(p.read_bytes()).hexdigest() for p in paths}


class OutputTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.palette = read_gpl(GAME / SETTINGS['palette'])
        cls.results = json.loads(pipeline.RESULTS.read_text(encoding='utf-8'))
        cls.frames = {m: frames(m) for m in EXPECTED}

    def test_settings_match_contract(self):
        self.assertEqual((FW, FH), (64, 64))
        self.assertEqual(SETTINGS['frameCounts'], EXPECTED)
        self.assertEqual(SETTINGS['palette'], 'palettes/sprite-lab.gpl')

    def test_size_and_frame_count(self):
        for m, n in EXPECTED.items():
            with Image.open(strip_path(m)) as im:
                self.assertEqual(im.mode, 'RGBA', m)
                self.assertEqual(im.size, (FW * n, FH), m)

    def test_alpha_is_binary(self):
        for m, fs in self.frames.items():
            for i, f in enumerate(fs):
                self.assertTrue(set(np.unique(f[..., 3]).tolist()) <= {0, 255}, f'{m} frame {i + 1}')

    def test_every_opaque_colour_is_in_palette(self):
        self.assertLessEqual(len(self.palette), 32)
        for m, fs in self.frames.items():
            for i, f in enumerate(fs):
                used = {tuple(c) for c in f[f[..., 3] == 255][:, :3].tolist()}
                self.assertEqual(used - self.palette, set(), f'{m} frame {i + 1}')

    def test_outer_ring_is_transparent(self):
        for m, fs in self.frames.items():
            for i, f in enumerate(fs):
                a = f[..., 3]
                ring = np.concatenate([a[0], a[-1], a[:, 0], a[:, -1]])
                self.assertEqual(int(ring.max()), 0, f'{m} frame {i + 1}')

    def test_lowest_pixel_on_ground_line(self):
        for m, fs in self.frames.items():
            for i, f in enumerate(fs):
                lowest = int(np.nonzero(f[..., 3].any(1))[0].max())
                self.assertLessEqual(abs(lowest - GROUND), 1, f'{m} frame {i + 1}: lowest y {lowest}')

    def test_anchor_does_not_move(self):
        # walk: back edge of the helmet (walk in place); attack: toe of the planted back foot.
        for m, kind in (('walk', 'helmetBack'), ('attack', 'backToe')):
            xs = [pipeline.bounds(f)[0] + pipeline.anchor_x(pipeline.tight(f), kind) for f in self.frames[m]]
            self.assertEqual(len(set(xs)), 1, f'{m}: {xs}')

    def test_frames_are_distinct_within_clip(self):
        for m, fs in self.frames.items():
            self.assertEqual(len({f.tobytes() for f in fs}), len(fs), m)

    def test_idle_changes_only_the_moved_bands(self):
        prog = self.results['clips']['idle']['programmaticFrames']
        fixed = prog['fixedFromCanvasRow']
        key = self.frames['idle'][0]
        self.assertEqual(prog['offsetsPerFrame'][0], [0, 0, 0])
        for i, (f, offs) in enumerate(zip(self.frames['idle'], prog['offsetsPerFrame'])):
            # Belt, sword hand, sword, legs and feet: identical to the key frame.
            self.assertTrue((f[fixed:] == key[fixed:]).all(), f'idle frame {i + 1} below row {fixed}')
            # Every band row is a key-frame row moved down by that band's offset (0 or 1).
            for band, o in zip(prog['bands'], offs):
                self.assertIn(o, (0, 1))
                for y in range(*band['canvasRows']):
                    want = key[y - o] if y - o >= 0 else np.zeros_like(key[0])
                    self.assertTrue((f[y] == want).all(), f'idle frame {i + 1} row {y} ({band["name"]})')
            # Above the head band only transparent rows.
            top = prog['bands'][0]['canvasRows'][0]
            self.assertEqual(int(f[:top, :, 3].max()), 0, f'idle frame {i + 1} above the key frame')

    def test_results_record_matches_files(self):
        self.assertEqual(hashlib.sha256((GAME / SETTINGS['palette']).read_bytes()).hexdigest(),
                         self.results['palette']['sha256'])
        for m in EXPECTED:
            rec = self.results['clips'][m]
            self.assertEqual(hashlib.sha256(strip_path(m).read_bytes()).hexdigest(), rec['outputSha256'], m)
            self.assertEqual(hashlib.sha256((GAME / rec['source']).read_bytes()).hexdigest(), rec['sourceSha256'], m)
            self.assertEqual(len(rec['frames']), EXPECTED[m])
            self.assertEqual(rec['uniqueFrames'], EXPECTED[m])
            for fr, f in zip(rec['frames'], self.frames[m]):
                self.assertEqual(fr['bounds'], pipeline.bounds(f))


class ReproducibilityTest(unittest.TestCase):
    def test_rerun_reproduces_identical_hashes(self):
        before = output_hashes()
        pipeline.run()
        self.assertEqual(output_hashes(), before)


if __name__ == '__main__':
    unittest.main(verbosity=2)
