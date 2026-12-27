import { describe, expect, test } from 'vitest'
import { fighterStats, type CharacterSettings } from '../../src/shared/characterSettings'
import { JUMP_DEFAULTS, jumpRule, type CharacterJump } from '../../src/shared/jump'
import { stageBody, stepStage, type StageFighter, type StageWorld } from '../../src/shared/stageFight'
import { arenaRules } from '../../src/shared/arenaCombat'
import { DEFAULT_SCENE } from '../../src/shared/play/types'
import { JUMP_STARTS, beforeLanding, changeJump, fitting, isStart, jumpPath, landingPath, latePath, msFromHeight, pullPath, topOf } from '../../src/renderer/assets/character/jumpValues'
import { demoOf, type Ease } from '../../src/renderer/assets/character/jumpDemo'
import { dropBelow, floorRuns } from '../../src/renderer/assets/character/jumpLayout'

const TILE = 32
const fighter = (jump?: CharacterJump): StageFighter => {
  const settings: CharacterSettings = { speed: 160, jump }
  return { tag: 'player', settings, stats: fighterStats('player', settings), skills: [], motions: [], rules: arenaRules('side', DEFAULT_SCENE), strides: false, lengths: { land: 0, settle: 0, fell: 0, hit: 0, defeat: 0 } }
}
const PASS = ['..........', '..........', '..........', '..........', '..........', '...===....', '..........', '..........', '##########']
const world = (jump: CharacterJump | undefined, x: number, row: number): StageWorld => {
  const hero = stageBody(fighter(jump), x, 1)
  return { view: 'side', tile: TILE, width: 320, hero, enemy: stageBody(fighter(), 20, 1), awake: false, still: true, ground: { pass: PASS, left: 0, top: -row * TILE } }
}

describe('「뛰어 보기」의 값', () => {
  test('보통을 고르면 높이와 시간을 지우고, 켜 둔 너그러운 점프는 남긴다', () => {
    const set = changeJump({ hp: 3, jump: { lateMs: 100 } }, { cells: 3.75, riseMs: 500 })
    expect(set).toEqual({ hp: 3, jump: { cells: 3.75, riseMs: 500, lateMs: 100 } })
    const usual = changeJump(set, { cells: undefined, riseMs: undefined })
    expect(usual).toEqual({ hp: 3, jump: { lateMs: 100 } })
    expect(changeJump(usual, { lateMs: undefined })).toEqual({ hp: 3 })
    expect(changeJump({}, { cells: JUMP_DEFAULTS.cells, riseMs: JUMP_DEFAULTS.riseMs })).toEqual({})
    expect(JUMP_STARTS.map((start) => isStart(usual.jump, start))).toEqual([false, true, false])
  })

  test('끈 값은 저장할 수 있는 눈금에 맞춘다', () => {
    expect([fitting('cells', 3.4), fitting('cells', 99), fitting('riseMs', 333), fitting('lateMs', 0)]).toEqual([3.5, 10, 330, 10])
  })

  test.each<[string, CharacterJump | undefined]>([['값 없음', undefined], ['가볍게', { cells: 3.75, riseMs: 500 }], ['낙하 한계에 걸림', { cells: 9, riseMs: 300 }]])('%s: 곡선이 무대의 점프와 같다', (_, jump) => {
    const path = jumpPath(jump, TILE, 160), at = world(jump, 60, 8), seen = [[0, 0]]
    at.ground = undefined
    stepStage(at, { dx: 1, jump: true, held: true, skill: null })
    seen.push([at.hero.x - 60, at.hero.y])
    while (!at.hero.floored) { stepStage(at, { dx: 1, jump: false, held: true, skill: null }); seen.push([at.hero.x - 60, at.hero.y]) }
    expect(seen).toHaveLength(path.length)
    path.forEach(([, y], index) => expect(seen[index][1]).toBeCloseTo(y, 6))
    expect(seen.at(-1)?.[0]).toBeLessThanOrEqual((path.at(-1)?.[0] ?? 0) + 0.01)
  })

  test.each([10, 100, 250])('발판을 벗어나 %dms까지 뛰는 그림의 끝이 무대에서 마지막으로 뛰어지는 자리다', (lateMs) => {
    // The ledge ends at 192; the body, half a cell wide, still stands with its feet 8px past it.
    const edge = 192, half = 8
    const press = (after: number): StageWorld['hero'] & { from: number[] } => {
      const at = world({ lateMs }, 150, 5), { hero } = at
      let from = [0, 0]
      for (let ms = 0; ms < 2000 && hero.news?.how !== 'late'; ms++) {
        from = [hero.x, hero.y]
        stepStage(at, { dx: 1, jump: !hero.floored && hero.airMs === after - 1, held: true, skill: null })
      }
      return { ...hero, from }
    }
    const last = press(lateMs), [far, down] = latePath({ lateMs }, TILE, 160).at(-1)!
    expect(last.news).toMatchObject({ kind: 'jump', how: 'late' })
    expect(press(lateMs + 1).news).toMatchObject({ kind: 'miss', how: 'late' })
    expect(Math.abs(last.from[0] - (edge + half + far))).toBeLessThan(0.5)
    expect(Math.abs(last.from[1] - down)).toBeLessThan(0.8)
  })

  test('위 발판에 닿는 첫 순간까지만 그리고 바닥이 없으면 착지를 표시하지 않는다', () => {
    const at = world({ earlyMs: 100 }, 60, 8), ground = at.ground!
    const path = landingPath({ earlyMs: 100 }, TILE, 160, ground, at.hero, 1)!
    const seen = [[0, 0]]
    do {
      stepStage(at, { dx: 1, jump: seen.length === 1, held: true, skill: null })
      seen.push([at.hero.x - 60, at.hero.y])
    } while (!at.hero.floored)
    expect(path).toEqual(seen)
    expect(path.at(-1)?.[1]).toBe(-3 * TILE)
    expect(beforeLanding(path, 100)).toBe(409)
    expect(landingPath(undefined, TILE, 160, { ...ground, pass: ['..........'] }, at.hero, -1)).toBeNull()
  })

  test('높은 발판에 디뎌도 미리 받는 시간은 손잡이를 잡기만 해서는 줄지 않는다', () => {
    const at = world({ earlyMs: 300 }, 60, 8), landing = landingPath({ earlyMs: 300 }, TILE, 160, at.ground!, at.hero, 1)!
    expect(msFromHeight(landing, landing[beforeLanding(landing, 300)][1])).toBeLessThan(300)
    const path = pullPath(jumpPath({ earlyMs: 300 }, TILE, 160), landing)
    expect(msFromHeight(path, path[beforeLanding(path, 300)][1])).toBe(300)
  })

  test('착지 전 시간과 높이는 서로 되돌아온다', () => {
    const path = jumpPath({ cells: 3.25, riseMs: 320 }, TILE, 160)
    expect(msFromHeight(path, path[beforeLanding(path, 90)][1])).toBe(90)
    expect(beforeLanding(path, 5000)).toBe(topOf(path))
    expect(latePath({ lateMs: 100 }, TILE, 160).at(-1)?.[0]).toBeCloseTo(16)
  })

  test.each<[Ease, CharacterJump | undefined, string[]]>([
    ['late', { lateMs: 100 }, ['jump late']], ['late', undefined, ['miss late']], ['late', { lateMs: 20 }, ['jump late']],
    ['early', { earlyMs: 100 }, ['jump floor', 'jump early']], ['early', undefined, ['jump floor', 'miss early']],
    ['low', { lowCells: 1.5 }, ['jump floor', 'jump floor']], ['low', { cells: 10, riseMs: 1000 }, ['jump floor', 'jump floor']],
  ])('「보기」 %s %o', (kind, jump, wanted) => {
    const floors = floorRuns(PASS, TILE)
    const demo = demoOf(kind, kind === 'late' ? jump?.lateMs : jump?.earlyMs, floors, 160, 8)!
    const at = world(jump, demo.at.x, demo.at.y / TILE), heard: string[] = [], tops: number[] = []
    for (let ms = 0; ms < 12000; ms++) {
      const { hero } = at, keys = demo.keys({ floored: hero.floored, airMs: hero.airMs, vy: hero.vy, drop: dropBelow(floors, hero.x, hero.y + demo.at.y, 8) })
      if (keys.done) break
      stepStage(at, { dx: keys.dx, jump: keys.jump, held: keys.held, skill: null })
      if (hero.news && (hero.news.kind === 'jump' || hero.news.ms < 260)) { heard.push(`${hero.news.kind} ${hero.news.how}`); tops.push(0) }
      if (tops.length) tops[tops.length - 1] = Math.max(tops[tops.length - 1], (hero.leftY - hero.y) / TILE)
    }
    expect(heard).toEqual(wanted)
    if (kind === 'low' && jumpRule(jump).lowCells) expect(tops[0]).toBeLessThan(tops[1] - 1)
  })

  test('떨어지는 끝이 없는 방에서는 늦게 뛰는 「보기」가 없다', () => {
    expect(demoOf('late', 100, floorRuns(['....', '####'], TILE), 160, 8)).toBeNull()
  })
})
