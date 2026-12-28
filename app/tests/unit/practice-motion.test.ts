import { expect, test } from 'vitest'
import { rehearsalFrame, type ArenaPicture } from '../../src/renderer/gym/arenaPicture'
import { runFight, standing } from '../../src/renderer/skills/stage/skillFight'
import { arenaRules } from '../../src/shared/arenaCombat'
import { DEFAULT_SCENE } from '../../src/shared/combat'
import { fightMotion } from '../../src/shared/motionUse'
import { newSkill } from '../../src/shared/playAssets'
import type { CharacterView, MotionView } from '../../src/shared/types'

const attack = { name: '때리기', hasVisibleFrames: true } as MotionView
const motions = [attack, ...['e', 'w', 'n'].map(dir => ({
  ...attack, name: '때리기-' + dir, of: attack.name, dir
} as MotionView))]
const actor = { directions: { base: 's', set: 'top-down', drawn: ['e', 's', 'w', 'n'], flip: {} }, motions } as CharacterView

test('판정 쪽의 공격 그림을 고르고 기준 동작은 바꾸지 않는다', () => {
  const faces = [[1, 0], [0, 1], [-1, 0], [0, -1]]
  expect(faces.map(([x, y]) => fightMotion(actor, attack, 'top', { x, y }, false).motion.name))
    .toEqual(['때리기-e', '때리기', '때리기-w', '때리기-n'])
  expect(attack.name).toBe('때리기')
})

test('비어 있는 왼쪽은 오른쪽을 뒤집고, 옆뷰와 방향 없는 캐릭터는 기준 동작을 쓴다', () => {
  const left = { x: -1, y: 0 }
  expect(fightMotion({ ...actor, motions: motions.slice(0, 2) }, attack, 'top', left, false)).toMatchObject({ motion: motions[1], flip: true })
  expect(fightMotion(actor, attack, 'side', left, false)).toEqual({ motion: attack, flip: true })
  expect(fightMotion({ ...actor, directions: undefined }, attack, 'top', left, false)).toEqual({ motion: attack, flip: true })
})

test('옆보기와 방향 없는 위보기도 공격자와 표적 각각의 게임 배율과 발 위치를 쓴다', () => {
  const motion = { ...attack, groundY: 136, sheet: { frameWidth: 160, frameHeight: 192 } } as MotionView
  const character = { ...actor, directions: undefined }
  for (const view of ['side', 'top']) {
    const picture = { view, scale: { attacker: 0.25, target: 0.75 }, attacker: character, target: character } as ArenaPicture
    expect(rehearsalFrame(picture, motion, 'attacker')).toEqual({ scale: 0.25, left: 20, top: 34 })
    expect(rehearsalFrame(picture, motion, 'target')).toEqual({ scale: 0.75, left: 60, top: 102 })
  }
})

test('발 위치를 따로 정하지 않은 그림은 게임 크기에서 그림 맨 아래가 발이다', () => {
  const motion = { ...attack, sheet: { frameWidth: 96, frameHeight: 84 } } as MotionView
  const picture = { view: 'side', scale: { attacker: 1 } } as ArenaPicture
  expect(rehearsalFrame(picture, motion, 'attacker')).toEqual({ scale: 1, left: 48, top: 84 })
})

test('한쪽만 방향 그림이 있어도 둘 다 게임 크기로 그린다', () => {
  const motion = { ...attack, groundY: 136, sheet: { frameWidth: 160, frameHeight: 192 } } as MotionView
  const picture = { view: 'top', scale: { attacker: 0.25, target: 0.5 }, attacker: actor, target: { ...actor, directions: undefined } } as ArenaPicture
  expect(rehearsalFrame(picture, motion, 'target')).toEqual({ scale: 0.5, left: 40, top: 68 })
})

test('무대에서 다른 쪽을 봐도 명중 시각과 피해, 밀림이 같고, 돌지 않는 몸 상자는 돌지 않는다', () => {
  const durations = [100, 100, 100, 100]
  const base = newSkill('s', '때리기', 'hero', '때리기', 4, 2, 'melee')
  const skill = { ...base, hitbox: { x: 6, y: -10, width: 40, height: 20 }, damage: 3, combat: { ...base.combat!, knockback: 20 },
    hitboxes: [{ id: 'attack', from: 2, to: 2, group: 1, box: { x: 6, y: -10, width: 40, height: 20 } }] }
  const body = { x: -12, y: -50, width: 24, height: 54, turn: false as const }
  const rules = { ...arenaRules('top', DEFAULT_SCENE, null), idle: { durations: [100], hurtboxes: [{ id: 'body', from: 0, to: 0, box: body }] } }
  const gap = standing(skill, 'hit', rules, false, durations)
  const runs = ([0, 1, 2, 3] as const).map((turn) => runFight({ skill, durations, view: 'top', rules, gap, result: 'hit', enemy: false, pointer: null, turn }))
  const facts = runs.map((fight) => {
    const hit = fight.events.find(({ kind }) => kind === 'hit')!, [first, last] = [fight.states[0], fight.states.at(-1)!].map(({ targets }) => targets[0])
    return { outcome: fight.outcome, hitAt: fight.hitAt, damage: hit.damage, pushed: Math.round(Math.hypot(last.x - first.x, last.y - first.y)) }
  })
  expect(facts[0]).toMatchObject({ outcome: 'hit', damage: 3 })
  expect(facts[0].pushed).toBeGreaterThan(0)
  expect(facts).toEqual(facts.map(() => facts[0]))
  expect(runs.map((fight) => { const { x, y } = fight.events.find(({ kind }) => kind === 'hit')!.direction; return [x + 0, y + 0] })).toEqual([[1, 0], [0, 1], [-1, 0], [0, -1]])
  for (const { states } of runs) {
    const shape = states.find(({ hurtShapes }) => hurtShapes?.length)!.hurtShapes![0]
    if (shape.kind !== 'rect') throw new Error('rect')
    expect([shape.corners[2].x - shape.corners[0].x, shape.corners[2].y - shape.corners[0].y]).toEqual([24, 54])
  }
})
