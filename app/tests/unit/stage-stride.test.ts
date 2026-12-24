import { describe, expect, it } from 'vitest'
import { fighterStats, type FighterTag } from '../../src/shared/characterSettings'
import { DEFAULT_SCENE } from '../../src/shared/play/types'
import { arenaRules } from '../../src/shared/arenaCombat'
import { stageBody, stepStage, type StageFighter, type StageInput, type StageWorld } from '../../src/shared/stageFight'
import { pictureOf, type Picture, type StatePictures } from '../../src/renderer/assets/character/stagePicture'
import { noTreads, solesOf, tread, type Treads } from '../../src/renderer/assets/character/footprints'
import { runningWay, type Running } from '../../src/renderer/assets/character/running'
import type { Art, CharacterArt } from '../../src/renderer/assets/character/characterArt'
import type { MotionView } from '../../src/shared/types'

// W201: the stage picks its cuts as the game does (stride.gd). The feet are the hunter's run: one foot over two cuts, then the air.

const art = (name: string, ms: number[], extra: Partial<MotionView> = {}, soles: Art['soles'] = []): Art =>
  ({ motion: { name, sheet: { frameWidth: 128, frameHeight: 96, frameCount: ms.length }, ...extra }, ms, soles, feet: 94 }) as unknown as Art
const RUN_MS = [100, 80, 100, 100, 80, 100]
const RUN_SOLES: Art['soles'] = [[[77, 95]], [[62, 80]], [], [[77, 95]], [[62, 80]], []]
const run = (strides?: number[]): Art => art('뛰기', RUN_MS, { strides }, RUN_SOLES)
const jump = art('점프', [100, 80, 140, 100, 130], { grounded: [true, false, false, false, true] })
const idle = art('대기', [400, 400])

function stage(move: Art, scale = 1, tag: FighterTag = 'player', speed = 160) {
  const pictures: StatePictures = { idle, move, jump, land: null, hit: null, defeat: null }
  const fighter = (who: FighterTag): StageFighter => ({ tag: who, settings: { speed }, stats: fighterStats(who, { speed }), skills: [], motions: [], rules: arenaRules('side', DEFAULT_SCENE),
    strides: move.motion.strides !== undefined, lengths: { land: 0, settle: 130, hit: 0, defeat: 0 } })
  const at: StageWorld = { view: 'side', tile: 32, width: 960, hero: stageBody(fighter('player'), 200, 1), enemy: stageBody(fighter('enemy'), 700, -1), awake: false, still: true }
  const mine = tag === 'player' ? at.hero : at.enemy
  const treads: Treads = noTreads(), clock = { name: '', since: 0 }
  let now = 0
  const step = (ms: number, input: Partial<StageInput> = {}): Picture[] => Array.from({ length: ms }, (_, i) => {
    stepStage(at, { dx: 0, jump: false, skill: null, ...input, ...(i > 0 && { jump: false }) })
    now++
    const shown = pictureOf(mine, { scale, base: idle } as CharacterArt, pictures, now, clock, true)
    tread(treads, mine, shown, scale, now)
    return shown
  })
  return { at, treads, step }
}
const cuts = (shown: Picture[]): string[] => shown.map(({ art, frame }) => `${art.motion.name}${frame + 1}`).filter((cut, i, all) => cut !== all[i - 1])

describe('컷을 간 거리로 넘긴다', () => {
  it.each([1, 2])('배율 %i에서 디딘 발이 제자리에 있다', (scale) => {
    const { treads, step } = stage(run([15, 15, 15, 15, 15, 15]), scale)
    expect(cuts(step(700 * scale, { dx: 1 })).slice(0, 7)).toEqual(['뛰기1', '뛰기2', '뛰기3', '뛰기4', '뛰기5', '뛰기6', '뛰기1'])
    expect(treads.prints.length).toBeGreaterThan(2)
    for (const { slip } of treads.prints) expect(Math.abs(slip)).toBeLessThan(0.5)
  })
  it('거리 값이 없으면 전처럼 시간으로 넘기고, 밀린 거리를 적는다', () => {
    const { at, treads, step } = stage(run(), 1, 'player', 80)
    step(400, { dx: 1 })
    expect(at.hero.x).toBeCloseTo(232, 6)
    expect(treads.prints[0].slip).toBeCloseTo(-7, 0)
  })
  it('출발은 0.08초, 멈춤은 0.06초이고 멈추면 대기, 다시 가면 c1이다', () => {
    const { at, step } = stage(run([15, 15, 15, 15, 15, 15]))
    step(79, { dx: 1 })
    expect(at.hero.vx).toBeLessThan(160)
    step(221, { dx: 1 })
    expect(at.hero.vx).toBe(160)
    expect(cuts(step(59)).at(-1)).toMatch(/^뛰기/)
    expect(cuts(step(2)).at(-1)).toMatch(/^대기/)
    expect(cuts(step(20, { dx: 1 }))).toEqual(['뛰기1'])
  })
  it('돌아서면 c1부터, 벽에 막히면 0.1초 뒤 대기다', () => {
    const { at, step } = stage(run([15, 15, 15, 15, 15, 15]))
    step(500, { dx: 1 })
    expect(cuts(step(100, { dx: -1 }))).toEqual(['뛰기1'])
    at.hero.x = 13
    step(20, { dx: -1 })
    expect(cuts(step(200, { dx: -1 })).at(-1)).toMatch(/^대기/)
    expect(cuts(step(20, { dx: 1 }))).toEqual(['뛰기1'])
  })
  it('점프는 오르내리는 속도로 넘기고, 선 채로 내려오면 착지 컷을 잠깐 보인다', () => {
    const { step } = stage(run([15, 15, 15, 15, 15, 15]))
    const stood = cuts([...step(1, { jump: true }), ...step(1000)])
    expect(stood.slice(0, 4)).toEqual(['점프2', '점프3', '점프4', '점프5'])
    expect(stood[4]).toMatch(/^대기/)
    expect(cuts([...step(1, { jump: true, dx: 1 }), ...step(900, { dx: 1 })]).slice(0, 5)).toEqual(['점프2', '점프3', '점프4', '뛰기1', '뛰기2'])
  })
  it('적은 가속 없이 걷고, 달려 보기에서 제 속도로 오간다', () => {
    const { at, treads, step } = stage(run([15, 15, 15, 15, 15, 15]), 1, 'enemy', 60)
    at.pace = -1
    step(1000)
    expect(at.enemy.x).toBeCloseTo(640, 6)
    expect(treads.prints.length).toBeGreaterThan(0)
    for (const { slip } of treads.prints) expect(Math.abs(slip)).toBeLessThan(0.5)
  })
})

it('달려 보기는 끝에서 0.5초 쉬고 돌아선다', () => {
  const run: Running = { dir: 1, restMs: 0 }
  expect(runningWay(run, 50, 10, 100)).toBe(1)
  const rest = Array.from({ length: 501 }, () => runningWay(run, 100, 10, 100))
  expect(rest.every((way) => way === 0)).toBe(true)
  expect(runningWay(run, 100, 10, 100)).toBe(-1)
})

it('발은 바닥 줄부터 세 줄에서 찾는다', () => {
  const data = new Uint8ClampedArray(12 * 5 * 4), paint = (x: number, y: number): void => { data[(y * 12 + x) * 4 + 3] = 255 }
  for (const x of [1, 2, 3, 8, 9]) paint(x, 3)
  paint(4, 2)
  paint(11, 0)
  paint(6, 3)
  expect(solesOf(data, 12, { frameWidth: 6, frameCount: 2 }, 3)).toEqual([[[1, 5]], [[2, 4]]])
})
