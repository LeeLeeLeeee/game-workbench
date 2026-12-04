"""The part-rig motion tools on a fixed copy of the registered rock golem and its attack plan."""
import copy
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

import pytest

import numpy as np
from PIL import Image

import motion_check as mc
import rig_partrig
import rigmotion
from clip_pkg import rig_ops

REPO = Path(__file__).resolve().parents[2]
FIXTURE = Path(__file__).resolve().parent / 'tests/fixtures/rock_golem'
RIG = FIXTURE / 'rig-a9'   # the rig plan A9 was made on (near arm = the right arm, before the 2026-11-21 fix)
PLAN = FIXTURE / 'plans/attack.json'
ORIGINAL = FIXTURE / '기준그림.png'
CORE, EYE = '#c0602e', '#e8c45a'


def rgba(path):
    return np.array(Image.open(path).convert('RGBA'))


def preview(root, char):
    env = {**os.environ, 'PARTRIG_ROOT': str(root), 'PYTHONPATH': str(REPO / 'tools/partrig'), 'PYTHONDONTWRITEBYTECODE': '1'}
    out = subprocess.run([sys.executable, '-m', 'partrig', 'preview_data', json.dumps({'dir': char, 'scale': [1], 'bg': ['light']})],
                         capture_output=True, text=True, env=env)
    result = json.loads(out.stdout)
    assert result['ok'], result
    return Path(root) / char / 'build' / 'preview' / 'frames'


def test_part_measurement_only_counts_explicit_landmark_colors():
    badge = (34, 56, 78)
    frame = np.array([[(*bytes.fromhex(EYE[1:]), 255), (*bytes.fromhex(CORE[1:]), 255), (*badge, 255)]], np.uint8)
    args = (frame, frame, np.zeros((1, 3), int), ['body'], {})
    default = mc.pc.measure(*args, R=0)['body']
    explicit = mc.pc.measure(*args, R=0, landmarks={'badge': badge, 'absent': (1, 2, 3)})['body']
    assert not any(key.startswith('want_') for key in default)
    assert explicit == {**default, 'want_badge': 1}


@pytest.mark.parametrize("entrypoint", ["clip", "rigmotion"])
def test_motion_check_crash_does_not_read_last_success(tmp_path, monkeypatch, entrypoint):
    out = tmp_path / "plan-check"
    out.mkdir()
    report = out / "check.json"
    report.write_text(json.dumps({"pass": True, "fails": [], "warnings": [], "travel": {}, "loop": {}}))
    monkeypatch.setattr(subprocess, "run", lambda *a, **kw: subprocess.CompletedProcess(
        a[0], 1, "", "KeyError: 'no_such_part'"))
    if entrypoint == "clip":
        monkeypatch.setattr(rig_ops, "registered_original", lambda *a: None)
        monkeypatch.setattr(rig_ops, "rig_keep", lambda *a: [])
        check = lambda: rig_ops.rig_check(tmp_path, {"asset": "golem", "durationMs": 200}, PLAN, out)
    else:
        args = SimpleNamespace(rig=str(RIG), plan=str(PLAN), original=str(ORIGINAL), keep="")
        check = lambda: rigmotion.check(args, out)

    with pytest.raises(ValueError, match="no_such_part"):
        check()
    assert not report.exists()


class RigMotionTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.plan = json.loads(PLAN.read_text(encoding='utf-8'))

    def write_plan(self, data):
        path = self.root / 'plan.json'
        path.write_text(json.dumps(data), encoding='utf-8')
        return path

    def plan_fails(self, data):
        plan = mc.Plan(RIG, data)
        fails, _ = mc.check_plan(plan, False, data.get('hit'))
        return fails + mc.check_visible(plan, [EYE, CORE], rgba(ORIGINAL))

    def upright(self):
        """The attack with the near arm kept in front of the torso (A9 sent it behind in 2-4 to show the core)."""
        plan = copy.deepcopy(self.plan)
        for p in plan['poses']:
            for k in ('arm_near_up', 'arm_near_lo'):
                p.get('order', {}).pop(k, None)
        return plan

    def test_plan_check_fails_a_near_arm_drawn_behind_the_torso(self):
        # 2026-11-21 user: the front arm going behind the body is an anatomy error (it went through the body)
        plan = mc.Plan(RIG, self.plan)
        side = [f for f in mc.check_plan(plan, False, self.plan.get('hit'))[0] if f['rule'] == 'side']
        self.assertEqual(sorted(f['frame'] for f in side), [2, 3, 4])
        self.assertIn('가까운 팔 위', side[0]['text'])
        turned = copy.deepcopy(self.plan)
        for i in (1, 2, 3):
            turned['poses'][i]['turn'] = True
        self.assertEqual([f for f in mc.check_plan(mc.Plan(RIG, turned), False, None)[0] if f['rule'] == 'side'], [])
        self.assertEqual(mc.check_plan(mc.Plan(RIG, self.upright()), False, self.plan.get('hit'))[0], [])

    def test_plan_check_names_the_arm_that_hides_the_core(self):
        across = self.upright()
        for i, fist in ((1, [55, 56]), (2, [49, 54]), (3, [63, 47])):   # pulled back across the chest, in front of it
            across['poses'][i].pop('order', None)
            across['poses'][i]['ik']['arm_near'] = fist
        hidden = [f for f in self.plan_fails(across) if f['rule'] == 'visible' and CORE in f['text']]
        self.assertEqual(sorted({f['frame'] for f in hidden}), [2, 3, 4])
        self.assertIn('가까운 팔', hidden[0]['text'])

    def test_plan_check_points_at_a_limb_hidden_behind_the_body_for_several_frames(self):
        # 2026-11-21 app attack: the far arm sent behind the body in 2-6 showed 15-37 % and popped back in 7
        hidden = copy.deepcopy(self.plan)
        for i, fist in zip(range(1, 6), ([34, 22], [38, 10], [62, 16], [66, 58], [65, 56])):
            hidden['poses'][i]['ik']['arm_far'] = fist
            hidden['poses'][i]['order'] = {**hidden['poses'][i].get('order', {}), 'arm_far_up': -2, 'arm_far_lo': -2}
        plan = mc.Plan(RIG, hidden)
        fails, warns = mc.check_plan(plan, False, hidden.get('hit'))
        limb = [w for w in warns if w['rule'] == 'limb']
        self.assertEqual(len(limb), 1, limb)                                # one line for the rule, every frame in it
        self.assertIn('먼 팔(등록 자세 90%', limb[0]['text'])                # judged against the registered pose
        self.assertEqual(limb[0]['frames'], [2, 3, 4, 5, 6])
        self.assertEqual([f for f in fails if f['rule'] == 'limb'], [])    # an alert to look at, not a fail

    def test_part_names_read_in_korean_by_rule(self):
        self.assertEqual([mc.ko(n) for n in ('arm_near_up', 'leg_far_lo', 'foot_near', 'head', 'leg3_far_lo', 'leg1_near_up', 'abdomen', 'weapon')],
                         ['가까운 팔 위', '먼 다리 아래', '가까운 발', '머리', '먼 3번 다리 아래', '가까운 1번 다리 위', '배', 'weapon'])

    def test_rig_becomes_a_partrig_character_drawn_where_the_rig_draws_it(self):
        made = rig_partrig.build(RIG, self.write_plan(self.plan), self.root, 'golem', 'attack')
        self.assertEqual(made['kept'], [])
        frames = preview(self.root, 'golem')
        built = mc.built_reference(mc.Plan(RIG, self.plan), self.root / 'golem', self.root / 'palettes' / 'golem.gpl')
        for i, f in enumerate(built.frames):
            self.assertTrue(np.array_equal(rgba(frames / f'attack-{i + 1}.png'), f['img']), i + 1)
        self.assertTrue(np.array_equal(rgba(frames / 'attack-1.png'), rgba(ORIGINAL)))       # start pose = registered
        motion = json.loads((self.root / 'golem/motions/attack.json').read_text())
        behind = {q['part']: q['z'] for q in motion['frames'][2]['parts']}
        self.assertLess(behind['arm_near_up'], 0)                                      # pulled back behind the body

    def test_a_plan_change_keeps_touched_variants_and_redraws_only_new_angles(self):
        path = self.write_plan(self.plan)
        rig_partrig.build(RIG, path, self.root, 'golem', 'attack')
        torso = self.root / 'golem/parts/torso.base.json'
        v = json.loads(torso.read_text())
        row = list(v['rows'][10])
        x = next(i for i, ch in enumerate(row) if ch not in '.1')
        row[x] = '1'
        v['rows'][10] = ''.join(row)
        torso.write_text(json.dumps(v))
        changed = copy.deepcopy(self.plan)
        changed['poses'][2]['ik']['arm_near'] = [48, 18]
        made = rig_partrig.build(RIG, self.write_plan(changed), self.root, 'golem', 'attack')
        self.assertEqual(json.loads(torso.read_text())['rows'][10][x], '1')
        self.assertTrue(made['new'] and all(n.startswith('arm_near') for n in made['new']), made['new'])

    def test_drawn_check_compares_with_the_rig_as_built_not_with_re_rotated_parts(self):
        rig_partrig.build(RIG, self.write_plan(self.plan), self.root, 'golem', 'attack')
        frames = preview(self.root, 'golem')
        drawn = [rgba(frames / f'attack-{i + 1}.png') for i in range(8)]
        plan = mc.Plan(RIG, self.plan)
        built = mc.built_reference(plan, self.root / 'golem', self.root / 'palettes' / 'golem.gpl')
        palette = {c for c in plan.rig['symbols'].values() if c}
        line = tuple(bytes.fromhex(min(palette, key=lambda c: sum(bytes.fromhex(c[1:])))[1:]))
        fails, _, record, _ = mc.check_drawn(built, drawn, [EYE, CORE], palette, rgba(ORIGINAL), line,
                                             landmarks={'chest': tuple(bytes.fromhex(CORE[1:]))})
        self.assertEqual([f for f in fails if f['rule'] in ('turned', 'rigid', 'joints', 'placement', 'jitter', 'same')], [])
        self.assertTrue(all(r['keep'][CORE][0] >= 9 for r in record))
        self.assertGreaterEqual(record[0]['parts']['torso']['want_chest'], 9)


if __name__ == '__main__':
    unittest.main()
