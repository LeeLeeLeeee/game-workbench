"""Mechanical checks on the knight strips written by pipeline.py + Aseprite (not an art review).

    python3 art/test_pipeline.py            (from examples/sprite-lab; any cwd works)

The last test re-runs the pipeline with --force (about 25 s, needs the aseprite CLI) and needs the same
hashes. It and the export-vs-pipeline check are skipped when art/knight.aseprite no longer has the hash
the pipeline recorded, i.e. it was edited by hand (a re-run would throw those edits away).
PatchTests rebuilds the unpatched frames once (about 20 s) to check every 'before' in patches.json.
FaceStampTests rebuilds the frames before the face stamp once (about 20 s).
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
LAYOUTS = json.loads((GAME / SETTINGS['characterDir'] / 'knight' / 'asset.json').read_text(encoding='utf-8'))['motions']
FW, FH = LAYOUTS['idle']['frameWidth'], LAYOUTS['idle']['frameHeight']
GROUND = pipeline.GROUND_Y


def strip_path(motion):
    return GAME / SETTINGS['characterDir'] / 'knight' / f'{motion}.png'


def frames(motion, path=None):
    with Image.open(path or strip_path(motion)) as im:
        a = np.array(im.convert('RGBA'))
    return [a[:, i * FW:(i + 1) * FW] for i in range(a.shape[1] // FW)]


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def hand_edited():
    """knight.aseprite differs from the file the pipeline built (results.json) -> edited by hand."""
    rec = json.loads(pipeline.RESULTS.read_text(encoding='utf-8'))['aseprite']
    return sha(pipeline.KNIGHT_ASE) != rec['sha256']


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
    paths += [pipeline.KNIGHT_ASE] + [pipeline.FRAMES_DIR / f'{m}.png' for m in EXPECTED]
    paths += sorted((pipeline.OUT_CHAR / 'parts').rglob('*.png'))
    paths += sorted(pipeline.REVIEW.iterdir())
    return {str(p.relative_to(GAME)): hashlib.sha256(p.read_bytes()).hexdigest() for p in paths}


class OutputTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.palette = read_gpl(GAME / SETTINGS['palette'])
        cls.results = json.loads(pipeline.RESULTS.read_text(encoding='utf-8'))
        cls.frames = {m: frames(m) for m in EXPECTED}

    def test_settings_match_contract(self):
        self.assertEqual((FW, FH), (80, 64))
        self.assertEqual((FW, FH, GROUND), (pipeline.W, pipeline.H, 61))
        self.assertEqual({m: v['frameCount'] for m, v in LAYOUTS.items()}, EXPECTED)
        self.assertTrue(all((v['frameWidth'], v['frameHeight']) == (FW, FH) for v in LAYOUTS.values()))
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

    def test_aseprite_export_equals_pipeline_frames(self):
        if hand_edited():
            self.skipTest('knight.aseprite was edited by hand; the strips are its export, not the pipeline frames')
        for m in EXPECTED:
            ours = frames(m, pipeline.FRAMES_DIR / f'{m}.png')
            for i, (a, b) in enumerate(zip(self.frames[m], ours)):
                self.assertTrue((a == b).all(), f'{m} frame {i + 1}: Aseprite export differs from pipeline frame')
            self.assertEqual(len(self.frames[m]), len(ours), m)

    def test_standing_heights_match(self):
        # Standing frames (pipeline.STANDING): idle 1 (key frame), walk 1 and 5 (contact: both feet down,
        # body lowest), attack 1 and 6 (guard before / after the swing). Height = ground row - top row + 1.
        heights = {f'{m} {i}': GROUND + 1 - pipeline.bounds(self.frames[m][i - 1])[1]
                   for m, idx in pipeline.STANDING.items() for i in idx}
        self.assertLessEqual(max(heights.values()) - min(heights.values()), 1, heights)
        hw = {m: (lambda b: b[2] - b[0])(pipeline.helmet_bbox(pipeline.tight(self.frames[m][0]))) for m in ('idle', 'walk')}
        self.assertLessEqual(abs(hw['walk'] - hw['idle']), 1, f'helmet widths {hw}')

    def test_attack_and_idle_at_native_scale(self):
        clips = self.results['clips']
        native = ['idle', 'attack'] + (['walk'] if pipeline.WALK_FIT == 'rows' else [])
        patched = {(p['clip'], p['frame']) for p in pipeline.load_patches()}
        for m in native:
            self.assertEqual(clips[m]['scaleFactor'], 1.0, m)
            self.assertIsNone(clips[m]['reduction'], m)
            # No resampling: each placed frame (before patches) has the size of its logical frame
            # (walk: minus that frame's cut rows); frames no patch touches still have it in the strip.
            for i, ((w, h), before) in enumerate(zip(clips[m]['logicalFrameSizes'], clips[m]['tightSizesBeforePatches'])):
                cut = len(pipeline.WALK_CUT_ROWS[i + 1]) if m == 'walk' else 0
                self.assertEqual(before, [w, h - cut], f'{m} frame {i + 1}')
                if (m, i + 1) not in patched:
                    th, tw = pipeline.tight(self.frames[m][i]).shape[:2]
                    self.assertEqual([tw, th], before, f'{m} frame {i + 1}')

    def test_walk_bob_profile(self):
        # Crest = first row holding helmet brass. Contact 1/5 lowest, passing 3/7 highest, at most 2 px.
        crest = [pipeline.crest_y(f) for f in self.frames['walk']]
        self.assertEqual(crest, list(pipeline.WALK_CREST_TARGET))
        self.assertEqual(crest, [11, 10, 9, 10, 11, 10, 9, 10])
        self.assertEqual(self.results['clips']['walk']['bob']['crestY'], crest)
        top = [pipeline.bounds(f)[1] for f in self.frames['walk']]
        for a, b in ((1, 5), (2, 6), (3, 7), (4, 8)):
            self.assertEqual(crest[a - 1], crest[b - 1], f'crest frames {a}/{b}')
            self.assertEqual(top[a - 1], top[b - 1], f'head top frames {a}/{b}: {top}')
        # Single-row helmet top outline (as idle): the head top is the row right above the crest.
        self.assertEqual([c - t for c, t in zip(crest, top)], [1] * 8, f'crest {crest} head top {top}')

    def test_walk_cuts_are_leg_rows(self):
        # Only leg rows: every cut row is above the soles and below the lowest sword pixel of that frame.
        cuts = pipeline.WALK_CUT_ROWS
        self.assertEqual(sorted(cuts), list(range(1, 9)))
        rec = self.results['clips']['walk']['heightFit']['rows']['cutRowsPerFrame']
        self.assertEqual(rec, {str(k): list(v) for k, v in cuts.items()})
        lowest_sword = {1: 10, 2: 10, 3: 15, 4: 10, 5: 12, 6: 14, 7: 17, 8: 12}   # as-drawn rows from the soles
        for i, rows in cuts.items():
            self.assertTrue(all(0 < r < lowest_sword[i] for r in rows), f'walk frame {i}: {rows}')

    def test_attack_frame_1_stands_on_ground(self):
        f = self.frames['attack'][0]
        lowest = int(np.nonzero(f[..., 3].any(1))[0].max())
        self.assertEqual(lowest, GROUND)
        # Both soles on the ground row, not a few stray pixels.
        runs = [len(xs) for _, xs in pipeline.components(f[GROUND:GROUND + 1, :, 3] == 255)]
        self.assertGreaterEqual(len([n for n in runs if n >= 5]), 2, runs)
        for m, fs in self.frames.items():
            for i, g in enumerate(fs):
                self.assertEqual(int(np.nonzero(g[..., 3].any(1))[0].max()), GROUND, f'{m} frame {i + 1}')

    def test_clip_switch_keeps_helmet_column(self):
        # Frame 1 of every clip has its helmet back edge on the same x, so idle/walk/attack do not jump.
        xs = {m: pipeline.helmet_back(self.frames[m][0]) for m in EXPECTED}
        self.assertEqual(len(set(xs.values())), 1, xs)

    def test_frames_are_distinct_within_clip(self):
        for m, fs in self.frames.items():
            self.assertEqual(len({f.tobytes() for f in fs}), len(fs), m)

    def test_idle_changes_only_the_moved_bands(self):
        if hand_edited():
            self.skipTest('knight.aseprite was edited by hand; idle is no longer the programmatic edit')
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
        if hand_edited():
            self.skipTest('knight.aseprite was edited by hand; results.json describes the pipeline build')
        for m in EXPECTED:
            rec = self.results['clips'][m]
            self.assertEqual(hashlib.sha256(strip_path(m).read_bytes()).hexdigest(), rec['outputSha256'], m)
            self.assertEqual(hashlib.sha256((GAME / rec['source']).read_bytes()).hexdigest(), rec['sourceSha256'], m)
            self.assertEqual(len(rec['frames']), EXPECTED[m])
            self.assertEqual(rec['uniqueFrames'], EXPECTED[m])
            for fr, f in zip(rec['frames'], self.frames[m]):
                self.assertEqual(fr['bounds'], pipeline.bounds(f))


class PartsTests(unittest.TestCase):
    """The part strips (art/aseprite/split_parts.lua + export-parts.sh) recombine into the knight strips."""

    @classmethod
    def setUpClass(cls):
        cls.layers = pipeline.part_layers()

    def test_one_layer_per_slot_in_order(self):
        order = json.loads(pipeline.PARTS_JSON.read_text(encoding='utf-8'))['order']
        self.assertEqual([layer.split('.')[0] for layer in self.layers], order)
        on_disk = sorted(p.name for p in (pipeline.OUT_CHAR / 'parts').iterdir() if p.is_dir())
        self.assertEqual(on_disk, sorted(self.layers))

    def part_strips(self, m):
        return [np.concatenate(frames(m, pipeline.OUT_CHAR / 'parts' / layer / f'{m}.png'), 1) for layer in self.layers]

    def test_parts_restack_to_the_strip(self):
        for m in EXPECTED:
            want = np.concatenate(frames(m), 1)
            acc = np.zeros_like(want)
            for layer, p in zip(self.layers, self.part_strips(m)):
                self.assertEqual(p.shape, want.shape, f'{layer} {m}')
                acc[p[..., 3] > 0] = p[p[..., 3] > 0]
            self.assertTrue((acc == want).all(), f'{m}: parts stacked in order differ from the strip')

    def test_hidden_pixels_complete_the_head_and_shield(self):
        """Under the helmet the body has the head; behind the body the shield goes on (fill_hidden.py)."""
        idx = {layer.split('.')[0]: k for k, layer in enumerate(self.layers)}
        for m in EXPECTED:
            strips = self.part_strips(m)
            for i in range(EXPECTED[m]):
                cols = slice(i * FW, (i + 1) * FW)
                op = {slot: strips[k][:, cols, 3] > 0 for slot, k in idx.items()}
                self.assertGreater(int((op['body'] & op['helmet']).sum()), 100, f'{m} {i + 1}: head under the helmet')
                self.assertGreater(int((op['shield'] & op['body']).sum()), 0, f'{m} {i + 1}: shield behind the body')

    def test_every_part_appears_in_every_frame(self):
        """Effects (fx.*) appear only in some frames: the swing trail only in attack frame 4."""
        for m in EXPECTED:
            for layer in self.layers:
                drawn = [int((f[..., 3] > 0).sum()) > 0 for f in frames(m, pipeline.OUT_CHAR / 'parts' / layer / f'{m}.png')]
                if layer == 'fx.slash':
                    self.assertEqual(drawn, [m == 'attack' and i == 3 for i in range(EXPECTED[m])], f'{layer} {m}')
                    continue
                self.assertTrue(all(drawn), f'{layer} {m}: empty frame {drawn.index(False) + 1 if False in drawn else 0}')

    def test_labels_cover_exactly_the_opaque_pixels(self):
        for m in EXPECTED:
            lab = np.array(Image.open(pipeline.LABELS_DIR / f'{m}.png').convert('RGBA'))
            want = np.concatenate(frames(m), 1)
            self.assertTrue(((lab[..., 3] > 0) == (want[..., 3] > 0)).all(), m)

    def test_aseprite_layers_are_the_parts(self):
        out = pipeline.subprocess.run([pipeline.aseprite_exe(), '-b', '--list-layers', str(pipeline.KNIGHT_ASE)],
                                      check=True, capture_output=True, text=True).stdout.split()
        self.assertEqual(out, self.layers)


class PatchTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.patches = pipeline.load_patches()
        cls.unpatched = pipeline.build(patches=[])[0]

    def test_every_before_matches_and_patches_apply(self):
        for p in self.patches:
            f = self.unpatched[p['clip']][p['frame'] - 1]
            for e in p['edits']:
                self.assertEqual(pipeline.pixel_code(f[e['y'], e['x']]), e['before'].lower(), f'{p["clip"]} {p["frame"]} {e}')
        patched = pipeline.apply_patches(self.unpatched, self.patches)
        # Only the listed pixels change (plus the declared shift).
        for p in self.patches:
            a = self.unpatched[p['clip']][p['frame'] - 1]
            b = patched[p['clip']][p['frame'] - 1]
            if not p.get('shiftDown'):
                changed = {(int(x), int(y)) for y, x in zip(*np.nonzero((a != b).any(-1)))}
                listed = {(e['x'], e['y']) for q in self.patches if (q['clip'], q['frame']) == (p['clip'], p['frame'])
                          for e in q['edits']}
                self.assertLessEqual(changed, listed, f'{p["clip"]} {p["frame"]}')

    def test_strips_show_every_after(self):
        if hand_edited():
            self.skipTest('knight.aseprite was edited by hand; the strips may differ from the patches')
        palette = [pipeline.hex_rgb(h) for h in pipeline.DESIGN_24]
        for k, p in enumerate(self.patches):
            dy = sum(q.get('shiftDown', 0) for q in self.patches[k:] if (q['clip'], q['frame']) == (p['clip'], p['frame']))
            # Idle patches go on the key frame; frames 2-4 inherit them below the belt.
            strip = frames(p['clip'])
            for i in (range(len(strip)) if p['clip'] == 'idle' else [p['frame'] - 1]):
                f = strip[i]
                for e in p['edits']:
                    px = f[e['y'] + dy, e['x']]
                    if e['after'] == '.':
                        self.assertEqual(int(px[3]), 0, f'{p["clip"]} {i + 1} {e}')
                    else:
                        want = pipeline.map_colors(np.array([pipeline.hex_rgb(e['after'].lstrip('#'))], np.uint8),
                                                   'design24', palette)[0]
                        self.assertEqual(tuple(px.tolist()), tuple(want.tolist()) + (255,), f'{p["clip"]} {i + 1} {e}')
        rec = json.loads(pipeline.RESULTS.read_text(encoding='utf-8'))['patches']
        self.assertEqual(rec['sha256'], sha(pipeline.PATCHES))
        self.assertEqual(len(rec['entries']), len(self.patches))

    def test_mismatched_before_is_refused(self):
        bad = json.loads(json.dumps(self.patches))
        bad[0]['edits'][0]['before'] = '#123456'
        with self.assertRaises(ValueError):
            pipeline.apply_patches(self.unpatched, bad)
        twice = json.loads(json.dumps(self.patches))
        twice[0]['edits'].append(dict(twice[0]['edits'][0]))
        with self.assertRaises(ValueError):
            pipeline.apply_patches(self.unpatched, twice)
        # The input frames are never modified.
        p = self.patches[0]
        e = p['edits'][0]
        self.assertEqual(pipeline.pixel_code(self.unpatched[p['clip']][p['frame'] - 1][e['y'], e['x']]), e['before'].lower())


class FaceStampTests(unittest.TestCase):
    """The idle key frame's face is stamped on walk/attack (pipeline.stamp_faces). Compares the strips with the
    same frames rebuilt without the stamp (about 20 s)."""

    @classmethod
    def setUpClass(cls):
        if hand_edited():
            raise unittest.SkipTest('knight.aseprite was edited by hand; the strips are not the stamped pipeline frames')
        placed = pipeline.build()[0]
        pal = pipeline.palette_candidates(placed)[0][pipeline.PALETTE_CHOICE]
        cls.pre = pipeline.apply_palette(placed, pipeline.PALETTE_CHOICE, pal)
        cls.key = frames('idle')[0]
        cls.strips = {m: frames(m) for m in pipeline.FACE_STAMP_CLIPS}
        cls.rec = json.loads(pipeline.RESULTS.read_text(encoding='utf-8'))['faceStamp']
        cls.align = {m: [pipeline.align_helmet(cls.key, f) for f in cls.pre[m]] for m in pipeline.FACE_STAMP_CLIPS}

    def cases(self):
        for m in pipeline.FACE_STAMP_CLIPS:
            for i, (pre, st, al) in enumerate(zip(self.pre[m], self.strips[m], self.align[m])):
                yield f'{m} frame {i + 1}', pre, st, al, pipeline.face_box(m)

    def test_idle_is_the_source_and_unchanged(self):
        self.assertTrue((self.key == self.pre['idle'][0]).all())
        self.assertEqual(pipeline.helmet_origin(self.key), pipeline.FACE_KEY_HELMET)

    def test_face_equals_key_except_protected(self):
        armour_or_outline = pipeline.ARMOUR + pipeline.FACE_CLASSES['outline']
        for name, pre, st, al, box in self.cases():
            x0, y0, x1, y1 = box
            inbox, prot, _ = pipeline.stamp_protection(pre, al, box)
            ys, xs = np.nonzero(inbox)
            want = self.key[ys - al['dy'], xs - al['dx']]
            same = (st[ys, xs] == want).all(-1)
            p = prot[ys, xs]
            # Unprotected box pixels are the key face (transparent included); protected ones were not touched.
            self.assertTrue(same[~p].all(), name)
            self.assertTrue((st[ys[p], xs[p]] == pre[ys[p], xs[p]]).all(), name)
            # Protected pixels are armour-coloured or outline only, never skin, hair or eye.
            self.assertTrue(np.isin(pipeline.rgb_key(pre)[ys[p], xs[p]], armour_or_outline).all(), name)
            # The whole box lies on the canvas (no clipped face).
            self.assertEqual(int(inbox.sum()), (x1 - x0) * (y1 - y0), name)

    def test_eye_is_the_key_eye(self):
        eye = pipeline.FACE_CLASSES['eye'][0]
        x0, y0, x1, y1 = pipeline.FACE_BOX
        kb = pipeline.rgb_key(self.key)
        key_eye = {(int(x), int(y)) for y, x in zip(*np.nonzero(kb == eye))}
        self.assertTrue(key_eye and all(x0 <= x < x1 and y0 <= y < y1 for x, y in key_eye), key_eye)
        covered = []
        for name, pre, st, al, box in self.cases():
            _, prot, _ = pipeline.stamp_protection(pre, al, box)
            moved = {(x + al['dx'], y + al['dy']) for x, y in key_eye}
            if any(prot[y, x] for x, y in moved):
                covered.append(name)
                continue
            got = {(int(x), int(y)) for y, x in zip(*np.nonzero(pipeline.rgb_key(st) == eye))}
            self.assertEqual(got, moved, name)
        self.assertEqual(covered, [])   # no frame covers the eye today

    def test_nothing_outside_the_face_box_changes(self):
        for name, pre, st, al, box in self.cases():
            out = ~pipeline.face_box_mask(pre.shape[:2], al, box)
            self.assertTrue((st[out] == pre[out]).all(), name)

    def test_record_matches(self):
        self.assertEqual(self.rec['clips'], list(pipeline.FACE_STAMP_CLIPS))
        self.assertEqual(self.rec['faceBox'], list(pipeline.FACE_BOX))
        self.assertEqual(self.rec['neckRows'], pipeline.NECK_ROWS)
        for m in pipeline.FACE_STAMP_CLIPS:
            per = self.rec[m]['perFrame']
            self.assertEqual(len(per), EXPECTED[m])
            for p, pre, st, al in zip(per, self.pre[m], self.strips[m], self.align[m]):
                self.assertEqual(p['offset'], [al['dx'], al['dy']], f'{m} {p["frame"]}')
                self.assertEqual(p['pixelsChanged'], int((st != pre).any(-1).sum()), f'{m} {p["frame"]}')
                self.assertGreater(p['pixelsChanged'], 0, f'{m} {p["frame"]}')


class ReproducibilityTest(unittest.TestCase):
    def test_rerun_reproduces_identical_hashes(self):
        if hand_edited():
            self.skipTest('knight.aseprite was edited by hand; re-running the pipeline would overwrite it')
        before = output_hashes()
        pipeline.run(force=True)
        self.assertEqual(output_hashes(), before)


if __name__ == '__main__':
    unittest.main(verbosity=2)
