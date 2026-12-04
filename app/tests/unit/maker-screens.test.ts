// Pure helpers of the maker screens (renderer/assets/maker/helpers.ts), against the goblin_sword fixtures.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  baseImage,
  checkLabel,
  checkSummary,
  gateName,
  hexToHsv,
  hsvToHex,
  jointFinding,
  withRo,
  partLabel,
  pixelScale,
  splitOutputs,
  stageImages,
  userMessage
} from '../../src/renderer/assets/maker/helpers'
import { parseDecisions, parseManifest, parseStatus } from '../../src/shared/maker/files'
import { mergeJob, type MakeJob } from '../../src/shared/maker/job'
import type { Result } from '../../src/shared/maker/result'
import { partNames, projectSide } from '../../src/shared/maker/projection'
import { TEMPLATE_IDS, generateSkeleton } from '../../src/shared/maker/templates'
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

describe('partLabel', () => {
  it.each([
    ['body', '몸'], ['ear_far', '먼 귀'], ['wing_near_arm', '가까운 날개 팔'],
    ['wing_far_f1', '먼 날개 손가락 1'], ['wing_near_f2', '가까운 날개 손가락 2'],
    ['wing_far_claw', 'wing far claw'], ['antenna_near_2', 'antenna near 2'],
    ['arm_far_up_1', '먼 위팔 1'], ['head_2_1', '머리 2 1'], ['leg1_far_up', '먼 1번 다리 위']
  ])('%s displays as %s', (name, label) => expect(partLabel(name)).toBe(label))

  it('names every part of every template in Korean', () => {
    for (const id of TEMPLATE_IDS) {
      for (const name of partNames(projectSide(generateSkeleton(id)))) expect(partLabel(name), name).not.toBe(name)
    }
  })
  it('says which side', () => {
    expect(partLabel('arm_far_up')).toBe('먼 위팔')
    expect(partLabel('foot_near')).toBe('가까운 발')
    expect(partLabel('hl_far_meta')).toBe('먼 뒷다리 발목')
    expect(partLabel('tail_2')).toBe('꼬리 2')
    expect(partLabel('shoulder_far')).toBe('먼 어깨')
    expect(partLabel('hip_near')).toBe('가까운 엉덩이')
    expect(partLabel('wrist_far')).toBe('먼 손목')
    expect(partLabel('ankle_near')).toBe('가까운 발목')
    expect(partLabel('hand_far')).toBe('먼 손')
    expect(partLabel('hock_near')).toBe('가까운 뒷발목')
    expect(partLabel('cape')).toBe('cape')
  })
})

describe('part review presentation', () => {
  it('puts 로 or 으로 after a part name', () => {
    expect(['머리', '몸통', '발', '꼬리 1', 'cape'].map(withRo)).toEqual(['머리로', '몸통으로', '발로', '꼬리 1(으)로', 'cape(으)로'])
  })

  it('describes pixel counts without inventing a gap width or disconnection', () => {
    expect(jointFinding({ gap: 2, detached: 0 })).toBe('회전 후 관절 주변에서 비게 된 픽셀 최대 2개')
    expect(jointFinding({ gap: 0, detached: 3 })).toBe('연결된 부위에서 떨어진 픽셀 최대 3개')
    expect(jointFinding({ gap: 2, detached: 3 })).toContain('2개 · 연결된 부위에서 떨어진 픽셀 최대 3개')
    expect(jointFinding({ gap: 0, detached: 0 })).toBe('회전 방향과 부위의 연결 상태를 그림으로 확인하세요.')
    expect(checkLabel('stand')).toBe('기본 자세로 돌려 보는 점검')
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
    const tools = join(__dirname, '..', '..', '..', 'tools', 'make')
    const texts = [
      ...readdirSync(FIXTURE).filter((f) => /^status\..+\.json$/.test(f)).map((f) => readFileSync(join(FIXTURE, f), 'utf8')),
      ...readdirSync(tools).filter((f) => f.endsWith('.py')).map((f) => readFileSync(join(tools, f), 'utf8'))
    ]
    const ids = new Set(texts.flatMap((t) => [...t.matchAll(/"id": *"([a-z0-9_]+)"/g)].map((m) => m[1])))
    expect(ids.size).toBeGreaterThan(10)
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
  it('splits 06 into the recomposed image, parts and files, and finds the 기준 그림', () => {
    const j = job('gate2')
    const split = splitOutputs(j.steps.find((s) => s.id === '06-parts')!.outputs)
    expect(split.recompose?.file).toBe('06-parts/recompose.png')
    expect(split.parts).toEqual([])
    expect(split.files.map((f) => f.file)).toEqual(['06-parts/rig.json', '06-parts/goblin_sword.aseprite'])
    expect(baseImage(j.steps)?.file).toBe('04-touch/base.png')
  })
  it('takes the image named recompose even when part images come first', () => {
    const split = splitOutputs([
      { file: '05-split/head.png', label: '머리' },
      { file: '05-split/recompose.png', label: '다시 합친 그림' }
    ])
    expect(split.recompose?.file).toBe('05-split/recompose.png')
    expect(split.parts.map((p) => p.file)).toEqual(['05-split/head.png'])
  })
  it('keeps the review sheets apart from the part images (they are shown big)', () => {
    const split = splitOutputs([
      { file: '05-split/recompose.png', label: '다시 합친 그림' },
      { file: '05-split/review/joints-4x.png', label: '그림에 맞춘 관절' },
      { file: '05-split/review/parts-sheet.png', label: '부위 하나씩' },
      { file: '05-split/review/stand-4x.png', label: '서 있는 자세' },
      { file: '05-split/head.png', label: '머리' },
      { file: 'goblin_sword.aseprite', label: 'Aseprite 파일' }
    ])
    expect(split.review.map((p) => p.file)).toEqual(['05-split/review/joints-4x.png', '05-split/review/parts-sheet.png', '05-split/review/stand-4x.png'])
    expect(split.parts.map((p) => p.file)).toEqual(['05-split/head.png'])
    expect(split.files.map((p) => p.file)).toEqual(['goblin_sword.aseprite'])
  })
})
