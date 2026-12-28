import { it } from 'vitest'
import { playTestGame, testSkill, type TestRoom } from '../fixtures/character-game'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''

const cells = (width: number, height: number, mark: (x: number, y: number) => string): string[] =>
  Array.from({ length: height }, (_, y) => Array.from({ length: width }, (_, x) => mark(x, y)).join(''))

it('keeps enemies off hazards without stopping, shaking or holding a flying one back', async () => {
  const hero = (at: [number, number]) => ({ asset: 'hero', at, tag: 'player' })
  const foe = (asset: string, at: [number, number], more: object = {}) => ({ asset, at, tag: 'enemy', ...more })
  const lunge = { lunge: { warnMs: 200, cells: 3 } }
  // A pool three cells wide and tall with the enemy in its middle.
  const water = { hazard: { hero: 2, enemy: 'fall' } }
  const pool = (x: number, y: number): string => x >= 10 && x <= 12 && y >= 3 && y <= 5 ? '!' : '.'
  const lane = (mark: string) => (x: number, y: number): string => x >= 8 && x <= 13 && y !== 4 ? mark : '.'
  const crowd = Array.from({ length: 8 }, (_, i) => foe('biter', [248 + i % 4 * 16, 56 + Math.floor(i / 4) * 32]))
  const side = (x: number, y: number): string => y >= 8 ? '#' : y === 7 && x >= 12 && x <= 14 ? '!' : '.'
  const pit = (x: number, y: number): string => x >= 12 && x <= 14 ? y >= 11 ? '#' : y === 10 ? '!' : '.' : y >= 8 ? '#' : '.'
  const top = (pass: string[], actors: TestRoom['actors']): TestRoom => ({ view: 'top-down', pass, actors })
  await playTestGame(godot, {
    characters: { hero: ['기준그림'], biter: ['기준그림', '걷기', '공격'], bat: ['기준그림', '걷기', '공격'], rusher: ['기준그림', '걷기', '공격'], king: ['기준그림'] },
    skills: [testSkill('bite', 'biter'), testSkill('bat-bite', 'bat'), testSkill('rush', 'rusher', { kind: 'dash', combat: { dashDistance: 48, dashMs: 100 } })],
    settings: { bat: { fly: true } },
    rooms: {
      water: { ...top(cells(24, 9, pool), [hero([72, 72]), foe('biter', [136, 72])]), more: water },
      sideWater: { view: 'side', pass: cells(40, 10, side), actors: [hero([40, 128]), foe('biter', [144, 128])], more: water },
      flyWater: { view: 'side', pass: cells(40, 10, side), actors: [hero([40, 128]), foe('bat', [144, 128])], more: water },
      sideEdge: { view: 'side', pass: cells(60, 14, side), actors: [hero([700, 128]), foe('biter', [170, 128])], more: water },
      sidePit: { view: 'side', pass: cells(60, 14, pit), actors: [hero([700, 128]), foe('biter', [170, 128])], more: water },
      dashOut: { ...top(cells(24, 9, pool), [hero([136, 72]), foe('biter', [184, 72], { lunge: { warnMs: 200, cells: 4 } })]), more: water },
      bossEnd: { ...top(cells(24, 9, pool), [hero([40, 72]), foe('king', [136, 72], { tag: 'boss', end: true })]), more: water },
      pool: top(cells(24, 9, pool), [hero([72, 72]), foe('biter', [184, 72], lunge)]),
      poolBite: top(cells(24, 9, pool), [hero([104, 72]), foe('biter', [184, 72])]),
      cut: top(cells(40, 9, (x) => x === 20 ? '!' : '.'), [hero([24, 72]), foe('biter', [264, 72])]),
      lane: top(cells(24, 9, lane('!')), [hero([56, 72]), ...crowd]),
      walls: top(cells(24, 9, lane('#')), [hero([56, 72]), ...crowd]),
      island: top(cells(24, 9, (x, y) => Math.abs(x - 12) <= 1 && Math.abs(y - 4) <= 1 && !(x === 12 && y === 4) ? '!' : '.'), [hero([120, 72]), foe('biter', [200, 72])]),
      fly: { view: 'side', pass: cells(40, 10, side), actors: [hero([168, 128]), foe('bat', [248, 128])] },
      flyStart: { view: 'side', pass: cells(40, 10, side), actors: [hero([40, 128]), foe('bat', [216, 128])] },
      flyWalk: { view: 'side', pass: cells(40, 10, side), actors: [hero([168, 128]), foe('biter', [248, 128])] },
      flyRush: { view: 'side', pass: cells(40, 10, side), actors: [hero([168, 128]), foe('rusher', [248, 128])] }
    }
  }, 'enemy-hazards.gd', 'HAZARDS_OK')
})
