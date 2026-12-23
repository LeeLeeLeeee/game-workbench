import { it } from 'vitest'
import { playTestGame, testSkill, type TestRoom } from '../fixtures/character-game'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''

// W182: an enemy or a boss hit from farther than it looks comes at the hero, and loses the hero as before later on.
it('brings an enemy hit from out of its sight at the hero in every view', async () => {
  const open = '.'.repeat(40), floor = '#'.repeat(40)
  const room = (view: TestRoom['view'], asset: string, tag = 'enemy'): TestRoom => {
    const at: [number, number][] = view === 'side' ? [[100, 128], [300, 128]] : view === 'top-down' ? [[100, 120], [300, 120]] : [[240, 160], [440, 160]]
    return { view, actors: [{ asset: 'hero', at: at[0], tag: 'player' }, { asset, at: at[1], tag }],
      pass: view === 'side' ? [...Array(8).fill(open), floor, floor] : view === 'top-down' ? Array(16).fill(open) : Array(40).fill(open) }
  }
  const views = { side: 'side', top: 'top-down', quarter: 'quarter' } as const
  await playTestGame(godot, {
    characters: { hero: ['기준그림', '공격'], biter: ['기준그림', '공격'], picker: ['기준그림', '공격'], bat: ['기준그림', '공격'], body: ['기준그림'], hand: ['기준그림', '공격'] },
    skills: [testSkill('hero-shot', 'hero', { kind: 'projectile', combat: { delivery: { kind: 'projectile', speed: 400, radius: 4, lifetimeMs: 2000, pierce: false } } }),
      ...['biter', 'picker', 'bat', 'hand'].map((name) => testSkill(`${name}-bite`, name))],
    settings: { biter: { hp: 50 }, picker: { hp: 50, attacks: [{ skill: 'picker-bite', to: 1.5 }], sight: 5 }, bat: { hp: 50, fly: true },
      body: { hp: 50, parts: [{ character: 'hand', at: [-20, 0] }] } },
    rooms: Object.fromEntries(Object.entries(views).flatMap(([name, view]) => [
      ...['biter', 'picker', 'bat'].map((asset) => [`${name}-${asset}`, room(view, asset)]), [`${name}-body`, room(view, 'body', 'boss')]]))
  }, 'enemy-roused.gd', 'ROUSED_OK')
})
