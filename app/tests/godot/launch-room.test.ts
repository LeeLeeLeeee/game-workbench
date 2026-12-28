import { it } from 'vitest'
import { playTestGame, testSkill, type TestRoom } from '../fixtures/character-game'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''

it('keeps launched enemies out of walls, in the water and counted once', async () => {
  const cells = (width: number, height: number, mark: (x: number, y: number) => string): string[] =>
    Array.from({ length: height }, (_, y) => Array.from({ length: width }, (_, x) => mark(x, y)).join(''))
  const hero = (at: [number, number]) => ({ asset: 'hero', at, tag: 'player' })
  const foe = (asset: string, at: [number, number], more: object = {}) => ({ asset, at, tag: 'enemy', ...more })
  const water = { hazard: { hero: 2, enemy: 'fall' } }
  const open = cells(24, 9, () => '.')
  const pool = cells(24, 9, (x, y) => x >= 10 && x <= 13 && y >= 3 && y <= 5 ? '!' : '.')
  const top = (pass: string[], actors: TestRoom['actors'], more?: object): TestRoom => ({ view: 'top-down', pass, actors, ...(more && { more }) })
  await playTestGame(godot, {
    characters: { hero: ['기준그림'], biter: ['기준그림'], bat: ['기준그림'], archer: ['기준그림', '공격'], king: ['기준그림'] },
    skills: [testSkill('shoot', 'archer', { kind: 'projectile', cooldownMs: 5000,
      combat: { delivery: { kind: 'projectile', speed: 60, lifetimeMs: 5000, radius: 3, pierce: false } } })],
    settings: { bat: { fly: true } },
    rooms: {
      flyWall: { view: 'side', pass: cells(40, 10, (x, y) => y >= 8 || x === 30 ? '#' : '.'), actors: [hero([40, 128]), foe('bat', [420, 72])] },
      post: top(open, [hero([24, 24]), foe('biter', [184, 72])]),
      pool: top(pool, [hero([40, 72]), foe('biter', [184, 72])], water),
      archer: top(open, [hero([72, 72]), foe('archer', [184, 72])]),
      biters: top(open, [hero([24, 24]), foe('biter', [120, 72]), foe('biter', [136, 72]), foe('biter', [160, 72]), foe('biter', [190, 72])]),
      hold: top(open, [hero([24, 24]), foe('biter', [120, 72]), foe('biter', [160, 72], { noLaunch: true, override: { hp: 4 } }),
        foe('king', [200, 72], { tag: 'boss', noLaunch: true, override: { hp: 6 } })]),
      line: top(open, [hero([24, 24]), foe('biter', [184, 72], { tag: 'spawn', noLaunch: true, spawn: { list: ['biter'], gapMs: 1000 } })]),
      waterDeath: top(pool, [hero([24, 24]), foe('biter', [120, 72])], water),
      leave: top(open, [hero([24, 24]), foe('biter', [184, 72]), foe('king', [250, 72], { tag: 'boss', end: true })])
    }
  }, 'launch-room.gd', 'LAUNCH_OK')
})
