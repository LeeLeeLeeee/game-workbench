import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GymItemView } from '../../src/shared/types'

const h = vi.hoisted(() => ({ effects: [] as (() => void | (() => void))[], keys: [] as ((event: KeyboardEvent) => void)[], run: vi.fn() }))
vi.mock('react', async (original) => ({
  ...await original<typeof import('react')>(),
  useState: (initial: unknown) => [typeof initial === 'function' ? (initial as () => unknown)() : initial, vi.fn()],
  useRef: (initial: unknown) => ({ current: initial }),
  useEffect: (effect: () => void | (() => void)) => { h.effects.push(effect) },
  // (2차 V4) The page is a review screen: its "?" help (useScreenHelp) and the memoized help items.
  useMemo: (make: () => unknown) => make(),
  useContext: () => null,
  useId: () => 'id'
}))
import { GymItemPage } from '../../src/renderer/gym/GymItemPage'

class ElementStub {
  isContentEditable = false
  constructor(private tag: string) {}
  closest(selector: string): ElementStub | null { return selector.toUpperCase().split(/[, ]+/).includes(this.tag) ? this : null }
}
beforeEach(() => {
  h.effects = []; h.keys = []; h.run.mockReset().mockResolvedValue({ ok: true })
  vi.stubGlobal('HTMLElement', ElementStub)
  vi.stubGlobal('window', { wb: { gymRun: h.run }, addEventListener: (name: string, handler: (event: KeyboardEvent) => void) => { if (name === 'keydown') h.keys.push(handler) }, removeEventListener: vi.fn() })
  // Only parent handlers run; child elements are not rendered in this keyboard harness.
  const view = { name: 'jump', gameName: '게임', headerLine: [], session: null, showCards: false, statusLine: { sentence: '', runDisabledReason: null, playDisabledReason: null, primary: 'run' }, history: [] } as unknown as GymItemView
  GymItemPage({ gameId: 'g', view, selectRun: vi.fn(), refresh: vi.fn(), gymRevision: 0, tab: 'input', setTab: vi.fn(), selectInput: vi.fn(), evidence: false, resultNotice: null })
  h.effects.forEach((effect) => effect())
  expect(h.keys).toHaveLength(1)
})
afterEach(() => vi.unstubAllGlobals())

function press(tag: string, changes: Partial<KeyboardEvent> = {}): void {
  const event = { key: 'r', code: 'KeyR', target: new ElementStub(tag), preventDefault: vi.fn(), ...changes }
  h.keys[0](event as unknown as KeyboardEvent)
}
describe('bug memo typing and Gym keys', () => {
  it.each(['TEXTAREA', 'SELECT', 'INPUT'])('does not run R or Enter from a memo %s', (tag) => {
    press(tag)
    press(tag, { key: 'Enter', code: 'Enter' })
    press(tag, { shiftKey: true })
    expect(h.run).not.toHaveBeenCalled()
  })
  it('does not run R or Enter from inside a floating panel (bug memo editor, 항목 구성)', () => {
    // The stub matches the selector part it is named after: an element inside a [role="dialog"] panel.
    press('[ROLE="DIALOG"]')
    press('[ROLE="DIALOG"]', { key: 'Enter', code: 'Enter' })
    expect(h.run).not.toHaveBeenCalled()
  })
  it('ignores Korean composition and preserves R on the page background', () => {
    press('DIV', { isComposing: true })
    expect(h.run).not.toHaveBeenCalled()
    press('DIV')
    expect(h.run).toHaveBeenCalledWith('g', 'jump')
  })
})
