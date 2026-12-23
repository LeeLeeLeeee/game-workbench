import { it } from 'vitest'
import type { HandFrame, MotionHand } from '../../src/shared/weapon'
import { playTestGame, testSkill } from '../fixtures/character-game'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''
const hand = (...frames: (HandFrame | null)[]): MotionHand => ({ version: 1, source: 'marked', frames })

// W168: a room draws the weapon a character starts with, its grip on the hand of the cut on show.
it('keeps the weapon in the hand while a character stands, walks, turns and strikes', async () => {
  const hands = {
    기준그림: hand({ at: [10, 9], pose: 'held', layer: 'front' }),
    걷기: hand({ at: [9, 9], pose: 'held', layer: 'front' }, { at: [11, 8], pose: 'held', layer: 'back' }, { at: [10, 10], pose: 'held', layer: 'front' }),
    공격: hand({ at: [5, 4], pose: 'raised', layer: 'back' }, { at: [12, 7], pose: 'swing_a', layer: 'front' }, { at: [13, 11], pose: 'swing_b', layer: 'front' })
  }
  const floor = [...Array<string>(6).fill('.'.repeat(24)), '#'.repeat(24)]
  const actors = [
    { asset: 'hero', at: [80, 96] as [number, number], tag: 'player' }, { asset: 'guard', at: [200, 96] as [number, number], tag: 'enemy' },
    { asset: 'lost', at: [260, 96] as [number, number], tag: 'enemy' }, { asset: 'plain', at: [300, 96] as [number, number], tag: 'enemy' },
    { asset: 'handless', at: [340, 96] as [number, number], tag: 'enemy' }
  ]
  await playTestGame(godot, {
    characters: { hero: ['기준그림', '걷기', '공격'], guard: ['기준그림', '공격'], lost: ['기준그림'], plain: ['기준그림'], handless: ['기준그림', '걷기'] },
    hands: { hero: hands, guard: { 기준그림: hands.기준그림, 공격: hands.공격 }, lost: { 기준그림: hands.기준그림 }, plain: { 기준그림: hands.기준그림 } },
    weapons: ['stick'],
    skills: [testSkill('swing', 'hero'), testSkill('poke', 'guard')],
    settings: { hero: { weapon: 'stick' }, guard: { weapon: 'stick' }, lost: { weapon: 'gone' }, handless: { weapon: 'stick' } },
    rooms: { side: { view: 'side', pass: floor, actors }, top: { view: 'top-down', pass: Array<string>(12).fill('.'.repeat(24)), actors } }
  }, 'held-room.gd', 'HELD ROOM OK')
}, 90_000)
