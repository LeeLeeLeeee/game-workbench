// Task-local creation runner for bat_cave through the app's real use cases (same as the lava slime runner).
import { createMakeStore } from '/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/maker/store'
import { createAsset, previewRequests, saveCriteria, saveSkeleton, sendToAgent } from '/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/maker/usecases'
import { renameMake } from '/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/maker/management'
import type { Criteria } from '/Users/iyeonghyeon/agent-lab/game-workbench/app/src/shared/maker/files'
import type { Bone, Skeleton } from '/Users/iyeonghyeon/agent-lab/game-workbench/app/src/shared/maker/skeleton3d'

const GAME = '/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab'
const CHAR = 'bat_cave'

type V = [number, number, number]
const bone = (name: string, parent: string | null, head: V, tail: V, side: Bone['side'], group: Bone['group'], radius: number, partOf: string | null, connected = false): Bone =>
  ({ name, parent, head, tail, connected, side, group, radius, partOf })

// A bat: chunky body + head with two ears, two small feet, and two attached wings (arm, hand, two finger struts each) that
// merge into one part per wing. Feet tip at height 0; wings spread in a shallow V (near wing back/left, far wing front/right).
const skeleton: Skeleton = {
  body: 'custom',
  from: { template: 'empty', preset: null },
  bones: [
    bone('body', null, [0, 14, 0], [0, 30, 0], 'center', 'torso', 10, null),
    bone('head', 'body', [4, 31, 0], [9, 37, 0], 'center', 'head', 8, null),
    bone('ear_near', 'head', [4, 40, 2], [1, 56, 2], 'near', 'other', 2.5, 'head'),
    bone('ear_far', 'head', [10, 40, -2], [13, 55, -2], 'far', 'other', 2, 'head'),
    bone('foot_near', 'body', [-3, 14, 3], [-5, 2, 3], 'near', 'foot', 2.2, 'body'),
    bone('foot_far', 'body', [3, 14, -3], [2, 0, -3], 'far', 'foot', 2, 'body'),
    bone('wing_near_arm', 'body', [-4, 30, 5], [-18, 42, 5], 'near', 'other', 4, null),
    bone('wing_near_hand', 'wing_near_arm', [-18, 42, 5], [-30, 48, 5], 'near', 'other', 3, 'wing_near_arm', true),
    bone('wing_near_f1', 'wing_near_hand', [-30, 48, 5], [-34, 34, 5], 'near', 'other', 2.5, 'wing_near_arm', true),
    bone('wing_near_f2', 'wing_near_hand', [-30, 48, 5], [-22, 18, 5], 'near', 'other', 2.5, 'wing_near_arm', true),
    bone('wing_far_arm', 'body', [6, 31, -5], [16, 44, -5], 'far', 'other', 3.5, null),
    bone('wing_far_hand', 'wing_far_arm', [16, 44, -5], [26, 50, -5], 'far', 'other', 2.5, 'wing_far_arm', true),
    bone('wing_far_f1', 'wing_far_hand', [26, 50, -5], [30, 38, -5], 'far', 'other', 2.2, 'wing_far_arm', true),
    bone('wing_far_f2', 'wing_far_hand', [26, 50, -5], [20, 24, -5], 'far', 'other', 2.2, 'wing_far_arm', true)
  ],
  pose: {}
}

const criteria = (grid: Criteria['grid']): Criteria => ({
  grid,
  palette: {
    file: 'palettes/bat-cave.gpl',
    colors: ['#1e171e', '#2a2233', '#3f3550', '#5c4e72', '#7f6f96', '#3a1230', '#65204a', '#8d3a66', '#b25f86', '#f4e1a3', '#eee6d2', '#c98aa0']
  },
  light: 'top-left',
  outline: 'darkest',
  artStyle: 'classic-rpg',
  description:
    'Cave bat monster, a compact chunky furry bat seen from the right in a three-quarter hovering pose: a small round charcoal and deep-violet furry body and head, TWO tall pointed ears with plum inner ears, two large pale warm yellow eyes with dark pupils, a small muzzle with a pair of tiny white fangs, and two small clawed feet tucked under the body. ' +
    'TWO fully attached bat wings spread in a shallow V: the larger near wing sweeps up and back to the left of the body, the slightly smaller far wing sits behind and to the right; each has a wine and plum membrane, three or four dark finger struts radiating from the wrist and a scalloped rear edge, and thick wing roots joined to the shoulders. Both wings stay visible; no thin neck and no detached hands. ' +
    'It is a bat, not humanoid, not a dragon, not a butterfly. Strong simple flat opaque colour clusters, no floating particles or stray specks, no shadow or floor.',
  equipment: [],
  mustKeep: [
    'two tall pointed ears with plum inner ears',
    'two pale warm eyes with dark pupils and a small muzzle with two tiny white fangs',
    'two fully attached bat wings, near and far both visible, wine and plum membranes with dark finger struts and scalloped rear edges',
    'two small clawed feet under the compact charcoal and violet furry body',
    'bat silhouette: not humanoid, not a dragon, not a butterfly'
  ]
})

describe('create bat_cave', () => {
  it('creates spec, skeleton, criteria and the saved requests', () => {
    const store = createMakeStore(GAME)
    const ok = (name: string, r: unknown): void => { expect(r, name).toEqual({ ok: true }) }
    ok('createAsset', createAsset(store, CHAR, { kind: 'template', template: 'empty' }, new Date().toISOString()))
    ok('saveSkeleton', saveSkeleton(store, CHAR, skeleton))
    const grid = store.readSpec(CHAR)!.criteria.grid
    console.log('grid after skeleton', JSON.stringify(grid))
    ok('saveCriteria', saveCriteria(store, CHAR, criteria(grid)))
    console.log('send blockers', JSON.stringify(previewRequests(store, CHAR)?.problems))
    ok('sendToAgent', sendToAgent(store, CHAR, new Date().toISOString()))
    console.log('renameMake', JSON.stringify(renameMake(GAME, CHAR, '동굴 박쥐')))
  })
})
