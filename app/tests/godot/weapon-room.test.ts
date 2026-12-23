import { it } from 'vitest'
import type { HandFrame } from '../../src/shared/weapon'
import { playTestGame, testSkill } from '../fixtures/character-game'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''
const hand: HandFrame = { at: [10, 9], pose: 'held', layer: 'front' }

// W168 G4: the weapon in the hand decides what Z does, how hard it hits and how many shots are left.
it('fires, runs dry, reloads, and swaps weapons in rooms of both views', async () => {
  const floor = [...Array<string>(6).fill('.'.repeat(24)), '#'.repeat(24)]
  const actors = [{ asset: 'hero', at: [80, 96] as [number, number], tag: 'player' }, { asset: 'guard', at: [104, 96] as [number, number], tag: 'enemy' }]
  await playTestGame(godot, {
    characters: { hero: ['기준그림', '걷기', '공격'], guard: ['기준그림'] },
    hands: { hero: { 기준그림: { version: 1, source: 'marked', frames: [hand] } } },
    weapons: ['pistol', 'sword', 'broken'],
    arms: {
      pistol: { skill: 'shoot', magazine: 2, reserve: 3, reloadMs: 300 }, sword: { skill: 'slash' }, broken: { skill: 'gone', magazine: 4 }
    },
    damage: { sword: { add: 4, multiply: 1 } },
    skills: [testSkill('punch', 'hero'), testSkill('shoot', 'hero', { kind: 'projectile' }), testSkill('slash', 'hero')],
    settings: { hero: { weapon: 'pistol', keys: { Z: 'punch', X: 'punch' } }, guard: { hp: 100, attacks: [] } },
    rooms: { side: { view: 'side', pass: floor, actors }, top: { view: 'top-down', pass: Array<string>(12).fill('.'.repeat(24)), actors } }
  }, 'weapon-room.gd', 'WEAPON ROOM OK')
}, 90_000)
