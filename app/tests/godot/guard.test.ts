import { it } from 'vitest'
import { playTestGame, testSkill, type TestRoom } from '../fixtures/character-game'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''
const quiet = { hitstop: 0, flash: 0, knockback: 0, shake: 0, shakeMs: 0, screenFlash: 0, soundOffset: 0, volume: 0 }
const around = [{ id: 'all', from: 1, to: 1, group: 1, box: { x: -300, y: -40, width: 600, height: 80 } }]

// W155: 「막기」 stops what comes from the side the hero or an enemy looks to, for its part of the motion only.
it('blocks from the front in rooms seen from the side and from above', async () => {
  const rooms: Record<string, TestRoom> = {}
  for (const view of ['side', 'top-down'] as const) {
    const y = view === 'side' ? 80 : 72
    rooms[view] = {
      view, actors: [{ asset: 'hero', at: [200, y], tag: 'player' }, { asset: 'foe', at: [500, y], tag: 'enemy' }],
      pass: [...Array(5).fill('.'.repeat(40)), ...Array(3).fill((view === 'side' ? '#' : '.').repeat(40))]
    }
  }
  const guard = (id: string, character: string, toMs: number): object =>
    testSkill(id, character, { cooldownMs: 300, hitboxes: [], staging: quiet, combat: { guard: { fromMs: 0, toMs } } })
  await playTestGame(godot, {
    characters: { hero: ['기준그림', '맞기', '공격'], foe: ['기준그림', '맞기', '공격'] },
    skills: [guard('hero-guard', 'hero', 300), guard('hero-short', 'hero', 60), guard('foe-guard', 'foe', 300),
      testSkill('hero-hit', 'hero', { cooldownMs: 100, hitboxes: around, staging: quiet }), testSkill('foe-hit', 'foe', { cooldownMs: 100, hitboxes: around, staging: quiet })],
    settings: {
      hero: { keys: { Z: 'hero-hit', A: 'hero-guard', S: 'hero-short' } },
      foe: { hp: 9, attacks: [], phases: [{ belowPercent: 2, attacks: [{ skill: 'foe-hit', to: 1 }] }, { belowPercent: 1, attacks: [{ skill: 'foe-guard', to: 1 }] }] }
    }, rooms
  }, 'guard.gd', 'GUARD_OK')
})
