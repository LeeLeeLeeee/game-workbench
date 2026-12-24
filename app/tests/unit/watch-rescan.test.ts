import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { startWatchers, watchGame } from '../../src/main/watch'
import { writeSettings } from '../../src/main/workbench'
import type { ChangedEvent } from '../../src/shared/types'

const { watchers } = vi.hoisted(() => ({ watchers: [] as (EventEmitter & { close: ReturnType<typeof vi.fn> })[] }))
vi.mock('chokidar', () => ({
  watch: () => {
    const watcher = Object.assign(new EventEmitter(), { close: vi.fn(async () => undefined) })
    watchers.push(watcher)
    return watcher
  }
}))

let game = ''
afterEach(() => {
  watchGame(null)
  vi.clearAllTimers()
  vi.useRealTimers()
  watchers.length = 0
  rmSync(game, { recursive: true, force: true })
})

it.each(['ready scan', 'file event'])('announces a write once when the replacement also sees it by %s', (source) => {
  vi.useFakeTimers()
  const events: ChangedEvent[] = []
  game = mkdtempSync(join(tmpdir(), 'wb-watch-rescan-'))
  mkdirSync(join(game, 'assets/characters/hero'), { recursive: true })
  mkdirSync(join(game, 'gym'))
  const asset = join(game, 'assets/characters/hero/asset.json')
  writeFileSync(asset, '{}')
  writeSettings(game, { characterDir: 'assets/characters', palette: null })
  startWatchers({ getWindow: () => null, emit: (_channel, payload) => { events.push(payload as ChangedEvent) } })
  watchGame({ id: 'g', path: game, name: 'Game', godotPath: null })

  mkdirSync(join(game, 'gym/new'))
  utimesSync(join(game, 'gym'), 1, 1)
  watchers[0].emit('ready')
  expect(watchers).toHaveLength(2)

  writeFileSync(asset, '{"version":1}')
  watchers[0].emit('all', 'change', asset)
  vi.advanceTimersByTime(300)
  const assetChanges = (): ChangedEvent[] => events.filter((event) => event.scope === 'assets')
  expect(assetChanges()).toEqual([{ gameId: 'g', scope: 'assets' }])

  if (source === 'file event') watchers[1].emit('all', 'change', asset)
  watchers[1].emit('ready')
  vi.advanceTimersByTime(1200)
  expect(assetChanges()).toEqual([{ gameId: 'g', scope: 'assets' }])

  writeFileSync(asset, '{"version":1,"name":"hero"}')
  watchers[1].emit('all', 'change', asset)
  vi.advanceTimersByTime(200)
  expect(assetChanges()).toHaveLength(2)
})

it.each(['before', 'after'])('announces a file the startup rescan told of once when its signal comes %s the replacement is ready', (when) => {
  vi.useFakeTimers()
  const events: ChangedEvent[] = []
  game = mkdtempSync(join(tmpdir(), 'wb-watch-late-'))
  const dir = join(game, 'art/make/.paths/crescent')
  mkdirSync(dir, { recursive: true })
  writeSettings(game, { characterDir: 'assets/characters', palette: null })
  startWatchers({ getWindow: () => null, emit: (_channel, payload) => { events.push(payload as ChangedEvent) } })
  watchGame({ id: 'g', path: game, name: 'Game', godotPath: null })
  const file = join(dir, 'v1.json')
  writeFileSync(file, '{}')
  utimesSync(dir, 1, 1)
  watchers[0].emit('ready')
  expect(watchers).toHaveLength(2)
  vi.advanceTimersByTime(300)
  expect(events).toEqual([{ gameId: 'g', scope: 'effects' }])

  if (when === 'after') watchers[1].emit('ready')
  watchers[when === 'after' ? 1 : 0].emit('all', 'add', file)
  vi.advanceTimersByTime(300)
  expect(events).toEqual([{ gameId: 'g', scope: 'effects' }])

  writeFileSync(file, '{"version":2}')
  watchers[1].emit('all', 'change', file)
  vi.advanceTimersByTime(300)
  expect(events).toHaveLength(2)
})

it('closes both previous watchers on switching and drops their pending changes', () => {
  vi.useFakeTimers()
  const emit = vi.fn()
  game = mkdtempSync(join(tmpdir(), 'wb-watch-switch-'))
  const first = join(game, 'first')
  const second = join(game, 'second')
  for (const root of [first, second]) mkdirSync(join(root, 'gym'), { recursive: true })
  const firstGame = { id: 'first', path: first, name: 'First', godotPath: null }
  const secondGame = { id: 'second', path: second, name: 'Second', godotPath: null }
  startWatchers({ getWindow: () => null, emit })

  watchGame(firstGame)
  mkdirSync(join(first, 'gym/new'))
  utimesSync(join(first, 'gym'), 1, 1)
  watchers[0].emit('ready')
  expect(watchers).toHaveLength(2)

  watchGame(secondGame)
  expect(watchers[0].close).toHaveBeenCalledOnce()
  expect(watchers[1].close).toHaveBeenCalledOnce()
  watchers[1].emit('all', 'change', join(first, 'gym/new/scene.tscn'))
  watchers[2].emit('all', 'change', join(second, 'gym/scene.tscn'))
  vi.advanceTimersByTime(300)
  expect(emit.mock.calls.map(([, event]) => event)).toEqual([{ gameId: 'second', scope: 'gym' }])

  watchGame(secondGame)
  expect(watchers).toHaveLength(3)
  watchGame(null)
  expect(watchers[2].close).toHaveBeenCalledOnce()
})
