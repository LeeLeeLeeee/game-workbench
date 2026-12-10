// Pure helpers of the maker screens (renderer/assets/maker/helpers.ts), against the goblin_sword fixtures.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  checkLabel,
  checkSummary,
  gateName,
  hexToHsv,
  hsvToHex,
  pixelScale,
  stageImages,
  userMessage
} from '../../src/renderer/assets/maker/helpers'
import { parseDecisions, parseManifest, parseStatus } from '../../src/shared/maker/files'
import { mergeJob, type MakeJob } from '../../src/shared/maker/job'
import type { Result } from '../../src/shared/maker/result'
import { STEPS } from '../../src/shared/maker/steps'

const FIXTURE = join(__dirname, 'fixtures', 'maker', 'goblin_sword')

function load<T>(name: string, parse: (v: unknown) => Result<T>): T {
  const r = parse(JSON.parse(readFileSync(join(FIXTURE, name), 'utf8')))
  if (!r.ok) throw new Error(`${name}: ${JSON.stringify(r.problems)}`)
  return r.value
}

const job = (state: string): MakeJob =>
  mergeJob(load('requests/manifest.json', parseManifest), load(`status.${state}.json`, parseStatus), load('decisions.json', parseDecisions), '2026-11-03T08:00:00.000Z')

describe('pixelScale', () => {
  it('enlarges by whole numbers only', () => {
    expect(pixelScale(84, 72, 320)).toBe(3)
    expect(pixelScale(96, 64, 520, 100)).toBe(1)
  })
  it('fits an image bigger than the box', () => {
    expect(pixelScale(1024, 512, 256)).toBe(0.25)
  })
})

describe('hexToHsv / hsvToHex (the palette colour picker)', () => {
  it('reads hue, saturation and value, and writes the same code back', () => {
    expect(hexToHsv('#ff0000')).toEqual([0, 1, 1])
    expect(hexToHsv('#00ff00')).toEqual([120, 1, 1])
    expect(hexToHsv('#808080')).toEqual([0, 0, 128 / 255])
    for (const c of ['#38323e', '#505a35', '#af9d91', '#000000', '#ffffff', '#1e0d0a']) expect(hsvToHex(hexToHsv(c))).toBe(c)
  })
  it('keeps any hue at no saturation or no value (a grey, black)', () => {
    expect(hsvToHex([200, 0, 0.5])).toBe('#808080')
    expect(hsvToHex([45, 1, 0])).toBe('#000000')
  })
})

describe('gateName and checkLabel', () => {
  it('names confirms by the user stage', () => {
    expect(gateName('04-touch')).toBe('픽셀 그림 확정')
    expect(gateName('05-joints')).toBe('관절 확정')
    expect(gateName('06-parts')).toBe('부위 확정')
    expect(gateName('05-item')).toBe('마무리 확정')
    expect(gateName('02-pixel')).toBeNull()
  })
  it('keeps unknown check ids', () => {
    expect(checkLabel('recompose')).toBe('합친 그림 = 기준 그림')
    expect(checkLabel('new_check')).toBe('new_check')
  })
  it('names every check id the fixtures and the agent tools write', () => {
    const tools = join(__dirname, '..', '..', '..', 'tools', 'map')
    const texts = [
      ...readdirSync(FIXTURE).filter((f) => /^status\..+\.json$/.test(f)).map((f) => readFileSync(join(FIXTURE, f), 'utf8')),
      ...readdirSync(tools).filter((f) => f.endsWith('.py')).map((f) => readFileSync(join(tools, f), 'utf8'))
    ]
    const ids = new Set(texts.flatMap((t) => [...t.matchAll(/"id": *"([a-z0-9_]+)"/g)].map((m) => m[1])))
    expect(ids.size).toBeGreaterThanOrEqual(10)
    for (const id of ids) expect(checkLabel(id), id).not.toBe(id)
  })
})

describe('main result messages', () => {
  it('summarizes automatic checks separately from the review opinion', () => {
    expect(checkSummary([])).toBeNull()
    expect(checkSummary([{ id: 'review', ok: false, detail: '더 확인' }])).toBeNull()
    expect(checkSummary([{ id: 'recompose', ok: true, detail: '' }])).toBe('자동 검사 1개 모두 통과')
    expect(checkSummary([
      { id: 'recompose', ok: true, detail: '' },
      { id: 'outlineGaps', ok: false, detail: '04-touch/base.png' },
      { id: 'new_check', ok: false, detail: '' },
      { id: 'review', ok: false, detail: '다시 확인' }
    ])).toBe('자동 검사 3개 중 안 맞음 2 · 주의 0 · 외곽선 빈 곳')
  })

  it('counts outline failures across weapon poses and names the first', () => {
    expect(checkSummary([
      { id: 'held.outlineGaps', ok: false, detail: '' },
      { id: 'raised.outlineClumps', ok: false, detail: '' },
      { id: 'swing_a.outlineGaps', ok: true, detail: '' }
    ], 'item')).toBe('자동 검사 3개 중 안 맞음 2 · 주의 0 · 들기에서 외곽선 빈 곳')
  })

  it('summarizes direction outlines and skips model checks that have not run', () => {
    const skipped = { id: 'directionLook', ok: true, severity: 'warning', detail: '다른 모델 검사 안 함' } as const
    expect(checkSummary([skipped])).toBeNull()
    expect(checkSummary([
      { id: 'n.outline2px', ok: false, detail: '' },
      { id: 's.outlineGaps', ok: false, detail: '' },
      skipped,
    ])).toBe('자동 검사 2개 중 안 맞음 2 · 주의 0 · 위 · 뒷모습에서 2px 외곽선')
    expect(checkSummary([
      { id: 'ne.outlineClumps', ok: true, severity: 'warning', detail: '' },
      skipped,
    ])).toBe('자동 검사 1개 중 안 맞음 0 · 주의 1 · 오른쪽 위 · 뒷모습에서 외곽선 뭉침')
  })

  it('uses user stages and hides protocol paths in relayed messages', () => {
    const shown = userMessage('04-touch/base.png: 04 손질 확인. 01을 다시 합니다. 06-parts')
    expect(shown).toBe('결과 파일: 픽셀 그림 확인. 디자인을 다시 합니다. 부위')
    expect(shown).not.toMatch(/\b0[1-5]\b|\.png|\.json/)
  })

  it('names bare stage numbers using that character’s manifest', () => {
    expect(userMessage('05에서 맞춤', job('gate2').steps)).toBe('관절에서 맞춤')
    expect(userMessage('05에서 맞춤, 06에서 나눔', STEPS)).toBe('관절에서 맞춤, 부위에서 나눔')
  })
})

describe('result images', () => {
  it('puts the step before beside 04', () => {
    const shown = stageImages(job('gate1').steps, '04-touch')
    expect(shown.map((s) => [s.file, s.own])).toEqual([
      ['03-clean/clean.png', false],
      ['04-touch/base.png', true]
    ])
    expect(shown[0].label).toBe('03 자동 정리 · 정리한 그림')
  })
  it('has nothing to compare before a step made an image', () => {
    expect(stageImages(job('gate1').steps, '05-joints')).toEqual([])
  })
})
