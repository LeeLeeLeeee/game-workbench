import { describe, expect, it } from 'vitest'
import { arenaRules } from '../../src/shared/arenaCombat'
import { snakeHurtbox } from '../../src/shared/characterStage'
import { DEFAULT_SCENE, type CombatBox } from '../../src/shared/combat'
import { newSkill, type SkillFile } from '../../src/shared/playAssets'
import type { SnakeTrail } from '../../src/shared/snakeTrail'
import { hurtEdit, hurtKey, initialRange, type RangeTarget } from '../../src/renderer/skills/RangeEditor'
import { runFight, standing } from '../../src/renderer/skills/stage/skillFight'

const trail: SnakeTrail = { kind: 'snake', count: 9, head: { width: 31, height: 27, back: [2, 16] }, body: { width: 20, height: 16, front: [18, 8], back: [2, 8] }, tail: { width: 20, height: 16, front: [18, 8] } }
const snake = { role: 'enemy' as const, trail: { ...trail, images: { head: '', body: '', tail: '' } }, gameScale: 2 }

describe('where a snake is hit', () => {
  it.each(['top-down', 'quarter'] as const)('uses the head as large as drawn without turning it in %s', view => {
    expect(snakeHurtbox(snake, { trail: { enabled: true } }, view)).toEqual({ x: -31, y: -27, width: 62, height: 54, turn: false })
    expect(snakeHurtbox({ ...snake, role: 'boss' }, { trail: { enabled: true, box: [-6, -5, 14, 7] } }, view)).toEqual({ x: -12, y: -10, width: 40, height: 24, turn: false })
  })
  it('raises the head above its feet before scaling in side view', () => {
    expect(snakeHurtbox(snake, { trail: { enabled: true, box: [-6, -5, 14, 7] } }, 'side')).toEqual({ x: -12, y: -37, width: 40, height: 24, turn: false })
  })
  it('is as its motions say when it does not move so in the game', () => {
    const on = { trail: { enabled: true } }
    expect(snakeHurtbox(snake, {}, 'top-down')).toBeNull()
    expect(snakeHurtbox(snake, { trail: { enabled: false, box: [-6, -5, 14, 7] } }, 'top-down')).toBeNull()
    expect(snakeHurtbox({ ...snake, role: 'player' }, on, 'top-down')).toBeNull()
    expect(snakeHurtbox({ ...snake, trail: undefined }, on, 'top-down')).toBeNull()
  })
})

describe('a skill against the head', () => {
  const slash: SkillFile = { ...newSkill('slash', '베기', 'hero', '공격', 4, 1, 'melee', 'top'), hitboxes: [{ id: 'near', from: 1, to: 1, group: 1, box: { x: 4, y: -12, width: 40, height: 24 } }] }
  const rules = (box: CombatBox) => arenaRules('top', DEFAULT_SCENE, { motions: [{ name: '대기', fps: 10, sheet: { frameCount: 1 }, hurtboxes: [{ id: 'head', from: 0, to: 0, box }] }] })
  const outcome = (box: CombatBox, gap: number): string => runFight({ skill: slash, durations: [100, 100, 100, 100], view: 'top', rules: rules(box), gap, result: 'hit', enemy: false, pointer: null }).outcome
  // Drawn longer to its right: on the screen that stays its right, away from the attacker.
  const head: CombatBox = { x: -6, y: -5, width: 20, height: 12, turn: false }
  it('touches it where it lies on the screen', () => {
    expect(outcome(head, 49)).toBe('hit')
    expect(outcome(head, 51)).toBe('miss')
    expect(outcome({ ...head, turn: undefined }, 51)).toBe('hit')
  })
  it('puts the target where the skill just reaches it', () => {
    const at = standing(slash, 'hit', rules(head), false)
    expect(at).toBe(47)
    expect(outcome(head, at)).toBe('hit')
    expect(outcome(head, standing(slash, 'miss', rules(head), false))).toBe('miss')
  })
})

it('keeps an unsaved edit of a motion out of the way while only the head counts', () => {
  const target: RangeTarget = { character: 'snake', title: '초록뱀', motion: null }, boxes = [{ id: 'body', from: 0, to: 0, box: { x: 0, y: 0, width: 9, height: 9 } }]
  const state = { ...initialRange({ hitFrame: 0 } as SkillFile), hurt: { [hurtKey(target)]: boxes } }
  expect(hurtEdit(target, state)).toBe(boxes)
  expect(hurtEdit({ ...target, only: { part: '머리', way: '지나온 길 따라가기' } }, state)).toBeNull()
})
