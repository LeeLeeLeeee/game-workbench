// WP-1.5 (2026-11-25): 설정 and 기준 saves without a button (useSaveQueue, formerly useDebounced): the latest edit is
// written after 400 ms of quiet, saves run one after another, leaving writes what still waits, and the state says
// 저장 중 / 저장됨 / 실패. Runs with a small React stand-in (no DOM) and fake timers.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPendingSaves } from '../../src/renderer/wb/pendingSaves'
import { useSaveQueue } from '../../src/renderer/wb/useSaveQueue'
import { renderOnce, resetHooks, unmountHooks } from '../fixtures/react-hooks'

vi.mock('react', async (original) => ({
  ...await original<typeof import('react')>(), ...(await import('../fixtures/react-hooks')).hookStandIns
}))

const render = (): ReturnType<typeof useSaveQueue> => renderOnce(useSaveQueue)
const settle = async (): Promise<void> => { for (let n = 0; n < 5; n++) await Promise.resolve() }

beforeEach(() => {
  resetHooks()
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
    unmountHooks()
    await settle()
    expect(writes).toEqual(['kept'])
  })

  it('the app closing writes what waits; once the screen closed and its save is done nothing is left to wait for', async () => {
    const writes: string[] = []
    render().schedule(async () => { writes.push('a') })
    await flushPendingSaves()
    expect(writes).toEqual(['a'])
    render().schedule(async () => { writes.push('b') })
    unmountHooks()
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
