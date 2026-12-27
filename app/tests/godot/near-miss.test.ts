import { it } from 'vitest'
import { playTestGame, type TestRoom } from '../fixtures/character-game'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''

// W278: only what could have hurt the hero, and went by without doing so.
it('cues a near pass of what could have hurt the hero', async () => {
  const room = (view: TestRoom['view'], enemy: string): TestRoom => ({ view, pass: [...Array(8).fill('.'.repeat(40)), '#'.repeat(40), '#'.repeat(40)],
    actors: [{ asset: 'hero', at: [40, 128], tag: 'player' }, { asset: enemy, at: [300, 128], tag: 'enemy' }] })
  const box = { hurtboxes: [{ id: 'body', from: 0, to: 0, box: { x: -10, y: -8, width: 20, height: 8 } }] }
  await playTestGame(godot, {
    characters: { hero: ['기준그림'], dust: ['기준그림'], plain: ['기준그림'] },
    boxes: { hero: box, dust: box, plain: box },
    settings: { hero: { nearMiss: { enabled: true, cells: 0.5 } }, dust: { touch: true } },
    rooms: { touch: room('side', 'dust'), plain: room('side', 'plain'), top: room('top-down', 'dust') }
  }, 'near-miss.gd', 'NEAR_OK')
})
