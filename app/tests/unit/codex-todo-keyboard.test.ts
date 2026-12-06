import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { JobStep } from '../../src/shared/maker/job'
import { newSpec } from '../../src/shared/maker/spec'
import { ITEM_STEPS } from '../../src/shared/maker/steps'
import type { MakerView } from '../../src/shared/types'

const h = vi.hoisted(() => ({ effects: [] as (() => void | (() => void))[], confirm: vi.fn(), keys: [] as ((event: KeyboardEvent) => void)[] }))
// Run the production component's key handler without launching Electron or rendering child components.
vi.mock('react', async (original) => ({
  ...await original<typeof import('react')>(),
  useLayoutEffect: () => undefined,
  useState: (initial: unknown) => [typeof initial === 'function' ? (initial as () => unknown)() : initial, vi.fn()],
  useRef: () => ({ current: null }), useId: () => 'test-id', useMemo: (make: () => unknown) => make(),
  useEffect: (effect: () => void | (() => void)) => { h.effects.push(effect) },
  // The review screen's context (help, 할 일 list) and window width are read outside a render here.
  useContext: () => null, useCallback: (fn: unknown) => fn, useSyncExternalStore: (_subscribe: unknown, read: () => unknown) => read()
}))
vi.mock('../../src/renderer/ui/useAgentRun', () => ({ useAgentRun: () => null }))
// 실행 in the 화면 머리 (2026-11-25) reads the agent settings; these harnesses render without them.
vi.mock('../../src/renderer/wb/AgentSettingsContext', async (original) => ({
  ...await original<typeof import('../../src/renderer/wb/AgentSettingsContext')>(),
  useAgentSettings: () => null
}))
vi.mock('../../src/renderer/ui/AgentHandoff', async (original) => ({ ...await original<typeof import('../../src/renderer/ui/AgentHandoff')>(), useStartRun: () => ({ agent: 'claude', start: async () => null }) }))
vi.mock('../../src/renderer/assets/maker/PartReview', () => ({ usePartReview: () => ({ data: null, preview: null, loading: false }), PartOrderPicture: () => null, PartPicture: () => null, PartReviewControls: () => null, PART_CONTROLS_HELP: { list: '', fix: '', suspects: '' } }))
import { Progress } from '../../src/renderer/assets/maker/Progress'

class ElementStub { isContentEditable = false; constructor(public tagName: string) {} }
beforeEach(() => {
  h.effects = []; h.keys = []; h.confirm.mockReset().mockResolvedValue({ ok: true })
  vi.stubGlobal('HTMLElement', ElementStub)
  vi.stubGlobal('window', {
    wb: { makerConfirm: h.confirm, agentWaiting: async () => null, onChanged: () => () => undefined }, matchMedia: () => ({ matches: false }),
    setInterval: () => 1, clearInterval: () => undefined,
    addEventListener: (name: string, handler: (e: KeyboardEvent) => void) => { if (name === 'keydown') h.keys.push(handler) },
    removeEventListener: () => undefined
  })
  const spec = newSpec('item', { kind: 'item', item: { size: 24, held: false } }, '2026-11-14T09:00:00Z', [])
  if (!spec.ok) throw new Error('bad fixture')
  const steps: JobStep[] = ITEM_STEPS.map((s, i) => ({ ...s, state: i < 3 ? 'done' : i === 3 ? 'needs_review' : 'pending', attempt: 1, outputs: [], candidates: [], checks: [{ id: 'fits', ok: true, detail: '' }], message: null, cause: null, diagnosis: null, waiting: null,
    canConfirm: i === 3, canRedo: true, canPick: false, canFix: false, fixable: false }))
  const view: MakerView = { char: 'item', dir: 'art/make/item', spec: spec.value, skeleton: null, locked: true, stale: false, sendProblems: [], command: '/make item', runCommands: { claude: '', codex: '', agy: '' }, fileProblem: null, previews: {}, diagnoses: {}, touchReview: null,
    job: { kind: 'item', char: 'item', sent: true, started: true, updatedAt: '2026-11-14T09:00:00Z', steps, decisions: [], broken: null, stalled: false, current: '04-touch', hint: '' } }
  Progress({ gameId: 'g', view, onChanged: () => undefined, onRequests: () => undefined, registered: false, onRegistered: async () => undefined, layout: 'decision' })
  for (const effect of h.effects) effect()
  expect(h.keys).toHaveLength(1)
})
afterEach(() => vi.unstubAllGlobals())

function press(tagName: string, changes: Partial<KeyboardEvent> = {}) {
  const target = new ElementStub(tagName)
  const event = { key: 'Enter', code: 'Enter', target, metaKey: false, ctrlKey: false, altKey: false, repeat: false, isComposing: false, defaultPrevented: false, preventDefault: vi.fn(), ...changes }
  // A minimal event fixture is sufficient for the production handler's read-only checks.
  h.keys[0](event as unknown as KeyboardEvent)
}
describe('independent decision keyboard activation', () => {
  it('confirms Enter on the decision background', () => { press('DIV'); expect(h.confirm).toHaveBeenCalledOnce() })
  it.each(['INPUT', 'TEXTAREA', 'SELECT'])('does not confirm while typing in %s', (tag) => { press(tag); expect(h.confirm).not.toHaveBeenCalled() })
  it('does not confirm during Korean IME composition or key repeat', () => {
    press('DIV', { isComposing: true }); press('DIV', { repeat: true }); expect(h.confirm).not.toHaveBeenCalled()
  })
  it('does not turn Enter on the focused redo button into confirmation', () => { press('BUTTON'); expect(h.confirm).not.toHaveBeenCalled() })
  it('respects a child control that already prevented the keyboard event', () => { press('DIV', { defaultPrevented: true }); expect(h.confirm).not.toHaveBeenCalled() })
})
