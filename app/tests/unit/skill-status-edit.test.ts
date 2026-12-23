import { describe, expect, it } from 'vitest'
import { newSkill } from '../../src/shared/playAssets'
import * as made from '../../src/shared/skillStatus'
import { STATUS_SAMPLES, type SkillStatus } from '../../src/shared/status/status'

const slash = () => newSkill('slash', '베기', 'hero', '베기', 4, 2, 'melee')
const burning = made.putSample(slash(), 'fire').skill

describe('what a hit leaves', () => {
  it('puts on a copy of the sample, and takes it off without a trace', () => {
    const longer = made.editStatus(burning, {}, (now) => made.setMs(now, 4120))
    expect((longer.skill.combat?.status as SkillStatus).ms).toBe(4100)
    expect(STATUS_SAMPLES.fire.ms).toBe(3000)
    expect(made.dropStatus(burning).skill).toEqual(slash())
  })
  it('changes a named one for every skill, and keeps its name', () => {
    const shared = made.nameStatus(burning, {}, ' 센 불 ')
    expect(shared.skill.combat?.status).toBe('status-1')
    const named = shared.statuses as made.NamedStatuses
    const harder = made.editStatus(shared.skill, named, (now) => made.setDot(now, 5))
    expect(harder.skill).toBe(shared.skill)
    expect(harder.statuses['status-1']).toMatchObject({ name: '센 불', damagePerSecond: 5 })
    expect(made.unshareStatus(shared.skill, named)).toEqual({ skill: burning, statuses: {} })
    expect(made.nameStatus(burning, named, '약한 불').skill.combat?.status).toBe('status-2')
  })
  it('keeps values within what the game reads', () => {
    const own = STATUS_SAMPLES.ice
    expect([made.setMs(own, 90).ms, made.setMs(own, 99999).ms, made.setCover(own, 3).cover, made.setDot(own, -4).damagePerSecond]).toEqual([500, 6000, 10, 0])
    expect(made.nextMove(made.nextMove(made.nextMove(own))).move).toBe('stop')
  })
  it('reads the folded end of the axis back to the same time', () => {
    const x = (clock: number): number => 92 + clock, back = (at: number): number => at - 92, fold = { clock: 800, x: 892, scale: 0.02 }
    for (const clock of [0, 799, 800, 801, 5200]) expect(made.foldClock(fold, made.foldX(fold, clock, x), back)).toBeCloseTo(clock)
    expect(made.foldX(null, 5200, x)).toBe(5292)
  })
})
