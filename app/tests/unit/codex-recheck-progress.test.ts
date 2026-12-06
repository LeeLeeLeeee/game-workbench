import { isValidElement, type ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { JobStep } from '../../src/shared/maker/job'
import { newSpec } from '../../src/shared/maker/spec'
import { ITEM_STEPS } from '../../src/shared/maker/steps'
import type { MakerView } from '../../src/shared/types'

// Stateful hook harness for the actual page's event handlers; no DOM/focus claims.
const h = vi.hoisted(() => ({ cursor: 0, slots: [] as unknown[], effects: [] as (() => void)[], dirty: false,
  deps: new Map<number, readonly unknown[] | undefined>(), cleanups: new Map<number, () => void>(),
  keys: new Set<(event: KeyboardEvent) => void>(), confirm: vi.fn(), redo: vi.fn(),
  run: null as unknown }))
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
  useId: () => 'final-test', useContext: () => null, useCallback: (fn: unknown) => fn,
  useEffect: (fn: () => void | (() => void), deps?: readonly unknown[]) => {
    const at = h.cursor++, old = h.deps.get(at)
    if (deps && old && deps.length === old.length && deps.every((v, i) => Object.is(v, old[i]))) return
    h.deps.set(at, deps)
    h.effects.push(() => { h.cleanups.get(at)?.(); const cleanup = fn(); if (cleanup) h.cleanups.set(at, cleanup); else h.cleanups.delete(at) })
  }
}))
vi.mock('../../src/renderer/ui', () => ({ Button: 'button', Badge: 'span', Icon: 'i', Spinner: 'span', ReviewLayout: 'div', ScreenHeader: 'header', useHelp: () => null, useScreenHelp: () => undefined, useNarrow: () => false }))
vi.mock('../../src/renderer/ui/useAgentRun', () => ({ useAgentRun: () => h.run }))
// 실행 in the 화면 머리 (2026-11-25) reads the agent settings; these harnesses render without them.
vi.mock('../../src/renderer/wb/AgentSettingsContext', async (original) => ({
  ...await original<typeof import('../../src/renderer/wb/AgentSettingsContext')>(),
  useAgentSettings: () => null
}))
vi.mock('../../src/renderer/ui/AgentHandoff', async (original) => ({ ...await original<typeof import('../../src/renderer/ui/AgentHandoff')>(), useStartRun: () => ({ agent: 'claude', start: async () => null }) }))
vi.mock('../../src/renderer/assets/maker/PartReview', () => ({ usePartReview: () => ({ data: null, preview: null, loading: false }), PartOrderPicture: () => null, PartPicture: () => null, PartReviewControls: () => null, PART_CONTROLS_HELP: { list: '', fix: '', suspects: '' } }))
import { DecisionDestination } from '../../src/renderer/ui/AgentDestination'
import { RunPanel } from '../../src/renderer/assets/maker/RunPanel'
import { Progress } from '../../src/renderer/assets/maker/Progress'
import { inner } from './progress-pieces'

type Element = ReactElement<Record<string, unknown>>
class ElementStub { isContentEditable = false; constructor(public tagName: string) {} }
let view: MakerView
let tree: unknown
const onRegistered = vi.fn(async (_name: string) => undefined)
const makerRegister = vi.fn()
function render(): void {
  for (let n = 0; n < 10; n++) {
    h.cursor = 0; h.dirty = false
    tree = Progress({ gameId: 'g', view, onChanged: () => undefined, onRequests: () => undefined, registered: false, onRegistered, layout: 'page' })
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
  h.cursor = 0; h.slots = []; h.effects = []; h.deps.clear(); h.cleanups.clear(); h.keys.clear(); h.run = null
  h.confirm.mockReset().mockResolvedValue({ ok: true }); h.redo.mockReset().mockResolvedValue({ ok: true })
  vi.stubGlobal('HTMLElement', ElementStub)
  onRegistered.mockClear(); makerRegister.mockReset().mockResolvedValue({ ok: true })
  vi.stubGlobal('window', { wb: { makerConfirm: h.confirm, makerRedo: h.redo, makerRegister, agentWaiting: async () => null, onChanged: () => () => undefined }, matchMedia: () => ({ matches: false }), setInterval: () => 1, clearInterval: () => undefined,
    addEventListener: (name: string, fn: (e: KeyboardEvent) => void) => { if (name === 'keydown') h.keys.add(fn) },
    removeEventListener: (name: string, fn: (e: KeyboardEvent) => void) => { if (name === 'keydown') h.keys.delete(fn) } })
  const spec = newSpec('item', { kind: 'item', item: { size: 24, held: false } }, new Date().toISOString(), [])
  if (!spec.ok) throw new Error('invalid fixture')
  const steps: JobStep[] = ITEM_STEPS.map((s, i) => ({ ...s, state: i < 3 ? 'done' : i === 3 ? 'needs_review' : 'pending', attempt: 1, outputs: [], candidates: [], checks: [{ id: 'fits', ok: true, detail: '' }], message: null, cause: null, diagnosis: null, waiting: null,
    canConfirm: i === 3, canRedo: true, canPick: false, canFix: false, fixable: false }))
  view = { char: 'item', dir: 'art/make/item', spec: spec.value, skeleton: null, locked: true, stale: false, sendProblems: [], command: '', runCommands: { claude: '', codex: '', agy: '' }, fileProblem: null, previews: {}, diagnoses: {}, touchReview: null,
    job: { kind: 'item', char: 'item', sent: true, started: true, updatedAt: new Date().toISOString(), steps, decisions: [], broken: null, stalled: false, current: '04-touch', hint: '' } }
  render()
})
afterEach(async () => { for (let n = 0; n < 10; n++) await Promise.resolve(); for (const cleanup of h.cleanups.values()) cleanup(); vi.unstubAllGlobals() })

const settle = async (): Promise<void> => { for (let n = 0; n < 20; n++) { await Promise.resolve(); render() } }
it('opens the installed asset from a current preview without invoking registration', async () => {
  for (const step of view.job.steps) { step.state = 'done'; step.canConfirm = false }
  view.job.current = null
  view.registration = { state: 'current', dir: 'assets/characters/item', files: [] }
  render()
  click('게임에 넣은 에셋 보기')
  await settle()
  expect(onRegistered).toHaveBeenCalledWith('item')
  expect(makerRegister).not.toHaveBeenCalled()
})

describe('recheck 5: viewed stage and decision behavior', () => {
  it('the visible redo button targets the viewed past stage and keeps it selected after success', async () => {
    click('1 디자인'); press('r', 'KeyR'); reason('다른 디자인'); click('다시 요청')
    await settle()
    expect(h.redo).toHaveBeenCalledExactlyOnceWith('g', 'item', '01-design', '다른 디자인', undefined, undefined)
    const selected = elements(tree).find((e) => e.props['aria-current'] === 'step')
    expect(textOf(selected)).toContain('디자인')
    press('Enter', 'Enter'); expect(h.confirm).not.toHaveBeenCalled()
  })
  it('redo on the active stage still targets the current pixel step', async () => {
    press('r', 'KeyR'); reason('픽셀을 다시'); press('r', 'KeyR'); await settle()
    expect(h.redo).toHaveBeenCalledWith('g', 'item', '04-touch', '픽셀을 다시', undefined, undefined)
  })
  it('redo a past non-review stage while the current finish is failed targets that viewed stage', async () => {
    for (const step of view.job.steps) { step.state = 'done'; step.canConfirm = false }
    view.job.steps[4].state = 'failed'; view.job.current = '05-item'; render()
    click('2 픽셀 그림'); press('r', 'KeyR'); reason('과거 픽셀'); press('r', 'KeyR'); await settle()
    expect(h.redo).toHaveBeenCalledWith('g', 'item', '04-touch', '과거 픽셀', undefined, undefined)
    expect(h.confirm).not.toHaveBeenCalled()
  })
  it('a future pending stage without redo permission never confirms or submits redo', () => {
    view.job.steps[4].canRedo = false; render(); click('3 마무리')
    press('Enter', 'Enter'); press('r', 'KeyR')
    expect(h.confirm).not.toHaveBeenCalled(); expect(h.redo).not.toHaveBeenCalled()
    expect(elements(tree).some((e) => e.type === 'textarea')).toBe(false)
  })
  it('a new active stage after past redo does not enable Enter on the selected old result', async () => {
    click('1 디자인'); press('r', 'KeyR'); reason('다시'); press('r', 'KeyR'); await settle()
    view.job.current = '01-design'; view.job.steps[0].state = 'running'; view.job.steps[0].canConfirm = false; view.job.steps[0].attempt = 2
    render(); press('Enter', 'Enter')
    expect(h.confirm).not.toHaveBeenCalled()
  })
})


it('shows one destination, beside the active decision or in the run panel on a past stage', async () => {
  h.run = { target: { kind: 'make', gameId: 'g', char: 'item' }, state: 'succeeded', denied: [], startedAt: '2026-01-01T00:00:00Z', endedAt: '2026-01-01T00:01:00Z' }
  // Progress shows the run panel after the first waiting status reply.
  await settle()
  const panel = (): Element => elements(tree).find((e) => e.type === RunPanel)!
  expect(panel().props.showDestination).toBe(false)
  const [, select] = panel().props.selection as [unknown, (id: 'codex') => void]
  select('codex'); render()
  expect(elements(tree).filter((e) => e.type === DecisionDestination).map((e) => e.props.manual)).toEqual(['codex'])
  click('1 디자인')
  expect(elements(tree).filter((e) => e.type === DecisionDestination)).toHaveLength(0)
  expect(panel().props.showDestination).toBe(true)
})
