import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import type { EventEmitter } from 'node:events'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChangedEvent } from '../../src/shared/types'

type FakeWatcher = EventEmitter & { close: ReturnType<typeof vi.fn> }
const h = vi.hoisted(() => ({ watchers: [] as FakeWatcher[] }))
vi.mock('chokidar', async () => {
  const { EventEmitter } = await import('node:events')
  return { watch: vi.fn(() => {
    const watcher = Object.assign(new EventEmitter(), { close: vi.fn(async () => undefined) })
    h.watchers.push(watcher)
    return watcher
  }) }
})
vi.mock('../../src/main/maker/asepriteBridge', () => ({ syncAsepriteHosts: vi.fn() }))
import { startWatchers, syncWatchers } from '../../src/main/watch'

let root: string, events: ChangedEvent[]
const start = Date.UTC(2026, 10, 15)
function stamp(path: string, ms: number): void { utimesSync(path, ms / 1000, ms / 1000) }
function oldTree(path: string): void {
  for (const entry of readdirSync(path, { withFileTypes: true })) if (entry.isDirectory()) oldTree(join(path, entry.name))
  stamp(path, start - 1000)
}
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(start); h.watchers = []; events = []
  root = mkdtempSync(join(tmpdir(), 'codex-skills-watch-'))
  for (const dir of ['gym', 'art/make/knight', 'assets/characters/knight', 'assets/effects/ring-1', 'assets/skills/skill-1', '.workbench']) mkdirSync(join(root, dir), { recursive: true })
  writeFileSync(join(root, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: null, palette: null }))
  oldTree(root)
  startWatchers({ getWindow: () => null, emit: (_channel, event) => { events.push(event as ChangedEvent) } })
})
afterEach(() => { syncWatchers([]); vi.useRealTimers(); rmSync(root, { recursive: true, force: true }) })
const arm = () => syncWatchers([{ id: 'g', path: root, name: 'Game', godotPath: null }])

describe('independent watcher rescan boundaries', () => {
  it('does not notify old, unrelated sections when only the asset section changes', async () => {
    arm(); await vi.advanceTimersByTimeAsync(10)
    stamp(join(root, 'assets/characters/knight'), start + 5)
    h.watchers[0].emit('ready')
    await vi.advanceTimersByTimeAsync(200)
    expect(events).toEqual([{ gameId: 'g', scope: 'assets' }])
  })
  it('does not interpret pre-arm sub-millisecond timestamps as new changes', async () => {
    // Date.now() truncates to integer ms; stat.mtimeMs retains the fractional part.
    stamp(join(root, 'gym'), start + 0.5)
    stamp(join(root, 'art/make'), start + 0.5)
    stamp(join(root, 'assets/effects'), start + 0.5)
    expect(statSync(join(root, 'gym')).mtimeMs).toBeGreaterThan(start)
    arm(); h.watchers[0].emit('ready'); await vi.advanceTimersByTimeAsync(200)
    expect(events).toEqual([])
  })
  it('does not replay one metadata creation after its debounce notification was delivered', async () => {
    arm()
    await vi.advanceTimersByTimeAsync(10)
    const metadata = join(root, 'assets/characters/knight/asset.json')
    writeFileSync(metadata, '{}')
    stamp(join(root, 'assets/characters/knight'), start + 10)
    h.watchers[0].emit('all', 'add', metadata)
    await vi.advanceTimersByTimeAsync(200)
    h.watchers[0].emit('ready')
    await vi.advanceTimersByTimeAsync(200)
    expect(events).toEqual([{ gameId: 'g', scope: 'assets' }])
  })
  it.each(['gym/test.json', 'art/make/knight/status.json'])('cancels the pending notification for %s when a game is removed', async (file) => {
    arm()
    h.watchers[0].emit('all', 'change', join(root, file))
    syncWatchers([])
    await vi.advanceTimersByTimeAsync(2000)
    expect(events).toEqual([])
    expect(h.watchers[0].close).toHaveBeenCalled()
  })
})
