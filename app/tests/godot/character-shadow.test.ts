import { it } from 'vitest'
import { playTestGame, type TestRoom } from '../fixtures/character-game'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''

// W155 E7: the shadow a person turned on, and a hero whose head is seen at the top of a room from above.
it('puts a shadow under the characters that have one and shows a hero at the top of the room', async () => {
  const wide = '.'.repeat(60), floor = '#'.repeat(60)
  const from = (view: 'top-down' | 'quarter', rows: number, at: [number, number], hero = 'hero'): TestRoom =>
    ({ view, actors: [{ asset: hero, at, tag: 'player' }], pass: Array(rows).fill('.'.repeat(rows === 22 ? 40 : 60)) })
  await playTestGame(godot, {
    characters: { hero: ['기준그림', '걷기'], bat: ['기준그림'], plain: ['기준그림'] },
    settings: { hero: { shadow: true }, bat: { shadow: true, fly: true } },
    rooms: {
      side: {
        view: 'side', pass: [...Array(8).fill(wide), floor, floor],
        actors: [{ asset: 'hero', at: [100, 128], tag: 'player' }, { asset: 'bat', at: [200, 72], tag: 'enemy' }, { asset: 'plain', at: [300, 128], tag: 'enemy' }]
      },
      jump: { view: 'side', pass: [...Array(8).fill(wide), floor, floor],
        actors: [{ asset: 'hero', at: [100, 128], tag: 'player' }], more: { footShadows: true, shadowLift: true } },
      // A character with directions can also stand in a side room, which mirrors its one side picture.
      flat: { view: 'side', pass: [...Array(8).fill(wide), floor, floor],
        actors: [{ asset: 'hero', at: [100, 128], tag: 'player' }], more: { footShadows: true, shadowLift: true,
          actorAssets: { hero: { file: 'res://assets/characters/hero/기준그림.png', size: [16, 16], anchor: [8, 16],
            shadowShapes: { base: { x: 6, y: 4, rx: 18, ry: 9 } } } } } },
      capped: { ...from('top-down', 40, [300, 300]), more: { footShadows: true, shadowLift: true, flatShadows: true, hazard: { hero: 1, enemy: "fall" },
        actorAssets: { hero: { file: 'res://assets/characters/hero/기준그림.png', size: [16, 16], anchor: [8, 16],
          shadowShapes: { base: { x: 0, y: 0, rx: 10, ry: 9 }, e: { x: 4, y: 2, rx: 18, ry: 12 } } } } } },
      hop: { ...from('top-down', 40, [300, 300]), more: { footShadows: true, shadowLift: true,
        actorAssets: { hero: { file: 'res://assets/characters/hero/기준그림.png', size: [16, 16], anchor: [8, 16],
          shadowShapes: { base: { x: 0, y: 0, rx: 10, ry: 3 }, e: { x: 4, y: 2, rx: 18, ry: 5 } } } } } },
      top: from('top-down', 40, [300, 300]), small: from('top-down', 22, [100, 100]), quarter: from('quarter', 40, [400, 200])
    }
  }, 'character-shadow.gd', 'SHADOW_OK')
})
