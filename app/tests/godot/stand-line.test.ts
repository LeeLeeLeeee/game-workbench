import { it } from 'vitest'
import { playTestGame } from '../fixtures/character-game'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''

it('opens rooms with stand lines: heroes and enemies hold to them, a jump passes from below, and a broken prop lets go', async () => {
  const pass = Array.from({ length: 14 }, (_, y) => (y >= 12 ? '#' : '.').repeat(40))
  const terrain = pass.map((row) => [...row].map((mark) => mark === '#' ? 'soil' : 'air'))
  const terrains = [{ id: 'air', name: '하늘', pass: 'walk' }, { id: 'soil', name: '흙', pass: 'block' }]
  // The 16×16 picture is four times as large: 40 px of its 64 are the roof, 20 px down.
  const roof = { name: 'roof', x: 10, y: 11, pass: 'platform', standLine: [2, 12, 5], scale: 4 }
  const room = (props: object[], actors: object[], version = 4) => ({ view: 'side' as const, pass, actors: actors as never[],
    more: { version, terrain, terrains, props, footShadows: true, assetRoot: 'res://assets' } })
  const hero = (at: number[]) => ({ asset: 'hero', at, tag: 'player' })
  const foe = (at: number[]) => ({ asset: 'foe', at, tag: 'enemy' })
  await playTestGame(godot, {
    characters: { hero: ['기준그림'], foe: ['기준그림', '걷기'] },
    props: ['roof'],
    rooms: {
      roof: room([roof], [hero([24, 192]), foe([160, 140])]),
      flip: room([{ ...roof, facing: 'left', offset: [3, 2] }], [hero([24, 192])]),
      broken: room([{ ...roof, change: { on: 'hit', to: 'broken', light: 'off', pass: 'walk' } }], [hero([160, 140])]),
      cells: room([{ ...roof, standLine: undefined }], [hero([24, 192])], 2)
    }
  }, 'stand-line.gd', 'STAND_LINE_OK')
}, 120000)
