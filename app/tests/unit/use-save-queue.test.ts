// WP-1.5 (2026-11-25): 설정 and 기준 saves without a button (useSaveQueue, formerly useDebounced): the latest edit is
// written after 400 ms of quiet, saves run one after another, leaving writes what still waits, and the state says
// 저장 중 / 저장됨 / 실패. Runs with a small React stand-in (no DOM) and fake timers.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPendingSaves } from '../../src/renderer/wb/pendingSaves'
import { useSaveQueue } from '../../src/renderer/wb/useSaveQueue'

type Slot = { value?: unknown; deps?: readonly unknown[]; cleanup?: () => void }
const hooks = vi.hoisted(() => ({ cursor: 0, slots: [] as Slot[], effects: [] as (() => void)[] }))
vi.mock('react', async (original) => {
  const slot = (): Slot => hooks.slots[hooks.cursor++] ??= {}
  const same = (a?: readonly unknown[], b?: readonly unknown[]): boolean => !!a && !!b && a.length === b.length && a.every((d, i) => Object.is(d, b[i]))
  return { ...await original<typeof import('react')>(),
    useState: (initial: unknown) => {
      const state = slot()
      if (!('value' in state)) state.value = initial
      return [state.value, (next: unknown) => { state.value = typeof next === 'function' ? (next as (v: unknown) => unknown)(state.value) : next }]
    },
    useRef: (initial: unknown) => { const s = slot(); return s.value ??= { current: initial } },
    useCallback: (fn: unknown, deps: readonly unknown[]) => { const s = slot(); if (!same(s.deps, deps)) { s.deps = deps; s.value = fn } return s.value },
    useEffect: (fn: () => void | (() => void), deps?: readonly unknown[]) => {
      const state = slot()
      if (same(deps, state.deps)) return
      state.deps = deps
      hooks.effects.push(() => { state.cleanup?.(); state.cleanup = fn() || undefined })
    }
  }
})

function render(): ReturnType<typeof useSaveQueue> {
  hooks.cursor = 0
  const value = useSaveQueue()
  for (const effect of hooks.effects.splice(0)) effect()
  return value
}
const settle = async (): Promise<void> => { for (let n = 0; n < 5; n++) await Promise.resolve() }

beforeEach(() => {
  hooks.slots = []
  hooks.effects = []
  vi.useFakeTimers()
  vi.stubGlobal('window', { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout })
})
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

describe('useSaveQueue', () => {
  it('writes only the latest edit after 400 ms of quiet', async () => {
    const writes: string[] = []
    expect(render().state).toEqual({ kind: 'idle' })
    render().schedule(async () => { writes.push('a') })
    vi.advanceTimersByTime(300)
    render().schedule(async () => { writes.push('b') })
    expect(render().state).toEqual({ kind: 'saving' })
    vi.advanceTimersByTime(399)
    expect(writes).toEqual([])
    vi.advanceTimersByTime(1)
    await settle()
    expect(writes).toEqual(['b'])
    expect(render().state).toEqual({ kind: 'saved' })
  })

  it('runs flushed jobs one after another and resolves flush after the last', async () => {
    const order: string[] = []
    let finishFirst = (): void => undefined
    render().schedule(() => new Promise<void>((done) => { order.push('first start'); finishFirst = () => { order.push('first end'); done() } }))
    void render().flush()
    render().schedule(async () => { order.push('second') })
    const last = render().flush()
    await settle()
    expect(order).toEqual(['first start'])
    finishFirst()
    await last
    expect(order).toEqual(['first start', 'first end', 'second'])
  })

  it('says why the last save failed, and saved again after the next one', async () => {
    render().schedule(async () => { throw new Error('쓰기 실패') })
    await render().flush().catch(() => undefined)
    await settle()
    expect(render().state).toEqual({ kind: 'error', message: '쓰기 실패' })
    render().schedule(async () => undefined)
    await render().flush()
    await settle()
    expect(render().state).toEqual({ kind: 'saved' })
  })

  it('writes what still waits when the screen closes', async () => {
    const writes: string[] = []
    render().schedule(async () => { writes.push('kept') })
    for (const s of hooks.slots) s.cleanup?.()
    await settle()
    expect(writes).toEqual(['kept'])
  })

  it('the app closing writes what waits; once the screen closed and its save is done nothing is left to wait for', async () => {
    const writes: string[] = []
    render().schedule(async () => { writes.push('a') })
    await flushPendingSaves()
    expect(writes).toEqual(['a'])
    render().schedule(async () => { writes.push('b') })
    for (const slot of hooks.slots) slot.cleanup?.()
    await settle()
    expect(writes).toEqual(['a', 'b'])
    await flushPendingSaves()
    expect(writes).toEqual(['a', 'b'])
  })

  it('flush sends a failed save again until it goes through or is discarded', async () => {
    let fail = true
    const job = vi.fn(async () => { if (fail) throw new Error('disk full') })
    render().schedule(job)
    await expect(render().flush()).rejects.toThrow('disk full')
    await expect(render().flush()).rejects.toThrow('disk full')
    fail = false
    await render().flush()
    await render().flush()
    expect(job).toHaveBeenCalledTimes(3)
    fail = true
    render().schedule(job)
    await expect(render().flush()).rejects.toThrow('disk full')
    render().discard()
    await render().flush()
    expect(job).toHaveBeenCalledTimes(4)
  })
})
