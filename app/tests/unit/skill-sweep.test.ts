import { describe, expect, it } from 'vitest'
import { newSkill, type SkillFile } from '../../src/shared/playAssets'
import { canSweep, firstHitFrame, radiusPreview, sweepCell, sweepHps, sweepJobs, sweepRules, sweepSummary, SWEEP_DISTANCES, type SweepCell } from '../../src/renderer/skills/skillSweep'
import { STATUS_SAMPLES, type SkillStatus } from '../../src/shared/status/status'
import { layoutStage } from '../../src/renderer/gym/effects'
import { atGap, placeRadius } from '../../src/renderer/gym/stagePlacement'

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

  it('counts what a status takes after the hit, until it is over', () => {
    const fire = { ...STATUS_SAMPLES.fire, ms: 6000, damagePerSecond: 5 }
    const at = (hp: number, status?: SkillStatus) => sweepCell(spider(), DURATIONS, 48, hp, sweepRules('side', null, status))
    expect(at(60, fire)).toMatchObject({ outcome: 'hit', hits: 1, hpAfter: 28 })
    expect(at(30, fire)).toMatchObject({ outcome: 'kill', hits: 1, hpAfter: 0 })
    expect(at(30)).toMatchObject({ outcome: 'hit', hpAfter: 28 })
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

  it('leads with the actual hit interval when a distant area misses nearby targets', () => {
    const base = newSkill('area', '장판', 'test', 'attack', 8, 4, 'area')
    const area: SkillFile = { ...base, combat: { ...base.combat!, delivery: { ...base.combat!.delivery!, radius: 32 } } }
    expect(sweepSummary(run(area))).toBe('80~96px에서 맞음 · 0~72px는 빗나감')
  })

  it('reports separate intervals and single tested distances when hits are interrupted', () => {
    const cells = SWEEP_DISTANCES.map((distance): SweepCell => ({
      distance, hp: 60, outcome: [0, 8, 24].includes(distance) ? 'hit' : 'miss', hits: 0, hpAfter: 60, hitAtMs: null
    }))
    expect(sweepSummary(cells)).toBe('0~8px, 24px에서 맞음 · 16px, 32~96px는 빗나감')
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

describe('반경 미리보기', () => {
  const target = { name: 'idle', fps: 10, sheet: { frameCount: 1 } }

  it('uses the lane aim for a stationary area and the selected gap when provided', () => {
    const area = newSkill('area', '장판', 'test', 'attack', 8, 4, 'area')
    expect(radiusPreview(area, DURATIONS, null, 'side', target, undefined)).toMatchObject({
      distance: 120, hit: true, circle: { x: 120, y: 0, radius: 6 }
    })
    expect(radiusPreview(area, DURATIONS, 96, 'side', target, undefined)).toMatchObject({
      distance: 96, hit: false, circle: { x: 120, y: 0, radius: 6 }
    })
  })

  it('uses the anchored circle and the same turned hurt box as the H1 judgement', () => {
    const base = newSkill('area', '장판', 'test', 'attack', 8, 4, 'area')
    const area: SkillFile = { ...base, combat: { ...base.combat!, delivery: { ...base.combat!.delivery!, radius: 8, origin: 'ground' } },
      anchors: { ground: [{ frame: 0, x: 40, y: 20 }] } }
    const hurtboxes = [{ id: 'body', from: 0, to: 0, box: { x: -4, y: -24, width: 8, height: 8 } }]
    for (const view of ['top', 'side'] as const) {
      const actual = radiusPreview(area, DURATIONS, 40, view, target, hurtboxes)
      expect(actual).toMatchObject({ hit: view === 'top', circle: { x: 40, y: 20, radius: 8 } })
      expect(actual?.hit).toBe(firstHitFrame(area, DURATIONS, 40, view, target, hurtboxes) !== null)
    }
  })

  it('keeps the non-piercing projectile circle at the first hit after it disappears from the replay', () => {
    const bolt = newSkill('bolt', '투사체', 'test', 'attack', 8, 4, 'projectile')
    const run = radiusPreview(bolt, DURATIONS, 64, 'top', target, undefined)
    expect(run).toMatchObject({ distance: 64, hit: true, circle: { kind: 'circle', y: 0, radius: 6 } })
    expect(run?.circle?.x).toBeGreaterThan(0)
    expect(run?.circle?.x).toBeLessThan(64)
    expect(radiusPreview(spider(), DURATIONS, null, 'top', target, undefined)).toBeNull()
  })

  it('places a contact effect on the hurt box edge and keeps the radius on the area center', () => {
    const base = newSkill('area', '장판', 'test', 'attack', 8, 4, 'area')
    const area: SkillFile = { ...base, combat: { ...base.combat!, delivery: { ...base.combat!.delivery!, radius: 48 } } }
    const preview = radiusPreview(area, DURATIONS, 80, 'side', target, undefined)
    expect(preview).toMatchObject({ hit: true, circle: { x: 120, y: 0, radius: 48 }, contact: { x: 92, y: 0 } })
    const actor = { width: 16, height: 12, box: null, facesLeft: false }
    const { layout, circle } = placeRadius(layoutStage(actor, actor), 80, preview!.circle, preview!.contact)
    const foot = layout.attacker.path.hit.hit + layout.attacker.width / 2
    expect(layout.contact).toEqual({ x: foot + 92, y: layout.floor })
    expect(circle).toMatchObject({ x: foot + 120, y: layout.floor })
  })

  it('fits the full radius and keeps the target and circle on the same feet coordinates', () => {
    const actor = { width: 16, height: 12, box: null, facesLeft: false }
    const { layout, circle } = placeRadius(layoutStage(actor, actor), 16, { kind: 'circle', x: -8, y: 8, radius: 120 }, null)
    expect(circle).not.toBeNull()
    if (!circle) throw new Error('expected a radius circle')
    const foot = layout.attacker.path.hit.hit + layout.attacker.width / 2
    expect(circle.x - foot).toBe(-8)
    expect(circle.y - layout.floor).toBe(8)
    expect(layout.target.x + layout.target.width / 2 - foot).toBe(16)
    expect(circle.x - circle.radius).toBeGreaterThan(0)
    expect(circle.y - circle.radius).toBeGreaterThan(0)
    expect(circle.x + circle.radius).toBeLessThan(layout.width)
    expect(circle.y + circle.radius).toBeLessThan(layout.height)
  })
})
