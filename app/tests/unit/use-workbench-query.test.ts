// WP-1.5 (2026-11-25): one read-and-follow hook for screens that read from the app and read again when its files change.
// Runs with a small React stand-in (no DOM); the app API comes from WorkbenchClientContext.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChangedEvent, WorkbenchApi } from '../../src/shared/types'
import { useWorkbenchQuery, type WorkbenchQuery } from '../../src/renderer/wb/useWorkbenchQuery'

type Slot = { value?: unknown; deps?: readonly unknown[]; cleanup?: () => void }
const hooks = vi.hoisted(() => ({ cursor: 0, slots: [] as Slot[], effects: [] as (() => void)[], wb: null as unknown }))
vi.mock('react', async (original) => {
  const slot = (): Slot => hooks.slots[hooks.cursor++] ??= {}
  const same = (a?: readonly unknown[], b?: readonly unknown[]): boolean => !!a && !!b && a.length === b.length && a.every((d, i) => Object.is(d, b[i]))
  return { ...await original<typeof import('react')>(),
    useContext: () => hooks.wb,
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

type Pending = { resolve: (v: string) => void; reject: (e: Error) => void }
let reads: Pending[]
let listeners: Set<(e: ChangedEvent) => void>
const fetcher = (): Promise<string> => new Promise((resolve, reject) => { reads.push({ resolve, reject }) })
function render(deps: readonly unknown[] = ['a'], gameId = 'g'): WorkbenchQuery<string> {
  hooks.cursor = 0
  const value = useWorkbenchQuery(fetcher, deps, { gameId, scopes: ['maker', 'assets'] })
  for (const effect of hooks.effects.splice(0)) effect()
  return value
}
const flush = async (): Promise<void> => { for (let n = 0; n < 5; n++) await Promise.resolve() }
const changed = (event: ChangedEvent): void => { for (const l of [...listeners]) l(event) }

beforeEach(() => {
  hooks.slots = []
  hooks.effects = []
  reads = []
  listeners = new Set()
  hooks.wb = { onChanged: (l: (e: ChangedEvent) => void) => { listeners.add(l); return () => listeners.delete(l) } } as Partial<WorkbenchApi>
})

describe('useWorkbenchQuery', () => {
  it('reads once, then lands the value', async () => {
    expect(render()).toMatchObject({ data: null, loading: true, error: null })
    expect(reads).toHaveLength(1)
    reads[0].resolve('one')
    await flush()
    expect(render()).toMatchObject({ data: 'one', loading: false, error: null })
  })

  it('keeps the last value when a read fails and clears the problem on the next one', async () => {
    render()
    reads[0].resolve('one')
    await flush()
    render().reload()
    reads[1].reject(new Error('읽지 못함'))
    await flush()
    expect(render()).toMatchObject({ data: 'one', loading: false, error: '읽지 못함' })
    render().reload()
    reads[2].resolve('two')
    await flush()
    expect(render()).toMatchObject({ data: 'two', error: null })
  })

  it('reads again only for a watched scope of this game', async () => {
    render()
    reads[0].resolve('one')
    await flush()
    changed({ gameId: 'other', scope: 'maker' })
    changed({ gameId: 'g', scope: 'gym' })
    changed({ gameId: null, scope: 'maker' })
    expect(reads).toHaveLength(1)
    changed({ gameId: 'g', scope: 'assets' })
    expect(reads).toHaveLength(2)
  })

  it('runs one read at a time and lands only the newest', async () => {
    render()
    changed({ gameId: 'g', scope: 'maker' })
    changed({ gameId: 'g', scope: 'maker' })
    expect(reads).toHaveLength(1)
    reads[0].resolve('stale')
    await flush()
    expect(reads).toHaveLength(2)
    expect(render().data).toBeNull()
    reads[1].resolve('fresh')
    await flush()
    expect(render()).toMatchObject({ data: 'fresh', loading: false })
  })

  it('drops a read of the previous deps and stops following once closed', async () => {
    render(['a'])
    render(['b'])
    expect(reads).toHaveLength(2)
    reads[1].resolve('b')
    await flush()
    reads[0].resolve('a')
    await flush()
    expect(render(['b']).data).toBe('b')
    for (const s of hooks.slots) s.cleanup?.()
    changed({ gameId: 'g', scope: 'maker' })
    expect(reads).toHaveLength(2)
  })
})
