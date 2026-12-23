import { it } from 'vitest'
import type { CharacterSettings } from '../../src/shared/characterSettings'
import { playTestGame, testSkill, type TestActor, type TestRoom } from '../fixtures/character-game'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''
const motions = ['기준그림', '대기', '뛰기', '걷기', '맞기', '쓰러지기', '공격', '구르기']
const heroes: Record<string, CharacterSettings> = {
  keyed: { keys: { Z: 'keyed-strike', X: 'keyed-shot', C: 'gone', Q: 'plain-1', Shift: 'keyed-roll' } },
  none: { keys: {} },
  moused: { keys: { MouseLeft: 'moused-shot', MouseRight: 'moused-strike' } },
  'left-only': { keys: { MouseLeft: 'left-only-shot' } },
  auto: { auto: 'auto-shot' },
  same: { keys: { X: 'same-1' }, auto: 'same-1' }
}
const skills = [
  testSkill('plain-1', 'plain'), testSkill('keyed-strike', 'keyed', { name: '베기', cooldownMs: 2000 }),
  testSkill('keyed-shot', 'keyed', { name: '쏘기', kind: 'projectile', combat: { delivery: { kind: 'projectile', speed: 300, radius: 6, lifetimeMs: 600, pierce: false } } }),
  testSkill('keyed-roll', 'keyed', { name: '구르기', motion: '구르기', kind: 'dash', activeStart: 0, activeEnd: 2, hitboxes: [], combat: { dashDistance: 48, dashMs: 200 } }),
  ...['moused', 'left-only'].map((hero) => testSkill(`${hero}-shot`, hero, { name: '쏘기', kind: 'projectile', cooldownMs: 200, combat: { delivery: { kind: 'projectile', speed: 300, radius: 6, lifetimeMs: 600, pierce: false } } })),
  testSkill('moused-strike', 'moused', { name: '베기', cooldownMs: 200 }),
  testSkill('none-1', 'none'), testSkill('auto-1', 'auto'),
  testSkill('auto-shot', 'auto', { kind: 'projectile', cooldownMs: 500, combat: { delivery: { kind: 'projectile', speed: 300, radius: 6, lifetimeMs: 200, pierce: false } } }),
  testSkill('same-1', 'same', { cooldownMs: 500 })
]

// W155 C1, H3: every key its own skill, one that needs no key, one health for each enemy, and one press one action.
it('casts the skill of each key and the one without a key in rooms seen from the side and from above', async () => {
  const rooms: Record<string, TestRoom> = {}
  for (const view of ['side', 'top-down'] as const) {
    for (const hero of ['plain', ...Object.keys(heroes)]) {
      const actors: TestActor[] = [{ asset: hero, at: [100, 72], tag: 'player' }, { asset: 'dummy', at: [124, 72], tag: 'enemy' }]
      rooms[`${view}-${hero}`] = {
        view, actors: actors.map((actor) => ({ ...actor, at: [actor.at[0], view === 'side' ? 80 : 72] as [number, number] })),
        pass: [...Array(5).fill('.'.repeat(40)), ...Array(3).fill((view === 'side' ? '#' : '.').repeat(40))],
        more: { assetRoot: 'res://assets', props: [{ name: 'lever', x: 30, y: 4, order: 9 }],
          exits: [{ id: 'gate', frame: 'closed', openFrame: 'open', cell: [39, 4], opens: 'switch', switch: 9 }] }
      }
    }
  }
  await playTestGame(godot, {
    characters: Object.fromEntries(['plain', 'dummy', ...Object.keys(heroes)].map((name) => [name, name === 'dummy' ? ['기준그림'] : motions])),
    skills, props: ['lever', 'closed', 'open'], settings: { ...heroes, dummy: { hp: 9 } }, rooms
  }, 'character-keys.gd', 'KEYS_OK')
})
