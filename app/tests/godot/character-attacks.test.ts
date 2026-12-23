import { it } from 'vitest'
import type { CharacterSettings } from '../../src/shared/characterSettings'
import { playTestGame, testSkill, type TestRoom } from '../fixtures/character-game'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''
const shot = { delivery: { kind: 'projectile', speed: 300, radius: 4, lifetimeMs: 1000, pierce: false } }
const foes: Record<string, CharacterSettings> = {
  giant: { hp: 10, attacks: [{ skill: 'giant-stomp', to: 3 }, { skill: 'giant-throw', to: 9 }],
    phases: [{ belowPercent: 50, attacks: [{ skill: 'giant-rage', to: 6 }] }, { belowPercent: 20, attacks: [] }] },
  late: { hp: 10, phases: [{ belowPercent: 50, attacks: [{ skill: 'late-rage', to: 6 }] }] },
  gone: { attacks: [{ skill: 'plain-1', to: 6 }, { skill: 'gone-throw', to: 9 }] },
  calm: { attacks: [] }
}

// W155 E4, F3: an enemy's attacks by distance and by the health it has left; without any it picks as before.
it('picks an attack by distance and phase in rooms seen from the side and from above', async () => {
  const rooms: Record<string, TestRoom> = {}
  for (const view of ['side', 'top-down'] as const) {
    for (const foe of [...Object.keys(foes), 'plain', 'walled']) {
      const y = view === 'side' ? 80 : 72
      const wall = foe === 'walled' ? '.'.repeat(20) + '#' + '.'.repeat(19) : '.'.repeat(40)
      rooms[`${view}-${foe}`] = {
        view, actors: [{ asset: 'hero', at: [40, y], tag: 'player' }, { asset: foe === 'walled' ? 'giant' : foe, at: [440, y], tag: 'boss' }],
        pass: [...Array(3).fill('.'.repeat(40)), wall, wall, ...Array(3).fill((view === 'side' ? '#' : '.').repeat(40))]
      }
    }
  }
  await playTestGame(godot, {
    characters: Object.fromEntries(['hero', 'plain', ...Object.keys(foes)].map((name) => [name, ['기준그림', '공격']])),
    skills: [testSkill('giant-stomp', 'giant'), testSkill('giant-throw', 'giant', { kind: 'projectile', combat: shot }), testSkill('giant-rage', 'giant'),
      testSkill('late-1', 'late'), testSkill('late-rage', 'late'), testSkill('gone-throw', 'gone', { kind: 'projectile', combat: shot }),
      testSkill('calm-1', 'calm'), testSkill('plain-1', 'plain'), testSkill('plain-2', 'plain', { kind: 'projectile', combat: shot })],
    settings: foes, rooms
  }, 'character-attacks.gd', 'ATTACKS_OK')
})
