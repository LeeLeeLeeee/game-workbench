// Task-local creation script (not part of the app): builds the make asset through the app's real use cases and file store,
// exactly like the buttons do: create → skeleton → criteria → 요청 저장. No app source is changed.
// Run from the repo root:
//   cd app && npx vitest run --config ../examples/sprite-lab/art/animation-lab/2026-11-08-lava-slime/vitest.create.config.js
import { createMakeStore } from '/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/maker/store'
import { createAsset, previewRequests, saveCriteria, saveSkeleton, sendToAgent } from '/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/maker/usecases'
import { renameMake } from '/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/maker/management'
import type { Criteria } from '/Users/iyeonghyeon/agent-lab/game-workbench/app/src/shared/maker/files'
import type { Skeleton } from '/Users/iyeonghyeon/agent-lab/game-workbench/app/src/shared/maker/skeleton3d'

const GAME = '/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab'
const CHAR = 'slime_lava'

// One body bone, no limbs: 48 px tall, flesh radius 24 (a round-bottomed blob in skeleton-ref.png). Canvas follows: 72x64.
const skeleton: Skeleton = {
  body: 'custom',
  from: { template: 'empty', preset: null },
  bones: [{ name: 'body', parent: null, head: [0, 0, 0], tail: [0, 48, 0], connected: false, side: 'center', group: 'head', radius: 24, partOf: null }],
  pose: {}
}

const criteria: Criteria = {
  grid: { cols: 72, rows: 64 },
  palette: {
    file: 'palettes/lava-slime.gpl',
    colors: ['#1e171e', '#35323e', '#51515e', '#777784', '#5a1b1f', '#98281c', '#d43f1a', '#f5701c', '#ffa530', '#ffd04d', '#fff0a8']
  },
  light: 'top-left',
  outline: 'darkest',
  artStyle: 'classic-rpg',
  description:
    'Lava slime, a compact limbless one-body blob of soft molten lava: a rounded dome with a gently peaked crown and a wide flat heavy base resting on the ground, nearly as wide as it is tall. ' +
    'The body is one continuous soft molten mass in glowing orange and red clusters with a darker red shadow underside. ' +
    'Three to five broad charcoal obsidian crust plates are fused into the surface of the back, crown and flank like cooled slag: simple chunky plates with stepped edges, cool dark charcoal that contrasts with the hot body. ' +
    'A few thick connected hot yellow-orange cracks and one glowing inner core show between the plates, drawn as bold connected shapes, never thin noisy cracks. ' +
    'Two large clearly readable warm bright eyes, pale yellow with dark pupils, clustered toward its right-facing front and set into a darker red face band so they pop at native size. ' +
    'No arms, legs, feet, neck, tail, humanoid anatomy, clothing, equipment, stone-golem limbs, flames, sparks, smoke, floating droplets or any detached decorative particle or rock debris. ' +
    'Body and base form one continuous connected silhouette on the ground. Suggest molten depth with flat opaque colour clusters, never partial alpha.',
  equipment: [],
  mustKeep: [
    'one continuous soft molten orange-red body, limbless, with no detached particles',
    'three to five broad charcoal obsidian crust plates fused into the body, cool and dark against the hot body',
    'a few thick connected hot yellow-orange cracks and one glowing inner core',
    'two large warm bright pale-yellow eyes with dark pupils on the right-facing front',
    'compact dome silhouette with a wide flat base'
  ]
}

describe('create slime_lava', () => {
  it('creates spec, skeleton, criteria and the saved requests', () => {
    const store = createMakeStore(GAME)
    const now = new Date().toISOString()
    const steps: [string, unknown][] = []
    const run = (name: string, result: unknown): void => {
      steps.push([name, result])
      expect(result, name).toEqual({ ok: true })
    }
    run('createAsset', createAsset(store, CHAR, { kind: 'template', template: 'empty' }, now))
    run('saveSkeleton', saveSkeleton(store, CHAR, skeleton))
    const afterSkeleton = store.readSpec(CHAR)
    console.log('grid after skeleton', JSON.stringify(afterSkeleton?.criteria.grid))
    run('saveCriteria', saveCriteria(store, CHAR, criteria))
    const preview = previewRequests(store, CHAR)
    console.log('send blockers', JSON.stringify(preview?.problems))
    run('sendToAgent', sendToAgent(store, CHAR, new Date().toISOString()))
    console.log('renameMake', JSON.stringify(renameMake(GAME, CHAR, '용암 슬라임')))
    console.log('steps ok', steps.map(([n]) => n).join(', '))
  })
})
