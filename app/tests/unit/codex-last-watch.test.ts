import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { FSWatcher } from 'chokidar'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChangedEvent } from '../../src/shared/types'

const h = vi.hoisted(() => ({ watchers: [] as FSWatcher[] }))
vi.mock('chokidar', async (importOriginal) => {
  const original = await importOriginal<typeof import('chokidar')>()
  return { ...original, watch: (...args: Parameters<typeof original.watch>) => {
    const watcher = original.watch(...args)
    h.watchers.push(watcher)
    return watcher
  } }
})

let game = ''
let events: ChangedEvent[] = []
beforeEach(() => {
  vi.resetModules(); h.watchers.length = 0; events = []
  game = mkdtempSync(join(tmpdir(), 'codex-last-watch-'))
  mkdirSync(join(game, 'art/make/known'), { recursive: true })
  writeFileSync(join(game, 'art/make/known/status.json'), '{}')
})
afterEach(async () => {
  const { watchGame } = await import('../../src/main/watch')
  watchGame(null)
  vi.useRealTimers()
  await Promise.all(h.watchers.map((w) => w.close()))
  rmSync(game, { recursive: true, force: true })
})
async function arm(): Promise<FSWatcher> {
  const { startWatchers, watchGame } = await import('../../src/main/watch')
  startWatchers({ getWindow: () => null, emit: (_channel, payload) => events.push(payload as ChangedEvent) })
  watchGame({ id: 'g', path: game, name: 'G', godotPath: null })
  const w = h.watchers[0]
  await new Promise<void>((done) => w.once('ready', done))
  return w
}
async function armWithFakeTime(): Promise<FSWatcher> {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const watcher = await arm()
  // Avoid deliberately changing directories during the separate startup-rescan window.
  await vi.advanceTimersByTimeAsync(1000)
  return watcher
}
const flushDebounce = () => vi.advanceTimersByTimeAsync(200)

describe('last: adding missed directories with real chokidar', () => {
  it('adds all missed siblings once, removes deleted directories, and emits once per burst', async () => {
    const watcher = await armWithFakeTime()
    const dirs = ['alpha', 'beta', 'gamma'].map((n) => resolve(game, 'art/make', n))
    for (const dir of dirs) mkdirSync(dir)
    // Deliver the source event explicitly: OS delivery is restricted in this sandbox.
    watcher.emit('all', 'change', join(game, 'art/make/known/status.json'))
    await vi.waitFor(() => expect(dirs.every((d) => d in watcher.getWatched())).toBe(true), { timeout: 3000 })
    await flushDebounce(); events = []
    // Model the reported missing-registration state without unwatch()'s explicit ignore semantics.
    const getWatched = watcher.getWatched.bind(watcher)
    const watched = getWatched()
    const missing = Object.fromEntries(Object.entries(watched).filter(([path]) => !dirs.slice(1).includes(path)))
    vi.spyOn(watcher, 'getWatched').mockReturnValueOnce(missing)
    const add = vi.spyOn(watcher, 'add')
    const json = join(game, 'art/make/known/status.json')
    watcher.emit('all', 'change', json)
    watcher.emit('all', 'change', json)
    await flushDebounce()
    expect(add.mock.calls.some(([paths]) => Array.isArray(paths) && dirs.slice(1).every((d) => paths.includes(d)))).toBe(true)
    expect(dirs.every((d) => d in watcher.getWatched())).toBe(true)
    expect(events.filter((e) => e.scope === 'maker')).toHaveLength(1)
    add.mockClear(); events = []
    watcher.emit('all', 'change', json); await flushDebounce()
    expect(add).not.toHaveBeenCalled()
    expect(events.filter((e) => e.scope === 'maker')).toHaveLength(1)
    rmSync(dirs[1], { recursive: true })
    await vi.waitFor(() => expect(dirs[1] in watcher.getWatched()).toBe(false), { timeout: 3000 })
    add.mockClear()
    watcher.emit('all', 'change', json); await flushDebounce()
    expect(add).not.toHaveBeenCalled()
    expect(dirs[1] in watcher.getWatched()).toBe(false)
  }, 10000)

  it('emits only one maker change after consecutive status writes', async () => {
    const extra = join(game, 'art/make/extra')
    mkdirSync(extra)
    const addedStatus = join(extra, 'status.json')
    writeFileSync(addedStatus, '{}')
    const watcher = await arm()
    // Let any startup notifications from the fixture writes finish before counting the burst.
    await new Promise(resolve => setTimeout(resolve, 1500))
    events = []
    const seen = new Set<string>()
    watcher.on('change', path => seen.add(path))
    const files = [join(game, 'art/make/known/status.json'), addedStatus]
    const change = { gameId: 'g', scope: 'maker' }
    for (const file of files) writeFileSync(file, '{"state":"review"}')
    await vi.waitFor(() => {
      expect(seen).toEqual(new Set(files))
      expect(events).toContainEqual(change)
    }, { timeout: 3000 })
    await new Promise(resolve => setTimeout(resolve, 300))
    expect(events).toEqual([change])
  })

  it('closes added watchers and cancels a pending notification when a game is removed', async () => {
    const watcher = await armWithFakeTime()
    const extra = join(game, 'art/make/extra')
    mkdirSync(extra); watcher.emit('all', 'change', join(game, 'art/make/known/status.json'))
    await vi.waitFor(() => expect(extra in watcher.getWatched()).toBe(true), { timeout: 3000 })
    events = []
    watcher.emit('all', 'change', join(game, 'art/make/known/status.json'))
    const { watchGame } = await import('../../src/main/watch')
    watchGame(null); await flushDebounce()
    expect(events).toHaveLength(0)
    expect(watcher.closed).toBe(true)
  })
})
