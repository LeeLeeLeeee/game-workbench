import { describe, expect, it } from 'vitest'
import { newSkill, type SkillFile } from '../../src/shared/playAssets'
import { canSweep, sweepCell, sweepHps, sweepJobs, sweepRules, sweepSummary, SWEEP_DISTANCES, type SweepCell } from '../../src/renderer/skills/skillSweep'
import { layoutStage } from '../../src/renderer/gym/effects'
import { atGap } from '../../src/renderer/gym/stagePlacement'

// 물결 3 S5 조건 반복표: 거미 skill-2와 같은 값의 시험용 스킬. 예제 파일은 읽거나 쓰지 않는다.
const DURATIONS = [90, 90, 160, 60, 220, 110, 90, 90]
function spider(version: 1 | 2 = 2): SkillFile {
  const base = newSkill('s', '거미 앞다리', 'test', 'attack', 8, 4, version === 2 ? 'melee' : undefined)
  return { ...base, activeStart: 4, activeEnd: 4, hitFrame: 4, damage: 2, cooldownMs: 900, hitbox: { x: 8, y: -28, width: 40, height: 28 },
    staging: { ...base.staging, hitstop: 90 }, combat: { ...base.combat!, recoveryMs: 180, hitstopTarget: 'both' },
    ...(version === 2 ? { hitboxes: [{ id: 'attack', from: 4, to: 4, group: 1, box: { x: 8, y: -28, width: 40, height: 28 } }] } : {}) }
}
const rules = sweepRules('side', null)
const run = (skill: SkillFile): SweepCell[] => sweepJobs(skill).map((job) => sweepCell(skill, DURATIONS, job.distance, job.hp, rules))

describe('조건 반복표 계산', () => {
  it('runs 13 distances × 3 HP levels, the first level dying in one hit', () => {
    expect(SWEEP_DISTANCES).toEqual([0, 8, 16, 24, 32, 40, 48, 56, 64, 72, 80, 88, 96])
    expect(sweepHps(2)).toEqual([2, 30, 60])
    expect(sweepJobs(spider())).toHaveLength(39)
  })

  it('needs a way of attacking', () => {
    expect(canSweep(spider())).toBe(true)
    expect(canSweep(spider(1))).toBe(false)
  })

  it('hits inside the reach (box front 48 + half the default 24px body), misses beyond, kills at HP 2', () => {
    const cells = run(spider())
    const at = (distance: number, hp: number): SweepCell => cells.find((c) => c.distance === distance && c.hp === hp)!
    expect(at(48, 30)).toMatchObject({ outcome: 'hit', hits: 1, hpAfter: 28 })
    expect(at(56, 30).outcome).toBe('hit')
    expect(at(64, 30)).toMatchObject({ outcome: 'miss', hits: 0, hpAfter: 30, hitAtMs: null })
    expect(at(0, 2).outcome).toBe('kill')
    expect(at(96, 2).outcome).toBe('miss')
    expect(sweepSummary(cells)).toBe('56px까지 맞음 · 64px부터 빗나감')
  })

  it('says when nothing hits', () => {
    const far = { ...spider(), hitboxes: [{ id: 'attack', from: 4, to: 4, group: 1, box: { x: 8, y: -90, width: 4, height: 4 } }] }
    expect(sweepSummary(run(far))).toBe('모든 거리에서 빗나감')
  })
})

describe('거리를 정한 앱 미리보기', () => {
  it('puts the target feet that far from the attacker feet and keeps the attacker path the same for a miss', () => {
    const base = layoutStage({ width: 156, height: 80, box: { x0: 60, y0: 20, x1: 140, y1: 80 }, facesLeft: false }, { width: 80, height: 64, box: { x0: 20, y0: 0, x1: 60, y1: 64 }, facesLeft: false })
    const lay = atGap(base, 64)
    const foot = lay.attacker.path.hit.hit + lay.attacker.width / 2
    expect(lay.target.x + lay.target.width / 2 - foot).toBe(64)
    expect(lay.attacker.path.miss).toEqual(lay.attacker.path.hit)
    expect(lay.width).toBeGreaterThanOrEqual(lay.target.x + lay.target.width)
  })
})
