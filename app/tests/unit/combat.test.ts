import { describe, expect, it } from 'vitest'
import { DEFAULT_COMBAT, DEFAULT_SCENE, combatSample, simulateCombat } from '../../src/shared/combat'
import { newSkill, parseSkill } from '../../src/shared/playAssets'

const skill = { ...newSkill('dash', '돌진', 'knight', 'attack', 8, 2), activeStart: 1, activeEnd: 3, hitFrame: 2,
  hitbox: { x: 4, y: -30, width: 28, height: 28 }, damage: 10, cooldownMs: 1200,
  combat: { ...DEFAULT_COMBAT, dashDistance: 60 }, staging: { hitstop: 70, flash: 90, knockback: 40, shake: 2, shakeMs: 160, screenFlash: 0, soundOffset: 0, volume: 60 } }
const durations = Array(8).fill(100) as number[]

describe('single-cast combat', () => {
  it('hits once inside the active range and misses outside it', () => {
    const hit = simulateCombat(skill, DEFAULT_SCENE, durations)
    expect(hit.hitAt).not.toBeNull()
    expect(hit.samples.at(-1)?.hp).toBe(20)
    const miss = simulateCombat(skill, { ...DEFAULT_SCENE, targetX: 240 }, durations)
    expect(miss.hitAt).toBeNull()
    expect(miss.samples.at(-1)?.targetX).toBe(240)
    expect(miss.samples.at(-1)?.hp).toBe(30)
  })
  it('cannot hit after the active frames, even if the dash arrives later', () => {
    expect(simulateCombat({ ...skill, activeEnd: 1, hitFrame: 1, combat: { ...DEFAULT_COMBAT, dashMs: 1000, dashDistance: 120 } }, DEFAULT_SCENE, durations).hitAt).toBeNull()
  })
  it('stops knockback at a wall and at a registered prop collider', () => {
    const wall = simulateCombat(skill, { ...DEFAULT_SCENE, wallX: 170 }, durations)
    expect(wall.wallAt).not.toBeNull()
    expect(wall.samples.at(-1)?.targetX).toBe(158)
    const prop = simulateCombat(skill, DEFAULT_SCENE, durations, { x: 175, y: 143, width: 10, height: 5 })
    expect(prop.wallAt).not.toBeNull()
    expect(prop.samples.at(-1)?.targetX).toBe(163)
  })
  it('resistance changes distance, stun blocks actions, and death never returns to idle', () => {
    const resisted = simulateCombat(skill, { ...DEFAULT_SCENE, resistance: 100 }, durations)
    expect(resisted.samples.at(-1)?.targetX).toBe(150)
    const hit = simulateCombat(skill, DEFAULT_SCENE, durations)
    expect(combatSample(hit, hit.hitAt! + 100).targetCanAct).toBe(false)
    expect(hit.samples.at(-1)?.targetCanAct).toBe(true)
    const dead = simulateCombat(skill, { ...DEFAULT_SCENE, targetHp: 5 }, durations)
    expect(dead.samples.at(-1)?.targetState).toBe('dead')
    expect(dead.samples.at(-1)?.targetCanAct).toBe(false)
  })
  it('pauses only the selected actor clock and stores optional settings without changing legacy files', () => {
    const replay = simulateCombat({ ...skill, combat: { ...skill.combat, hitstopTarget: 'target' } }, DEFAULT_SCENE, durations)
    const first = combatSample(replay, replay.hitAt! + 8)
    const next = combatSample(replay, replay.hitAt! + 48)
    expect(next.attackerTime).toBeGreaterThan(first.attackerTime)
    expect(next.targetTime).toBe(first.targetTime)
    const noStun = simulateCombat({ ...skill, combat: { ...skill.combat, stunMs: 0, hitstopTarget: 'target' } }, DEFAULT_SCENE, durations)
    expect(combatSample(noStun, noStun.hitAt! + 32).targetCanAct).toBe(false)
    expect(combatSample(noStun, noStun.hitAt! + 96).targetCanAct).toBe(true)
    const parsed = parseSkill(skill)
    expect(parsed.ok && parsed.value.combat).toEqual(skill.combat)
    expect(parseSkill({ ...skill, combat: { ...skill.combat, dashMs: -1 } }).ok).toBe(false)
    const legacy = { ...skill }; delete (legacy as { combat?: unknown }).combat
    const old = parseSkill(legacy)
    expect(old.ok && old.value.combat).toBeUndefined()
  })
})
