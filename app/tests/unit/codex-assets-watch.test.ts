import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MainContext } from '../../src/main/context'
import type { GameEntry } from '../../src/shared/types'

interface WatchDouble { handlers: Map<string, (...args: unknown[]) => void>; closed: boolean; close: () => Promise<void>; on: (name: string, fn: (...args: unknown[]) => void) => WatchDouble
  getWatched: () => Record<string, string[]>; add: (paths: string[]) => void }
const h = vi.hoisted(() => ({ watchers: [] as WatchDouble[], mtimes: new Map<string, number>(), dirtyNow: false, events: [] as unknown[], maxLive: 0 }))
vi.mock('chokidar', () => ({ watch: () => {
  const watcher: WatchDouble = { handlers: new Map(), closed: false,
    close: async () => { watcher.closed = true },
    on: (name, fn) => { watcher.handlers.set(name, fn); return watcher },
    // 2026-11-15: after an art/make change the watcher adds folders chokidar missed (getWatched); this double watches every folder.
    getWatched: () => Object.fromEntries([...h.mtimes.keys()].map((dir) => [dir, []])), add: () => undefined
  }
  h.watchers.push(watcher)
  h.maxLive = Math.max(h.maxLive, h.watchers.filter((w) => !w.closed).length)
  return watcher
} }))
vi.mock('node:fs', async (original) => ({ ...await original<typeof import('node:fs')>(),
  statSync: (dir: string) => { if (!h.mtimes.has(dir)) throw new Error('ENOENT'); return { mtimeMs: h.dirtyNow ? Date.now() : h.mtimes.get(dir) } },
  readdirSync: (dir: string) => [...h.mtimes.keys()].filter((path) => path.startsWith(`${dir}/`) && !path.slice(dir.length + 1).includes('/')).map((path) => ({ name: path.slice(dir.length + 1), isDirectory: () => true }))
}))
vi.mock('../../src/main/maker/store', () => ({ makeDir: (game: string) => `${game}/art/make` }))
vi.mock('../../src/main/maker/asepriteBridge', () => ({ syncAsepriteHosts: () => undefined }))
vi.mock('../../src/main/workbench', () => ({ settingsPath: (game: string) => `${game}/.workbench/settings.json`, readSettings: () => ({ characterDir: 'assets/characters' }) }))

let watcherApi: typeof import('../../src/main/watch')
const game: GameEntry = { id: 'g', path: '/game', name: 'Game', godotPath: null }
const emit = (watcher: WatchDouble, name: string, ...args: unknown[]) => watcher.handlers.get(name)?.(...args)
const ctx: MainContext = { getWindow: () => null, emit: (_channel, payload) => { h.events.push(payload) } }
beforeEach(async () => {
  vi.resetModules(); vi.useFakeTimers(); vi.setSystemTime(100_000)
  h.watchers = []; h.events = []; h.dirtyNow = false; h.maxLive = 0; h.mtimes.clear()
  for (const dir of ['/game', '/game/gym', '/game/art', '/game/art/make', '/game/assets', '/game/assets/characters']) h.mtimes.set(dir, 0)
  watcherApi = await import('../../src/main/watch')
  watcherApi.startWatchers(ctx); watcherApi.syncWatchers([game])
})
afterEach(() => { watcherApi.syncWatchers([]); vi.clearAllTimers(); vi.useRealTimers() })

describe('watch rescan timing without platform filesystem permissions', () => {
  it('stops rescanning by 30 seconds and closes all replacement watchers on removal', () => {
    h.dirtyNow = true
    for (let n = 0; n < 40; n++) {
      vi.advanceTimersByTime(1001)
      emit(h.watchers.at(-1)!, 'ready')
    }
    const count = h.watchers.length
    vi.advanceTimersByTime(60_000); emit(h.watchers.at(-1)!, 'ready')
    expect(h.watchers.length).toBe(count)
    expect(count).toBeLessThanOrEqual(31)
    expect(h.maxLive).toBeLessThanOrEqual(2)
    expect(h.watchers.filter((w) => !w.closed)).toHaveLength(1)
    watcherApi.syncWatchers([])
    expect(h.watchers.every((w) => w.closed)).toBe(true)
  })
  it('coalesces an event reported by both the retiring and replacement watchers', () => {
    h.mtimes.set('/game/art/make', 100_001); vi.advanceTimersByTime(10)
    const old = h.watchers[0]; emit(old, 'ready')
    const current = h.watchers.at(-1)!
    expect(current).not.toBe(old)
    expect(old.closed).toBe(false)
    h.events = []
    emit(old, 'all', 'change', '/game/art/make/potion/status.json')
    emit(current, 'all', 'change', '/game/art/make/potion/status.json')
    vi.advanceTimersByTime(201)
    expect(h.events).toEqual([{ gameId: 'g', scope: 'maker' }])
    emit(current, 'ready'); expect(old.closed).toBe(true)
  })
  it('notifies every changed scope when two folders were missed during the first scan', () => {
    h.mtimes.set('/game/gym', 100_001); h.mtimes.set('/game/art/make', 100_001)
    vi.advanceTimersByTime(10); emit(h.watchers[0], 'ready')
    emit(h.watchers.at(-1)!, 'ready'); vi.advanceTimersByTime(1201)
    expect(h.events).toContainEqual({ gameId: 'g', scope: 'gym' })
    expect(h.events).toContainEqual({ gameId: 'g', scope: 'maker' })
  })
  it('does not let a recent game-root mtime hide a maker change from the rescan', () => {
    h.mtimes.set('/game', 100_001); h.mtimes.set('/game/art/make', 100_001)
    vi.advanceTimersByTime(10); emit(h.watchers[0], 'ready')
    emit(h.watchers.at(-1)!, 'ready'); vi.advanceTimersByTime(1201)
    expect(h.events).toContainEqual({ gameId: 'g', scope: 'maker' })
  })
  it('cancels pending notifications after a game is removed', () => {
    emit(h.watchers[0], 'all', 'change', '/game/art/make/potion/status.json')
    watcherApi.syncWatchers([]); vi.advanceTimersByTime(201)
    expect(h.events).toEqual([])
  })
})
