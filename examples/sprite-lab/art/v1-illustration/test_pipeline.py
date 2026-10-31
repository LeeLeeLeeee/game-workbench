"""Checks on the exported knight strips (mechanics only, not an art review).

    python3 art/v1-illustration/test_pipeline.py      (from examples/sprite-lab)

HISTORICAL (rejected v1 set): checks the v1 strips kept in strips/ and sprite-lab-v1.gpl.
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

GAME = ART.parent.parent
STRIPS = ART / 'strips'
PALETTE = ART / 'sprite-lab-v1.gpl'
SETTINGS = json.loads((GAME / '.workbench' / 'settings.json').read_text(encoding='utf-8'))
CONFIG = json.loads((ART / 'annotations.json').read_text(encoding='utf-8'))
EXPECTED = {'idle': 4, 'walk': 8, 'attack': 6}
FW, FH = SETTINGS['frameWidth'], SETTINGS['frameHeight']
GROUND = CONFIG['groundY']


def read_gpl(path):
    lines = path.read_text(encoding='utf-8').splitlines()
    assert lines[0] == 'GIMP Palette'
    colors = set()
    for line in lines[1:]:
        if not line.strip() or line.startswith(('#', 'Name:', 'Columns:')):
            continue
        r, g, b = (int(v) for v in line.split()[:3])
        colors.add((r, g, b))
    return colors


def frames(motion):
    with Image.open(STRIPS / f'{motion}.png') as im:
        a = np.array(im.convert('RGBA'))
    return [a[:, i * FW:(i + 1) * FW] for i in range(a.shape[1] // FW)]


def output_hashes():
    paths = [STRIPS / f'{m}.png' for m in EXPECTED]
    paths += [PALETTE] + [ART / 'out' / 'pre-quant' / f'{m}.png' for m in EXPECTED]
    return {str(p.relative_to(GAME)): hashlib.sha256(p.read_bytes()).hexdigest() for p in paths}


class HelperTests(unittest.TestCase):
    def test_pivot_pixel_maps_to_target_pixel(self):
        src = np.zeros((40, 40, 4), np.uint8); src[30, 12] = (9, 8, 7, 255)
        out = pipeline.sample(src, 16, 16, (12.5, 30.5), (5.5, 9.5), 0.25)
        self.assertEqual(tuple(out[9, 5]), (9, 8, 7, 255))

    def test_binarize_has_only_two_alpha_values(self):
        im = np.zeros((1, 4, 4), np.uint8); im[0, :, 3] = [0, 127, 128, 255]
        self.assertEqual(pipeline.binarize(im, 128)[0, :, 3].tolist(), [0, 0, 255, 255])

    def test_median_cut_limit(self):
        rng = np.random.default_rng(1)
        c = np.unique(rng.integers(0, 256, (500, 3)), axis=0)
        pal = pipeline.median_cut(c, np.ones(len(c), int), 32)
        self.assertLessEqual(len(pal), 32)


class OutputTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.palette = read_gpl(PALETTE)
        cls.results = json.loads((ART / 'results.json').read_text(encoding='utf-8'))
        cls.frames = {m: frames(m) for m in EXPECTED}

    def test_settings_match_contract(self):
        self.assertEqual((FW, FH), (64, 64))
        self.assertEqual(SETTINGS['frameCounts'], EXPECTED)

    def test_size_and_frame_count(self):
        for m, n in EXPECTED.items():
            with Image.open(STRIPS / f'{m}.png') as im:
                self.assertEqual(im.mode, 'RGBA')
                self.assertEqual(im.size, (FW * n, FH), m)
            self.assertEqual(len(self.frames[m]), n)

    def test_alpha_is_binary(self):
        for m, fs in self.frames.items():
            for f in fs:
                self.assertTrue(set(np.unique(f[..., 3]).tolist()) <= {0, 255}, m)

    def test_every_opaque_colour_is_in_palette(self):
        self.assertLessEqual(len(self.palette), 32)
        for m, fs in self.frames.items():
            for i, f in enumerate(fs):
                used = {tuple(c) for c in f[f[..., 3] == 255][:, :3].tolist()}
                self.assertEqual(used - self.palette, set(), f'{m} frame {i + 1}')

    def test_outer_border_is_transparent(self):
        for m, fs in self.frames.items():
            for i, f in enumerate(fs):
                a = f[..., 3]
                border = np.concatenate([a[0], a[-1], a[:, 0], a[:, -1]])
                self.assertEqual(int(border.max()), 0, f'{m} frame {i + 1}')

    def test_feet_on_ground_line(self):
        # Walk 3 and 7 lift one foot, but the planted foot is still the lowest
        # pixel there, so every frame is held to the same ground rule.
        for m, fs in self.frames.items():
            for i, f in enumerate(fs):
                lowest = int(np.nonzero(f[..., 3].any(1))[0].max())
                self.assertLessEqual(abs(lowest - GROUND), 1, f'{m} frame {i + 1}: lowest y {lowest}')

    def test_frames_are_distinct_within_clip(self):
        for m, fs in self.frames.items():
            self.assertEqual(len({f.tobytes() for f in fs}), len(fs), m)

    def test_results_record_matches_files(self):
        for m in EXPECTED:
            rec = self.results['clips'][m]
            path = GAME / rec['output']
            self.assertEqual(hashlib.sha256(path.read_bytes()).hexdigest(), rec['outputSha256'])
            self.assertEqual(len(rec['frames']), EXPECTED[m])
            self.assertEqual(rec['uniqueRasters'], EXPECTED[m])


class ReproducibilityTest(unittest.TestCase):
    def test_rerun_reproduces_identical_hashes(self):
        before = output_hashes()
        results_before = (ART / 'results.json').read_bytes()
        pipeline.run()
        self.assertEqual(output_hashes(), before)
        self.assertEqual((ART / 'results.json').read_bytes(), results_before)


if __name__ == '__main__':
    unittest.main(verbosity=2)
