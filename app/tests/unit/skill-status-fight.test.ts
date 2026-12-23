import { describe, expect, it } from 'vitest'
import { clockPast, runFight, standing, timeOfClock } from '../../src/renderer/skills/stage/skillFight'
import { arenaRules } from '../../src/shared/arenaCombat'
import { DEFAULT_SCENE } from '../../src/shared/combat'
import { newSkill } from '../../src/shared/playAssets'
import type { PreviewResult } from '../../src/shared/skillFeedback'
import { STATUS_END_MS, STATUS_SAMPLES, type SkillStatus } from '../../src/shared/status/status'

const skill = newSkill('slash', '베기', 'hero', '베기', 4, 1, 'melee'), rules = arenaRules('side', DEFAULT_SCENE, null)
const fight = (status: SkillStatus | null, result: PreviewResult = 'hit') =>
  runFight({ skill, durations: [100, 100, 100, 100], view: 'side', rules, gap: standing(skill, result, rules, false), result, enemy: false, pointer: null, status })

describe('the stage with a status', () => {
  it('plays on until it is gone, and what it takes does not kill', () => {
    const { states, events, outcome } = fight({ ...STATUS_SAMPLES.fire, ms: 6000, damagePerSecond: 50 })
    const end = events.find(({ kind }) => kind === 'status-end')!
    expect(outcome).toBe('hit')
    expect(events.filter(({ kind }) => kind === 'status-damage')).toHaveLength(6)
    expect(states[states.length - 1].time).toBeGreaterThanOrEqual(end.time + STATUS_END_MS - 2)
  })
  it('leaves nothing when blocked or missed', () => {
    for (const result of ['block', 'miss'] as const) expect(fight(STATUS_SAMPLES.ice, result).events.some(({ kind }) => kind === 'status')).toBe(false)
  })
  it('reads the time after the cast from its clock and back', () => {
    const long = fight(STATUS_SAMPLES.ice), last = long.states[long.states.length - 1]
    expect(timeOfClock(long, clockPast(long, last, 0))).toBe(last.time)
  })
})
