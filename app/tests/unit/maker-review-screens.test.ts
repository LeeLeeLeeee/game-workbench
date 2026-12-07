// 2026-11-17: 디자인 후보's dry run, a failed 02's cause, diagnosis and re-pick, and 픽셀 그림 확정's comparison, on the
// real Progress screen (hook harness, no DOM) and the pieces it puts there.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isValidElement, type ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { START_FAILED, type AgentRunView } from '../../src/shared/agents'
import { parseCandidatePreview, parseDecisions, parseManifest, parseStatus, type CandidatePreview, type StatusFile } from '../../src/shared/maker/files'
import { mergeJob } from '../../src/shared/maker/job'
import type { Result } from '../../src/shared/maker/result'
import { newSpec } from '../../src/shared/maker/spec'
import type { MakerView, TouchReview } from '../../src/shared/types'

const h = vi.hoisted(() => ({ cursor: 0, slots: [] as unknown[], effects: [] as (() => void)[], dirty: false,
  deps: new Map<number, readonly unknown[] | undefined>(), cleanups: new Map<number, () => void>(),
  run: null as AgentRunView | null,
  keys: new Set<(event: KeyboardEvent) => void>(), pick: vi.fn(), redo: vi.fn(), reveal: vi.fn() }))
vi.mock('react', async (original) => ({ ...await original<typeof import('react')>(),
  useLayoutEffect: () => undefined,
  useState: (initial: unknown) => {
    const at = h.cursor++
    if (!(at in h.slots)) h.slots[at] = typeof initial === 'function' ? initial() : initial
    return [h.slots[at], (next: unknown) => {
      const value = typeof next === 'function' ? next(h.slots[at]) : next
      if (!Object.is(value, h.slots[at])) { h.slots[at] = value; h.dirty = true }
    }]
  },
  useRef: (value: unknown) => { const at = h.cursor++; if (!(at in h.slots)) h.slots[at] = { current: value }; return h.slots[at] },
  useMemo: (fn: () => unknown, deps: readonly unknown[]) => {
    const at = h.cursor++, old = h.deps.get(at)
    if (!old || deps.length !== old.length || !deps.every((v, i) => Object.is(v, old[i]))) {
      h.deps.set(at, deps)
      h.slots[at] = fn()
    }
    return h.slots[at]
  },
  useId: () => 'review-test', useContext: () => null, useCallback: (fn: unknown) => fn,
  useEffect: (fn: () => void | (() => void), deps?: readonly unknown[]) => {
    const at = h.cursor++, old = h.deps.get(at)
    if (deps && old && deps.length === old.length && deps.every((v, i) => Object.is(v, old[i]))) return
    h.deps.set(at, deps)
    h.effects.push(() => { h.cleanups.get(at)?.(); const cleanup = fn(); if (cleanup) h.cleanups.set(at, cleanup); else h.cleanups.delete(at) })
  }
}))
vi.mock('../../src/renderer/ui', () => ({ Button: 'button', Badge: 'span', Icon: 'i', Spinner: 'span', FloatingPanel: 'floating-panel', ReviewLayout: 'div', ScreenHeader: 'header', useHelp: () => null, useScreenHelp: () => undefined, useNarrow: () => false }))
vi.mock('../../src/renderer/ui/useAgentRun', () => ({ useAgentRun: () => h.run }))
// 실행 in the 화면 머리 (2026-11-25) reads the agent settings; these harnesses render without them.
vi.mock('../../src/renderer/wb/AgentSettingsContext', async (original) => ({
  ...await original<typeof import('../../src/renderer/wb/AgentSettingsContext')>(),
  useAgentSettings: () => null
}))
vi.mock('../../src/renderer/ui/AgentHandoff', async (original) => ({ ...await original<typeof import('../../src/renderer/ui/AgentHandoff')>(), useStartRun: () => ({ agent: 'claude', start: async () => null }) }))
vi.mock('../../src/renderer/assets/maker/PartReview', () => ({ usePartReview: () => ({ data: null, preview: null, loading: false }), PartOrderPicture: () => null, PartPicture: () => null, PartReviewControls: () => null, PART_CONTROLS_HELP: { list: '', fix: '', suspects: '' } }))
import { automaticChecks, CAUSE_WORDS, checkDetail, checkLabel, checkSummary, comparisonLabel, diagnosisLines, directionCheckDetail, directionVerdict, issueGroups, previewSummary } from '../../src/renderer/assets/maker/helpers'
import { Progress } from '../../src/renderer/assets/maker/Progress'
import { PixelComparisonLoading } from '../../src/renderer/assets/maker/PixelComparison'
import { CandidateNote, FailureNote } from '../../src/renderer/assets/maker/ReviewNotes'
import { TilesetOutput } from '../../src/renderer/assets/maker/TilesetOutput'
import { TouchCompare, TouchNotes } from '../../src/renderer/assets/maker/TouchReview'
import { CandidateReview, RejectedDesigns } from '../../src/renderer/assets/maker/progress/CandidateReview'
import { RedoRequest } from '../../src/renderer/assets/maker/progress/RedoRequest'
import { CheckList } from '../../src/renderer/assets/maker/progress/StepDetails'
import { inner as pieceContent } from './progress-pieces'

type Element = ReactElement<Record<string, unknown>>
class ElementStub { isContentEditable = false; constructor(public tagName: string) {} }
const FIXTURE = join(__dirname, 'fixtures', 'maker', 'goblin_sword')
const NOW = new Date().toISOString()
function load<T>(name: string, parse: (v: unknown) => Result<T>): T {
  const r = parse(JSON.parse(readFileSync(join(FIXTURE, name), 'utf8')))
  if (!r.ok) throw new Error(`${name}: ${JSON.stringify(r.problems)}`)
  return r.value
}
const SHOW: CandidatePreview = { version: 1, ok: true, height: 44, targetHeight: 44, block: [7, 7], fits: true, problems: [] }
const SHRUNK: CandidatePreview = { version: 1, ok: false, height: 30, targetHeight: 44, block: [6.94, 7.21], fits: false, problems: ['키가 30px로 줄었습니다.'] }
const REVIEW: TouchReview = {
  design: '01-design/design-v2.main.png', pixel: '02-pixel/pixel.png', base: '04-touch/base.png',
  comparisons: ['04-touch/review/base-1x-dark.png', '04-touch/review/base-4x-light.png'],
  patches: { count: 3, reasons: [
    { reason: '눈: 주황 눈을 2px로', count: 2, regions: [{ x: 1, y: 2, width: 2, height: 1 }] },
    { reason: '가나다라마바사아자차카타파하', count: 1, regions: [{ x: 5, y: 3, width: 1, height: 1 }] }
  ] }, mustKeep: ['orange eyes']
}

let view: MakerView
let tree: unknown
function viewOf(status: StatusFile | null, decisions: number, extra: Partial<MakerView> = {}): MakerView {
  const spec = newSpec('goblin_sword', { kind: 'template', template: 'human' }, NOW, [])
  if (!spec.ok) throw new Error('invalid spec')
  const all = load('decisions.json', parseDecisions)
  const job = mergeJob(load('requests/manifest.json', parseManifest), status && { ...status, updatedAt: NOW }, { ...all, decisions: all.decisions.slice(0, decisions) }, NOW)
  return { char: 'goblin_sword', dir: 'art/make/goblin_sword', spec: spec.value, skeleton: null, locked: true, stale: false, sendProblems: [], command: '',
    runCommands: { claude: '', codex: '', agy: '' }, fileProblem: null, previews: {}, diagnoses: {}, touchReview: null, job, ...extra }
}
function render(layout: 'page' | 'decision' = 'page', run?: Parameters<typeof Progress>[0]['run']): void {
  for (let n = 0; n < 10; n++) {
    h.cursor = 0; h.dirty = false
    tree = Progress({ gameId: 'g', view, onChanged: () => undefined, onRequests: () => undefined, registered: false, onRegistered: async () => undefined, layout, run })
    for (const effect of h.effects.splice(0)) effect()
    if (!h.dirty) return
  }
  throw new Error('hook harness did not settle')
}
function inner(el: Element): unknown {
  if (typeof el.type !== 'function') return pieceContent(el)
  if (el.type === CandidateReview || el.type === RejectedDesigns || ['CandidateGrid', 'CandidateQualityDetails'].includes(el.type.name)) {
    // Candidate children have their own hook state. Keep their initial slots separate from Progress's slots.
    const cursor = h.cursor
    const slots = h.slots
    h.cursor = 0
    h.slots = []
    try {
      return (el.type as (props: Record<string, unknown>) => unknown)(el.props)
    } finally {
      h.slots = slots
      h.cursor = cursor
    }
  }
  return pieceContent(el)
}
function elements(root: unknown): Element[] {
  if (Array.isArray(root)) return root.flatMap((value: unknown) => elements(value))
  return isValidElement<Record<string, unknown>>(root) ? [root, ...elements(inner(root))] : []
}
function textOf(root: unknown): string {
  if (Array.isArray(root)) return root.map(textOf).join('')
  if (isValidElement<Record<string, unknown>>(root)) return textOf(inner(root))
  return typeof root === 'string' || typeof root === 'number' ? String(root) : ''
}
// A button's name as people hear it: its aria-label when it has one (2026-11-25: the candidate's number is a keycap).
const buttons = (): string[] => elements(tree).filter((e) => e.type === 'button').map((e) => typeof e.props['aria-label'] === 'string' ? e.props['aria-label'] : textOf(e))
function press(key: string, code: string): void {
  const event = { key, code, target: new ElementStub('DIV'), preventDefault: vi.fn(), defaultPrevented: false, repeat: false, isComposing: false }
  for (const fn of [...h.keys]) fn(event as unknown as KeyboardEvent)
  render()
}
/** status.generated: 01 picked (d1), then 02 failed. */
function failedConversion(cause: 'size' | 'design' | null): StatusFile {
  const status = load('status.generated.json', parseStatus)
  status.steps['02-pixel'] = { ...status.steps['02-pixel'], message: '키가 30px로 줄었습니다.', cause, diagnosis: cause === null ? null : '02-pixel/diagnosis.md' }
  return status
}
beforeEach(() => {
  h.cursor = 0; h.slots = []; h.effects = []; h.deps.clear(); h.cleanups.clear(); h.keys.clear()
  h.run = null
  h.pick.mockReset().mockResolvedValue({ ok: true }); h.redo.mockReset().mockResolvedValue({ ok: true }); h.reveal.mockReset()
  vi.stubGlobal('HTMLElement', ElementStub)
  vi.stubGlobal('window', { wb: { makerPick: h.pick, makerRedo: h.redo, revealInFinder: h.reveal, agentWaiting: async () => null, onChanged: () => () => undefined, makerReadRoomDoodle: () => new Promise(() => undefined) }, matchMedia: () => ({ matches: false }), setInterval: () => 1, clearInterval: () => undefined,
    addEventListener: (name: string, fn: (e: KeyboardEvent) => void) => { if (name === 'keydown') h.keys.add(fn) },
    removeEventListener: (name: string, fn: (e: KeyboardEvent) => void) => { if (name === 'keydown') h.keys.delete(fn) } })
})
afterEach(async () => { for (let n = 0; n < 10; n++) await Promise.resolve(); for (const cleanup of h.cleanups.values()) cleanup(); vi.unstubAllGlobals() })

describe('helpers', () => {
  it('says a dry run in plain words, a square cell once and an odd one as w×h', () => {
    expect(previewSummary(SHOW)).toEqual({ line: '한 칸 7px · 키 44px(목표 44px) · 정한 크기에 들어감', problems: [] })
    expect(previewSummary(SHRUNK)).toEqual({ line: '한 칸 6.9×7.2px · 키 30px(목표 44px) · 정한 크기에 안 들어감', problems: ['키가 30px로 줄었습니다.'] })
    expect(previewSummary({ ...SHOW, height: null, targetHeight: null, block: null })?.line).toBe('정한 크기에 들어감')
    expect(previewSummary(null)).toBeNull()
  })
  it('names the causes and reads a diagnosis without markdown marks', () => {
    expect(CAUSE_WORDS).toEqual({ design: '디자인 문제', size: '크기·뼈대 문제', tool: '도구 문제' })
    expect(diagnosisLines('# 진단\n\n- **키** 검사만 실패\n`pixel.py` 종료')).toEqual([
      { kind: 'heading', text: '진단' }, { kind: 'item', text: '키 검사만 실패' }, { kind: 'text', text: 'pixel.py 종료' }
    ])
  })
  it('groups a check\'s issues by colour and the material it was read as, most tiles first, tiles counted from 1 (U2-2)', () => {
    expect(issueGroups([
      { tile: 4, color: '#35302f', material: 'lower' }, { tile: 1, color: '#2a1e17', material: 'lower' }, { tile: 7, color: '#35302f', material: 'lower' },
      { tile: -1, color: '#35302f', material: 'upper' }, { tile: 4, color: '#35302F', material: 'lower' }, { tile: 9 }, { tile: 2 }
    ])).toEqual([
      { color: '#35302f', material: 'lower', tiles: ['타일 5', '타일 8'], text: '#35302f · 아래 재질로 읽힘 · 타일 5, 8' },
      { color: null, material: null, tiles: ['타일 3', '타일 10'], text: '타일 3, 10' },
      { color: '#2a1e17', material: 'lower', tiles: ['타일 2'], text: '#2a1e17 · 아래 재질로 읽힘 · 타일 2' },
      { color: '#35302f', material: 'upper', tiles: ['아래 재질'], text: '#35302f · 위 재질로 읽힘 · 아래 재질' }
    ])
    expect(issueGroups([])).toEqual([])
  })
  it('counts failures and warnings separately and omits review and skipped model checks', () => {
    const failed = { id: 'palette', ok: false, severity: 'fail', detail: '팔레트 밖 1칸' } as const
    const warning = { id: 'directionLook', ok: true, severity: 'warning', detail: '뒤를 보는지 확인하세요' } as const
    expect(automaticChecks([
      failed, warning, { id: 'size', ok: true, detail: '32×32' },
      { id: 'review', ok: false, detail: '' },
      { id: 'directionLook', ok: true, severity: 'warning', detail: '다른 모델 검사 안 함' }
    ])).toEqual({ total: 3, failures: [failed], warnings: [warning] })
  })
  it('counts a material variant warning even when the check returns ok false', () => {
    const variants = { id: 'variants', ok: false, severity: 'warning', detail: '변형이 거의 같습니다.' } as const
    expect(checkSummary([variants], 'material')).toBe('자동 검사 1개 중 안 맞음 0 · 주의 1 · 변형이 거의 같습니다.')
  })
  it('summarizes the first failure or warning with its pose or direction and actual reason', () => {
    const warning = { id: 'ne.outlineGaps', ok: true, severity: 'warning', detail: '오른쪽 위 · 뒷모습 · 남은 흠 1칸' } as const
    const failure = { id: 'held.palette', ok: false, detail: 'held · 팔레트 밖 색 1개' }
    const skipped = { id: 'directionLook', ok: true, severity: 'warning', detail: '다른 모델 검사 안 함' } as const
    const pass = { id: 'canvas', ok: true, detail: '64×64' }
    expect(checkSummary([warning, failure, skipped, pass])).toBe('자동 검사 3개 중 안 맞음 1 · 주의 1 · 들기에서 팔레트 밖 1칸')
    expect(checkSummary([warning, skipped, pass])).toBe('자동 검사 2개 중 안 맞음 0 · 주의 1 · 오른쪽 위 · 뒷모습에서 외곽선 빠진 곳 1칸')
    expect(checkSummary([skipped, pass])).toBe('자동 검사 1개 모두 통과')
    expect(checkSummary([skipped])).toBeNull()
    expect(checkSummary([{ id: 'n.height', ok: false, detail: '' }])).toBe('자동 검사 1개 중 안 맞음 1 · 주의 0 · 위 · 뒷모습에서 키')
    expect(checkSummary([{ id: 'custom', ok: false, detail: '그림 한 칸이 비었습니다' }]))
      .toBe('자동 검사 1개 중 안 맞음 1 · 주의 0 · 그림 한 칸이 비었습니다')
  })
  it('shows a short direction editor failure and keeps the other failure and raw details', () => {
    const raw = `위 · 뒷모습 · Aseprite exit=1\n${'tool output '.repeat(1000)}`
    const editor = { id: 'n.aseprite', ok: false, detail: raw }
    const palette = { id: 'n.palette', ok: false, detail: '위 · 뒷모습 · 팔레트 밖 1칸' }
    expect([editor, palette].map(check => directionCheckDetail(check, 'n')).join(' · '))
      .toBe('편집 파일에서 그림을 확인하지 못했습니다 · 팔레트 밖 1칸')
    expect(checkSummary([editor, palette]))
      .toBe('자동 검사 2개 중 안 맞음 2 · 주의 0 · 위 · 뒷모습 · 편집 파일에서 그림을 확인하지 못했습니다')
    expect(directionCheckDetail({ ...editor, detail: 'Aseprite와 PNG가 다릅니다.' }, 'n'))
      .toBe('편집 파일에서 그림을 확인하지 못했습니다')
    expect(checkDetail(editor)).toBe(raw)
  })
  it('uses the picture verdict and puts its reasons first when the model check was skipped', () => {
    const skipped = { id: 'directionLook', candidate: '07-directions/n.png', ok: true, severity: 'warning', detail: '다른 모델 검사 안 함' } as const
    const warning = { id: 'n.outlineGaps', ok: true, severity: 'warning', detail: '위 · 뒷모습 · 남은 흠 1칸' } as const
    const failed = { id: 'n.palette', ok: false, detail: '위 · 뒷모습 · 팔레트 밖 1칸' }
    expect(directionVerdict([skipped, { ...warning, id: 's.outlineGaps' }], 'n'))
      .toEqual({ text: '통과', tier: 'done', detail: '다른 모델 검사 안 함' })
    expect(directionVerdict([warning, skipped], 'n'))
      .toEqual({ text: '주의', tier: 'attention', detail: '외곽선 빠진 곳 1칸 · 다른 모델 검사 안 함' })
    expect(directionVerdict([warning, failed], 'n'))
      .toEqual({ text: '안 맞음', tier: 'stopped', detail: '팔레트 밖 1칸 · 외곽선 빠진 곳 1칸 · 다른 모델 검사 안 함' })
    expect(directionVerdict([{ ...skipped, detail: '무기 든 쪽 반대' }], 'n'))
      .toEqual({ text: '주의', tier: 'attention', detail: '무기 든 쪽 반대' })
  })
  it('names only its own checks: a name like __proto__ is shown as written, from the file to the note (U2 review P2-3)', () => {
    for (const id of ['__proto__', 'constructor', 'toString']) {
      expect(checkLabel(id)).toBe(id)
      expect(checkSummary([{ id, ok: false, detail: id }])).toBe('자동 검사 1개 중 안 맞음 1 · 주의 0 · 자세히에서 이유를 확인하세요')
    }
    const preview = parseCandidatePreview({ ...SHRUNK, checks: [{ id: '__proto__', ok: false, detail: '이상한 검사', issues: [{ tile: 0 }] }] })
    expect(textOf(CandidateNote({ preview, oneLine: true }))).toContain('__proto__에 걸린 곳: 타일 1')
  })
  it('names the candidate of each 01 check in 자세히, one row each; old checks without one read as before (U2 review P3-1)', () => {
    const step = { ...viewOf(load('status.01-pick.json', parseStatus), 0).job.steps[0], checks: [
      { id: 'alpha', ok: true, detail: '통과', candidate: '01-design/design-v1.png' },
      { id: 'alpha', ok: false, detail: '투명 칸 3개', candidate: '01-design/design-v2.png' },
      { id: 'size', ok: true, detail: '416×208' }] }
    const rows = elements(CheckList({ step, kind: 'tileset' })).filter((e) => e.type === 'li')
    expect(rows.map((r) => r.key)).toEqual(['01-design/design-v1.png/alpha', '01-design/design-v2.png/alpha', '/size'])
    expect(rows.map((r) => textOf(r))).toEqual(['투명 칸 · design-v1통과', '투명 칸 · design-v2투명 칸 3개', '크기416×208'])
  })
  it('labels 04 review sheets', () => {
    expect(comparisonLabel('04-touch/review/base-4x-dark.png')).toBe('4배 · 어두운 바탕')
    expect(comparisonLabel('04-touch/review/base-1x-light.png')).toBe('1배 · 밝은 바탕')
    expect(comparisonLabel('04-touch/review/base-extra.png')).toBe('base-extra')
  })
})

describe('notes', () => {
  it('shows a dry run under a candidate, its problems as a warning, and nothing without one', () => {
    expect(textOf(CandidateNote({ preview: SHOW }))).toBe('미리보기: 한 칸 7px · 키 44px(목표 44px) · 정한 크기에 들어감')
    const warn = CandidateNote({ preview: SHRUNK }) as Element
    expect(warn.props['data-warn']).toBe(true)
    expect(textOf(warn)).toContain('키가 30px로 줄었습니다.')
    expect(CandidateNote({ preview: null })).toBeNull()
  })
  it('says under a candidate which tiles its failed checks point at (U2-2), and nothing more for old previews', () => {
    const alpha = { ...SHRUNK, checks: [{ id: 'alpha', ok: false, detail: '투명도', issues: [{ tile: 0 }, { tile: 3 }] }, { id: 'size', ok: true, detail: '416×208', issues: [{ tile: 9 }] }] }
    for (const oneLine of [false, true]) {
      const text = textOf(CandidateNote({ preview: alpha, oneLine }))
      expect(text).toContain('반투명에 걸린 곳: 타일 1, 4')
      expect(text).not.toContain('타일 10')
      // A tileset names the check as 자세히 does (U2 review P3-2): an empty cell fails it too, so not 반투명.
      expect(textOf(CandidateNote({ preview: alpha, oneLine, kind: 'tileset' }))).toContain('투명 칸에 걸린 곳: 타일 1, 4')
    }
    expect(textOf(CandidateNote({ preview: SHRUNK }))).not.toContain('걸린 곳')
  })
  it('says the cause and folds a long diagnosis, which opens its file', () => {
    const step = viewOf(failedConversion('size'), 1).job.steps[1]
    const short = FailureNote({ step, diagnosis: { file: '02-pixel/diagnosis.md', text: '- 왼쪽으로 넘칩니다', truncated: false }, onReveal: h.reveal }) as Element
    expect(textOf(short)).toContain('원인: 크기·뼈대 문제')
    expect(elements(short).find((e) => e.type === 'details')?.props.open).toBe(true)
    const long = FailureNote({ step, diagnosis: { file: '02-pixel/diagnosis.md', text: '가'.repeat(400), truncated: true }, onReveal: h.reveal }) as Element
    expect(elements(long).find((e) => e.type === 'details')?.props.open).toBe(false)
    expect(textOf(long)).toContain('앞부분만 보입니다')
    ;(elements(long).find((e) => e.type === 'button')!.props.onClick as () => void)()
    expect(h.reveal).toHaveBeenCalledWith('02-pixel/diagnosis.md')
    expect(FailureNote({ step: { ...step, cause: null }, diagnosis: null, onReveal: h.reveal })).toBeNull()
  })
  it('puts the three pictures side by side and a missing one as a placeholder', () => {
    const image = vi.fn((file: string, caption: string) => `${caption}:${file}`)
    const compare = TouchCompare({ review: { ...REVIEW, pixel: null }, image, view: 'silhouette' }) as Element
    expect(image.mock.calls.map(([file, caption]) => [file, caption])).toEqual([['01-design/design-v2.main.png', '고른 디자인'], ['04-touch/base.png', '손질한 픽셀 그림']])
    expect(textOf(compare)).toContain('변환 결과그림이 아직 없습니다')
    expect(elements(compare).find((e) => e.props['aria-label'] === '픽셀 그림 비교')?.props['data-view']).toBe('silhouette')
  })
  it('summarizes patch reasons, preserves the checklist and shows the full details on demand', () => {
    const image = vi.fn((file: string, caption: string) => `${caption}:${file}`)
    const onMarks = vi.fn()
    const notes = (): Element => {
      h.cursor = 0
      return TouchNotes({ review: REVIEW, image, onMarks, details: '자동 검사 2개' }) as Element
    }
    expect(textOf(notes())).toContain('손질 단계에서 3칸을 고쳤습니다.')
    const reason = elements(notes()).find((e) => e.type === 'button' && textOf(e) === '눈: 주황 눈을 2px로')!
    ;(reason.props.onClick as () => void)()
    expect(onMarks).toHaveBeenCalledWith({ reason: '눈: 주황 눈을 2px로' })
    expect(textOf(notes())).toContain('꼭 남길 디테일 (0/1)')
    ;(elements(notes()).find((e) => e.type === 'input')!.props.onChange as (e: { target: { checked: boolean } }) => void)({ target: { checked: true } })
    expect(textOf(notes())).toContain('꼭 남길 디테일 (1/1)')
    const details = elements(notes()).find((e) => e.type === 'details')!
    expect(textOf(details)).toContain('자동 검사 2개')
    expect(textOf(details)).toMatch(/눈: 주황 눈을 2px로\s*· 2칸/)
    expect(image).not.toHaveBeenCalled()
    ;(details.props.onToggle as (e: { currentTarget: { open: boolean } }) => void)({ currentTarget: { open: true } })
    notes()
    expect(image.mock.calls.map(([, caption]) => caption)).toEqual(['1배 · 어두운 바탕', '4배 · 밝은 바탕'])
    expect(textOf(TouchNotes({ review: { ...REVIEW, patches: { count: 0, reasons: [] }, comparisons: [], mustKeep: [] }, image }))).toBe('손질 단계에서 고친 칸 없음')
  })
})

describe('a failed conversion on 픽셀 그림', () => {
  it('shows the candidates again with their dry runs; 1 picks again and the redo follows the cause', () => {
    view = viewOf(failedConversion('size'), 1, { previews: { '01-design/design-v1.png': SHOW, '01-design/design-v2.png': SHRUNK },
      diagnoses: { '02-pixel': { file: '02-pixel/diagnosis.md', text: '- 넘칩니다', truncated: false } } })
    render()
    expect(buttons()).toEqual(expect.arrayContaining(['후보 1로 다시 진행 (1)', '후보 2로 다시 진행 (2)', '다시 요청']))
    expect(elements(tree).find((e) => e.type === RedoRequest)?.props.steps).toMatchObject({ redo: { id: '02-pixel' } })
    expect(elements(tree).filter((e) => e.type === CandidateNote).map((e) => e.props.preview)).toEqual([SHOW, SHRUNK])
    expect(elements(tree).find((e) => e.type === FailureNote)?.props).toMatchObject({ step: { id: '02-pixel', cause: 'size' }, diagnosis: { text: '- 넘칩니다' } })
    expect(textOf(tree)).toContain('지난번에 고른 후보')
    // The 화면 머리 (할 일's review screen) says it stopped first; picking again comes after (U1 review).
    render('decision')
    const head = elements(tree).find((e) => e.type === 'header' && e.props.status !== undefined)?.props.status as { word: string; rest: string }
    expect(head.word).toBe('멈춤')
    expect(head.rest).toMatch(/ · 후보 다시 고르기 \(1–2\)$/)
    expect(head.rest.startsWith('후보')).toBe(false)
    press('1', 'Digit1')
    expect(h.pick).toHaveBeenCalledWith('g', 'goblin_sword', '01-design', '01-design/design-v1.png')
  })
  it('without a cause goes back to 디자인, still offering the candidates', () => {
    view = viewOf(failedConversion(null), 1)
    render()
    expect(buttons()).toEqual(expect.arrayContaining(['디자인으로 이동', '후보 1로 다시 진행 (1)']))
  })
  it('keeps the pick on screen with 고름 and no pick keys until the agent takes it up', () => {
    view = viewOf(failedConversion('size'), 1)
    view.job.steps[0] = { ...view.job.steps[0], canPick: false, canRedo: false, waiting: { id: 'd2', step: '01-design', kind: 'pick', reason: null, choice: '01-design/design-v1.png', at: NOW } }
    render()
    expect(buttons().filter((b) => b.startsWith('후보'))).toEqual([])
    expect(elements(tree).filter((e) => e.type === 'span' && e.props.text === '고름')).toHaveLength(1)
    press('2', 'Digit2')
    expect(h.pick).not.toHaveBeenCalled()
  })
})

describe('candidate views', () => {
  it('keeps separate candidate views for characters and maps', () => {
    const character = viewOf(load('status.01-pick.json', parseStatus), 0)
    const spec = newSpec('forest_map', { kind: 'map', map: { size: [8, 12], tileSize: 16, view: 'side', tilesets: [], props: [], description: '숲' } }, NOW, [])
    if (!spec.ok) throw new Error('invalid map fixture')
    const map: MakerView = {
      ...character, char: 'forest_map', dir: 'art/make/forest_map', spec: spec.value,
      job: { ...character.job, kind: 'map', steps: [character.job.steps[0]] }
    }
    const button = (name: string) => elements(tree).find((e) => e.type === 'button' && textOf(e) === name)
    const choose = (name: string) => {
      const click = button(name)?.props.onClick
      if (typeof click !== 'function') throw new Error(`missing candidate view: ${name}`)
      click()
    }

    view = character
    render('decision')
    expect(button('원래 그림')?.props.pressed).toBe(true)
    choose('실루엣')
    view = map
    render('decision')
    expect(button('원래 그림')?.props.pressed).toBe(true)
    choose('실루엣')
    view = character
    render('decision')
    choose('원래 그림')
    view = map
    render('decision')
    expect(button('실루엣')?.props.pressed).toBe(true)
    view = character
    render('decision')
    expect(button('원래 그림')?.props.pressed).toBe(true)
  })
})

describe('a failed 디자인 (G-069)', () => {
  /** status.01-pick with 01 failed: both tries failed their dry run, so the agent listed no candidate. */
  function failedDesign(): StatusFile {
    const status = load('status.01-pick.json', parseStatus)
    status.steps['01-design'] = { ...status.steps['01-design'], state: 'failed', candidates: [], message: '견본 두 장 모두 검사에 걸렸습니다.' }
    return status
  }
  const EDGE: CandidatePreview = { version: 1, ok: false, height: null, targetHeight: null, block: [4.24, 4.26], fits: true, problems: ['견본 면에 빈 칸이 있거나 마름모 밖에 색이 있습니다.'] }

  it('shows the pictures kept off the candidates with 검사에 떨어짐 and the reason, not an empty stage', () => {
    view = viewOf(failedDesign(), 0, { rejected: ['01-design/design-v1.png', '01-design/design-v2.png'], previews: { '01-design/design-v1.png': EDGE, '01-design/design-v2.png': null } })
    render('decision')
    const text = textOf(tree)
    expect(text).not.toContain('아직 결과가 없습니다')
    expect(text.match(/검사에 떨어짐/g)).toHaveLength(1)
    expect(text).toContain('확인할 제외 기록 없음')
    // The reason is CandidateNote's (its words are checked under notes).
    expect(elements(tree).filter((e) => e.type === CandidateNote).map((e) => e.props.preview)).toEqual([EDGE])
    expect(textOf(CandidateNote({ preview: EDGE, oneLine: true }))).toContain('견본 면에 빈 칸이 있거나 마름모 밖에 색이 있습니다.')
    expect(buttons().filter((b) => b.startsWith('후보'))).toEqual([])
    expect(buttons()).toContain('다시 요청')
    expect(elements(tree).find((e) => e.type === RedoRequest)?.props.steps).toMatchObject({ redo: { id: '01-design' } })
    // The pictures themselves, not covered by alpha marks (the night's 1774×887 tries had 82만 semi-transparent pixels).
    expect(elements(tree).filter((e) => e.props.caption?.toString().startsWith('떨어진 후보')).map((e) => e.props.diagnose)).toEqual([undefined, undefined])
    press('1', 'Digit1')
    expect(h.pick).not.toHaveBeenCalled()
  })
  it('shows failed tries after the candidates when only some failed; keys and buttons pick only the candidates (U2 review P2-1)', () => {
    const status = load('status.01-pick.json', parseStatus)
    view = viewOf(status, 0, { rejected: ['01-design/design-v3.png'], previews: { '01-design/design-v1.png': SHOW, '01-design/design-v2.png': SHOW, '01-design/design-v3.png': EDGE } })
    render('decision')
    expect(buttons().filter((b) => /^후보 \d+로 /.test(b))).toEqual(['후보 1로 진행 (1)', '후보 2로 진행 (2)'])
    expect(buttons().filter((b) => b.endsWith('고칠 곳 표시'))).toEqual(['후보 1 고칠 곳 표시', '후보 2 고칠 곳 표시'])
    expect(textOf(tree).match(/검사에 떨어짐/g)).toHaveLength(1)
    expect(elements(tree).filter((e) => typeof e.props.caption === 'string').map((e) => e.props.caption)).toEqual(['후보 1', '후보 2', '떨어진 후보 1'])
    expect(elements(tree).filter((e) => e.type === CandidateNote).map((e) => e.props.preview)).toEqual([SHOW, SHOW, EDGE])
    expect(elements(tree).filter((e) => e.type === CandidateNote).map((e) => e.props.kind)).toEqual(['character', 'character', 'character'])
    press('3', 'Digit3')
    expect(h.pick).not.toHaveBeenCalled()
  })
  it('gives a try failed only in checks.json its reason and tiles, once, with or without a preview (U2 last check)', () => {
    const status = load('status.01-pick.json', parseStatus)
    const fail = (file: string) => [{ id: 'alpha', ok: false, detail: '견본 면에 빈 칸이 있습니다', candidate: file, issues: [{ tile: 4 }] }]
    const v3 = '01-design/design-v3.png', v4 = '01-design/design-v4.png', v5 = '01-design/design-v5.png'
    // v3: no preview; v4: its preview passed; v5: its preview already holds the same failed check.
    view = viewOf(status, 0, { rejected: [v3, v4, v5], rejectedChecks: { [v3]: fail(v3), [v4]: fail(v4), [v5]: fail(v5) },
      previews: { '01-design/design-v1.png': SHOW, '01-design/design-v2.png': SHOW, [v4]: SHOW, [v5]: { ...EDGE, problems: ['견본 면에 빈 칸이 있습니다'], checks: fail(v5) } } })
    render('decision')
    const cards = elements(tree).filter((e) => e.props.className === 'mk-candidate').slice(2)
    expect(cards).toHaveLength(3)
    const [three, four, five] = cards.map((c) => textOf(c))
    for (const text of [three, four]) {
      expect(text).toContain('견본 면에 빈 칸이 있습니다')
      expect(text).toContain('반투명에 걸린 곳: 타일 5')
      expect(text).not.toContain('검사 기록을 읽을 수 없습니다')
    }
    // v5's reason is its preview note's (CandidateNote, checked under notes), not printed a second time.
    expect(five).not.toContain('견본 면에 빈 칸이 있습니다')
    expect(buttons().filter((b) => /^후보 \d+로 /.test(b))).toEqual(['후보 1로 진행 (1)', '후보 2로 진행 (2)'])
  })
  it('keeps 아직 결과가 없습니다 when nothing was drawn', () => {
    view = viewOf(failedDesign(), 0)
    render('decision')
    expect(textOf(tree)).toContain('아직 결과가 없습니다')
  })
})

describe('막힘 (U2-3, G-077)', () => {
  it('says 막힘 and the reason 할 일 gives in the 화면 머리, in place of the stage\'s own words', () => {
    view = viewOf(failedConversion('size'), 1)
    const blocked = { word: '막힘', rest: 'Aseprite를 찾을 수 없습니다. · 편집 도구를 확인하고 마무리를 다시 요청하세요' }
    render('decision', { blocked })
    const head = (): unknown => elements(tree).find((e) => e.type === 'header' && e.props.status !== undefined)?.props.status
    expect(head()).toEqual(blocked)
    render('decision')
    expect(head()).toMatchObject({ word: '멈춤' })
  })
})

describe('maker run status in the header', () => {
  const head = () => elements(tree).find((e) => e.type === 'header' && e.props.status !== undefined)?.props.status
  const run = (state: AgentRunView['state'], reason: string | null): AgentRunView => ({
    id: 'r1', key: 'k', target: { kind: 'make', gameId: 'g', char: view.char }, agent: 'claude', state, stopping: false,
    startedAt: '2026-11-03T05:29:00.000Z', endedAt: '2026-11-03T05:30:00.000Z', exitCode: 1, activity: '', reason, denied: []
  })

  it.each([
    ['failed', '신호 SIGTERM로 끝났습니다.', '실행 실패: 신호 SIGTERM로 끝났습니다'],
    ['failed', null, '실행 실패: 이유가 기록되지 않았습니다'],
    ['failed', ' ', '실행 실패: 이유가 기록되지 않았습니다'],
    ['stopped', '사용자가 멈췄습니다.', '사용자가 멈췄습니다'],
    ['stopped', null, '실행을 멈췄습니다'],
    ['stopped', ' ', '실행을 멈췄습니다'],
  ] as const)('shows %s with reason %j before the first step writes status', (state, reason, reasonLine) => {
    view = viewOf(null, 0)
    h.run = run(state, reason)
    render()
    expect(head()).toEqual({ word: '멈춤', rest: `${reasonLine} · 실행을 눌러 다음 단계를 시작하세요 · 다음에 내가 할 일: 디자인 후보를 보고 하나를 고릅니다` })
  })

  it('uses the failed run for the waiting decision and discards the same run before the decision', () => {
    view = viewOf(load('status.01-pick.json', parseStatus), 1)
    h.run = run('failed', '이전 실행에 실패했습니다.')
    render()
    expect(head()).toMatchObject({ word: '실행 기다림', rest: expect.stringContaining('후보를 골랐습니다') })

    h.run = { ...h.run, startedAt: '2026-11-03T05:32:00.000Z', endedAt: '2026-11-03T05:33:00.000Z', reason: '새 실행에 실패했습니다.' }
    render()
    expect(head()).toEqual({ word: '멈춤', rest: expect.stringContaining('실행 실패: 새 실행에 실패했습니다 · 후보를 골랐습니다. 실행을 눌러 다음 단계를 시작하세요 · 다음에 내가 할 일: ') })
  })

  it('keeps the existing queue, success, blocker and start failure notices', () => {
    view = viewOf(null, 0)
    h.run = run('failed', '이전 실행에 실패했습니다.')
    render('decision', { queued: { game: 1, total: 1 } })
    expect(head()).toMatchObject({ word: '대기' })

    h.run = run('succeeded', null)
    render()
    expect(head()).toMatchObject({ word: '실행 기다림' })

    h.run = { ...run('failed', '편집 도구를 실행할 수 없습니다.'), blockedReason: '편집 도구를 실행할 수 없습니다.' }
    render()
    expect(head()).toMatchObject({ word: '실행 기다림' })

    h.run = { ...run('failed', 'CLI 경로를 찾을 수 없습니다.'), activity: START_FAILED }
    render()
    expect(head()).toEqual({ word: '멈춤', rest: expect.stringMatching(/^에이전트를 실행하지 못했습니다\. 설정/) })
  })
})

it('keeps the failed material tile sheet open while editing is frozen', async () => {
  const spec = newSpec('cliff_tiles', { kind: 'tileset', tileset: {
    tileSize: 16, view: 'side', layout: 16,
    upper: { source: 'words', description: '바위' }, lower: { source: 'words', description: '하늘' }
  } }, NOW, [])
  if (!spec.ok || spec.value.kind !== 'tileset') throw new Error('invalid tileset fixture')
  const base = viewOf(null, 0)
  const step: MakerView['job']['steps'][number] = { ...base.job.steps[0], id: '05-tileset', canFix: true, checks: [
    { id: 'masks', ok: false, detail: '재질 검사 실패', issues: [{ tile: 3 }] }
  ] }
  const tilesetView = { ...base, spec: spec.value, job: { ...base.job, steps: [step] } }
  vi.stubGlobal('window', { wb: {
    makerImage: async (_game: string, _name: string, file: string) => file === 'tiles.png' ? 'data:image/png;base64,atlas' : null,
    makerJson: async () => null, makerInspectTileset: () => new Promise(() => undefined)
  } })
  const tiles = (editable: boolean) => {
    h.cursor = 0
    const output = TilesetOutput({ gameId: 'g', view: tilesetView, version: 'same-result', controls: null,
      children: null, backdrop: 'light', editable, edits: { tiles: [3] }, onEdits: vi.fn() })
    for (const effect of h.effects.splice(0)) effect()
    return elements(output).find((el) => el.type === 'button' && el.props.children === '타일 모음')
  }

  tiles(true)
  await vi.waitFor(() => expect(tiles(true)?.props.pressed).toBe(true))
  expect(tiles(false)?.props.pressed).toBe(true)

  for (const cleanup of h.cleanups.values()) cleanup()
  h.cleanups.clear()
  h.slots = []
  h.deps.clear()
  tiles(false)
  await vi.waitFor(() => expect(tiles(false)?.props.pressed).toBe(true))
})

describe('map review handoff', () => {
  const mapView = (redo: boolean): MakerView => {
    const result = newSpec('forest_map', { kind: 'map', map: { size: [8, 12], tileSize: 16, view: 'side', tilesets: [], props: [], description: '숲' } }, NOW, [])
    if (!result.ok) throw new Error('invalid map fixture')
    const base = viewOf(load('status.gate1.json', parseStatus), 1)
    const [design, terrain, placement] = base.job.steps
    return {
      ...base, char: 'forest_map', spec: result.value,
      job: { ...base.job, kind: 'map', current: redo ? null : '05-map', steps: [
        { ...design, state: 'done', waiting: null },
        { ...terrain, state: 'done', canConfirm: false, waiting: redo ? { id: 'd2', kind: 'redo', step: '02-pixel', reason: '칸 색상 다시 만들기', choice: null, at: NOW } : null },
        { ...placement, id: '05-map', label: '배치 초안', state: redo ? 'done' : 'pending', waiting: null, canConfirm: false }
      ] }
    }
  }
  const head = () => elements(tree).find((e) => e.type === 'header' && e.props.status !== undefined)?.props.status

  it('shows the agent turn on 02 after saving a redo and Run after reading the queue', async () => {
    view = mapView(true)
    render('decision')
    expect(head()).toMatchObject({ word: '실행 기다림', rest: expect.stringContaining('다시 요청을 저장했습니다') })
    expect(buttons()).not.toContain('실행')
    await vi.waitFor(() => {
      render('decision')
      expect(buttons()).toContain('실행')
    })
  })

  it('offers Run on 05 after 02 confirmation rewrites status following a completed run', async () => {
    view = mapView(false)
    h.run = { id: 'r1', key: 'k', target: { kind: 'make', gameId: 'g', char: view.char }, agent: 'claude',
      state: 'succeeded', stopping: false, startedAt: new Date(Date.parse(NOW) - 2000).toISOString(),
      endedAt: new Date(Date.parse(NOW) - 1000).toISOString(), exitCode: 0, activity: '', reason: null, denied: [] }
    render('decision')
    expect(head()).toMatchObject({ word: '실행 기다림', rest: expect.stringContaining('다음에 내가 할 일: 배치 초안') })
    await vi.waitFor(() => {
      render('decision')
      expect(buttons()).toContain('실행')
    })
  })
})

describe('픽셀 그림 확정', () => {
  it('reserves the comparison stage for 04 and keeps a failed 04 picture', () => {
    view = viewOf(load('status.gate1.json', parseStatus), 1, { touchReview: REVIEW })
    render()
    expect(elements(tree).some((e) => e.type === PixelComparisonLoading)).toBe(true)
    expect(elements(tree).some((e) => e.type === TouchCompare)).toBe(false)
    expect(elements(tree).find((e) => e.type === TouchNotes)?.props.review).toBe(REVIEW)
    expect(buttons()).toContain('확정')
    view = { ...view, touchReview: { ...REVIEW, base: null, pixel: null }, pixelDesign: REVIEW.design }
    render()
    expect(elements(tree).some((e) => e.type === PixelComparisonLoading)).toBe(false)
    expect(elements(tree).some((e) => e.type === TouchCompare)).toBe(true)
    view = viewOf(load('status.04-failed.json', parseStatus), 2, { touchReview: REVIEW })
    render()
    expect(elements(tree).some((e) => e.type === PixelComparisonLoading || e.type === TouchCompare || e.type === TouchNotes)).toBe(false)
  })
})

describe('자세히', () => {
  // 2026-11-25 (ux-redesign U2): 자세히 folds in the review screen's side panel instead of a floating panel.
  const fold = (): Element => elements(tree).find((e) => e.type === 'details' && e.props.className === 'review-fold')!
  const details = (): Element | undefined => elements(tree).find((e) => e.type === 'section' && String(e.props['aria-label'] ?? '').endsWith(' 자세히'))
  const toggle = (open: boolean): void => { (fold().props.onToggle as (e: { currentTarget: { open: boolean } }) => void)({ currentTarget: { open } }); render() }
  const click = (e: Element | undefined): void => { (e!.props.onClick as () => void)(); render() }

  it('opens the stage steps folded in the side panel, with each file behind a folder button', () => {
    view = viewOf(load('status.gate1.json', parseStatus), 1)
    render()
    expect(fold().props.open).toBe(false)
    expect(details()).toBeUndefined()
    toggle(true)
    expect(fold().props.open).toBe(true)
    const region = details()
    expect(region?.props['aria-label']).toBe('픽셀 그림 자세히')
    const steps = view.job.steps.filter((s) => ['02-pixel', '03-clean', '04-touch'].includes(s.id))
    expect(elements(region).filter((e) => e.props.className === 'mk-step-detail').map((e) => e.props['aria-label'])).toEqual(steps.map((s) => `${s.label} 상세`))
    expect(textOf(region)).toContain('1번째 시도')
    const reveal = elements(region).filter((e) => e.props['aria-label'] === '파일 위치 열기')
    expect(reveal).toHaveLength(steps.flatMap((s) => s.outputs).length)
    click(reveal[0])
    expect(h.reveal).toHaveBeenCalledWith('g', `art/make/goblin_sword/${steps[0].outputs[0].file}`)
    toggle(false)
    expect(details()).toBeUndefined()
    expect(fold().props.open).toBe(false)
  })

  it('이 단계부터 다시 요청 points the request at that step; another stage hides the steps', () => {
    view = viewOf(load('status.gate1.json', parseStatus), 1)
    render()
    toggle(true)
    const clean = elements(details()).find((e) => e.props['aria-label'] === '03 자동 정리 상세')
    click(elements(clean).find((e) => e.type === 'button' && textOf(e) === '이 단계부터 다시 요청'))
    expect(elements(tree).some((e) => e.props['aria-label'] === '다시 요청')).toBe(true)
    expect(textOf(tree)).toContain('자동 정리부터 다시 합니다')
    click(elements(tree).find((e) => e.type === 'button' && textOf(e).startsWith('1 디자인')))
    expect(details()).toBeUndefined()
  })
})

describe('할 일의 에셋 이름 (Wave 27 D2)', () => {
  it('names the asset on the confirm button and over the candidates only in 할 일', () => {
    view = viewOf(load('status.gate1.json', parseStatus), 1, { touchReview: REVIEW, displayName: '이끼 괴물' })
    render()
    expect(buttons()).toContain('확정')
    render('decision')
    expect(buttons()).toContain('이끼 괴물 확정')
    const confirm = elements(tree).find((e) => e.type === 'button' && e.props['aria-label'] === '이끼 괴물 확정')
    expect(confirm?.props.title).toBe('이끼 괴물 확정')
    view = viewOf(load('status.01-pick.json', parseStatus), 0, { displayName: '이끼 괴물' })
    render()
    expect(textOf(tree)).not.toContain('이끼 괴물 디자인 후보')
    render('decision')
    expect(textOf(tree)).toContain('이끼 괴물 디자인 후보')
    expect(buttons()).toContain('후보 1로 진행 (1)')
    // The tries a check kept off the candidates get the same line.
    const status = load('status.01-pick.json', parseStatus)
    status.steps['01-design'] = { ...status.steps['01-design'], state: 'failed', candidates: [] }
    view = viewOf(status, 0, { displayName: '이끼 괴물', rejected: ['01-design/design-v1.png'], previews: { '01-design/design-v1.png': null } })
    render('decision')
    expect(textOf(tree)).toContain('이끼 괴물 디자인 후보')
  })
})

describe('그림 판단 제외 후보', () => {
  it('shows one threshold and a separate action without a number shortcut', () => {
    const status = load('status.01-pick.json', parseStatus)
    status.steps['01-design'] = { ...status.steps['01-design'], state: 'failed', candidates: [] }
    const first = '01-design/design-v1.main.png'
    const second = '01-design/design-v2.main.png'
    const reason = '망토가 팔을 가립니다.'
    const preview = { ...SHOW, clusters: { isolated: 0.083, mean: 8, warning: true } }
    view = viewOf(status, 0, {
      rejected: [first, second], previews: { [first]: preview, [second]: preview },
      rejectedChecks: { [first]: [{ id: 'visualExclusion', ok: false, detail: reason }] },
      rejectedPickReasons: { [first]: reason }
    })
    render('decision')
    expect(textOf(tree)).toContain('그림 판단 제외')
    expect(textOf(tree)).toContain(reason)
    expect(textOf(tree).match(/외톨이 칸이 8%를 넘으면 주의가 뜹니다/g)).toHaveLength(1)
    expect(buttons().filter(name => name === '이대로 쓰기')).toHaveLength(1)
    press('1', 'Digit1')
    expect(h.pick).not.toHaveBeenCalled()
  })
})
