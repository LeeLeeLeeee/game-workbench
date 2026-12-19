import { legacyStaticSpec } from '../fixtures/maker'
import { isValidElement, type ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { JobStep } from '../../src/shared/maker/job'
import { newSpec } from '../../src/shared/maker/spec'
import { ITEM_STEPS, MAP_STEPS } from '../../src/shared/maker/steps'
import type { MapFix } from '../../src/shared/maker/map'
import { agentTargetKey, type AgentRunView, type QueuePosition } from '../../src/shared/agents'
import type { TodoItem } from '../../src/shared/todo'
import type { MakerView } from '../../src/shared/types'
import { createSessionMemory, SessionMemoryContext } from '../../src/renderer/wb/SessionMemoryContext'

// Stateful hook harness for the actual page's event handlers; no DOM/focus claims.
const h = vi.hoisted(() => ({ cursor: 0, slots: [] as unknown[], effects: [] as (() => void)[], dirty: false,
  deps: new Map<number, readonly unknown[] | undefined>(), cleanups: new Map<number, () => void>(),
  keys: new Set<(event: KeyboardEvent) => void>(), confirm: vi.fn(), redo: vi.fn(), fix: vi.fn(), openPlacement: vi.fn(),
  run: null as unknown, session: null as unknown }))
vi.mock('react', async (original) => ({ ...await original<typeof import('react')>(),
  useLayoutEffect: () => undefined,
  useContext: (context: unknown) => context === SessionMemoryContext ? h.session : null,
  useState: (initial: unknown) => {
    const at = h.cursor++
    if (!(at in h.slots)) h.slots[at] = typeof initial === 'function' ? initial() : initial
    return [h.slots[at], (next: unknown) => {
      const value = typeof next === 'function' ? next(h.slots[at]) : next
      if (!Object.is(value, h.slots[at])) { h.slots[at] = value; h.dirty = true }
    }]
  },
  useRef: (value: unknown) => { const at = h.cursor++; if (!(at in h.slots)) h.slots[at] = { current: value }; return h.slots[at] },
  useMemo: (fn: () => unknown) => fn(), useCallback: (fn: unknown) => fn, useId: () => 'final-test',
  useEffect: (fn: () => void | (() => void), deps?: readonly unknown[]) => {
    const at = h.cursor++, old = h.deps.get(at)
    if (deps && old && deps.length === old.length && deps.every((v, i) => Object.is(v, old[i]))) return
    h.deps.set(at, deps)
    h.effects.push(() => { h.cleanups.get(at)?.(); const cleanup = fn(); if (cleanup) h.cleanups.set(at, cleanup); else h.cleanups.delete(at) })
  }
}))
vi.mock('../../src/renderer/ui', () => ({ Button: 'button', Badge: 'span', Tooltip: 'span', Spinner: 'span', Icon: 'i', Keycap: 'kbd', ReviewLayout: 'div', ScreenHeader: 'header', ReviewListContext: { Provider: 'div' }, useHelp: () => null, useScreenHelp: () => undefined, useNarrow: () => false }))
vi.mock('../../src/renderer/ui/useAgentRun', () => ({ useAgentRun: () => h.run }))
// 실행 in the 화면 머리 (2026-11-25) reads the agent settings; these harnesses render without them.
vi.mock('../../src/renderer/wb/AgentSettingsContext', async (original) => ({
  ...await original<typeof import('../../src/renderer/wb/AgentSettingsContext')>(),
  useAgentSettings: () => null
}))
vi.mock('../../src/renderer/ui/AgentHandoff', async (original) => ({ ...await original<typeof import('../../src/renderer/ui/AgentHandoff')>(), useStartRun: () => ({ agent: 'claude', start: async () => null }) }))
import { MapOutput } from '../../src/renderer/assets/maker/MapOutput'
import { Progress } from '../../src/renderer/assets/maker/Progress'
import { TodoTab } from '../../src/renderer/todo/TodoTab'
import { inner } from './progress-pieces'

type Element = ReactElement<Record<string, unknown>>
class ElementStub { isContentEditable = false; constructor(public tagName: string) {} }
let view: MakerView
let tree: unknown
let queued: QueuePosition | null = null
function render(): void {
  renderComponent(() => Progress({ gameId: 'g', view, onChanged: () => undefined, onRequests: () => undefined, registered: false, onRegistered: async () => undefined, layout: 'page', run: { queued } }))
}
function renderComponent(component: () => unknown): void {
  for (let n = 0; n < 10; n++) {
    h.cursor = 0; h.dirty = false
    tree = component()
    for (const effect of h.effects.splice(0)) effect()
    if (!h.dirty) return
  }
  throw new Error('hook harness did not settle')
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
function click(label: string): void {
  const button = elements(tree).find((e) => e.type === 'button' && textOf(e).startsWith(label))
  if (!button) throw new Error(`missing ${label}`)
  ;(button.props.onClick as () => void)(); render()
}
function press(key: string, code: string, tagName = 'DIV'): void {
  const event = { key, code, target: new ElementStub(tagName), preventDefault: vi.fn(), defaultPrevented: false, repeat: false, isComposing: false }
  for (const fn of [...h.keys]) fn(event as unknown as KeyboardEvent)
  render()
}
function reason(value: string): void {
  const field = elements(tree).find((e) => e.type === 'textarea')
  if (!field) throw new Error('no reason input')
  ;(field.props.onChange as (e: { target: { value: string } }) => void)({ target: { value } }); render()
}
beforeEach(() => {
  h.cursor = 0; h.slots = []; h.effects = []; h.deps.clear(); h.cleanups.clear(); h.keys.clear(); h.run = null; h.session = createSessionMemory(); queued = null
  h.confirm.mockReset().mockResolvedValue({ ok: true }); h.redo.mockReset().mockResolvedValue({ ok: true })
  vi.stubGlobal('HTMLElement', ElementStub)
  h.fix.mockReset().mockResolvedValue({ ok: true })
  h.openPlacement.mockReset().mockResolvedValue({ ok: true })
  vi.stubGlobal('window', { wb: { makerConfirm: h.confirm, makerRedo: h.redo, makerOpenPlacementFile: h.openPlacement, makerFix: h.fix, agentWaiting: async () => null, onChanged: () => () => undefined, makerReadRoomDoodle: () => new Promise(() => undefined) }, matchMedia: () => ({ matches: false }), setInterval: () => 1, clearInterval: () => undefined,
    addEventListener: (name: string, fn: (e: KeyboardEvent) => void) => { if (name === 'keydown') h.keys.add(fn) },
    removeEventListener: (name: string, fn: (e: KeyboardEvent) => void) => { if (name === 'keydown') h.keys.delete(fn) } })
  const spec = legacyStaticSpec('item', { kind: 'item', item: { size: 24, held: false } }, new Date().toISOString())
  if (!spec.ok) throw new Error('invalid fixture')
  const steps: JobStep[] = ITEM_STEPS.map((s, i) => ({ ...s, state: i < 3 ? 'done' : i === 3 ? 'needs_review' : 'pending', attempt: 1, outputs: [], candidates: [], checks: [{ id: 'fits', ok: true, detail: '' }], message: null, cause: null, diagnosis: null, waiting: null,
    canConfirm: i === 3, canRedo: true, canPick: false, canFix: false, fixable: false }))
  view = { char: 'item', dir: 'art/make/item', spec: spec.value, skeleton: null, locked: true, stale: false, sendProblems: [], command: '', runCommands: { claude: '', codex: '', agy: '' }, fileProblem: null, previews: {}, diagnoses: {}, touchReview: null,
    job: { kind: 'item', char: 'item', sent: true, started: true, updatedAt: new Date().toISOString(), steps, decisions: [], broken: null, stalled: false, current: '04-touch', hint: '' } }
  render()
})
afterEach(async () => { for (let n = 0; n < 10; n++) await Promise.resolve(); for (const cleanup of h.cleanups.values()) cleanup(); vi.unstubAllGlobals() })

describe('final asset page historical-stage decisions', () => {
  it('never confirms the active pixel gate while viewing past design', () => {
    click('디자인'); press('Enter', 'Enter')
    expect(h.confirm).not.toHaveBeenCalled()
    expect(elements(tree).some((e) => e.type === 'button' && textOf(e).includes('확정 (Enter)'))).toBe(false)
  })
  it('R opens redo and does not send while typing in the reason', () => {
    click('디자인'); press('r', 'KeyR'); reason('색을 바꿔 주세요'); press('r', 'KeyR', 'TEXTAREA')
    expect(h.redo).not.toHaveBeenCalled()
    press('r', 'KeyR')
    expect(h.redo).toHaveBeenCalledWith('g', 'item', '01-design', '색을 바꿔 주세요', undefined, undefined)
  })
  it('a failed finish stage must not hijack redo from the past design pill', () => {
    for (const step of view.job.steps) { step.state = 'done'; step.canConfirm = false }
    view.job.steps[4].state = 'failed'
    view.job.steps[4].checks = [{ id: 'fits', ok: false, detail: '크기 실패' }]
    view.job.current = '05-item'; render()
    click('디자인'); press('r', 'KeyR'); reason('디자인을 다시 그려 주세요'); press('r', 'KeyR')
    expect(h.redo).toHaveBeenCalledWith('g', 'item', '01-design', '디자인을 다시 그려 주세요', undefined, undefined)
  })
  it('shows the saved decision and only shows the auto-start notice while the agent runs', async () => {
    const pills = (): string[] => elements(elements(tree).find((e) => e.props['aria-label'] === '제작 단계')).filter((e) => e.type === 'button').map(textOf)
    h.confirm.mockResolvedValue({ ok: true, autoRun: { state: 'started' } })
    press('Enter', 'Enter')
    for (let n = 0; n < 10; n++) await Promise.resolve()
    render()
    const saved = (): string => textOf(elements(tree).find((e) => e.props.className === 'secondary mk-saved-decision'))
    // decisions.json has the confirm; status.json still says 손질 needs review (the agent's to change).
    view.job.steps[3] = { ...view.job.steps[3], canConfirm: false, canRedo: false, waiting: { id: 'd1', step: '04-touch', kind: 'confirm', reason: null, choice: null, at: new Date().toISOString() } }
    render()
    expect(pills()).toEqual(['디자인 · 확정됨', '픽셀 그림 · 확정됨', '마무리 · 실행 전', '완성'])
    // The picture just confirmed stays on screen with 저장한 결정 until the agent records it.
    expect(textOf(elements(tree).find((e) => e.props['aria-current'] === 'step'))).toBe('픽셀 그림 · 확정됨')
    expect(saved()).toBe('실행 전 · 확정 저장됨')
    queued = { game: 1, total: 1 }; render()
    expect(pills()[2]).toBe('마무리 · 대기 중')
    queued = null
    const target = { kind: 'make', gameId: 'g', char: 'item' } as const
    const run: AgentRunView = { id: 'run-1', key: agentTargetKey(target), target, agent: 'claude', state: 'running',
      stopping: false, startedAt: new Date().toISOString(), endedAt: null, exitCode: null, activity: '', reason: null, denied: [] }
    h.run = run
    render()
    expect(saved()).toBe('실행 중 · 확정 저장됨')
    // The run can stop before recording the decision or advancing the job.
    h.run = { ...run, state: 'stopped', endedAt: new Date().toISOString() } satisfies AgentRunView
    render()
    expect(saved()).toBe('실행 전 · 확정 저장됨')

    h.run = null
    view.job.steps[3] = { ...view.job.steps[3], state: 'done', waiting: null }
    view.job.steps[4] = { ...view.job.steps[4], state: 'needs_review', canConfirm: true }
    render()
    expect(pills()).toEqual(['디자인 · 확정됨', '픽셀 그림 · 확정됨', '마무리 · 내 차례', '완성'])
    expect(saved()).toBe('')
  })
  it('marks the viewed past-stage pill and restores Enter only on the active stage', () => {
    showMap()
    click('방 콘셉트')
    expect(textOf(elements(tree).find((e) => e.props['aria-current'] === 'step'))).toContain('방 콘셉트')
    press('Enter', 'Enter')
    expect(h.confirm).not.toHaveBeenCalled()
    click('칸 색상표 보기')
    paintMap()
    press('Enter', 'Enter')
    expect(h.confirm).toHaveBeenCalledWith('g', 'village', '02-pixel', '', expect.objectContaining({ revision: 'revision-1' }))
    expect(h.keys.size).toBe(1)
  })
})

function showMap(): void {
  const spec = newSpec('village', { kind: 'map', map: { size: [8, 8], tileSize: 16, view: 'side', tilesets: [], props: [], description: '마을' } }, new Date().toISOString())
  if (!spec.ok) throw new Error('invalid map fixture')
  const steps = MAP_STEPS.map((step, index): JobStep => ({
    ...view.job.steps[0], ...step, state: index === 0 ? 'done' : index === 1 ? 'needs_review' : 'pending',
    canConfirm: index === 1, canRedo: true
  }))
  view = { ...view, char: 'village', spec: spec.value, job: { ...view.job, kind: 'map', char: 'village', steps, current: '02-pixel' } }
  render()
}

function paintMap(): void {
  const output = elements(tree).find((element) => element.type === MapOutput)
  if (!output) throw new Error('missing map review')
  const props = output.props as unknown as Parameters<typeof MapOutput>[0]
  props.onTerrainRevision?.('revision-1')
  props.onEdits?.({ terrain: [{ x: 1, y: 2, terrain: 'dirt' }], props: [] })
  render()
}

function showPlacement(): Parameters<typeof MapOutput>[0] {
  const output = elements(tree).find((element) => element.type === MapOutput)
  if (!output) throw new Error('missing map placement')
  return output.props as unknown as Parameters<typeof MapOutput>[0]
}

describe('map colour table decisions', () => {
  it('keeps the painted map selected in Todo for as long as its row is present', () => {
    for (const cleanup of h.cleanups.values()) cleanup()
    h.slots = []; h.deps.clear(); h.cleanups.clear()
    const item = (char: string): TodoItem => ({ key: `make:${char}`, target: { kind: 'make', gameId: 'g', char }, group: 'review', title: char, task: '', updatedAt: '', run: null })
    const village = item('village'), forest = item('forest')
    const noop = () => undefined
    const renderTodo = (items: TodoItem[]) => renderComponent(() => TodoTab({ gameId: 'g', todo: { gameId: 'g', items }, refresh: noop, onOpenMake: noop, onOpenFullRoom: noop, onRestoredReview: noop, onOpenAsset: noop, onLogic: noop, onPlayAsset: noop, onOpenSettings: noop, go: { assets: noop, skills: noop, newAsset: noop } }))
    const decision = () => elements(tree).find((el) => typeof el.props.char === 'string')?.props as {
      char: string; onRequested: (key: string) => void
    }
    renderTodo([{ ...village, group: 'stopped' }, { ...forest, group: 'running' }])
    expect(decision()).toBeUndefined()
    renderTodo([village, forest])
    expect(decision().char).toBe('village')
    decision().onRequested(village.key)
    renderTodo([{ ...village, group: 'running' }, forest])
    expect(decision().char).toBe('village')
    renderTodo([forest])
    expect(decision().char).toBe('forest')
    renderTodo([village, forest])
    expect(decision().char).toBe('village')
  })

  it('keeps the shown Todo row when a newer result arrives and moves on only when it leaves', () => {
    for (const cleanup of h.cleanups.values()) cleanup()
    h.slots = []; h.deps.clear(); h.cleanups.clear()
    const item = (char: string, updatedAt: string): TodoItem => ({ key: `make:${char}`, target: { kind: 'make', gameId: 'g', char }, group: 'review', title: char, task: '', updatedAt, run: null })
    const moss = item('moss', '2026-12-04T10:00:00Z'), lamp = item('lamp', '2026-12-04T11:00:00Z')
    const noop = () => undefined
    const renderTodo = (items: TodoItem[]) => renderComponent(() => TodoTab({ gameId: 'g', todo: { gameId: 'g', items }, refresh: noop, onOpenMake: noop, onOpenFullRoom: noop, onRestoredReview: noop, onOpenAsset: noop, onLogic: noop, onPlayAsset: noop, onOpenSettings: noop, go: { assets: noop, skills: noop, newAsset: noop } }))
    const decision = () => elements(tree).find((el) => typeof el.props.char === 'string')?.props as { char: string } | undefined
    renderTodo([moss])
    expect(decision()?.char).toBe('moss')
    renderTodo([moss, lamp])
    expect(decision()?.char).toBe('moss')
    renderTodo([{ ...moss, group: 'running' }, lamp])
    expect(decision()?.char).toBe('lamp')
    renderTodo([moss, lamp])
    expect(decision()?.char).toBe('lamp')
  })

  it('opens the recovered 05 cells as an editable draft on the rebuilt layout', () => {
    showMap()
    const cells = [{ x: 2, y: 0, terrain: 'dirt' }]
    view.job.steps[1] = { ...view.job.steps[1], state: 'done', canConfirm: false }
    const rebuilt = { ...view.job.steps[2], attempt: 2, state: 'needs_review' as const, canConfirm: true, canFix: true,
      placementDraft: { decision: 'd1', cells } }
    view.job.steps[2] = rebuilt
    view.job.current = '05-map'
    render()
    expect(showPlacement().edits).toEqual({ terrain: cells, props: [] })
    showPlacement().onEdits(null)
    render()
    expect(showPlacement().edits).toBeNull()
  })

  it('keeps unsent 05 cells when leaving Todo and opening the map on its asset page', () => {
    showMap()
    view.job.steps[1] = { ...view.job.steps[1], state: 'done', canConfirm: false }
    view.job.steps[2] = { ...view.job.steps[2], state: 'needs_review', canConfirm: true, canFix: true }
    view.job.current = '05-map'
    const onPlacementPaint = vi.fn()
    renderComponent(() => Progress({ gameId: 'g', view, onChanged: () => undefined, onRequests: () => undefined, registered: false,
      onRegistered: async () => undefined, layout: 'decision', onPlacementPaint }))
    const edits: MapFix = { terrain: [{ x: 2, y: 0, terrain: 'dirt' }], props: [] }
    showPlacement().onEdits(edits)
    expect(onPlacementPaint).toHaveBeenCalledOnce()
    for (const cleanup of h.cleanups.values()) cleanup()
    h.slots = []; h.deps.clear(); h.cleanups.clear()
    render()
    expect(showPlacement().edits).toEqual(edits)
  })

  it('opens the recovered colour table even when the placement is ready', () => {
    showMap()
    view.job.steps[1] = { ...view.job.steps[1], state: 'done', terrainRecovery: true }
    view.job.steps[2] = { ...view.job.steps[2], state: 'needs_review', canConfirm: true }
    view.job.current = '05-map'
    render()
    expect(typeof elements(tree).find((element) => element.type === MapOutput)?.props.onTerrainRevision).toBe('function')
  })

  it('keeps confirmation enabled after painting and sends the painted cells', () => {
    showMap()
    paintMap()
    const button = elements(tree).find((element) => element.type === 'button' && textOf(element) === '칸 색상표 확정')
    expect(button?.props.disabled).toBe(false)
    click('칸 색상표 확정')
    expect(h.confirm).toHaveBeenCalledWith('g', 'village', '02-pixel', '', {
      revision: 'revision-1', cells: [{ x: 1, y: 2, terrain: 'dirt' }]
    })
  })

  it('shows how many unsent cells were discarded when another window changes the attempt', () => {
    showMap()
    paintMap()
    view.job.steps[1] = { ...view.job.steps[1], attempt: 2, state: 'pending' }
    render()
    expect(isValidElement<Record<string, unknown>>(tree) && textOf(tree.props.notice)).toContain('단계 변경으로 미반영 칸 1개가 사라졌습니다')
  })

  it.each(['send', 'undo'])('rebases unsent 05 cells onto a new attempt and can %s them', (action) => {
    showMap()
    view.job.steps[1] = { ...view.job.steps[1], state: 'done', canConfirm: false }
    view.job.steps[2] = { ...view.job.steps[2], state: 'needs_review', canConfirm: true, canFix: true }
    view.job.current = '05-map'
    render()
    const cells = [{ x: 1, y: 0, terrain: 'dirt' }, { x: 3, y: 4, terrain: 'grass' }]
    showPlacement().onEdits({ terrain: cells, props: [{ index: 0, x: 5, y: 5 }] })
    render()
    view.job.steps[2] = { ...view.job.steps[2], attempt: 2, state: 'pending', canFix: false }
    render()
    view.job.steps[2] = { ...view.job.steps[2], state: 'needs_review', canFix: true }
    render()
    expect(isValidElement<Record<string, unknown>>(tree) && textOf(tree.props.notice)).toContain('미반영 칸 2개를 새 배치로 옮겼습니다')
    expect(showPlacement().edits).toEqual({ terrain: cells, props: [] })
    if (action === 'undo') {
      showPlacement().onEdits(null)
      render()
      expect(showPlacement().edits).toBeNull()
      return
    }
    click('다시 요청')
    expect(h.fix).toHaveBeenCalledWith('g', 'village', '05-map', { terrain: cells, props: [] }, '')
  })

  it.each([true, false])('R follows 함께 보내기 (%s) on the placement draft, like the one 다시 요청 button (W65 review 1)', (send) => {
    showMap()
    view.job.steps[1] = { ...view.job.steps[1], state: 'done', canConfirm: false }
    view.job.steps[2] = { ...view.job.steps[2], state: 'needs_review', canConfirm: true, canFix: true }
    view.job.current = '05-map'
    render()
    const edits: MapFix = { terrain: [{ x: 1, y: 0, terrain: 'dirt' }], props: [] }
    showPlacement().onEdits(edits)
    render()
    const label = elements(tree).find((e) => e.type === 'label' && textOf(e).includes('함께 보내기'))
    const box = elements(label).find((e) => e.type === 'input')
    expect(box?.props.checked).toBe(true)
    if (!send) { (box!.props.onChange as (e: { target: { checked: boolean } }) => void)({ target: { checked: false } }); render() }
    reason('길을 넓혀 주세요')
    press('r', 'KeyR')
    if (send) {
      expect(h.fix).toHaveBeenCalledWith('g', 'village', '05-map', edits, '길을 넓혀 주세요')
      expect(h.redo).not.toHaveBeenCalled()
    } else {
      expect(h.fix).not.toHaveBeenCalled()
      expect(h.redo).toHaveBeenCalledWith('g', 'village', '05-map', '길을 넓혀 주세요', undefined, undefined)
    }
  })

  it('shows the blocked redo and its archived original, and offers an explicit discard', () => {
    showMap()
    view.job.steps[1] = { ...view.job.steps[1], state: 'done', canConfirm: false }
    const backup = '05-map/_attempt-1/unreadable/placement.json'
    const message = '다시 요청을 처리할 수 없습니다. 05-map/placement.json에서 칠한 칸을 읽을 수 없습니다.'
    view.job.steps[2] = { ...view.job.steps[2], state: 'failed', placementRecovery: { step: '05-map', message, backup } }
    view.job.current = '05-map'
    render()
    expect(textOf(tree)).toContain(message)
    expect(textOf(tree)).toContain(backup)
    click('배치 파일 열기')
    expect(h.openPlacement).toHaveBeenCalledWith('g', 'village')
    expect(h.redo).not.toHaveBeenCalled()
    click('배치 다시 요청')
    expect(h.redo).toHaveBeenCalledWith('g', 'village', '05-map', '배치 파일 복구', undefined, undefined)
  })

  it('can still explicitly discard a damaged placement', () => {
    showMap()
    view.job.steps[1] = { ...view.job.steps[1], state: 'done', canConfirm: false }
    view.job.steps[2] = { ...view.job.steps[2], state: 'failed', placementRecovery: { step: '05-map', message: '손상된 배치', backup: null } }
    view.job.current = '05-map'
    render()
    click('배치를 버리고 다시 만들기')
    expect(h.redo).toHaveBeenCalledWith('g', 'village', '05-map', '배치를 버리고 다시 만들기', true)
  })
})
