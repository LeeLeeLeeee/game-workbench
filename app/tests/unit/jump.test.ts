import { describe, expect, it } from 'vitest'
import { arenaRules } from '../../src/shared/arenaCombat'
import { fighterStats, readCharacterSettings, withCharacterSettings, type FighterTag } from '../../src/shared/characterSettings'
import { EASY_JUMP, askJump, fallStep, jumpRule, leapOf, letGo, readJump, type CharacterJump, type JumpNews, type JumpState } from '../../src/shared/jump'
import { DEFAULT_SCENE } from '../../src/shared/play/types'
import { stageBody, stepStage, type StageFighter, type StageInput, type StageWorld } from '../../src/shared/stageFight'
import cases from '../fixtures/jump-cases.json'
import before from '../fixtures/stage-before.json'
import { stageRuns, trace } from '../fixtures/stage-before'

// The same questions and answers are read by tests/godot/jump.test.ts.
const TILE = 32
const isDown = (spans: number[][], frame: number, fps: number): boolean =>
  spans.some(([from, to]) => frame >= Math.round(from * fps / 1000) && frame < Math.round(to * fps / 1000))

function world(jump: CharacterJump | undefined, speed = 160): StageWorld {
  const fighter = (tag: FighterTag): StageFighter => ({ tag, settings: { speed, jump }, stats: fighterStats(tag, { speed }), skills: [], motions: [],
    rules: arenaRules('side', DEFAULT_SCENE), strides: false, lengths: { land: 0, settle: 0, fell: 0, hit: 0, defeat: 0 } })
  return { view: 'side', tile: TILE, width: 960, hero: stageBody(fighter('player'), 200, 1), enemy: stageBody(fighter('enemy'), 900, -1), awake: false, still: true }
}

describe('점프 규칙', () => {
  it.each(cases.jumps.map((one) => [`${one.name} · ${one.fps}fps`, one] as const))('%s', (_, one) => {
    const { fps, space, answer } = one, gone = 'gone' in one && one.gone !== undefined ? Math.round(one.gone * fps / 1000) : Infinity
    const rule = jumpRule(one.jump), ms = 1000 / fps, state: JumpState = { jumped: false, airMs: 0, askedMs: Infinity }
    const jumps: number[] = []
    let y = 0, vy = 0, top = 0, was = false
    for (let frame = 0; frame < Math.floor(fps * 1.6); frame++) {
      const down = isDown(space, frame, fps), onFloor = frame < gone && y > -0.01
      if (askJump(state, rule, onFloor, down && !was, ms)?.kind === 'jump') { vy = -leapOf(rule, TILE); y = 0; jumps.push(frame) }
      was = down
      if (onFloor && !state.jumped) continue
      if (state.jumped && !down) vy = letGo(rule, TILE, vy, -y)
      const step = fallStep(rule, TILE, vy, ms)
      vy = step.vy
      y += step.dy
      if (frame < gone && y >= 0) y = vy = 0
      // A jump after the floor went starts lower down; only when it leaves is compared.
      if (gone === Infinity) top = Math.min(top, y)
    }
    expect(jumps).toEqual(answer.jumps)
    if (gone === Infinity) expect(-top / TILE).toBeCloseTo(answer.top, 2)
  })
})

describe('앱의 무대', () => {
  it.each(stageRuns.map((one) => [one.name, one] as const))('점프 값이 없으면 전과 똑같다: %s', (_, one) => {
    expect(trace(one, stageBody, stepStage)).toEqual(new Map(Object.entries(before)).get(one.name))
  })

  const rooms = cases.rooms.filter(({ fps }) => fps === 1000)
  it.each(rooms.map((one) => [one.name, one] as const))('게임과 같은 자리를 지난다: %s', (_, one) => {
    const at = world(one.jump), { hero } = at, [x, y] = one.from
    at.ground = { pass: cases.pass, left: 0, top: -y }
    hero.x = hero.home = x
    let was = false
    const seen: number[][] = []
    for (let ms = 0; ms < one.ms; ms++) {
      const held = isDown(one.space, ms, 1000)
      stepStage(at, { dx: Number(isDown(one.right, ms, 1000)) - Number(isDown(one.left, ms, 1000)), jump: held && !was, held, skill: null })
      was = held
      if ((ms + 1) % 50 === 0) seen.push([hero.x, hero.y + y])
    }
    expect(seen).toHaveLength(one.answer.length)
    seen.forEach(([left, top], i) => {
      expect(Math.abs(left - one.answer[i][0]), `x ${i * 50 + 50}ms`).toBeLessThan(1)
      expect(Math.abs(top - one.answer[i][1]), `y ${i * 50 + 50}ms`).toBeLessThan(1)
    })
  })

  const run = (at: StageWorld, ms: number, input: Partial<StageInput>): JumpNews[] => Array.from({ length: ms }, (_, i) => {
    stepStage(at, { dx: 0, jump: false, skill: null, ...input, ...(i > 0 && { jump: false }) })
    return at.hero.news
  }).flatMap((news) => news ? [news] : [])

  it('발판을 벗어난 뒤와 착지 전의 누름을 알린다', () => {
    const at = world(EASY_JUMP)
    at.ground = { pass: ['........', '........', '###.....', '........', '........', '........', '########'], left: 0, top: -64 }
    Object.assign(at.hero, { x: 80, home: 80 })
    run(at, 400, { dx: 1 })
    expect([at.hero.floored, at.hero.jumped]).toEqual([false, false])
    expect(run(at, 1, { jump: true })).toMatchObject([{ kind: 'miss', how: 'late' }])
    const landed = run(at, 1000, {})
    expect(landed).toMatchObject([{ kind: 'miss', how: 'early' }])
    expect(landed[0].ms).toBeGreaterThan(100)
    expect(at.hero.floored).toBe(true)
    expect(at.hero.y).toBe(128)
    expect(run(at, 1, { jump: true })).toEqual([{ kind: 'jump', how: 'floor', ms: 0 }])
  })

  it('방 밖으로 떨어지거나 위험 칸에 닿으면 처음 자리로 돌아간다', () => {
    const at = world(undefined)
    at.ground = { pass: ['......', '......', '###..#', '...!..'], left: 0, top: -64 }
    Object.assign(at.hero, { x: 40, home: 40 })
    run(at, 600, { dx: 1 })
    let back = false
    for (let i = 0; i < 600; i++) { run(at, 1, {}); back ||= at.hero.x === 40 && at.hero.y === 0 }
    expect(back).toBe(true)
  })

  it('쓰러지기 직전에 누른 점프는 일어난 뒤에 뛰지 않는다', () => {
    const at = world({ earlyMs: 300 })
    run(at, 700, { jump: true })
    run(at, 1, { jump: true })
    at.hero.hp = 0
    at.hero.event = { kind: 'defeat', ms: 0 }
    expect(run(at, 4000, {}).filter(({ kind }) => kind === 'jump')).toEqual([])
  })
})

describe('저장', () => {
  it('틀린 값만 빼고 알린다', () => {
    const problems: string[] = []
    expect(readCharacterSettings({ jump: { cells: 3.75, riseMs: 505, lateMs: 100, earlyMs: 0, lowCells: '1.5' } }, problems)).toEqual({ jump: { cells: 3.75, lateMs: 100 } })
    expect(problems).toHaveLength(3)
    expect(readJump({})).toBeUndefined()
  })
  it('남은 값이 없으면 jump도 지운다', () => {
    const saved = withCharacterSettings(undefined, 'hunter', { speed: 160, jump: EASY_JUMP })
    expect(saved).toEqual({ version: 1, characters: { hunter: { speed: 160, jump: { lateMs: 100, earlyMs: 100, lowCells: 1.5 } } } })
    expect(withCharacterSettings(saved, 'hunter', { speed: 160, jump: {} })).toEqual({ version: 1, characters: { hunter: { speed: 160 } } })
  })
})
