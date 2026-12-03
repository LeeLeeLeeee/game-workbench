import { expect, it } from 'vitest'
import { DEFAULT_ARENA, DEFAULT_DELIVERY, arenaProblems, simulateArena, type ArenaScene, type Delivery } from '../../src/shared/arena'
import { arenaRules, laneArena } from '../../src/shared/arenaCombat'
import { DEFAULT_COMBAT, DEFAULT_SCENE } from '../../src/shared/combat'
import { newSkill } from '../../src/shared/playAssets'
import type { SkillFile } from '../../src/shared/play/types'

const skill = (delivery: Partial<Delivery> = {}) => ({ ...newSkill('test', 'test', 'knight', 'attack', 8, 1), activeStart: 0, activeEnd: 2, damage: 12, cooldownMs: 10000,
  staging: { ...newSkill('test', 'test', 'knight', 'attack', 8, 1).staging, hitstop: 0, knockback: 0 }, combat: { ...DEFAULT_COMBAT, delivery: { ...DEFAULT_DELIVERY, ...delivery } } })
const end = (patch: Partial<ArenaScene> = {}, delivery: Partial<Delivery> = {}) => { const s = skill(delivery); return simulateArena(s, s.combat, { ...structuredClone(DEFAULT_ARENA), ...patch }, Array(8).fill(100) as number[]).at(-1)! }

it('a projectile damages the first target once and is consumed', () => {
  const result = end()
  expect(result.targets.map((t) => t.hp)).toEqual([48, 60, 60])
  expect(result.events.filter((e) => e.target)).toHaveLength(1)
})
it('thin walls stop fast projectiles and player movement', () => {
  const result = end({ obstacles: [{ x: 120, y: 64, width: 1, height: 96, kind: 'terrain' }], inputs: [{ time: 0, dx: 1, dy: 0, fire: true, aimX: 210, aimY: 112 }] }, { speed: 600 })
  expect(result.targets.every((t) => t.hits === 0)).toBe(true)
  expect(result.x).toBeLessThanOrEqual(114)
  expect(result.events.some((e) => e.kind === 'wall')).toBe(true)
})
it('area hit ledgers apply three hits per target, block reduction and invulnerability expiry', () => {
  const targets = structuredClone(DEFAULT_ARENA.targets); targets[2].invincibleMs = 300
  const result = end({ targets, inputs: [{ time: 0, dx: 0, dy: 0, fire: true, aimX: 225, aimY: 115 }] }, { kind: 'area', radius: 60, lifetimeMs: 900, maxHits: 3, intervalMs: 240 })
  expect(result.targets.map((t) => t.hits)).toEqual([3, 3, 3])
  expect(result.targets.map((t) => t.hp)).toEqual([24, 51, 48])
  expect(result.events.filter((e) => e.target === 'C').map((e) => e.damage)).toEqual([0, 0, 12])
})
it('piercing crosses multiple targets; dead targets cannot consume later hits', () => {
  const targets = structuredClone(DEFAULT_ARENA.targets).map((t, i) => ({ ...t, x: 130 + i * 35, y: 112, hp: 10, defense: 'normal' as const }))
  const result = end({ targets }, { pierce: true })
  expect(result.targets.map((t) => t.hp)).toEqual([0, 0, 0])
  expect(result.targets.map((t) => t.hits)).toEqual([1, 1, 1])
})
it('future input does not move or fire before its recorded time', () => {
  const s = skill(), scene = { ...structuredClone(DEFAULT_ARENA), inputs: [{ time: 1000, dx: 1, dy: 0, fire: true, aimX: 210, aimY: 112 }] }
  const replay = simulateArena(s, s.combat, scene, Array(8).fill(100) as number[])
  expect(replay.find((r) => r.time === 1000)).toMatchObject({ x: 50, events: [] })
  expect(replay.at(-1)!.events[0].time).toBe(1000)
  expect(arenaProblems({ ...scene, targets: [scene.targets[0], scene.targets[0]] }).length).toBeGreaterThan(0)
  expect(arenaProblems({ ...scene, obstacles: [{ x: 48, y: 96, width: 16, height: 32, kind: 'terrain' }] })).toContain('시작 위치가 지형 안에 있습니다.')
})

it.each([
  ['bonus', { add: 2, multiply: 1.5 }, 'normal', 17],
  ['clamp', { add: -20, multiply: 1.5 }, 'normal', 0],
  ['bare hands', undefined, 'normal', 10],
  ['block after the bonus', { add: 2, multiply: 1.5 }, 'block', 9],
] as const)('applies item damage to the hit group: %s', (_case, bonus, defense, damage) => {
  const attack: SkillFile = {
    ...newSkill('strike', 'Strike', 'knight', 'attack', 2, 0, 'melee'), version: 2, damage: 4,
    hits: [{ group: 1, damage: 10 }],
    hitboxes: [{ id: 'strike', from: 0, to: 0, group: 1, box: { x: 5, y: -30, width: 25, height: 30 } }],
  }
  const placement = { ...DEFAULT_SCENE, attackerX: 60, targetX: 80 }
  const scene = laneArena(placement, 250)
  Object.assign(scene.targets[0], { defense, blockPercent: 50 })
  const final = simulateArena(attack, attack.combat!, scene, [100, 100], arenaRules('side', placement, null, bonus)).at(-1)!
  expect(final.targets[0]).toMatchObject({ hits: 1, hp: placement.targetHp - damage })
})
