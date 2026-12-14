import { mkdirSync, mkdtempSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { FSWatcher } from 'chokidar'
import type { BrowserWindow } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MainContext } from '../../src/main/context'
import { startWatchers, watchGame } from '../../src/main/watch'
import { writeSettings } from '../../src/main/workbench'
import type { ChangedEvent } from '../../src/shared/types'

const h = vi.hoisted(() => ({ watches: [] as { watcher: FSWatcher; ready: Promise<void> }[] }))
vi.mock('chokidar', async (importOriginal) => {
  const original = await importOriginal<typeof import('chokidar')>()
  return { ...original, watch: (...args: Parameters<typeof original.watch>) => {
    const watcher = original.watch(...args)
    const ready = new Promise<void>(resolve => watcher.once('ready', resolve))
    h.watches.push({ watcher, ready })
    return watcher
  } }
})

let game: string
let events: ChangedEvent[]

const ctx: MainContext = {
  getWindow: (): BrowserWindow | null => null,
  emit: (_channel, payload) => {
    events.push(payload as ChangedEvent)
  }
}

const settings = (characterDir: string) => ({
  characterDir,
  palette: null,
  defaultFps: null
})

async function watcherReady(): Promise<FSWatcher> {
  const { watcher, ready } = h.watches.at(-1)!
  await ready
  return watcher
}

// These tests observe real writes for longer than the watcher debounce.
const observeQuiet = () => new Promise(resolve => setTimeout(resolve, 300))
// The rescan runs 1s after ready. Include the following 200ms debounce.
const observeStartupRescan = () => new Promise(resolve => setTimeout(resolve, 1500))

beforeEach(() => {
  h.watches.length = 0
  events = []
  game = mkdtempSync(join(tmpdir(), 'wb-watch-'))
  mkdirSync(join(game, 'assets/characters/knight'), { recursive: true })
  mkdirSync(join(game, 'gym'))
  mkdirSync(join(game, 'other'))
  writeSettings(game, settings('assets/characters'))
  startWatchers(ctx)
  watchGame({ id: 'g1', path: game, name: 'Game', godotPath: null })
})

afterEach(async () => {
  watchGame(null)
  vi.useRealTimers()
  await Promise.all(h.watches.map(({ watcher }) => watcher.close()))
  rmSync(game, { recursive: true, force: true })
})

describe('watchers', () => {
  it.each([
    ['cave/01-design', '.markup/drafts/id/rev-1/markup.json'],
    ['doodle-map', '.room-doodle/rev-1.json']
  ])('keeps a first private drawing save in %s out of maker notifications during startup', async (folder, file) => {
    watchGame(null)
    const step = join(game, 'art/make', folder)
    mkdirSync(step, { recursive: true })
    watchGame({ id: 'g1', path: game, name: 'Game', godotPath: null })
    const path = join(step, file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, '{}')
    await watcherReady()
    await observeStartupRescan()
    expect(events).toEqual([])

    writeFileSync(join(step, 'status.json'), '{}')
    await vi.waitFor(() => expect(events).toEqual([{ gameId: 'g1', scope: 'maker' }]))
  })

  it('ignores old animation work while refreshing room status', async () => {
    watchGame(null)
    const animation = join(game, 'art/make/.animations/asset-key/job-id')
    const room = join(game, 'art/make/cave')
    mkdirSync(animation, { recursive: true })
    mkdirSync(room, { recursive: true })
    watchGame({ id: 'g1', path: game, name: 'Game', godotPath: null })
    await watcherReady()
    writeFileSync(join(animation, 'status.json'), '{}')
    await observeQuiet()
    expect(events).toEqual([])
    writeFileSync(join(room, 'status.json'), '{}')
    await vi.waitFor(() => expect(events).toEqual([{ gameId: 'g1', scope: 'maker' }]))
  })

  it('reports path revisions as effects and keeps ordinary maker JSON in maker', async () => {
    watchGame(null)
    const dir = join(game, 'art/make/.paths/crescent')
    mkdirSync(dirname(dir), { recursive: true })
    watchGame({ id: 'g1', path: game, name: 'Game', godotPath: null })
    await watcherReady()
    mkdirSync(dir)
    await vi.waitFor(() => {
      // The startup rescan may replace the watcher if it missed the new folder.
      expect(h.watches.at(-1)!.watcher.getWatched()).toHaveProperty([dir])
      expect(events.some(({ scope }) => scope === 'effects')).toBe(true)
    }, { timeout: 3000 })
    events = []
    writeFileSync(join(dir, 'v1.json'), '{}')
    await vi.waitFor(() => expect(events).toContainEqual({ gameId: 'g1', scope: 'effects' }))
    await observeQuiet()
    expect(events).toEqual([{ gameId: 'g1', scope: 'effects' }])
    events = []
    writeFileSync(join(game, 'art/make/status.json'), '{}')
    await vi.waitFor(() => expect(events).toContainEqual({ gameId: 'g1', scope: 'maker' }))
  })

  it('emits one debounced assets change for PNG events and ignores unrelated folders', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const watcher = await watcherReady()
    const other = join(game, 'other')
    expect(watcher.getWatched()).not.toHaveProperty([other])
    watcher.emit('all', 'change', join(other, 'x.png'))
    const png = join(game, 'assets/characters/knight/walk.png')
    watcher.emit('all', 'add', png)
    await vi.advanceTimersByTimeAsync(150)
    watcher.emit('all', 'change', png)
    await vi.advanceTimersByTimeAsync(199)
    expect(events).toEqual([])
    await vi.advanceTimersByTimeAsync(1)
    expect(events).toEqual([{ gameId: 'g1', scope: 'assets' }])
  })

  it('emits only one assets change after consecutive PNG writes', async () => {
    const watcher = await watcherReady()
    await observeStartupRescan()
    const seen = new Set<string>()
    watcher.on('add', path => seen.add(path))
    const files = ['walk.png', 'idle.png'].map(file => join(game, 'assets/characters/knight', file))
    const change = { gameId: 'g1', scope: 'assets' }
    for (const file of files) writeFileSync(file, 'png')
    await vi.waitFor(() => {
      expect(seen).toEqual(new Set(files))
      expect(events).toContainEqual(change)
    }, { timeout: 3000 })
    await observeQuiet()
    expect(events).toEqual([change])
  })

  it('emits an assets change when only a normal map (_n.png) changes', async () => {
    await watcherReady()
    writeFileSync(join(game, 'assets/characters/knight/walk_n.png'), 'n')
    await vi.waitFor(() => expect(events).toEqual([{ gameId: 'g1', scope: 'assets' }]), { timeout: 3000 })
  })

  it('ignores Godot sidecar file events after the startup rescan', async () => {
    await watcherReady()
    await observeStartupRescan()
    const sidecar = join(game, 'assets/characters/knight/walk.png.import')
    writeFileSync(sidecar, 'added by Godot')
    await observeQuiet()
    expect(events).toEqual([])
    writeFileSync(sidecar, 'changed by Godot')
    await observeQuiet()
    expect(events).toEqual([])
    rmSync(sidecar)
    await observeQuiet()
    expect(events).toEqual([])
    writeFileSync(join(game, 'assets/characters/knight/walk.png'), 'new picture')
    await vi.waitFor(() => expect(events).toEqual([{ gameId: 'g1', scope: 'assets' }]), { timeout: 3000 })
  })

  it('watches PNG changes inside a characterDir whose name ends in .import', async () => {
    await watcherReady()
    mkdirSync(join(game, 'assets/portraits.import/knight'), { recursive: true })
    writeSettings(game, settings('assets/portraits.import'))
    await vi.waitFor(() => expect(events).toContainEqual({ gameId: 'g1', scope: 'settings' }), { timeout: 3000 })
    await watcherReady()
    events = []
    writeFileSync(join(game, 'assets/portraits.import/knight/walk.png'), 'new picture')
    await vi.waitFor(() => expect(events).toEqual([{ gameId: 'g1', scope: 'assets' }]), { timeout: 3000 })
  })

  it('emits an assets change when only the asset frame metadata changes', async () => {
    await watcherReady()
    writeFileSync(join(game, 'assets/characters/knight/asset.json'), JSON.stringify({
      version: 1,
      motions: { idle: { frameWidth: 96, frameHeight: 84, frameCount: 1 } }
    }))
    await vi.waitFor(() => expect(events).toEqual([{ gameId: 'g1', scope: 'assets' }]), { timeout: 3000 })
  })

  it.each(['a directory', 'a symlink'])('reports existing files overwritten during the first scan with characterDir as %s', async (kind) => {
    watchGame(null)
    const maker = join(game, 'art/make/goblin')
    const characters = join(game, 'assets/characters')
    if (kind === 'a symlink') {
      mkdirSync(join(game, 'shared'))
      const shared = join(game, 'shared/characters')
      renameSync(characters, shared)
      symlinkSync(shared, characters, 'dir')
    }
    const assets = join(characters, 'knight')
    mkdirSync(maker, { recursive: true })
    const changes = [
      [join(maker, 'status.json'), '{"state":"requested"}', '{"state":"review"}'],
      [join(assets, 'asset.json'), '{}', '{"version":1}']
    ] as const
    for (const [file, before] of changes) writeFileSync(file, before)
    const before = [maker, assets].map((dir) => statSync(dir).mtimeMs)
    watchGame({ id: 'g1', path: game, name: 'Game', godotPath: null })
    for (const [file, , after] of changes) writeFileSync(file, after)
    expect([maker, assets].map((dir) => statSync(dir).mtimeMs)).toEqual(before)
    await watcherReady()
    await observeStartupRescan()
    expect(events).toHaveLength(2)
    expect(events).toEqual(expect.arrayContaining([
      { gameId: 'g1', scope: 'maker' }, { gameId: 'g1', scope: 'assets' }
    ]))
  })

  it('keeps watching a folder made while the first scan still runs (an asset created right after launch)', async () => {
    // Another game, large enough that its first scan takes a while.
    const big = mkdtempSync(join(tmpdir(), 'wb-watch-big-'))
    for (let n = 0; n < 300; n++) {
      mkdirSync(join(big, `art/make/item_${n}/01-design`), { recursive: true })
      for (const file of ['spec.json', 'status.json', '01-design/a.png']) writeFileSync(join(big, `art/make/item_${n}`, file), '{}')
    }
    try {
      watchGame({ id: 'g2', path: big, name: 'Big', godotPath: null })
      // New folders over the first moments, so some appear while that scan runs.
      const made: string[] = []
      for (let n = 0; n < 6; n++) {
        await new Promise((r) => setTimeout(r, 20))
        const dir = join(big, `art/make/potion_${n}/requests`)
        mkdirSync(dir, { recursive: true })
        writeFileSync(join(dir, 'manifest.json'), '{}')
        made.push(dir)
      }
      // Each folder's writes reach the screens once the watcher has caught up (a rescan under load takes seconds).
      for (const [n, dir] of made.entries()) {
        events = []
        await vi.waitFor(() => {
          writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ n, at: Date.now() }))
          expect(events, dir).toContainEqual({ gameId: 'g2', scope: 'maker' })
        }, { timeout: 12_000, interval: 500 })
      }
    } finally {
      watchGame(null)
      rmSync(big, { recursive: true, force: true })
    }
  }, 90_000)

  it('emits a maker change for art/make/<char>/status.json and ignores its pictures', async () => {
    watchGame(null)
    mkdirSync(join(game, 'art/make/goblin/01-design'), { recursive: true })
    watchGame({ id: 'g1', path: game, name: 'Game', godotPath: null })
    writeFileSync(join(game, 'art/make/goblin/01-design/design-v1.png'), 'x')
    await watcherReady()
    await observeStartupRescan()
    expect(events).toEqual([])
    writeFileSync(join(game, 'art/make/goblin/status.json'), '{}')
    await vi.waitFor(() => expect(events).toEqual([{ gameId: 'g1', scope: 'maker' }]), { timeout: 3000 })
  })

  it('watches a characterDir outside the game folder', async () => {
    const shared = mkdtempSync(join(tmpdir(), 'wb-watch-shared-'))
    try {
      await watcherReady()
      mkdirSync(join(shared, 'characters/bat'), { recursive: true })
      writeSettings(game, settings(join(shared, 'characters')))
      await vi.waitFor(() => expect(events).toContainEqual({ gameId: 'g1', scope: 'settings' }), { timeout: 3000 })
      await watcherReady()
      events = []
      writeFileSync(join(shared, 'characters/bat/fly.png'), 'x')
      await vi.waitFor(() => expect(events).toContainEqual({ gameId: 'g1', scope: 'assets' }), { timeout: 3000 })
    } finally {
      rmSync(shared, { recursive: true, force: true })
    }
  })

  it('emits gym changes and follows a new characterDir after settings change', async () => {
    await watcherReady()
    writeFileSync(join(game, 'gym/coyote_time.tscn'), '[gd_scene]')
    await vi.waitFor(() => expect(events).toContainEqual({ gameId: 'g1', scope: 'gym' }), { timeout: 3000 })

    mkdirSync(join(game, 'sprites/bat'), { recursive: true })
    writeSettings(game, settings('sprites'))
    await vi.waitFor(() => expect(events).toContainEqual({ gameId: 'g1', scope: 'settings' }), { timeout: 3000 })
    await watcherReady()
    events = []
    writeFileSync(join(game, 'sprites/bat/fly.png'), 'x')
    await vi.waitFor(() => expect(events).toContainEqual({ gameId: 'g1', scope: 'assets' }), { timeout: 3000 })
  })
})
