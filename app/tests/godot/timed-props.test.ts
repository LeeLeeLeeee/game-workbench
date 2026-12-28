import { it } from 'vitest'
import { playTestGame, testSkill, type TestRoom } from '../fixtures/character-game'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''

it('changes the floor under everyone by the room clock', async () => {
  const hero = { asset: 'hero', at: [24, 80] as [number, number], tag: 'player' }
  const foe = (asset: string, x: number) => ({ asset, at: [x, 80] as [number, number], tag: 'enemy' })
  const terrain = { terrains: [{ id: 'ground', pass: 'walk' }], terrain: Array(8).fill(Array(16).fill('ground')) }
  const ice = (pass: string, more: object = {}) => ({ name: 'ice', x: 8, y: 4, pass: 'walk', timedChange: { to: 'broken', seconds: 2, pass, ...more } })
  const room = (view: TestRoom['view'], actors: TestRoom['actors'], more: object): TestRoom => ({ view, actors, pass: Array(8).fill('.'.repeat(16)),
    more: { assetRoot: 'res://assets', ...terrain, hazard: { hero: 1, enemy: 'fall' }, exits: [], ...more } })
  const side = (actors: TestRoom['actors'], more: object): TestRoom => ({ ...room('side', actors, more),
    pass: Array.from({ length: 8 }, (_, y) => (y >= 5 ? '#' : '.').repeat(16)) })
  await playTestGame(godot, {
    characters: { hero: ['기준그림'], bat: ['기준그림'], crab: ['기준그림'] },
    skills: [testSkill('swing', 'hero')],
    settings: { bat: { fly: true } },
    props: ['ice', 'pillar', 'coin'],
    published: true,
    rooms: {
      topFloor: room('top-down', [hero, foe('bat', 200), foe('crab', 216)], { props: [ice('hazard')], rest: [24, 24] }),
      sideFloor: side([hero, foe('bat', 200), foe('crab', 216)], { props: [ice('hazard')], rest: [24, 80] }),
      sideTall: side([hero], { props: [{ ...ice('block'), name: 'pillar', scale: 3 }] }),
      gifts: room('top-down', [hero], { props: [ice('walk', { drop: { asset: 'coin' } })],
        itemAssets: { coin: { file: 'res://assets/coin/coin.png', size: [16, 16], anchor: [8, 16] } },
        exits: [{ id: 'out', cell: [15, 4], opens: 'switch', switch: 0 }] }),
      spawns: room('top-down', [hero, { asset: 'crab', at: [136, 72], tag: 'spawn', spawn: { list: ['crab'], gapMs: 1000 } } as TestRoom['actors'][number]], { props: [ice('block')] })
    }
  }, 'timed-props.gd', 'TIMED_OK')
}, 90_000)
