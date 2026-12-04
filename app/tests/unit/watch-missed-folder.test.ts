// 2026-11-15: chokidar 4 can skip a folder made a few milliseconds after a sibling (assets made one after another right
// after launch; seen in todo.spec's five items): nothing written in it was reported again, so its decision never reached
// 할 일. The watcher now adds such folders after art/make changes. chokidar is a stand-in that "missed" one folder.
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChangedEvent } from '../../src/shared/types'

const h = vi.hoisted(() => ({
  listeners: new Map<string, (event: string, path: string) => void>(),
  watched: {} as Record<string, string[]>,
  add: vi.fn<(paths: string[]) => void>()
}))
vi.mock('chokidar', () => ({
  watch: () => {
    const watcher = {
      on: (name: string, fn: (event: string, path: string) => void) => { h.listeners.set(name, fn); return watcher },
      add: h.add, close: async () => undefined, getWatched: () => h.watched
    }
    return watcher
  }
}))

let game = ''
let events: ChangedEvent[] = []
const make = (): string => join(resolve(game), 'art', 'make')

beforeEach(() => {
  vi.resetModules()
  h.listeners.clear(); h.add.mockReset(); events = []
  game = mkdtempSync(join(tmpdir(), 'wb-watch-missed-'))
  for (const char of ['alpha_item', 'epsilon_item']) mkdirSync(join(game, 'art', 'make', char), { recursive: true })
})
afterEach(async () => {
  const { syncWatchers } = await import('../../src/main/watch')
  syncWatchers([])
  rmSync(game, { recursive: true, force: true })
})

async function arm(): Promise<void> {
  const { startWatchers, syncWatchers } = await import('../../src/main/watch')
  startWatchers({ getWindow: () => null, emit: (_channel, payload) => { events.push(payload as ChangedEvent) } })
  syncWatchers([{ id: 'g', path: game, name: 'G', godotPath: null }])
}

describe('a make folder the watcher missed', () => {
  it('is watched after the next art/make change, which the screens are told about', async () => {
    await arm()
    // epsilon_item was made right after alpha_item and never reported.
    h.watched = { [make()]: ['alpha_item'], [join(make(), 'alpha_item')]: ['status.json'] }
    h.listeners.get('all')!('change', join(make(), 'alpha_item', 'status.json'))
    await vi.waitFor(() => expect(events).toContainEqual({ gameId: 'g', scope: 'maker' }), { timeout: 2000 })
    expect(h.add).toHaveBeenCalledWith([join(make(), 'epsilon_item')])
  })

  it('recovers a new animation folder even when its creation produced no watcher event', async () => {
    const { refreshMakerWatch } = await import('../../src/main/watch')
    await arm()
    const animations = join(make(), '.animations')
    h.watched = {
      [make()]: ['alpha_item', 'epsilon_item', '.animations'],
      [join(make(), 'alpha_item')]: [],
      [join(make(), 'epsilon_item')]: [],
      [animations]: []
    }
    const asset = join(animations, 'asset-key')
    const request = join(asset, 'request-id')
    mkdirSync(request, { recursive: true })

    refreshMakerWatch('g')

    await vi.waitFor(() => expect(events).toEqual([{ gameId: 'g', scope: 'maker' }]))
    expect(h.add).toHaveBeenCalledExactlyOnceWith([asset, request])
  })

  it('adds nothing when every folder is watched', async () => {
    await arm()
    h.watched = { [make()]: ['alpha_item', 'epsilon_item'], [join(make(), 'alpha_item')]: [], [join(make(), 'epsilon_item')]: [] }
    h.listeners.get('all')!('change', join(make(), 'alpha_item', 'status.json'))
    await vi.waitFor(() => expect(events).toContainEqual({ gameId: 'g', scope: 'maker' }), { timeout: 2000 })
    expect(h.add).not.toHaveBeenCalled()
  })
})
