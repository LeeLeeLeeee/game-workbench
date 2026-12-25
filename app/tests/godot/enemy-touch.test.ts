import { it } from 'vitest'
import { playTestGame, testSkill, type TestRoom } from '../fixtures/character-game'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''

// W216: an enemy set to hurt by touch takes one health, without an attack and without going after the hero.
it('hurts the hero it touches, once a second, and only when set', async () => {
  const pass = [...Array(8).fill('.'.repeat(40)), '#'.repeat(40), '#'.repeat(40)]
  const room = (hero: string, enemy: string): TestRoom => ({ view: 'side', pass,
    actors: [{ asset: hero, at: [40, 128], tag: 'player' }, { asset: enemy, at: [300, 128], tag: 'enemy' }] })
  const box = (x: number, width: number): object => ({ hurtboxes: [{ id: 'body', from: 0, to: 0, box: { x, y: -8, width, height: 8 } }] })
  await playTestGame(godot, {
    characters: { hero: ['기준그림'], roller: ['기준그림', '공격'], dust: ['기준그림'], plain: ['기준그림'] },
    boxes: { hero: box(-10, 20), roller: box(-10, 20), dust: box(-12, 24), plain: box(-12, 24) },
    skills: [testSkill('skill-1', 'roller', { combat: { safe: { fromMs: 0, toMs: 300 } } })],
    settings: { hero: { hp: 2 }, roller: { hp: 2 }, dust: { touch: true } },
    rooms: { plain: room('hero', 'plain'), touch: room('hero', 'dust'), roll: room('roller', 'dust') }
  }, 'enemy-touch.gd', 'TOUCH_OK')
})
