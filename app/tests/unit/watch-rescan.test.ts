import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { startWatchers, syncWatchers } from '../../src/main/watch'
import { writeSettings } from '../../src/main/workbench'
import type { ChangedEvent } from '../../src/shared/types'

const { watchers } = vi.hoisted(() => ({ watchers: [] as EventEmitter[] }))
vi.mock('chokidar', () => ({
  watch: () => {
    const watcher = Object.assign(new EventEmitter(), { close: async () => undefined })
    watchers.push(watcher)
    return watcher
  }
}))

let game = ''
afterEach(() => {
  syncWatchers([])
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
  syncWatchers([{ id: 'g', path: game, name: 'Game', godotPath: null }])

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
