import { it } from 'vitest'
import { playTestGame, testSkill, type TestRoom } from '../fixtures/character-game'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''
const roll = (id: string, combat: object = {}): object =>
  testSkill(id, 'hero', { kind: 'dash', motion: '구르기', activeStart: 0, activeEnd: 2, hitboxes: [], cooldownMs: 300, combat: { dashDistance: 48, dashMs: 200, ...combat } })

// W155: a roll moves the hero, hits nobody, is safe in its own time only, and stops at a side room's walls.
it('rolls without being hit in its safe time in rooms seen from the side and from above', async () => {
  const rooms: Record<string, TestRoom> = {}
  for (const view of ['side', 'top-down'] as const) {
    const y = view === 'side' ? 80 : 72
    const wall = '.'.repeat(20) + '#' + '.'.repeat(19)
    rooms[view] = {
      view, actors: [{ asset: 'hero', at: [100, y], tag: 'player' }, { asset: 'foe', at: [500, y], tag: 'enemy' }],
      pass: [...Array(3).fill('.'.repeat(40)), wall, wall, ...Array(3).fill((view === 'side' ? '#' : '.').repeat(40))]
    }
  }
  await playTestGame(godot, {
    characters: { hero: ['기준그림', '맞기', '공격', '구르기'], foe: ['기준그림', '공격'] },
    // The foe strikes everything near it from 100 to 200 ms after its cast.
    skills: [roll('safe', { safe: { fromMs: 0, toMs: 250 } }), roll('early', { safe: { fromMs: 0, toMs: 60 } }), roll('bare'),
      roll('long', { dashDistance: 400 }),
      testSkill('foe-1', 'foe', { cooldownMs: 100, hitboxes: [{ id: 'all', from: 1, to: 1, group: 1, box: { x: -300, y: -40, width: 600, height: 80 } }],
        staging: { hitstop: 0, flash: 0, knockback: 30, shake: 0, shakeMs: 0, screenFlash: 0, soundOffset: 0, volume: 0 } })],
    settings: { hero: { keys: { Shift: 'safe', Q: 'early', W: 'bare', E: 'long' } }, foe: { attacks: [] , phases: [{ belowPercent: 1, attacks: [{ skill: 'foe-1', to: 1 }] }] } }, rooms
  }, 'roll.gd', 'ROLL_OK')
})
