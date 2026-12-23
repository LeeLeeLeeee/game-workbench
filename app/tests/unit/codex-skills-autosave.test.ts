import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PlaySaveResult } from '../../src/shared/types'

type EffectSlot = { deps: readonly unknown[]; cleanup: void | (() => void) }
const hooks = vi.hoisted(() => ({ cursor: 0, slots: [] as unknown[], pending: [] as (() => void)[], updated: false }))
// A lifecycle harness: effects clean up on dependency changes and unmount, promises remain real.
vi.mock('react', () => ({
  useState: (initial: unknown) => {
    const at = hooks.cursor++
    if (!(at in hooks.slots)) hooks.slots[at] = initial
    return [hooks.slots[at], (value: unknown) => {
      const next = typeof value === 'function' ? (value as (old: unknown) => unknown)(hooks.slots[at]) : value
      if (!Object.is(next, hooks.slots[at])) hooks.updated = true
      hooks.slots[at] = next
    }]
  },
  useRef: (initial: unknown) => {
    const at = hooks.cursor++
    if (!(at in hooks.slots)) hooks.slots[at] = { current: initial }
    return hooks.slots[at]
  },
  useEffect: (effect: () => void | (() => void), deps: readonly unknown[]) => {
    const at = hooks.cursor++
    const old = hooks.slots[at] as EffectSlot | undefined
    if (old && deps.length === old.deps.length && deps.every((value, n) => Object.is(value, old.deps[n]))) return
    hooks.pending.push(() => {
      old?.cleanup?.()
      hooks.slots[at] = { deps, cleanup: effect() } satisfies EffectSlot
    })
  }
}))
import { flushPendingSaves } from '../../src/renderer/wb/pendingSaves'
import { saveText, useAutosave, type SaveState } from '../../src/renderer/skills/autosave'

let version: string, dirty: boolean, problems: number
let save: () => Promise<PlaySaveResult>
function render(): SaveState {
  for (let n = 0; n < 20; n++) {
    hooks.cursor = 0; hooks.pending = []; hooks.updated = false
    const state = useAutosave(version, dirty, problems, save)
    for (const effect of hooks.pending) effect()
    if (!hooks.updated) return state
  }
  throw new Error('hook did not settle')
}
function unmount(): void {
  for (const slot of hooks.slots) {
    if (typeof slot === 'object' && slot !== null && 'cleanup' in slot) (slot as EffectSlot).cleanup?.()
  }
}
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}
beforeEach(() => {
  vi.useFakeTimers(); hooks.slots = []; hooks.pending = []; hooks.updated = false
  version = 'one'; dirty = true; problems = 0
  save = vi.fn(async (): Promise<PlaySaveResult> => ({ ok: true, id: 'skill-1' }))
})
afterEach(() => { unmount(); vi.useRealTimers() })

describe('independent autosave lifecycle and races', () => {
  it('debounces rapid edits and saves only the latest input', async () => {
    render(); await vi.advanceTimersByTimeAsync(300)
    version = 'two'; render(); await vi.advanceTimersByTimeAsync(300)
    version = 'three'; render(); await vi.advanceTimersByTimeAsync(399)
    expect(save).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(save).toHaveBeenCalledOnce(); expect(render()).toEqual({ kind: 'saved' })
  })
  it('does not call a dirty value saved during its 400 ms debounce', () => {
    expect(saveText(render())).not.toBe('저장됨')
  })
  it('blocks invalid input and resumes after it is fixed', async () => {
    render(); problems = 2; render()
    await vi.advanceTimersByTimeAsync(1000)
    expect(save).not.toHaveBeenCalled(); expect(render()).toEqual({ kind: 'invalid', count: 2 })
    problems = 0; version = 'fixed'; render(); await vi.advanceTimersByTimeAsync(400)
    expect(save).toHaveBeenCalledOnce()
  })
  it('displays a failed save and retries on a subsequent edit', async () => {
    save = vi.fn().mockResolvedValueOnce({ ok: false, message: 'disk full' }).mockResolvedValueOnce({ ok: true, id: 'skill-1' })
    render(); await vi.advanceTimersByTimeAsync(400)
    expect(saveText(render())).toContain('저장 실패 · disk full')
    await vi.advanceTimersByTimeAsync(4000); expect(save).toHaveBeenCalledOnce()
    version = 'retry'; render(); await vi.advanceTimersByTimeAsync(400)
    expect(save).toHaveBeenCalledTimes(2); expect(render()).toEqual({ kind: 'saved' })
  })
  it('displays a rejected promise as a save failure', async () => {
    save = vi.fn().mockRejectedValue(new Error('permission denied'))
    render(); await vi.advanceTimersByTimeAsync(400)
    expect(saveText(render())).toContain('permission denied')
  })
  it('keeps the newest value when an older in-flight save completes last', async () => {
    const first = deferred<PlaySaveResult>(), second = deferred<PlaySaveResult>()
    let disk = ''
    save = () => {
      const snapshot = version
      return (snapshot === 'one' ? first.promise : second.promise).then((result) => { disk = snapshot; return result })
    }
    render(); await vi.advanceTimersByTimeAsync(400)
    version = 'two'; render(); await vi.advanceTimersByTimeAsync(400)
    second.resolve({ ok: true, id: 'skill-1' }); await Promise.resolve(); await Promise.resolve()
    first.resolve({ ok: true, id: 'skill-1' })
    // (2026-11-15, Claude) Saves now run one at a time: the newer one starts only after the older one finished, so it
    // lands a few microtasks later than two awaits. The requirement (the newest value is the one left) is unchanged.
    for (let n = 0; n < 6; n++) await Promise.resolve()
    expect(disk).toBe('two')
  })
  it.each(['뒤로 가기', '다른 스킬로 이동'])('preserves the last edit on %s before 400 ms', async () => {
    render(); await vi.advanceTimersByTimeAsync(399)
    unmount(); hooks.slots = []
    await vi.advanceTimersByTimeAsync(1000)
    expect(save).toHaveBeenCalledOnce()
  })
  it('sends a failed save once more on leaving, with the newest value', async () => {
    save = vi.fn().mockResolvedValueOnce({ ok: false, message: 'disk full' }).mockResolvedValue({ ok: true, id: 'skill-1' })
    render(); await vi.advanceTimersByTimeAsync(400)
    unmount(); hooks.slots = []
    await vi.advanceTimersByTimeAsync(1000)
    expect(save).toHaveBeenCalledTimes(2)
  })
  it('does not send a failed save on leaving once the edit was taken back or made invalid', async () => {
    save = vi.fn().mockResolvedValue({ ok: false, message: 'disk full' })
    render(); await vi.advanceTimersByTimeAsync(400)
    dirty = false; render()
    unmount(); hooks.slots = []
    await vi.advanceTimersByTimeAsync(1000)
    expect(save).toHaveBeenCalledOnce()
  })
  it('the app closing writes the waiting edit at once and waits for it', async () => {
    const written = deferred<PlaySaveResult>()
    save = vi.fn(() => written.promise)
    render()
    let closed = false
    const flushed = flushPendingSaves().then(() => { closed = true })
    expect(save).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(1000)
    expect(closed).toBe(false)
    written.resolve({ ok: true, id: 'skill-1' })
    await flushed
    expect(save).toHaveBeenCalledOnce()
  })
})
